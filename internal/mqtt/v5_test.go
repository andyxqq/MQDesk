package mqtt

import (
	"context"
	"crypto/tls"
	"encoding/pem"
	"errors"
	"net"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/eclipse/paho.golang/packets"
	"golang.org/x/net/websocket"
)

func v5Wire(t *testing.T, protocol string, clean bool, code byte) (brokerClient, net.Conn, <-chan Message, <-chan error) {
	t.Helper()
	l, err := net.ListenTCP("tcp4", &net.TCPAddr{IP: net.IPv4(127, 0, 0, 1)})
	if err != nil {
		t.Fatal(err)
	}
	defer l.Close()
	deadline := time.Now().Add(5 * time.Second)
	l.SetDeadline(deadline)
	cfg := Config{
		Version: "5.0", Protocol: protocol, Host: "127.0.0.1", Port: l.Addr().(*net.TCPAddr).Port,
		ClientID: "wire", Username: "user", Password: "pass", KeepAlive: 45,
		Timeout: 2, CleanSession: clean, SessionExpiry: 600,
		Will: &Will{Topic: "status", Format: "Hex", Payload: "00 FF", QoS: 1, Retain: true},
	}
	var listener net.Listener = l
	if protocol == "mqtts" {
		server := httptest.NewTLSServer(nil)
		defer server.Close()
		listener = tls.NewListener(l, server.TLS)
		cfg.CAPEM = string(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: server.Certificate().Raw}))
	}
	incoming := make(chan Message, 1)
	lost := make(chan error, 1)
	ready := make(chan struct{})
	var client brokerClient
	var present bool
	ctx, cancel := context.WithCancel(t.Context())
	t.Cleanup(cancel)
	var connectErr error
	go func() {
		defer close(ready)
		client, present, connectErr = connectV5(ctx, cfg, func(m Message) { incoming <- m }, func(e error) { lost <- e })
	}()
	conn, err := listener.Accept()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close() })
	conn.SetDeadline(deadline)
	req := readV5(t, conn, packets.CONNECT).Content.(*packets.Connect)
	if req.ProtocolVersion != 5 || req.ClientID != "wire" || req.Username != "user" || string(req.Password) != "pass" ||
		req.KeepAlive != 45 || req.CleanStart != clean || req.Properties.SessionExpiryInterval == nil || *req.Properties.SessionExpiryInterval != 600 ||
		req.WillTopic != "status" || string(req.WillMessage) != "\x00\xff" || req.WillQOS != 1 || !req.WillRetain {
		t.Fatalf("unexpected CONNECT %v", req)
	}
	ack := &packets.Connack{SessionPresent: !clean && code == 0, ReasonCode: code, Properties: &packets.Properties{}}
	if _, err := ack.WriteTo(conn); err != nil {
		t.Fatal(err)
	}
	<-ready
	if code != 0 {
		checkV5Reason(t, connectErr, "0x87")
	} else {
		if connectErr != nil || present != ack.SessionPresent {
			t.Fatalf("session present %v, err %v", present, connectErr)
		}
		t.Cleanup(client.close)
	}
	return client, conn, incoming, lost
}

func readV5(t *testing.T, conn net.Conn, kind byte) *packets.ControlPacket {
	t.Helper()
	p, err := packets.ReadPacket(conn)
	if err != nil {
		t.Fatal(err)
	}
	if p.Type == packets.PINGREQ && kind == packets.DISCONNECT {
		return readV5(t, conn, kind)
	}
	if p.Type == packets.PINGREQ {
		if _, err := packets.NewControlPacket(packets.PINGRESP).WriteTo(conn); err != nil {
			t.Fatal(err)
		}
		return readV5(t, conn, kind)
	}
	if p.Type != kind {
		t.Fatalf("wanted packet %d, got %v", kind, p)
	}
	return p
}

func checkV5Reason(t *testing.T, err error, code string) {
	t.Helper()
	if err == nil || !strings.Contains(err.Error(), code) {
		t.Fatalf("expected %s, got %v", code, err)
	}
}

func TestV5Wire(t *testing.T) {
	c, conn, incoming, lost := v5Wire(t, "mqtt", false, 0)
	ctx := t.Context()
	result := make(chan error, 1)
	go func() { result <- c.subscribe(ctx, "sensor/#", 1) }()
	sub := readV5(t, conn, packets.SUBSCRIBE).Content.(*packets.Subscribe)
	if len(sub.Subscriptions) != 1 || sub.Subscriptions[0].Topic != "sensor/#" || sub.Subscriptions[0].QoS != 1 {
		t.Fatal(sub)
	}
	if _, err := (&packets.Suback{PacketID: sub.PacketID, Reasons: []byte{1}, Properties: &packets.Properties{}}).WriteTo(conn); err != nil {
		t.Fatal(err)
	}
	if err := <-result; err != nil {
		t.Fatal(err)
	}
	const data = "\x00\xffA"
	format := byte(0)
	props := &packets.Properties{
		PayloadFormat: &format, ContentType: "application/octet-stream", CorrelationData: []byte{0xff},
		User: []packets.User{{Key: "device", Value: "a"}, {Key: "device", Value: "b"}},
	}
	if _, err := (&packets.Publish{Topic: "sensor/a", Payload: []byte(data), Retain: true, Properties: props}).WriteTo(conn); err != nil {
		t.Fatal(err)
	}
	select {
	case m := <-incoming:
		if m.Topic != "sensor/a" || !m.Retain || m.Sent || string(m.Binary) != data || m.Size != len(data) {
			t.Fatal(m)
		}
		p := m.Properties
		if p == nil || p.PayloadFormat == nil || *p.PayloadFormat != 0 || p.ContentType != props.ContentType || p.CorrelationData == nil || string(*p.CorrelationData) != "\xff" || len(p.User) != 2 || p.User[1] != [2]string{"device", "b"} {
			t.Fatalf("received properties: %+v", p)
		}
	case <-time.After(2 * time.Second):
		t.Fatal("missing PUBLISH")
	}
	go func() { result <- c.publish(ctx, "sensor/b", 1, true, data) }()
	p := readV5(t, conn, packets.PUBLISH).Content.(*packets.Publish)
	if p.Topic != "sensor/b" || p.QoS != 1 || !p.Retain || string(p.Payload) != data {
		t.Fatal(p)
	}
	if _, err := (&packets.Puback{PacketID: p.PacketID, ReasonCode: 0x97, Properties: &packets.Properties{}}).WriteTo(conn); err != nil {
		t.Fatal(err)
	}
	checkV5Reason(t, <-result, "0x97")
	go func() { result <- c.unsubscribe(ctx, "sensor/#") }()
	u := readV5(t, conn, packets.UNSUBSCRIBE).Content.(*packets.Unsubscribe)
	if len(u.Topics) != 1 || u.Topics[0] != "sensor/#" {
		t.Fatal(u)
	}
	if _, err := (&packets.Unsuback{PacketID: u.PacketID, Reasons: []byte{0x87}, Properties: &packets.Properties{}}).WriteTo(conn); err != nil {
		t.Fatal(err)
	}
	checkV5Reason(t, <-result, "0x87")
	go func() { result <- c.subscribe(ctx, "#", 0) }()
	id := readV5(t, conn, packets.SUBSCRIBE).PacketID()
	if _, err := (&packets.Suback{PacketID: id, Reasons: []byte{0x8f}, Properties: &packets.Properties{}}).WriteTo(conn); err != nil {
		t.Fatal(err)
	}
	checkV5Reason(t, <-result, "0x8F")
	if _, err := (&packets.Disconnect{ReasonCode: 0x8e, Properties: &packets.Properties{ReasonString: "takeover"}}).WriteTo(conn); err != nil {
		t.Fatal(err)
	}
	select {
	case err := <-lost:
		checkV5Reason(t, err, "0x8E")
		checkV5Reason(t, err, "takeover")
	case <-time.After(2 * time.Second):
		t.Fatal("missing DISCONNECT")
	}
}

func TestV5Rejected(t *testing.T) { v5Wire(t, "mqtt", true, 0x87) }

func TestV5OperationTimeout(t *testing.T) {
	c, conn, _, _ := v5Wire(t, "mqtt", false, 0)
	result := make(chan error, 1)
	go func() { result <- c.subscribe(t.Context(), "sensor", 1) }()
	readV5(t, conn, packets.SUBSCRIBE)
	select {
	case err := <-result:
		if !errors.Is(err, context.DeadlineExceeded) {
			t.Fatalf("expected timeout, got %v", err)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("SUBSCRIBE did not time out")
	}
}

func TestV5WebSocket(t *testing.T) {
	for _, protocol := range []string{"ws", "wss"} {
		t.Run(protocol, func(t *testing.T) {
			const path = "/custom%2Fpath?key=value"
			disconnected := make(chan bool, 1)
			s := httptest.NewUnstartedServer(websocket.Handler(func(ws *websocket.Conn) {
				ws.SetDeadline(time.Now().Add(3 * time.Second))
				ws.PayloadType = websocket.BinaryFrame
				if ws.Request().RequestURI != path || ws.Request().Header.Get("Sec-WebSocket-Protocol") != "mqtt" {
					t.Errorf("unexpected upgrade %v", ws.Request())
				}
				p, err := packets.ReadPacket(ws)
				if err != nil || p.Type != packets.CONNECT {
					return
				}
				if _, err := packets.NewControlPacket(packets.CONNACK).WriteTo(ws); err != nil {
					return
				}
				p, err = packets.ReadPacket(ws)
				disconnected <- err == nil && p.Type == packets.DISCONNECT
			}))
			defer s.Close()
			cfg := Config{Protocol: protocol, Host: "127.0.0.1", Path: path, ClientID: "ws", Timeout: 2}
			if protocol == "wss" {
				s.StartTLS()
				cfg.CAPEM = string(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: s.Certificate().Raw}))
			} else {
				s.Start()
			}
			cfg.Port = s.Listener.Addr().(*net.TCPAddr).Port
			ctx, cancel := context.WithCancel(t.Context())
			defer cancel()
			c, _, err := connectV5(ctx, cfg, func(Message) {}, func(err error) { t.Errorf("unexpected loss %v", err) })
			if err != nil {
				t.Fatal(err)
			}
			defer c.close()
			cancel()
			select {
			case ok := <-disconnected:
				if !ok {
					t.Fatal("expected DISCONNECT")
				}
			case <-time.After(3 * time.Second):
				t.Fatal("cancel did not disconnect")
			}
		})
	}
}

func TestV5CleanStart(t *testing.T) {
	c, conn, _, _ := v5Wire(t, "mqtts", true, 0)
	c.close()
	readV5(t, conn, packets.DISCONNECT)
}
