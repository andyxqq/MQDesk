//go:build !windows

package storage

import "errors"

func protectPassword(data []byte, _ bool) ([]byte, error) {
	if len(data) == 0 {
		return nil, nil
	}
	return nil, errors.New("保存密码需要 Windows 数据保护服务")
}
