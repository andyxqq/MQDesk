package main

import (
	"bufio"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"runtime"
	"sync/atomic"
	"testing"
)

func TestParseSystemProxy(t *testing.T) {
	tests := []struct {
		name      string
		target    string
		proxyList string
		bypass    string
		want      string
	}{
		{
			name:      "generic host port",
			target:    "https://api.github.com/repos/andyxqq/MQDesk/releases/latest",
			proxyList: "127.0.0.1:7890",
			want:      "http://127.0.0.1:7890",
		},
		{
			name:      "explicit scheme",
			target:    "https://api.github.com/repos/andyxqq/MQDesk/releases/latest",
			proxyList: "https://proxy.example.com:8443",
			want:      "https://proxy.example.com:8443",
		},
		{
			name:      "per-protocol selects https as http connect",
			target:    "https://api.github.com/repos/andyxqq/MQDesk/releases/latest",
			proxyList: "http=127.0.0.1:7890;https=127.0.0.1:7891;socks=127.0.0.1:1080",
			want:      "http://127.0.0.1:7891",
		},
		{
			name:      "https falls back to http entry",
			target:    "https://github.com/andyxqq/MQDesk/releases/download/v1.0.0/setup.exe",
			proxyList: "http=127.0.0.1:7890;ftp=127.0.0.1:2121",
			want:      "http://127.0.0.1:7890",
		},
		{
			name:      "falls back to socks5",
			target:    "https://api.github.com/repos/andyxqq/MQDesk/releases/latest",
			proxyList: "socks=127.0.0.1:1080",
			want:      "socks5://127.0.0.1:1080",
		},
		{
			name:      "space separated winhttp entries",
			target:    "https://api.github.com/repos/andyxqq/MQDesk/releases/latest",
			proxyList: "http=127.0.0.1:7890 https=127.0.0.1:7892",
			want:      "http://127.0.0.1:7892",
		},
		{
			name:      "bypass exact domain wildcard",
			target:    "https://api.github.com/repos/andyxqq/MQDesk/releases/latest",
			proxyList: "127.0.0.1:7890",
			bypass:    "localhost;*.GITHUB.com;<local>",
			want:      "",
		},
		{
			name:      "bypass local matches dotless host",
			target:    "http://intranet/release",
			proxyList: "127.0.0.1:7890",
			bypass:    "<local>",
			want:      "",
		},
		{
			name:      "bypass local does not match fqdn",
			target:    "https://api.github.com/repos/andyxqq/MQDesk/releases/latest",
			proxyList: "127.0.0.1:7890",
			bypass:    "<local>;127.*;localhost",
			want:      "http://127.0.0.1:7890",
		},
		{
			name:      "bypass with port matches",
			target:    "https://api.github.com:443/repos/andyxqq/MQDesk/releases/latest",
			proxyList: "127.0.0.1:7890",
			bypass:    "api.github.com:443",
			want:      "",
		},
		{
			name:      "bypass with different port does not match",
			target:    "https://api.github.com/repos/andyxqq/MQDesk/releases/latest",
			proxyList: "127.0.0.1:7890",
			bypass:    "api.github.com:8443",
			want:      "http://127.0.0.1:7890",
		},
		{
			name:      "unsupported scheme ignored",
			target:    "https://api.github.com/repos/andyxqq/MQDesk/releases/latest",
			proxyList: "ftp://127.0.0.1:2121",
			want:      "",
		},
	}

	for _, tc := range tests {
		t.Run(tc.name, func(t *testing.T) {
			u, err := url.Parse(tc.target)
			if err != nil {
				t.Fatal(err)
			}
			got, err := parseSystemProxy(u, tc.proxyList, tc.bypass)
			if err != nil {
				t.Fatal(err)
			}
			gotStr := ""
			if got != nil {
				gotStr = got.String()
			}
			if gotStr != tc.want {
				t.Fatalf("got %q, want %q", gotStr, tc.want)
			}
		})
	}
}

func TestUpdateProxyPrecedence(t *testing.T) {
	orig := detectSystemProxy
	t.Cleanup(func() { detectSystemProxy = orig })

	sysCalls := 0
	sysURL, _ := url.Parse("http://127.0.0.1:9999")
	detectSystemProxy = func(*http.Request) (*url.URL, error) {
		sysCalls++
		return sysURL, nil
	}

	t.Run("system proxy used when env unset", func(t *testing.T) {
		t.Setenv("HTTPS_PROXY", "")
		t.Setenv("https_proxy", "")
		t.Setenv("NO_PROXY", "")
		t.Setenv("no_proxy", "")
		sysCalls = 0
		req, _ := http.NewRequest(http.MethodGet, "https://api.github.com/repos/andyxqq/MQDesk/releases/latest", nil)
		got, err := updateProxy(req)
		if err != nil || got == nil || got.String() != sysURL.String() || sysCalls != 1 {
			t.Fatalf("got=%v err=%v sysCalls=%d", got, err, sysCalls)
		}
	})

	t.Run("env proxy overrides system proxy", func(t *testing.T) {
		t.Setenv("https_proxy", "")
		t.Setenv("HTTPS_PROXY", "http://127.0.0.1:8888")
		t.Setenv("no_proxy", "")
		t.Setenv("NO_PROXY", "")
		sysCalls = 0
		req, _ := http.NewRequest(http.MethodGet, "https://api.github.com/repos/andyxqq/MQDesk/releases/latest", nil)
		got, err := updateProxy(req)
		if err != nil || got == nil || got.String() != "http://127.0.0.1:8888" || sysCalls != 0 {
			t.Fatalf("got=%v err=%v sysCalls=%d", got, err, sysCalls)
		}
	})

	t.Run("env NO_PROXY bypasses without falling back to system proxy", func(t *testing.T) {
		t.Setenv("https_proxy", "")
		t.Setenv("HTTPS_PROXY", "http://127.0.0.1:8888")
		t.Setenv("no_proxy", "")
		t.Setenv("NO_PROXY", "api.github.com")
		sysCalls = 0
		req, _ := http.NewRequest(http.MethodGet, "https://api.github.com/repos/andyxqq/MQDesk/releases/latest", nil)
		got, err := updateProxy(req)
		if err != nil || got != nil || sysCalls != 0 {
			t.Fatalf("got=%v err=%v sysCalls=%d", got, err, sysCalls)
		}
	})
}

func TestDownloadThroughSystemProxy(t *testing.T) {
	payload := []byte("setup-via-proxy")
	target := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Write(payload)
	}))
	defer target.Close()

	var tunnels atomic.Int32
	proxy := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodConnect {
			http.Error(w, "expected CONNECT", http.StatusMethodNotAllowed)
			return
		}
		tunnels.Add(1)
		upstream, err := net.Dial("tcp", r.Host)
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadGateway)
			return
		}
		hj, ok := w.(http.Hijacker)
		if !ok {
			upstream.Close()
			http.Error(w, "hijack unsupported", http.StatusInternalServerError)
			return
		}
		clientConn, buf, err := hj.Hijack()
		if err != nil {
			upstream.Close()
			return
		}
		io.WriteString(clientConn, "HTTP/1.1 200 Connection Established\r\n\r\n")
		if buf != nil && buf.Reader.Buffered() > 0 {
			io.CopyN(upstream, bufio.NewReader(buf), int64(buf.Reader.Buffered()))
		}
		go func() {
			defer upstream.Close()
			defer clientConn.Close()
			io.Copy(upstream, clientConn)
		}()
		go func() {
			defer upstream.Close()
			defer clientConn.Close()
			io.Copy(clientConn, upstream)
		}()
	}))
	defer proxy.Close()

	proxyURL, err := url.Parse(proxy.URL)
	if err != nil {
		t.Fatal(err)
	}
	t.Setenv("HTTPS_PROXY", "")
	t.Setenv("https_proxy", "")
	orig := detectSystemProxy
	detectSystemProxy = func(*http.Request) (*url.URL, error) { return proxyURL, nil }
	t.Cleanup(func() { detectSystemProxy = orig })

	tr := target.Client().Transport.(*http.Transport).Clone()
	tr.Proxy = updateProxy
	client := &http.Client{Transport: tr}

	f, err := os.CreateTemp(t.TempDir(), "proxied-asset")
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()

	digest := fmt.Sprintf("%x", sha256.Sum256(payload))
	err = resumeAsset(t.Context(), client, target.URL, f, int64(len(payload)), digest, func(UpdateProgress) error { return nil })
	if err != nil {
		t.Fatal(err)
	}
	if tunnels.Load() != 1 {
		t.Fatalf("expected 1 CONNECT tunnel through proxy, got %d", tunnels.Load())
	}
	got, err := os.ReadFile(f.Name())
	if err != nil || string(got) != string(payload) {
		t.Fatalf("got=%q err=%v", got, err)
	}
}

func TestSystemProxyErrorPropagates(t *testing.T) {
	wantErr := errors.New("proxy failure")
	orig := detectSystemProxy
	detectSystemProxy = func(*http.Request) (*url.URL, error) { return nil, wantErr }
	t.Cleanup(func() { detectSystemProxy = orig })
	t.Setenv("HTTPS_PROXY", "")
	t.Setenv("https_proxy", "")

	req, _ := http.NewRequest(http.MethodGet, "https://api.github.com/repos/andyxqq/MQDesk/releases/latest", nil)
	_, err := updateProxy(req)
	if !errors.Is(err, wantErr) {
		t.Fatalf("got %v, want %v", err, wantErr)
	}
}

func TestWindowsSystemProxySmoke(t *testing.T) {
	if runtime.GOOS != "windows" {
		t.Skip("windows only")
	}
	req, _ := http.NewRequest(http.MethodGet, "https://api.github.com/repos/andyxqq/MQDesk/releases/latest", nil)
	if _, err := systemProxy(req); err != nil {
		t.Fatalf("systemProxy failed: %v", err)
	}
}
