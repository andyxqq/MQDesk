package main

import (
	_ "embed"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"syscall"

	"golang.org/x/sys/unix"
)

func prepareDesktop() {}

func updateTarget() (portable, supported bool) {
	exe, err := os.Executable()
	if err != nil || runtime.GOARCH != "amd64" || os.Geteuid() == 0 {
		return false, false
	}
	if exe == "/usr/bin/MQDesk" {
		owner, err := exec.Command("/usr/bin/dpkg-query", "-S", exe).Output()
		return false, err == nil && strings.TrimSpace(string(owner)) == "mqdesk: "+exe && unix.Access("/usr/bin/pkexec", unix.X_OK) == nil && unix.Access("/usr/bin/apt-get", unix.X_OK) == nil
	}
	dir := filepath.Dir(exe)
	_, err = os.Stat(filepath.Join(dir, "MQDesk.desktop"))
	return true, filepath.Base(exe) == "MQDesk" && err == nil && unix.Access(dir, unix.W_OK|unix.X_OK) == nil
}

//go:embed packaging/linux/update.sh
var installScript string

func startInstaller(path, digest, dbPath string, portable bool) error {
	if current, ok := updateTarget(); !ok || current != portable {
		return errors.New("installation directory changed")
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	cmd := exec.Command("/bin/bash", "-c", installScript, "mqdesk-update", strconv.Itoa(os.Getpid()), exe, path, digest, dbPath, strconv.FormatBool(portable), releasesURL+"/latest")
	cmd.Dir = "/"
	cmd.SysProcAttr = &syscall.SysProcAttr{Setsid: true}
	if err := cmd.Start(); err != nil {
		return err
	}
	return cmd.Process.Release()
}
