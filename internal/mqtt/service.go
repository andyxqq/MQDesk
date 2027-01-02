package mqtt

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"maps"
	"net"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf8"
	"unsafe"

	paho "github.com/eclipse/paho.mqtt.golang"
)

type Will struct {
	Topic   string `json:"topic"`
	Payload string `json:"payload"`
	Format  string `json:"format"`
	QoS     byte   `json:"qos"`
	Retain  bool   `json:"retain"`
}

type Config struct {
	Version       string `json:"version"`
	SessionExpiry uint32 `json:"sessionExpiry"`
	Protocol      string `json:"protocol"`
	Path          string `json:"path"`
	CAPEM         string `json:"caPem"`
	Will          *Will  `json:"will"`
	Host          string `json:"host"`
	Port          int    `json:"port"`
	ClientID      string `json:"clientId"`
	Username      string `json:"username"`
	Password      string `json:"password"`
	CleanSession  bool   `json:"cleanSession"`
	KeepAlive     int    `json:"keepAlive"`
	Timeout       int    `json:"timeout"`
	AutoReconnect bool   `json:"autoReconnect"`
	RetrySeconds  int    `json:"retrySeconds"`
}

type PublishProperties struct {
	PayloadFormat          *byte       `json:"payloadFormat,omitempty"`
	MessageExpiry          *uint32     `json:"messageExpiry,omitempty"`
	ContentType            string      `json:"contentType,omitempty"`
	ResponseTopic          string      `json:"responseTopic,omitempty"`
	CorrelationData        *[]byte     `json:"correlationData,omitempty"`
	TopicAlias             *uint16     `json:"topicAlias,omitempty"`
	SubscriptionIdentifier *int        `json:"subscriptionIdentifier,omitempty"`
	User                   [][2]string `json:"user,omitempty"`
}

type Message struct {
	Properties *PublishProperties `json:"properties,omitempty"`
	ID         string             `json:"id"`
	Sent       bool               `json:"sent"`
	Topic      string             `json:"topic"`
	QoS        byte               `json:"qos"`
	Retain     bool               `json:"retain"`
	Timestamp  int64              `json:"timestamp"`
	Stamp      string             `json:"stamp"`
	Text       string             `json:"text"`
	Binary     []byte             `json:"binary,omitempty"`
	Size       int                `json:"size"`
}

type SubscriptionFailure struct {
	Topic  string `json:"topic"`
	Detail string `json:"detail"`
}

type Event struct {
	Failures          []SubscriptionFailure `json:"failures,omitempty"`
	Attempt           int                   `json:"attempt,omitempty"`
	RetryAt           int64                 `json:"retryAt,omitempty"`
	State             string                `json:"state,omitempty"`
	Detail            string                `json:"detail,omitempty"`
	Message           *Message              `json:"message,omitempty"`
	ElapsedMS         int64                 `json:"elapsedMs,omitempty"`
	SessionPresent    bool                  `json:"sessionPresent,omitempty"`
	SubscriptionCount int                   `json:"subscriptionCount,omitempty"`
	PublishError      string                `json:"publishError,omitempty"`
}

type sessionStore interface {
	LoadApplied(profile, endpoint string) (map[string]byte, error)
	SaveApplied(profile, endpoint string, filters map[string]byte) error
}

type Service struct {
	Sessions sessionStore
	Record   func(string, Message)
	sessions sync.Map
	profiles sync.Map
}

type session struct {
	cancel        context.CancelFunc
	done          chan struct{}
	mu            sync.Mutex
	ctx           context.Context
	clientID      string
	client        brokerClient
	save          func(map[string]byte) error
	desired       map[string]byte
	applied       map[string]byte
	record        func(Message)
	sent          chan Message
	publishErrors chan string
	orderMu       sync.Mutex
	inFlight      map[string]int
	held          []Message
	heldBytes     int
	holdTimer     *time.Timer
	deliver       func(Message)
	attempt       int
	retry         chan struct{}
}

var sequence atomic.Uint64
var ErrOffline = errors.New("MQTT 连接已断开")

func message(topic string, qos byte, retain bool, text string, sent bool) Message {
	return messageAt(topic, qos, retain, text, sent, time.Now())
}

func messageAt(topic string, qos byte, retain bool, text string, sent bool, at time.Time) Message {
	m := Message{ID: fmt.Sprintf("mqtt-%d", sequence.Add(1)), Sent: sent, Topic: topic, QoS: qos,
		Retain: retain, Timestamp: at.UnixMilli(), Stamp: at.Format("01-02 15:04:05.000"), Size: len(text)}
	// JSON replaces invalid UTF-8. Use its lossless Base64 encoding for binary data.
	if !utf8.ValidString(text) || strings.IndexFunc(text, func(r rune) bool {
		return r == 127 || (r < 32 && r != '\n' && r != '\r' && r != '\t')
	}) >= 0 {
		m.Binary = []byte(text)
	} else {
		m.Text = text
	}
	return m
}

func (cfg Config) address() (string, error) {
	host := strings.TrimSpace(cfg.Host)
	if strings.HasPrefix(host, "[") && strings.HasSuffix(host, "]") && strings.Contains(host, ":") {
		host = host[1 : len(host)-1]
	}
	if !validHost(host) || cfg.Port < 1 || cfg.Port > 65535 {
		return "", errors.New("请检查 Broker 地址和端口")
	}
	if !mqttText(cfg.ClientID) || !utf8.ValidString(cfg.Username) || strings.ContainsRune(cfg.Username, 0) ||
		len(cfg.Username) > 65535 || len(cfg.Password) > 65535 || (cfg.Username == "" && cfg.Password != "") {
		return "", errors.New("请检查 Client ID、用户名和密码")
	}
	if cfg.Timeout < 1 || cfg.Timeout > 120 || cfg.KeepAlive < 0 || cfg.KeepAlive > 65535 ||
		(cfg.AutoReconnect && (cfg.RetrySeconds < 1 || cfg.RetrySeconds > 2147483)) {
		return "", errors.New("请检查连接超时、Keep Alive 和重连周期")
	}
	return net.JoinHostPort(host, strconv.Itoa(cfg.Port)), nil
}

func mqttText(value string) bool {
	return value != "" && len(value) <= 65535 && utf8.ValidString(value) && !strings.ContainsRune(value, 0)
}

func validateFilters(filters map[string]byte) error {
	for filter, qos := range filters {
		if !mqttText(filter) || qos > 2 {
			return errors.New("订阅主题或 QoS 无效")
		}
		levels := strings.Split(filter, "/")
		for i, level := range levels {
			if strings.ContainsAny(level, "+#") && level != "+" && (level != "#" || i != len(levels)-1) {
				return errors.New("订阅主题通配符位置无效")
			}
		}
	}
	return nil
}

// Run owns the network connection and reconnects until the caller cancels.
func (service *Service) Run(ctx context.Context, profileID, id string, cfg Config, filters map[string]byte, emit func(Event) error) error {
	opts, err := cfg.clientOptions()
	if err != nil {
		return err
	}
	if err := validateFilters(filters); err != nil {
		return err
	}
	if cfg.Version == "" {
		cfg.Version = "3.1.1"
	}
	if cfg.Version != "3.1.1" && cfg.Version != "5.0" {
		return errors.New("不支持的 MQTT 版本")
	}
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	s := &session{ctx: ctx, cancel: cancel, done: make(chan struct{}), clientID: cfg.ClientID, desired: filters, applied: make(map[string]byte),
		sent: make(chan Message, 256), publishErrors: make(chan string, 32), inFlight: make(map[string]int)}
	if service.Sessions != nil && profileID != "" {
		// Do not persist credentials or signed WebSocket URLs in the session key.
		endpoint := fmt.Sprintf("%x", sha256.Sum256([]byte(strings.Join([]string{cfg.Version, opts.Servers[0].String(), cfg.ClientID, cfg.Username}, "\x00"))))
		s.applied, err = service.Sessions.LoadApplied(profileID, endpoint)
		if err != nil {
			return err
		}
		s.save = func(filters map[string]byte) error { return service.Sessions.SaveApplied(profileID, endpoint, filters) }
	}
	if service.Record != nil && profileID != "" {
		s.record = func(msg Message) { service.Record(profileID, msg) }
	}
	if _, loaded := service.sessions.LoadOrStore(id, s); loaded {
		return errors.New("连接已启动")
	}
	defer close(s.done)
	defer service.sessions.Delete(id)
	if profileID != "" {
		service.profiles.Store(profileID, id)
		defer service.profiles.CompareAndDelete(profileID, id)
	}

	for {
		if err := emit(Event{State: "connecting"}); err != nil {
			return err
		}
		err := s.runClient(cfg, *opts, emit)
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if !cfg.AutoReconnect {
			return emit(Event{State: "offline", Detail: err.Error()})
		}
		delay := time.Duration(cfg.RetrySeconds) * time.Second
		retry := make(chan struct{}, 1)
		s.mu.Lock()
		s.attempt++
		s.retry = retry
		attempt := s.attempt
		s.mu.Unlock()
		retryAt := time.Now().Add(delay)
		if err := emit(Event{State: "retrying", Detail: err.Error(), Attempt: attempt, RetryAt: retryAt.UnixMilli()}); err != nil {
			return err
		}
		timer := time.NewTimer(time.Until(retryAt))
		select {
		case <-ctx.Done():
			timer.Stop()
			return ctx.Err()
		case <-retry:
			timer.Stop()
		case <-timer.C:
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
	}
}

// Wake only the wait shown in the UI. Late clicks cannot skip a later delay.
func (service *Service) RetryNow(id string, attempt int) {
	if value, ok := service.sessions.Load(id); ok {
		s := value.(*session)
		s.mu.Lock()
		defer s.mu.Unlock()
		if attempt == s.attempt && s.retry != nil {
			select {
			case s.retry <- struct{}{}:
			default:
			}
		}
	}
}

func heldMessageBytes(msg Message) int {
	size := msg.Size + len(msg.Topic)
	if p := msg.Properties; p != nil {
		size += int(unsafe.Sizeof(*p)) + len(p.ContentType) + len(p.ResponseTopic)
		if p.CorrelationData != nil {
			size += cap(*p.CorrelationData)
		}
		// Count the backing array even when users send empty key/value pairs.
		size += cap(p.User) * int(unsafe.Sizeof([2]string{}))
		for _, pair := range p.User {
			size += len(pair[0]) + len(pair[1])
		}
	}
	return size
}

// Call with orderMu held. Never block MQTT delivery waiting for a publish indefinitely.
func (s *session) hold(msg Message) bool {
	size := heldMessageBytes(msg)
	if len(s.held) >= 256 || s.heldBytes+size > 16<<20 {
		return false
	}
	if len(s.held) == 0 {
		var timer *time.Timer
		timer = time.AfterFunc(2*time.Second, func() {
			s.orderMu.Lock()
			if s.holdTimer != timer {
				s.orderMu.Unlock()
				return
			}
			pending, deliver := s.takeHeld(), s.deliver
			s.orderMu.Unlock()
			s.releaseEarly(pending, deliver)
		})
		s.holdTimer = timer
	}
	s.heldBytes += size
	s.held = append(s.held, msg)
	return true
}

func (s *session) takeHeld() []Message {
	if s.holdTimer != nil {
		s.holdTimer.Stop()
		s.holdTimer = nil
	}
	pending := s.held
	s.held = nil
	s.heldBytes = 0
	return pending
}

func (s *session) releaseEarly(pending []Message, deliver func(Message)) {
	select {
	case s.publishErrors <- "等待发布确认超时或缓存已满，收发显示顺序可能变化":
	default:
	}
	for _, m := range pending {
		deliver(m)
	}
}

func (s *session) runClient(cfg Config, opts paho.ClientOptions, emit func(Event) error) error {
	ctx, cancel := context.WithCancel(s.ctx)
	defer cancel()
	lost := make(chan error, 1)
	onLost := func(err error) {
		select {
		case lost <- err:
		default:
		}
	}
	incoming := make(chan Message, 256)
	deliver := func(msg Message) {
		if s.record != nil {
			s.record(msg)
		}
		select {
		case incoming <- msg:
		case <-ctx.Done():
		}
	}
	s.orderMu.Lock()
	s.deliver = deliver
	s.orderMu.Unlock()
	defer func() {
		s.orderMu.Lock()
		s.deliver = nil
		s.takeHeld()
		s.orderMu.Unlock()
	}()
	receive := func(msg Message) {
		s.orderMu.Lock()
		if ctx.Err() != nil || s.deliver == nil {
			s.orderMu.Unlock()
			return
		}
		if s.inFlight[msg.Topic] > 0 {
			if s.hold(msg) {
				s.orderMu.Unlock()
				return
			}
			pending := s.takeHeld()
			s.orderMu.Unlock()
			s.releaseEarly(pending, deliver)
			deliver(msg)
			return
		}
		s.orderMu.Unlock()
		deliver(msg)
	}
	started := time.Now()
	var client brokerClient
	var present bool
	var err error
	if cfg.Version == "5.0" {
		client, present, err = connectV5(ctx, cfg, receive, onLost)
	} else {
		client, present, err = connectV3(ctx, opts, receive, onLost)
	}
	if err != nil {
		return fmt.Errorf("连接失败: %w", err)
	}
	defer func() {
		cancel()
		s.mu.Lock()
		s.client = nil
		s.mu.Unlock()
		client.close()
	}()
	elapsed := time.Since(started).Milliseconds()
	s.mu.Lock()
	if !present || cfg.CleanSession {
		clear(s.applied)
		if s.save != nil {
			err = s.save(s.applied)
		}
	}
	var failures []SubscriptionFailure
	if err == nil {
		failures, err = s.apply(ctx, client, s.desired)
	}
	count := len(s.applied)
	if err == nil {
		s.client = client
	}
	s.mu.Unlock()
	if err != nil {
		return err
	}
	if err := emit(Event{State: "online", ElapsedMS: elapsed, SessionPresent: present, SubscriptionCount: count, Failures: failures}); err != nil {
		return err
	}
	for {
		select {
		case <-ctx.Done():
			return ctx.Err()
		case err := <-lost:
			return fmt.Errorf("连接中断: %w", err)
		case detail := <-s.publishErrors:
			if err := emit(Event{PublishError: detail}); err != nil {
				return err
			}
		case msg := <-incoming:
			if err := emit(Event{Message: &msg}); err != nil {
				return err
			}
		case msg := <-s.sent:
			if err := emit(Event{Message: &msg}); err != nil {
				return err
			}
		}
	}
}

func wait(ctx context.Context, token paho.Token, timeout time.Duration) error {
	ctx, cancel := context.WithTimeout(ctx, timeout)
	defer cancel()
	select {
	case <-token.Done():
		return token.Error()
	case <-ctx.Done():
		return ctx.Err()
	}
}

// apply holds the session mutex. Track confirmed changes for persistent sessions.
func (s *session) apply(ctx context.Context, client brokerClient, filters map[string]byte) (failures []SubscriptionFailure, err error) {
	if s.save != nil {
		before := maps.Clone(s.applied)
		defer func() {
			if !maps.Equal(before, s.applied) {
				err = errors.Join(err, s.save(s.applied))
			}
		}()
	}
	for topic, qos := range filters {
		if current, ok := s.applied[topic]; ok && current == qos {
			continue
		}
		if err := client.subscribe(ctx, topic, qos); err != nil {
			if _, rejected := err.(subscriptionRejected); !rejected {
				return nil, fmt.Errorf("订阅 %q 失败: %w", topic, err)
			}
			failures = append(failures, SubscriptionFailure{Topic: topic, Detail: err.Error()})
			continue
		}
		s.applied[topic] = qos
	}
	for topic := range s.applied {
		if _, keep := filters[topic]; keep {
			continue
		}
		if err := client.unsubscribe(ctx, topic); err != nil {
			return nil, fmt.Errorf("取消订阅 %q 失败: %w", topic, err)
		}
		delete(s.applied, topic)
	}
	return failures, nil
}

// DisconnectAll gives active clients time to send DISCONNECT before an update.
func (service *Service) DisconnectAll(ctx context.Context) {
	var sessions []*session
	service.sessions.Range(func(_, value any) bool {
		s := value.(*session)
		s.cancel()
		sessions = append(sessions, s)
		return true
	})
	for _, s := range sessions {
		select {
		case <-s.done:
		case <-ctx.Done():
			return
		}
	}
}

func (service *Service) SetSubscriptions(id string, filters map[string]byte) ([]SubscriptionFailure, error) {
	if err := validateFilters(filters); err != nil {
		return nil, err
	}
	value, ok := service.sessions.Load(id)
	if !ok {
		return nil, ErrOffline
	}
	s := value.(*session)
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.ctx.Err(); err != nil {
		return nil, err
	}
	var failures []SubscriptionFailure
	if s.client != nil {
		var err error
		failures, err = s.apply(s.ctx, s.client, filters)
		if err != nil {
			if _, rollback := s.apply(s.ctx, s.client, s.desired); rollback != nil {
				return nil, errors.Join(err, rollback)
			}
			return nil, err
		}
	}
	s.desired = filters
	return failures, nil
}

func (service *Service) PublishByProfile(profileID, topic string, qos byte, retain bool, text string) (Message, error) {
	value, ok := service.profiles.Load(profileID)
	if !ok {
		return Message{}, ErrOffline
	}
	id, ok := value.(string)
	if !ok || id == "" {
		return Message{}, ErrOffline
	}
	msg, err := service.Publish(id, topic, qos, retain, text)
	if err == nil {
		if current, ok := service.sessions.Load(id); ok {
			s := current.(*session)
			select {
			case s.sent <- msg:
			default: // A slow UI must not stall scheduled publishing.
			}
		}
	} else if !errors.Is(err, ErrOffline) {
		if current, ok := service.sessions.Load(id); ok {
			s := current.(*session)
			select {
			case s.publishErrors <- fmt.Sprintf("定时发布失败 %s：%v", topic, err):
			default: // A slow UI must not stall scheduled publishing.
			}
		}
	}
	return msg, err
}

func (service *Service) ProfileClientID(profileID string) string {
	value, ok := service.profiles.Load(profileID)
	if !ok {
		return ""
	}
	id, ok := value.(string)
	if !ok || id == "" {
		return ""
	}
	value, ok = service.sessions.Load(id)
	if !ok {
		return ""
	}
	return value.(*session).clientID
}

func (service *Service) ProfileOnline(profileID string) bool {
	value, ok := service.profiles.Load(profileID)
	if !ok {
		return false
	}
	id, ok := value.(string)
	if !ok || id == "" {
		return false
	}
	value, ok = service.sessions.Load(id)
	if !ok {
		return false
	}
	s := value.(*session)
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.ctx.Err() == nil && s.client != nil
}

func (service *Service) Publish(id, topic string, qos byte, retain bool, text string) (Message, error) {
	if !validPublish(topic, qos) {
		return Message{}, errors.New("发布主题或 QoS 无效")
	}
	value, ok := service.sessions.Load(id)
	if !ok {
		return Message{}, ErrOffline
	}
	s := value.(*session)
	s.mu.Lock()
	client := s.client
	s.mu.Unlock()
	if s.ctx.Err() != nil || client == nil {
		return Message{}, ErrOffline
	}
	sentAt := time.Now()
	s.orderMu.Lock()
	s.inFlight[topic]++
	s.orderMu.Unlock()
	err := client.publish(s.ctx, topic, qos, retain, text)
	var msg Message
	if err == nil {
		msg = messageAt(topic, qos, retain, text, true, sentAt)
	}
	s.orderMu.Lock()
	if err == nil && s.record != nil {
		s.record(msg)
	}
	s.inFlight[topic]--
	if s.inFlight[topic] == 0 {
		delete(s.inFlight, topic)
	}
	var ready []Message
	if len(s.held) > 0 {
		remaining := s.held[:0]
		for _, h := range s.held {
			if s.inFlight[h.Topic] == 0 {
				ready = append(ready, h)
				s.heldBytes -= heldMessageBytes(h)
			} else {
				remaining = append(remaining, h)
			}
		}
		clear(s.held[len(remaining):])
		s.held = remaining
		if len(remaining) == 0 {
			s.takeHeld()
		}
	}
	deliver := s.deliver
	s.orderMu.Unlock()
	if deliver != nil {
		for _, h := range ready {
			deliver(h)
		}
	}
	if err != nil {
		return Message{}, fmt.Errorf("发布失败: %w", err)
	}
	return msg, nil
}
