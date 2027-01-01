//go:build darwin || linux

package storage

import "golang.org/x/sys/unix"

func freeDiskBytes(dir string) int64 {
	var stat unix.Statfs_t
	if unix.Statfs(dir, &stat) != nil {
		return -1
	}
	return int64(stat.Bavail) * int64(stat.Bsize)
}
