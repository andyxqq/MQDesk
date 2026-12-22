//go:build darwin && cgo

package storage

import (
	"errors"
	"fmt"

	"github.com/keybase/go-keychain"
)

func (s *Store) initPasswordKey(dir string) error {
	return s.loadPasswordKey(dir, func() ([]byte, error) {
		key, err := keychain.GetGenericPassword("MQDesk", "profile-encryption-v1", "MQDesk", "")
		if err != nil {
			return nil, fmt.Errorf("读取 macOS 钥匙串失败: %w", err)
		}
		if len(key) != 32 {
			return nil, errors.New("缺少 profile.key，钥匙串中也没有有效的 MQDesk 密钥")
		}
		return key, nil
	})
}
