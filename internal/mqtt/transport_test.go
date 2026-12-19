package mqtt

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"encoding/pem"
	"io"
	"math/big"
	"net"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/eclipse/paho.mqtt.golang/packets"
	"github.com/gorilla/websocket"
)

func transportCert(t *testing.T, ip string) (tls.Certificate, string) {
	t.Helper()
	pub, key, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		t.Fatal(err)
	}
	cert := &x509.Certificate{
		SerialNumber: big.NewInt(1), IPAddresses: []net.IP{net.ParseIP(ip)},
		NotBefore: time.Now().Add(-time.Hour), NotAfter: time.Now().Add(time.Hour),
	}
	der, err := x509.CreateCertificate(rand.Reader, cert, cert, pub, key)
	if err != nil {
		t.Fatal(err)
	}
	return tls.Certificate{Certificate: [][]byte{der}, PrivateKey: key},
		string(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: der}))
}

func TestServiceTransports(t *testing.T) {
	valid, roots := transportCert(t, "127.0.0.1")
	wrongHost, wrongRoots := transportCert(t, "127.0.0.2")
	will := &Will{Topic: "device/status", Payload: "00 FF 41", Format: "Hex", QoS: 2, Retain: true}
	for _, tc := range []struct {
		name, protocol, path, wantURI string
		will                          *Will
	}{
		{"default", "", "", "", will},
		{"mqtt", "mqtt", "", "", nil},
		{"mqtts", "mqtts", "", "", nil},
		{"ws default", "ws", "", "/mqtt", nil},
		{"ws custom", "ws", "/broker/mqtt?key=a%2Fb&v=1", "/broker/mqtt?key=a%2Fb&v=1", nil},
		{"wss", "wss", "", "/mqtt", will},
	} {
		t.Run(tc.name, func(t *testing.T) {
			listener := transportListener(t)
			cfg := Config{Protocol: tc.protocol, Path: tc.path, Will: tc.will}
			if tc.protocol == "mqtts" || tc.protocol == "wss" {
				cfg.CAPEM = roots
				listener = tls.NewListener(listener, &tls.Config{Certificates: []tls.Certificate{valid}})
			}
			done := make(chan struct{})
			defer close(done)
			connect := func(r io.Reader, w io.Writer, uri string) {
				if uri != tc.wantURI {
					t.Errorf("request URI = %q, want %q", uri, tc.wantURI)
				}
				packet, err := packets.ReadPacket(r)
				if err != nil {
					t.Error(err)
					return
				}
				p, ok := packet.(*packets.ConnectPacket)
				if !ok {
					t.Errorf("expected CONNECT, got %T", packet)
					return
				}
				if p.WillFlag != (tc.will != nil) || p.WillFlag && (p.WillTopic != "device/status" || string(p.WillMessage) != "\x00\xffA" || p.WillQos != 2 || !p.WillRetain) {
					t.Errorf("unexpected Will: %v, payload %x", p, p.WillMessage)
				}
				if err := packets.NewControlPacket(packets.Connack).Write(w); err != nil {
					t.Error(err)
				}
			}
			if tc.wantURI == "" {
				go func() {
					conn, err := listener.Accept()
					if err != nil {
						return
					}
					defer conn.Close()
					conn.SetDeadline(time.Now().Add(5 * time.Second))
					connect(conn, conn, "")
					<-done
				}()
			} else {
				server := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
					upgrader := websocket.Upgrader{Subprotocols: []string{"mqtt"}}
					ws, err := upgrader.Upgrade(w, r, nil)
					if err != nil {
						t.Error(err)
						return
					}
					defer ws.Close()
					writer, err := ws.NextWriter(websocket.BinaryMessage)
					if err != nil {
						t.Error(err)
						return
					}
					connect(websocket.JoinMessages(ws, ""), writer, r.RequestURI)
					if err := writer.Close(); err != nil {
						t.Error(err)
					}
					<-done
				})}
				defer server.Close()
				go server.Serve(listener)
			}
			e := runTransport(t, listener, cfg)
			if e.State != "online" {
				t.Fatal(e)
			}
		})
	}
	for _, protocol := range []string{"mqtts", "wss"} {
		for _, tc := range []struct {
			name     string
			cert     tls.Certificate
			ca, want string
		}{
			{"unknown CA", valid, wrongRoots, "unknown authority"},
			{"hostname mismatch", wrongHost, wrongRoots, "127.0.0.2"},
		} {
			t.Run(protocol+"/"+tc.name, func(t *testing.T) {
				listener := transportListener(t)
				go func() {
					conn, err := listener.Accept()
					if err == nil {
						defer conn.Close()
						conn.SetDeadline(time.Now().Add(5 * time.Second))
						tls.Server(conn, &tls.Config{Certificates: []tls.Certificate{tc.cert}}).Handshake()
					}
				}()
				e := runTransport(t, listener, Config{Protocol: protocol, CAPEM: tc.ca})
				if e.State != "offline" || !strings.Contains(e.Detail, tc.want) {
					t.Fatalf("want certificate failure containing %q, got %+v", tc.want, e)
				}
			})
		}
	}
}

func transportListener(t *testing.T) net.Listener {
	t.Helper()
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { listener.Close() })
	return listener
}

func runTransport(t *testing.T, listener net.Listener, cfg Config) Event {
	t.Helper()
	cfg.Host, cfg.Port = "127.0.0.1", listener.Addr().(*net.TCPAddr).Port
	cfg.ClientID, cfg.Timeout = "transport-test", 3
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	var service Service
	var result Event
	err := service.Run(ctx, "profile", "session", cfg, nil, func(e Event) error {
		result = e
		if e.State == "online" {
			cancel()
		}
		return nil
	})
	if err != nil && err != context.Canceled {
		t.Fatal(err)
	}
	return result
}
