package mqtt

import (
	"context"
	"net"
	"strings"
	"testing"
	"time"

	"github.com/eclipse/paho.mqtt.golang/packets"
)

func TestRetryAndPartialSubscription(t *testing.T) {
	broker, err := net.ListenTCP("tcp4", &net.TCPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatal(err)
	}
	defer broker.Close()
	deadline := time.Now().Add(6 * time.Second)
	broker.SetDeadline(deadline)
	ctx, cancel := context.WithDeadline(t.Context(), deadline)
	defer cancel()
	var service Service
	events := make(chan Event, 16)
	done := make(chan error, 1)
	cfg := Config{Host: "127.0.0.1", Port: broker.Addr().(*net.TCPAddr).Port, ClientID: "failure-test", Timeout: 2, AutoReconnect: true, RetrySeconds: 60}
	go func() {
		done <- service.Run(ctx, "test", "id", cfg, map[string]byte{"allowed": 1, "denied": 1}, func(e Event) error { events <- e; return nil })
	}()
	next := func(state string) Event {
		t.Helper()
		select {
		case e := <-events:
			if e.State != state {
				t.Fatalf("want %s, got %+v", state, e)
			}
			return e
		case err := <-done:
			t.Fatal(err)
		case <-ctx.Done():
			t.Fatal(ctx.Err())
		}
		return Event{}
	}
	connect := func(code byte) net.Conn {
		t.Helper()
		next("connecting")
		conn, err := broker.Accept()
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { conn.Close() })
		conn.SetDeadline(deadline)
		if _, err := packets.ReadPacket(conn); err != nil {
			t.Fatal(err)
		}
		ack := packets.NewControlPacket(packets.Connack).(*packets.ConnackPacket)
		ack.ReturnCode = code
		if err := ack.Write(conn); err != nil {
			t.Fatal(err)
		}
		return conn
	}
	connect(4)
	first := next("retrying")
	if !strings.Contains(first.Detail, "CONNACK 0x04") || first.RetryAt <= time.Now().UnixMilli() {
		t.Fatal(first)
	}
	for range 20 {
		service.RetryNow("id", first.Attempt)
	}
	connect(5)
	second := next("retrying")
	if !strings.Contains(second.Detail, "CONNACK 0x05") {
		t.Fatal(second)
	}
	service.RetryNow("id", first.Attempt)
	select {
	case e := <-events:
		t.Fatalf("stale retry: %+v", e)
	case <-time.After(50 * time.Millisecond):
	}
	service.RetryNow("id", second.Attempt)
	conn := connect(0)
	for range 2 {
		p, err := packets.ReadPacket(conn)
		if err != nil {
			t.Fatal(err)
		}
		sub := p.(*packets.SubscribePacket)
		ack := packets.NewControlPacket(packets.Suback).(*packets.SubackPacket)
		ack.MessageID = sub.MessageID
		ack.ReturnCodes = []byte{1}
		if sub.Topics[0] == "denied" {
			ack.ReturnCodes[0] = 0x80
		}
		if err := ack.Write(conn); err != nil {
			t.Fatal(err)
		}
	}
	e := next("online")
	if e.SubscriptionCount != 1 || len(e.Failures) != 1 || e.Failures[0].Topic != "denied" || !strings.Contains(e.Failures[0].Detail, "0x80") {
		t.Fatal(e)
	}
	// A live edit can remove the rejected filter without resubscribing the working one.
	if failures, err := service.SetSubscriptions("id", map[string]byte{"allowed": 1}); err != nil || len(failures) != 0 {
		t.Fatalf("remove rejected topic: %+v, %v", failures, err)
	}
	pub := packets.NewControlPacket(packets.Publish).(*packets.PublishPacket)
	pub.TopicName = "allowed"
	pub.Payload = []byte("ok")
	if err := pub.Write(conn); err != nil {
		t.Fatal(err)
	}
	if e := next(""); e.Message == nil || e.Message.Text != "ok" {
		t.Fatal(e)
	}
	cancel()
	if err := <-done; err != context.Canceled {
		t.Fatal(err)
	}
	if len(events) != 0 {
		t.Fatal("manual disconnect emitted a failure")
	}
}
