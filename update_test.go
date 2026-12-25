package main

import (
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"testing"
)

func TestScheduleUpdate(t *testing.T) {
	d := Desktop{}
	defer d.CancelUpdate()
	download.ready = &pendingUpdate{version: "1.2.3"}
	if d.InstallUpdate("1.2.4", true) == nil || download.ready.onExit {
		t.Fatal("scheduled wrong version")
	}
	if err := d.InstallUpdate("1.2.3", true); err != nil || !download.ready.onExit {
		t.Fatal("not scheduled", err)
	}
	d.CancelUpdate()
	if err := d.installOnExit(); err != nil {
		t.Fatal(err)
	}
}

func TestRetryDownload(t *testing.T) {
	attempts := 0
	err := retryDownload(t.Context(), func(p UpdateProgress) error {
		if p.Retry != 1 {
			t.Fatal(p)
		}
		return nil
	}, func() error {
		attempts++
		if attempts == 1 {
			return io.ErrUnexpectedEOF
		}
		return errDigest
	})
	if attempts != 2 || err != errDigest {
		t.Fatal(attempts, err)
	}
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	err = retryDownload(ctx, func(UpdateProgress) error { cancel(); return nil }, func() error { return errTransient })
	if err != context.Canceled {
		t.Fatal(err)
	}
}

func TestUpdateVersion(t *testing.T) {
	if slices.Compare(versionParts("0.10.0"), versionParts("0.9.9")) <= 0 {
		t.Fatal("numeric ordering")
	}
	for _, v := range []string{"1.0", "1.0.2-beta", "1.0.65536", "1.0.01", "../1.2.3"} {
		if versionParts(v) != nil {
			t.Fatal(v)
		}
	}
}

func TestSafeExternalURL(t *testing.T) {
	for _, ok := range []string{
		"https://github.com/andyxqq/MQDesk/releases",
		"http://example.com/path?a=1#frag",
		"  https://github.com/andyxqq/MQDesk/issues  ",
	} {
		if _, err := safeExternalURL(ok); err != nil {
			t.Fatalf("expected valid url %q: %v", ok, err)
		}
	}
	for _, bad := range []string{
		"",
		"javascript:alert(1)",
		"data:text/html,<script>alert(1)</script>",
		"file:///C:/Windows/System32/calc.exe",
		"https://user:pass@example.com/",
		"https://",
		"/relative/path",
	} {
		if _, err := safeExternalURL(bad); err == nil {
			t.Fatalf("expected invalid url %q", bad)
		}
	}
}

func TestEmbeddedUpdateKey(t *testing.T) {
	if publicKey() == nil {
		t.Fatal("packaging/update-public-key.pem must contain an Ed25519 public key")
	}
}

func TestSignedInstaller(t *testing.T) {
	key, priv, err := ed25519.GenerateKey(nil)
	if err != nil {
		t.Fatal(err)
	}
	data := []byte("setup")
	name := setupName("1.2.3")
	sums := fmt.Appendf(nil, "%x  %s\n", sha256.Sum256(data), name)
	sig := ed25519.Sign(priv, sums)
	digest, err := signedDigest(key, sums, sig, name)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = signedDigest(key, sums, sig, setupName("1.2.4")); err == nil {
		t.Fatal("wrong version")
	}
	sums[0] ^= 1
	if _, err = signedDigest(key, sums, sig, name); err == nil {
		t.Fatal("modified sums")
	}
	f, err := os.CreateTemp(t.TempDir(), "asset")
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	for _, b := range []string{"setup", "set", "setup!", "other"} {
		if err = f.Truncate(0); err != nil {
			t.Fatal(err)
		}
		if _, err = f.WriteAt([]byte(b), 0); err != nil {
			t.Fatal(err)
		}
		if (verifyAsset(f, 5, digest) == nil) != (b == "setup") {
			t.Fatal(b)
		}
	}
}

func TestResumeAsset(t *testing.T) {
	for _, mode := range []string{"partial", "restart", "bad-range", "corrupt"} {
		t.Run(mode, func(t *testing.T) {
			server := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				if r.Header.Get("Range") != "bytes=2-" {
					t.Error("missing range")
				}
				if mode == "restart" {
					io.WriteString(w, "setup")
					return
				}
				span := "bytes 2-4/5"
				if mode == "bad-range" {
					span = "bytes 1-3/5"
				}
				w.Header().Set("Content-Range", span)
				w.WriteHeader(206)
				io.WriteString(w, "tup")
			}))
			defer server.Close()
			f, err := os.CreateTemp(t.TempDir(), "partial")
			if err != nil {
				t.Fatal(err)
			}
			defer f.Close()
			prefix := "se"
			if mode == "corrupt" {
				prefix = "xx"
			}
			if _, err = f.WriteString(prefix); err != nil {
				t.Fatal(err)
			}
			var progress UpdateProgress
			run := func(ctx context.Context) error {
				return resumeAsset(ctx, server.Client(), server.URL, f, 5, fmt.Sprintf("%x", sha256.Sum256([]byte("setup"))), func(p UpdateProgress) error { progress = p; return nil })
			}
			ctx, cancel := context.WithCancel(t.Context())
			cancel()
			if run(ctx) != context.Canceled {
				t.Fatal("cancel ignored")
			}
			err = run(t.Context())
			if mode == "bad-range" || mode == "corrupt" {
				if err == nil {
					t.Fatal("invalid resume accepted")
				}
				return
			}
			if err != nil || progress.Bytes != 5 {
				t.Fatal(err, progress)
			}
			if err = run(t.Context()); err != nil {
				t.Fatal(err)
			}
		})
	}
}
