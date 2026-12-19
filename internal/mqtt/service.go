package mqtt

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unicode/utf8"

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

type Message struct {
	ID     string `json:"id"`
	Sent   bool   `json:"sent"`
	Topic  string `json:"topic"`
	QoS    byte   `json:"qos"`
	Retain bool   `json:"retain"`
	Stamp  string `json:"stamp"`
	Text   string `json:"text"`
	Binary []byte `json:"binary,omitempty"`
	Size   int    `json:"size"`
}

type Event struct {
	State             string   `json:"state,omitempty"`
	Detail            string   `json:"detail,omitempty"`
	Message           *Message `json:"message,omitempty"`
	ElapsedMS         int64    `json:"elapsedMs,omitempty"`
	SessionPresent    bool     `json:"sessionPresent,omitempty"`
	SubscriptionCount int      `json:"subscriptionCount,omitempty"`
	PublishError      string   `json:"publishError,omitempty"`
}

type Service struct {
	Record   func(string, Message)
	sessions sync.Map
	profiles sync.Map
}

type session struct {
	mu            sync.Mutex
	ctx           context.Context
	client        paho.Client
	desired       map[string]byte
	applied       map[string]byte
	timeout       time.Duration
	record        func(Message)
	publishErrors chan string
}

var sequence atomic.Uint64
var ErrOffline = errors.New("MQTT 连接已断开")

func message(topic string, qos byte, retain bool, text string, sent bool) Message {
	m := Message{ID: fmt.Sprintf("mqtt-%d", sequence.Add(1)), Sent: sent, Topic: topic, QoS: qos,
		Retain: retain, Stamp: time.Now().Format("15:04:05.000"), Size: len(text)}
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
	s := &session{ctx: ctx, desired: filters, applied: make(map[string]byte), timeout: opts.ConnectTimeout,
		publishErrors: make(chan string, 32)}
	if service.Record != nil && profileID != "" {
		s.record = func(msg Message) { service.Record(profileID, msg) }
	}
	if _, loaded := service.sessions.LoadOrStore(id, s); loaded {
		return errors.New("连接已启动")
	}
	defer service.sessions.Delete(id)
	if profileID != "" {
		service.profiles.Store(profileID, id)
		defer service.profiles.CompareAndDelete(profileID, id)
	}

	for {
		if err := emit(Event{State: "connecting"}); err != nil {
			return err
		}
		err := s.runClient(*opts, emit)
		if ctx.Err() != nil {
			return ctx.Err()
		}
		if !cfg.AutoReconnect {
			return emit(Event{State: "offline", Detail: err.Error()})
		}
		if err := emit(Event{State: "retrying", Detail: err.Error()}); err != nil {
			return err
		}
		timer := time.NewTimer(time.Duration(cfg.RetrySeconds) * time.Second)
		select {
		case <-ctx.Done():
			timer.Stop()
			return ctx.Err()
		case <-timer.C:
		}
	}
}

func (s *session) runClient(opts paho.ClientOptions, emit func(Event) error) error {
	ctx, cancel := context.WithCancel(s.ctx)
	lost := make(chan error, 1)
	incoming := make(chan Message, 256)
	if opts.Servers[0].Scheme == "tcp" {
		opts.SetCustomOpenConnectionFn(func(uri *url.URL, _ paho.ClientOptions) (net.Conn, error) {
			return opts.Dialer.DialContext(ctx, "tcp", uri.Host)
		})
	}
	opts.SetConnectionLostHandler(func(_ paho.Client, err error) {
		lost <- err
	}).SetDefaultPublishHandler(func(_ paho.Client, packet paho.Message) {
		msg := message(packet.Topic(), packet.Qos(), packet.Retained(), string(packet.Payload()), false)
		if s.record != nil {
			s.record(msg)
		}
		select {
		case incoming <- msg:
		case <-ctx.Done():
		}
	})
	client := paho.NewClient(&opts)
	defer func() {
		cancel()
		client.Disconnect(200)
		s.mu.Lock()
		s.client = nil
		s.mu.Unlock()
	}()
	started := time.Now()
	connect := client.Connect().(*paho.ConnectToken)
	if err := wait(ctx, connect, s.timeout); err != nil {
		return fmt.Errorf("连接失败: %w", err)
	}
	elapsed := time.Since(started).Milliseconds()
	s.mu.Lock()
	if !connect.SessionPresent() {
		clear(s.applied)
	}
	err := s.apply(ctx, client, s.desired)
	count := len(s.desired)
	if err == nil {
		s.client = client
	}
	s.mu.Unlock()
	if err != nil {
		return err
	}
	if err := emit(Event{State: "online", ElapsedMS: elapsed, SessionPresent: connect.SessionPresent(), SubscriptionCount: count}); err != nil {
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
func (s *session) apply(ctx context.Context, client paho.Client, filters map[string]byte) error {
	for topic, qos := range filters {
		if current, ok := s.applied[topic]; ok && current == qos {
			continue
		}
		token := client.Subscribe(topic, qos, nil).(*paho.SubscribeToken)
		if err := wait(ctx, token, s.timeout); err != nil {
			return fmt.Errorf("订阅 %q 失败: %w", topic, err)
		}
		if granted, ok := token.Result()[topic]; !ok || granted > 2 {
			return fmt.Errorf("Broker 拒绝订阅 %q", topic)
		}
		s.applied[topic] = qos
	}
	for topic := range s.applied {
		if _, keep := filters[topic]; keep {
			continue
		}
		if err := wait(ctx, client.Unsubscribe(topic), s.timeout); err != nil {
			return fmt.Errorf("取消订阅 %q 失败: %w", topic, err)
		}
		delete(s.applied, topic)
	}
	return nil
}

func (service *Service) SetSubscriptions(id string, filters map[string]byte) error {
	if err := validateFilters(filters); err != nil {
		return err
	}
	value, ok := service.sessions.Load(id)
	if !ok {
		return ErrOffline
	}
	s := value.(*session)
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.ctx.Err(); err != nil {
		return err
	}
	if s.client != nil && s.client.IsConnectionOpen() {
		if err := s.apply(s.ctx, s.client, filters); err != nil {
			if rollback := s.apply(s.ctx, s.client, s.desired); rollback != nil {
				return errors.Join(err, rollback)
			}
			return err
		}
	}
	s.desired = filters
	return nil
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
	if err != nil && !errors.Is(err, ErrOffline) {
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
	return s.ctx.Err() == nil && s.client != nil && s.client.IsConnectionOpen()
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
	if s.ctx.Err() != nil || client == nil || !client.IsConnectionOpen() {
		return Message{}, ErrOffline
	}
	if err := wait(s.ctx, client.Publish(topic, qos, retain, []byte(text)), s.timeout); err != nil {
		return Message{}, fmt.Errorf("发布失败: %w", err)
	}
	msg := message(topic, qos, retain, text, true)
	if s.record != nil {
		s.record(msg)
	}
	return msg, nil
}
