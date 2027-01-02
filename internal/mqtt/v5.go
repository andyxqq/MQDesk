package mqtt

import (
	"context"
	"crypto/tls"
	"fmt"
	"net"
	"net/url"
	"sync"
	"sync/atomic"
	"time"

	"github.com/eclipse/paho.golang/packets"
	"github.com/eclipse/paho.golang/paho"
	"golang.org/x/net/websocket"
)

type v5Client struct {
	client   *paho.Client
	conn     net.Conn
	timeout  time.Duration
	closing  sync.Once
	reported atomic.Bool
}

func dialV5(ctx context.Context, u *url.URL, config *tls.Config) (net.Conn, error) {
	switch u.Scheme {
	case "tcp":
		return (&net.Dialer{}).DialContext(ctx, "tcp", u.Host)
	case "mqtts":
		return (&tls.Dialer{Config: config}).DialContext(ctx, "tcp", u.Host)
	default:
		origin := "http://" + u.Host
		if config != nil {
			origin = "https://" + u.Host
		}
		ws, err := websocket.NewConfig(u.String(), origin)
		if err != nil {
			return nil, err
		}
		ws.Protocol = []string{"mqtt"}
		ws.TlsConfig = config
		conn, err := ws.DialContext(ctx)
		if err != nil {
			return nil, err
		}
		conn.PayloadType = websocket.BinaryFrame
		return conn, nil
	}
}

func connectV5(ctx context.Context, cfg Config, receive func(Message), lost func(error)) (brokerClient, bool, error) {
	opts, err := cfg.clientOptions()
	if err != nil {
		return nil, false, err
	}
	handshake, cancel := context.WithTimeout(ctx, opts.ConnectTimeout)
	defer cancel()
	conn, err := dialV5(handshake, opts.Servers[0], opts.TLSConfig)
	if err != nil {
		return nil, false, err
	}
	c := &v5Client{conn: conn, timeout: opts.ConnectTimeout}
	report := func(err error) {
		if ctx.Err() == nil && !c.reported.Swap(true) {
			lost(err)
		}
	}
	c.client = paho.NewClient(paho.ClientConfig{
		Conn: packets.NewThreadSafeConn(conn), PacketTimeout: c.timeout,
		OnClientError: report,
		OnServerDisconnect: func(d *paho.Disconnect) {
			var reason string
			if d.Properties != nil {
				reason = d.Properties.ReasonString
			}
			report(fmt.Errorf("MQTT DISCONNECT 0x%02X: %s", d.ReasonCode, reason))
		},
		OnPublishReceived: []func(paho.PublishReceived) (bool, error){func(r paho.PublishReceived) (bool, error) {
			p := r.Packet
			m := message(p.Topic, p.QoS, p.Retain, string(p.Payload), false)
			if props := p.Properties; props != nil {
				metadata := PublishProperties{
					PayloadFormat: props.PayloadFormat, MessageExpiry: props.MessageExpiry,
					ContentType: props.ContentType, ResponseTopic: props.ResponseTopic,
					TopicAlias: props.TopicAlias, SubscriptionIdentifier: props.SubscriptionIdentifier,
				}
				if data := props.CorrelationData; data != nil {
					metadata.CorrelationData = &data
				}
				if len(props.User) > 0 {
					metadata.User = make([][2]string, len(props.User))
					for i, user := range props.User {
						metadata.User[i] = [2]string{user.Key, user.Value}
					}
				}
				m.Properties = &metadata
			}
			receive(m)
			return true, nil
		}},
	})
	req := &paho.Connect{ClientID: opts.ClientID, CleanStart: opts.CleanSession, KeepAlive: uint16(opts.KeepAlive),
		UsernameFlag: opts.Username != "", Username: opts.Username, PasswordFlag: opts.Password != "", Password: []byte(opts.Password),
		Properties: &paho.ConnectProperties{SessionExpiryInterval: &cfg.SessionExpiry},
	}
	if opts.WillEnabled {
		req.WillMessage = &paho.WillMessage{Topic: opts.WillTopic, Payload: opts.WillPayload, QoS: opts.WillQos, Retain: opts.WillRetained}
		req.WillProperties = &paho.WillProperties{}
	}
	stop := context.AfterFunc(handshake, c.abort)
	ack, err := c.client.Connect(handshake, req)
	if !stop() {
		return nil, false, handshake.Err()
	}
	if err != nil {
		if ack != nil && ack.ReasonCode >= 0x80 {
			err = fmt.Errorf("MQTT CONNACK 0x%02X: %w", ack.ReasonCode, err)
		}
		return nil, false, err
	}
	go func() {
		select {
		case <-ctx.Done():
			c.close()
		case <-c.client.Done():
		}
	}()
	return c, ack.SessionPresent, nil
}

func (c *v5Client) abort() {
	_ = c.conn.SetDeadline(time.Now())
	_ = c.conn.Close()
}

// Paho's packet timeout does not interrupt blocked writes, including QoS 0.
func (c *v5Client) operation(ctx context.Context) (context.Context, func()) {
	if ctx.Err() != nil {
		return ctx, func() {}
	}
	ctx, cancel := context.WithTimeout(ctx, c.timeout)
	stop := context.AfterFunc(ctx, c.abort)
	return ctx, func() { stop(); cancel() }
}

func (c *v5Client) subscribe(ctx context.Context, topic string, qos byte) error {
	ctx, done := c.operation(ctx)
	defer done()
	if err := ctx.Err(); err != nil {
		return err
	}
	ack, err := c.client.Subscribe(ctx, &paho.Subscribe{Subscriptions: []paho.SubscribeOptions{{Topic: topic, QoS: qos}}})
	if ack != nil && len(ack.Reasons) > 0 && ack.Reasons[0] >= 0x80 {
		return subscriptionRejected{fmt.Errorf("MQTT SUBACK 0x%02X: %w", ack.Reasons[0], err)}
	}
	return err
}

func (c *v5Client) unsubscribe(ctx context.Context, topic string) error {
	ctx, done := c.operation(ctx)
	defer done()
	if err := ctx.Err(); err != nil {
		return err
	}
	ack, err := c.client.Unsubscribe(ctx, &paho.Unsubscribe{Topics: []string{topic}})
	if ack != nil && len(ack.Reasons) > 0 && ack.Reasons[0] >= 0x80 {
		return fmt.Errorf("MQTT UNSUBACK 0x%02X: %w", ack.Reasons[0], err)
	}
	return err
}

func (c *v5Client) publish(ctx context.Context, topic string, qos byte, retain bool, text string) error {
	ctx, done := c.operation(ctx)
	defer done()
	if err := ctx.Err(); err != nil {
		return err
	}
	ack, err := c.client.Publish(ctx, &paho.Publish{Topic: topic, QoS: qos, Retain: retain, Payload: []byte(text)})
	if ack != nil && ack.ReasonCode >= 0x80 {
		return fmt.Errorf("MQTT PUBLISH 0x%02X: %s", ack.ReasonCode, ack.Properties.ReasonString)
	}
	return err
}

func (c *v5Client) close() {
	c.closing.Do(func() {
		c.reported.Store(true)
		if err := c.conn.SetWriteDeadline(time.Now().Add(c.timeout)); err != nil {
			c.abort()
		}
		_ = c.client.Disconnect(&paho.Disconnect{})
	})
}
