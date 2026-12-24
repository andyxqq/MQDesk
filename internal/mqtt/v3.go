package mqtt

import (
	"context"
	"fmt"
	"net"
	"net/url"
	"time"

	paho "github.com/eclipse/paho.mqtt.golang"
)

// A negative SUBACK affects only the requested filter.
type subscriptionRejected struct{ error }

type brokerClient interface {
	subscribe(context.Context, string, byte) error
	unsubscribe(context.Context, string) error
	publish(context.Context, string, byte, bool, string) error
	close()
}

type v3Client struct {
	paho.Client
	timeout time.Duration
}

func connectV3(ctx context.Context, opts paho.ClientOptions, receive func(Message), lost func(error)) (brokerClient, bool, error) {
	if opts.Servers[0].Scheme == "tcp" {
		opts.SetCustomOpenConnectionFn(func(uri *url.URL, _ paho.ClientOptions) (net.Conn, error) {
			return opts.Dialer.DialContext(ctx, "tcp", uri.Host)
		})
	}
	opts.SetConnectionLostHandler(func(_ paho.Client, err error) { lost(err) }).SetDefaultPublishHandler(func(_ paho.Client, packet paho.Message) {
		receive(message(packet.Topic(), packet.Qos(), packet.Retained(), string(packet.Payload()), false))
	})
	c := v3Client{paho.NewClient(&opts), opts.ConnectTimeout}
	token := c.Connect().(*paho.ConnectToken)
	if err := wait(ctx, token, c.timeout); err != nil {
		c.close()
		select {
		case <-token.Done():
			if code := token.ReturnCode(); code >= 1 && code <= 5 {
				err = fmt.Errorf("MQTT CONNACK 0x%02X: %w", code, err)
			}
		default:
		}
		return nil, false, err
	}
	return c, token.SessionPresent(), nil
}
func (c v3Client) close() { c.Disconnect(200) }
func (c v3Client) publish(ctx context.Context, topic string, qos byte, retain bool, text string) error {
	return wait(ctx, c.Publish(topic, qos, retain, []byte(text)), c.timeout)
}
func (c v3Client) subscribe(ctx context.Context, topic string, qos byte) error {
	token := c.Subscribe(topic, qos, nil).(*paho.SubscribeToken)
	if err := wait(ctx, token, c.timeout); err != nil {
		return err
	}
	if granted, ok := token.Result()[topic]; !ok {
		return fmt.Errorf("missing MQTT SUBACK result")
	} else if granted > 2 {
		return subscriptionRejected{fmt.Errorf("MQTT SUBACK 0x%02X: Broker 拒绝订阅", granted)}
	}
	return nil
}
func (c v3Client) unsubscribe(ctx context.Context, topic string) error {
	return wait(ctx, c.Unsubscribe(topic), c.timeout)
}
