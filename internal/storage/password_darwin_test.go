//go:build darwin && cgo

package storage

import (
	"bytes"
	"testing"
)

func TestMacPasswordEncryption(t *testing.T) {
	key := make([]byte, 32)
	plain := []byte("测试 password")
	encrypted, err := cryptPassword(key, plain, true)
	if err != nil || bytes.Contains(encrypted, plain) {
		t.Fatalf("encrypt: %v", err)
	}
	decoded, err := cryptPassword(key, encrypted, false)
	if err != nil || !bytes.Equal(decoded, plain) {
		t.Fatalf("decrypt: %v", err)
	}
	encrypted[0] ^= 1
	if _, err := cryptPassword(key, encrypted, false); err == nil {
		t.Fatal("accepted altered password")
	}
}
