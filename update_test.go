package main

import (
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"fmt"
	"io"
	"slices"
	"testing"
)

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
	var progress UpdateProgress
	check := func(ctx context.Context, b []byte) error {
		return copyInstaller(ctx, io.Discard, bytes.NewReader(b), int64(len(data)), digest, func(p UpdateProgress) error { progress = p; return nil })
	}
	if err = check(t.Context(), data); err != nil || progress.Bytes != 5 {
		t.Fatal(err, progress)
	}
	for _, b := range []string{"set", "setup!", "other"} {
		if check(t.Context(), []byte(b)) == nil {
			t.Fatal(b)
		}
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if check(ctx, data) != context.Canceled {
		t.Fatal("cancel ignored")
	}
}
