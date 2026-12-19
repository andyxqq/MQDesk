package mqtt

import (
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"net"
	"net/url"
	"strings"
	"time"
	"unicode/utf8"

	"mqdesk/internal/payload"

	paho "github.com/eclipse/paho.mqtt.golang"
)

func validHost(host string) bool {
	if net.ParseIP(host) != nil {
		return true
	}
	host = strings.TrimSuffix(host, ".")
	if len(host) > 253 {
		return false
	}
	for _, label := range strings.Split(host, ".") {
		if len(label) == 0 || len(label) > 63 || label[0] == '-' || label[len(label)-1] == '-' {
			return false
		}
		for _, c := range label {
			if !(c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '-') {
				return false
			}
		}
	}
	return true
}

func validPublish(topic string, qos byte) bool {
	return mqttText(topic) && !strings.ContainsAny(topic, "+#") && qos <= 2
}

func (cfg Config) clientOptions() (*paho.ClientOptions, error) {
	addr, err := cfg.address()
	if err != nil {
		return nil, err
	}
	broker := &url.URL{Scheme: cfg.Protocol, Host: addr}
	switch cfg.Protocol {
	case "", "mqtt":
		broker.Scheme = "tcp"
	case "mqtts":
	case "ws", "wss":
		path := cfg.Path
		if path == "" {
			path = "/mqtt"
		}
		u, err := url.ParseRequestURI(path)
		if err != nil || !strings.HasPrefix(path, "/") || strings.HasPrefix(u.Path, "//") || strings.ContainsAny(path, "#\\") || strings.Contains(u.Path, "\\") {
			return nil, errors.New("WebSocket 路径无效")
		}
		broker.Path, broker.RawPath, broker.RawQuery, broker.ForceQuery = u.Path, u.RawPath, u.RawQuery, u.ForceQuery
	default:
		return nil, errors.New("不支持的 MQTT 协议")
	}
	timeout := time.Duration(cfg.Timeout) * time.Second
	opts := paho.NewClientOptions().AddBroker(broker.String()).SetProtocolVersion(4).
		SetClientID(cfg.ClientID).SetUsername(cfg.Username).SetPassword(cfg.Password).
		SetCleanSession(cfg.CleanSession).SetKeepAlive(time.Duration(cfg.KeepAlive) * time.Second).
		SetConnectTimeout(timeout).SetWriteTimeout(timeout).SetAutoReconnect(false)
	if cfg.Protocol == "mqtts" || cfg.Protocol == "wss" {
		config := &tls.Config{ServerName: broker.Hostname(), MinVersion: tls.VersionTLS12}
		if cfg.CAPEM != "" {
			config.RootCAs, err = parseRoots(cfg.CAPEM)
			if err != nil {
				return nil, err
			}
		}
		opts.SetTLSConfig(config)
	}
	if w := cfg.Will; w != nil {
		if !validPublish(w.Topic, w.QoS) {
			return nil, errors.New("遗嘱主题或 QoS 无效")
		}
		data, err := payload.Decode(w.Format, w.Payload)
		if err != nil {
			return nil, fmt.Errorf("遗嘱消息无效: %w", err)
		}
		if len(data) > 65535 {
			return nil, errors.New("遗嘱消息不能超过 65535 字节")
		}
		if w.Format == "JSON" && (!utf8.ValidString(data) || !json.Valid([]byte(data))) {
			return nil, errors.New("遗嘱 JSON 格式无效")
		}
		opts.SetBinaryWill(w.Topic, []byte(data), w.QoS, w.Retain)
	}
	return opts, nil
}

func parseRoots(text string) (*x509.CertPool, error) {
	roots := x509.NewCertPool()
	invalid := errors.New("CA 证书 PEM 格式无效")
	const end = "-----END CERTIFICATE-----"
	for {
		part, rest, ok := strings.Cut(strings.TrimSpace(text), end)
		if !ok || !strings.HasPrefix(part, "-----BEGIN CERTIFICATE-----") || strings.Count(part, "-----BEGIN") != 1 {
			return nil, invalid
		}
		block, _ := pem.Decode([]byte(part + end))
		if block == nil || block.Type != "CERTIFICATE" {
			return nil, invalid
		}
		cert, err := x509.ParseCertificate(block.Bytes)
		if err != nil {
			return nil, invalid
		}
		roots.AddCert(cert)
		text = strings.TrimSpace(rest)
		if text == "" {
			return roots, nil
		}
	}
}
