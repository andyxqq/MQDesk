package main

import (
	_ "embed"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"syscall"

	"golang.org/x/sys/unix"
)

func prepareDesktop() {}

func updateBundle() (string, error) {
	exe, err := os.Executable()
	if err != nil {
		return "", err
	}
	app := filepath.Dir(filepath.Dir(filepath.Dir(exe)))
	if filepath.Ext(app) != ".app" || exe != filepath.Join(app, "Contents/MacOS/MQDesk") {
		return "", errors.New("run MQDesk from an installed app bundle")
	}
	if err := unix.Access(filepath.Dir(app), unix.W_OK|unix.X_OK); err != nil {
		return "", err
	}
	return app, nil
}

func updateTarget() (portable, supported bool) {
	_, err := updateBundle()
	return false, err == nil
}

//go:embed packaging/macos/update.sh
var installScript string

func startInstaller(path, digest, dbPath string, _ bool) error {
	app, err := updateBundle()
	if err != nil {
		return err
	}
	cmd := exec.Command("/bin/bash", "-c", installScript, "mqdesk-update", strconv.Itoa(os.Getpid()), app, path, digest, dbPath)
	cmd.Dir = "/"
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	if err := cmd.Start(); err != nil {
		return err
	}
	return cmd.Process.Release()
}
