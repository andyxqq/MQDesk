package storage

import (
	"path/filepath"

	"golang.org/x/sys/windows"
)

func freeDiskBytes(dir string) int64 {
	path, err := filepath.Abs(dir)
	if err != nil {
		return -1
	}
	ptr, err := windows.UTF16PtrFromString(path)
	var available uint64
	if err != nil || windows.GetDiskFreeSpaceEx(ptr, &available, nil, nil) != nil {
		return -1
	}
	return int64(available)
}
