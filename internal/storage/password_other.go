//go:build !windows && !linux && (!darwin || !cgo)

package storage

import "errors"

func (*Store) initPasswordKey(string) error { return nil }

func (*Store) protectPassword(data []byte, _ bool) ([]byte, error) {
	if len(data) == 0 {
		return nil, nil
	}
	return nil, errors.New("当前构建不支持系统密码保护")
}
