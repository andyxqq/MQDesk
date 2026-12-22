//go:build linux || (darwin && cgo)

package storage

import (
	"bytes"
	"os"
	"path/filepath"
	"testing"
)

func TestFilePasswordKeyMigration(t *testing.T) {
	dir := t.TempDir()
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	path := filepath.Join(dir, "profile.key")
	info, err := os.Stat(path)
	if err != nil || info.Mode().Perm() != 0600 {
		t.Fatalf("key permissions: %v %v", info, err)
	}
	if err = s.SaveProfile(Settings{ID: "test"}, "secret"); err != nil {
		t.Fatal(err)
	}
	if err = s.Close(); err != nil {
		t.Fatal(err)
	}
	s, err = Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	old := s.passwordKey
	if err = os.Remove(path); err != nil {
		t.Fatal(err)
	}
	if err = s.loadPasswordKey(dir, nil); err == nil {
		t.Fatal("replaced missing key with encrypted profiles present")
	}
	if _, err = os.Stat(path); !os.IsNotExist(err) {
		t.Fatal("unexpected key file", err)
	}
	if err = s.loadPasswordKey(dir, func() ([]byte, error) { return make([]byte, 32), nil }); err == nil {
		t.Fatal("accepted wrong key")
	}
	if err = s.loadPasswordKey(dir, func() ([]byte, error) { return old, nil }); err != nil {
		t.Fatal(err)
	}
	if err = s.Close(); err != nil {
		t.Fatal(err)
	}
	reopened, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer reopened.Close()
	profiles, err := reopened.Profiles()
	if err != nil || len(profiles) != 1 || profiles[0].Password != "secret" {
		t.Fatalf("reopen: %v", err)
	}
}

func TestFilePasswordEncryption(t *testing.T) {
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
