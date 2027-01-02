package mqtt

import (
	"context"
	"encoding/json"
	"mqdesk/internal/payload"
	"net"
	"strings"
	"testing"
	"time"

	"github.com/eclipse/paho.mqtt.golang/packets"
)

func TestHoldBounds(t *testing.T) {
	delivered := make(chan Message, 1)
	s := session{deliver: func(m Message) { delivered <- m }}
	m := messageAt("x", 0, false, "y", false, time.UnixMilli(1234))
	s.orderMu.Lock()
	for i := 0; i < 256; i++ {
		if !s.hold(m) {
			t.Error("premature overflow")
			break
		}
	}
	if s.hold(m) || len(s.takeHeld()) != 256 {
		t.Error("count limit")
	}
	if s.hold(Message{Size: 16 << 20, Topic: "x"}) {
		t.Error("byte limit")
	}
	withProperties := Message{
		Size: (16 << 20) - 1024, Topic: "x",
		Properties: &PublishProperties{User: [][2]string{{"label", strings.Repeat("v", 1024)}}},
	}
	if s.hold(withProperties) {
		t.Error("byte limit ignored MQTT properties")
		s.takeHeld()
	}
	if !s.hold(m) {
		t.Error("small message did not fit after overflow")
	}
	s.orderMu.Unlock()
	select {
	case got := <-delivered:
		if got.Timestamp != 1234 {
			t.Fatal(got)
		}
	case <-time.After(4 * time.Second):
		t.Fatal("held indefinitely")
	}
}

func TestDisconnectAll(t *testing.T) {
	var service Service
	ctx, cancel := context.WithTimeout(t.Context(), time.Second)
	defer cancel()
	ready := make(chan struct{})
	done := make(chan error, 1)
	go func() {
		done <- service.Run(ctx, "", "update", Config{Host: "127.0.0.1", Port: 1883, ClientID: "update-test", Timeout: 1}, nil, func(Event) error {
			close(ready)
			s, _ := service.sessions.Load("update")
			<-s.(*session).ctx.Done()
			return s.(*session).ctx.Err()
		})
	}()
	select {
	case <-ready:
	case err := <-done:
		t.Fatal(err)
	case <-ctx.Done():
		t.Fatal(ctx.Err())
	}
	service.DisconnectAll(ctx)
	if err := <-done; err != context.Canceled {
		t.Fatal(err)
	}
}

func TestConnectionEvents(t *testing.T) {
	broker, err := net.ListenTCP("tcp4", &net.TCPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatal(err)
	}
	defer broker.Close()
	deadline := time.Now().Add(5 * time.Second)
	broker.SetDeadline(deadline)
	ctx, cancel := context.WithDeadline(context.Background(), deadline)
	defer cancel()
	cfg := Config{Host: "127.0.0.1", Port: broker.Addr().(*net.TCPAddr).Port, ClientID: "event-test", Timeout: 3}
	recorded := make(chan Message, 8)
	service := Service{Record: func(profile string, m Message) {
		if profile != "profile" {
			t.Errorf("unexpected profile %q", profile)
		}
		recorded <- m
	}}
	events := make(chan Event, 8)
	done := make(chan error, 1)
	go func() {
		done <- service.Run(ctx, "profile", "session", cfg, map[string]byte{"device/+": 1}, func(event Event) error {
			events <- event
			return nil
		})
	}()
	next := func() Event {
		t.Helper()
		select {
		case e := <-events:
			return e
		case <-ctx.Done():
			t.Fatal(ctx.Err())
			return Event{}
		}
	}
	if e := next(); e.State != "connecting" {
		t.Fatal(e)
	}
	conn, err := broker.Accept()
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	conn.SetDeadline(deadline)
	if _, err := packets.ReadPacket(conn); err != nil {
		t.Fatal(err)
	}
	ack := packets.NewControlPacket(packets.Connack).(*packets.ConnackPacket)
	ack.SessionPresent = true
	if err := ack.Write(conn); err != nil {
		t.Fatal(err)
	}
	request, err := packets.ReadPacket(conn)
	if err != nil {
		t.Fatal(err)
	}
	suback := packets.NewControlPacket(packets.Suback).(*packets.SubackPacket)
	suback.MessageID = request.(*packets.SubscribePacket).MessageID
	suback.ReturnCodes = []byte{1}
	if err := suback.Write(conn); err != nil {
		t.Fatal(err)
	}
	if e := next(); e.State != "online" || !e.SessionPresent || e.SubscriptionCount != 1 {
		t.Fatal(e)
	}
	for format, input := range map[string]string{"Hex": "00 FF 41", "Base64": "AP9B"} {
		raw, err := payload.Decode(format, input)
		if err != nil {
			t.Fatal(err)
		}
		publish, id := service.Publish, "session"
		if format == "Base64" {
			publish, id = service.PublishByProfile, "profile"
		}
		sent, err := publish(id, "device/test", 0, false, raw)
		if err != nil {
			t.Fatal(err)
		}
		packet, err := packets.ReadPacket(conn)
		if err != nil {
			t.Fatal(err)
		}
		if got := packet.(*packets.PublishPacket).Payload; string(got) != "\x00\xffA" {
			t.Fatalf("%s: %x", format, got)
		}
		if err := packet.Write(conn); err != nil {
			t.Fatal(err)
		}
		var received *Message
		if format == "Base64" {
			// PublishByProfile also emits the sent message so the UI counts background scheduled publishes once.
			emittedSent := next().Message
			if emittedSent == nil || !emittedSent.Sent || emittedSent.ID != sent.ID {
				t.Fatalf("expected emitted sent event, got %+v", emittedSent)
			}
		}
		received = next().Message
		if received == nil || received.Sent || !sent.Sent {
			t.Fatal("unexpected message direction")
		}
		for _, m := range []Message{sent, *received} {
			if len(recorded) == 0 || (<-recorded).ID != m.ID {
				t.Fatal("missing or duplicate recorded message")
			}
			data, err := json.Marshal(m)
			if err != nil || m.Size != 3 || !strings.Contains(string(data), `"binary":"AP9B"`) {
				t.Fatalf("%s: %s %v", format, data, err)
			}
		}
	}
	if _, err := service.PublishByProfile("profile", "device/#", 1, false, "private payload"); err == nil {
		t.Fatal("invalid publish succeeded")
	}
	if e := next(); !strings.Contains(e.PublishError, "device/#") || strings.Contains(e.PublishError, "private payload") {
		t.Fatal(e)
	}
	if len(recorded) != 0 {
		t.Fatal("unexpected extra recording")
	}
	conn.Close()
	if e := next(); e.State != "offline" || e.Detail == "" {
		t.Fatal(e)
	}
	if err := <-done; err != nil {
		t.Fatal(err)
	}
}
