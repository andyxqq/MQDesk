//go:build linux || (darwin && cgo)

package storage

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
)

func (s *Store) loadPasswordKey(dir string, legacy func() ([]byte, error)) error {
	path := filepath.Join(dir, "profile.key")
	key, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		var sample []byte
		err = s.db.QueryRow("SELECT password FROM profiles WHERE length(password)>0 LIMIT 1").Scan(&sample)
		switch {
		case errors.Is(err, sql.ErrNoRows):
			key = make([]byte, 32)
			rand.Read(key)
		case err != nil:
			return err
		case legacy == nil:
			return errors.New("缺少 profile.key，请从备份恢复原密钥")
		default:
			key, err = legacy()
			if err != nil {
				return err
			}
			if _, err = cryptPassword(key, sample, false); err != nil {
				return fmt.Errorf("无法验证旧连接密码，请恢复 profile.key: %w", err)
			}
		}
		if err = publishPasswordKey(dir, path, key); err != nil {
			return err
		}
		key, err = os.ReadFile(path)
	}
	if err != nil {
		return err
	}
	if len(key) != 32 {
		return errors.New("profile.key 已损坏，请从备份恢复")
	}
	s.passwordKey = key
	return nil
}

// Publish only complete keys and never overwrite another instance's key.
func publishPasswordKey(dir, path string, key []byte) error {
	f, err := os.CreateTemp(dir, ".profile-key-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = f.Write(key)
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	if err = os.Link(f.Name(), path); errors.Is(err, os.ErrExist) {
		return nil
	}
	return err
}

func (s *Store) protectPassword(data []byte, encrypt bool) ([]byte, error) {
	if len(data) == 0 {
		return nil, nil
	}
	return cryptPassword(s.passwordKey, data, encrypt)
}

func cryptPassword(key, data []byte, encrypt bool) ([]byte, error) {
	block, err := aes.NewCipher(key)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCMWithRandomNonce(block)
	if err != nil {
		return nil, err
	}
	if encrypt {
		return gcm.Seal(nil, nil, data, nil), nil
	}
	return gcm.Open(nil, nil, data, nil)
}
