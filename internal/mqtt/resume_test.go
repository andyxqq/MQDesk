package mqtt_test

import (
	"context"
	"net"
	"testing"
	"time"

	"github.com/eclipse/paho.mqtt.golang/packets"
	"mqdesk/internal/mqtt"
	"mqdesk/internal/storage"
)

func TestResumeAfterRestart(t *testing.T) {
	broker, err := net.ListenTCP("tcp4", &net.TCPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatal(err)
	}
	defer broker.Close()
	dir := t.TempDir()
	cfg := mqtt.Config{Host: "127.0.0.1", Port: broker.Addr().(*net.TCPAddr).Port, ClientID: "resume", Timeout: 2}
	run := func(present bool, desired map[string]byte, expected map[string]int) {
		t.Helper()
		db, err := storage.Open(dir)
		if err != nil {
			t.Fatal(err)
		}
		defer db.Close()
		if err := db.SaveProfile(storage.Settings{ID: "profile", Version: "5.0", SessionExpiry: 3600}, ""); err != nil {
			t.Fatal(err)
		}
		profiles, err := db.Profiles()
		if err != nil || len(profiles) != 1 || profiles[0].SessionExpiry != 3600 {
			t.Fatalf("profiles: %v %v", profiles, err)
		}
		service := mqtt.Service{Sessions: db}
		deadline := time.Now().Add(4 * time.Second)
		broker.SetDeadline(deadline)
		ctx, cancel := context.WithDeadline(context.Background(), deadline)
		defer cancel()
		done := make(chan error, 1)
		go func() {
			done <- service.Run(ctx, "profile", "session", cfg, desired, func(e mqtt.Event) error {
				if e.State == "online" {
					cancel()
				}
				return nil
			})
		}()
		conn, err := broker.Accept()
		if err != nil {
			t.Fatal(err)
		}
		defer conn.Close()
		conn.SetDeadline(deadline)
		read := func() packets.ControlPacket {
			t.Helper()
			p, err := packets.ReadPacket(conn)
			if err != nil {
				t.Fatal(err)
			}
			return p
		}
		read()
		ack := packets.NewControlPacket(packets.Connack).(*packets.ConnackPacket)
		ack.SessionPresent = present
		if err := ack.Write(conn); err != nil {
			t.Fatal(err)
		}
		for {
			var topic string
			var qos int
			switch p := read().(type) {
			case *packets.SubscribePacket:
				topic, qos = p.Topics[0], int(p.Qoss[0])
				a := packets.NewControlPacket(packets.Suback).(*packets.SubackPacket)
				a.MessageID = p.MessageID
				a.ReturnCodes = p.Qoss
				if err := a.Write(conn); err != nil {
					t.Fatal(err)
				}
			case *packets.UnsubscribePacket:
				topic, qos = p.Topics[0], -1
				a := packets.NewControlPacket(packets.Unsuback).(*packets.UnsubackPacket)
				a.MessageID = p.MessageID
				if err := a.Write(conn); err != nil {
					t.Fatal(err)
				}
			case *packets.DisconnectPacket:
				if err := <-done; err != context.Canceled || len(expected) != 0 {
					t.Fatalf("missing changes %v, err %v", expected, err)
				}
				return
			default:
				t.Fatalf("unexpected %T", p)
			}
			if want, ok := expected[topic]; !ok || want != qos {
				t.Fatalf("unexpected change %s %d, want %v", topic, qos, expected)
			}
			delete(expected, topic)
		}
	}
	run(false, map[string]byte{"keep": 1, "remove": 0, "edit": 1}, map[string]int{"keep": 1, "remove": 0, "edit": 1})
	desired := map[string]byte{"keep": 1, "edit": 2}
	run(true, desired, map[string]int{"remove": -1, "edit": 2})
	run(true, desired, nil)
	run(false, desired, map[string]int{"keep": 1, "edit": 2})
}
