//go:build !darwin && !linux && !windows

package storage

func freeDiskBytes(string) int64 { return -1 }
