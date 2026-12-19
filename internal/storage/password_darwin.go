//go:build darwin && cgo

package storage

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"errors"
	"fmt"
	"sync"

	"github.com/keybase/go-keychain"
)

var passwordKeyMu sync.Mutex

func protectPassword(data []byte, encrypt bool) ([]byte, error) {
	if len(data) == 0 {
		return nil, nil
	}
	const service, account = "MQDesk", "profile-encryption-v1"
	passwordKeyMu.Lock()
	defer passwordKeyMu.Unlock()
	key, err := keychain.GetGenericPassword(service, account, service, "")
	if err != nil {
		return nil, fmt.Errorf("读取 macOS 钥匙串失败: %w", err)
	}
	if key == nil {
		if !encrypt {
			return nil, errors.New("macOS 钥匙串中缺少 MQDesk 密钥")
		}
		key = make([]byte, 32)
		rand.Read(key)
		item := keychain.NewGenericPassword(service, account, service, key, "")
		if err := keychain.AddItem(item); err != nil {
			return nil, fmt.Errorf("写入 macOS 钥匙串失败: %w", err)
		}
	}
	return cryptPassword(key, data, encrypt)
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
