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

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

func updateTarget() (portable, supported bool) {
	return !installedDesktop(), runtime.GOARCH == "amd64"
}

func installedDesktop() bool {
	k, err := registry.OpenKey(registry.CURRENT_USER, `Software\Microsoft\Windows\CurrentVersion\Uninstall\andyxqq.MQDesk_is1`, registry.QUERY_VALUE|registry.WOW64_64KEY)
	if err != nil {
		return false
	}
	defer k.Close()
	dir, _, err := k.GetStringValue("InstallLocation")
	if err != nil || !filepath.IsAbs(dir) {
		return false
	}
	exe, err := os.Executable()
	return err == nil && strings.EqualFold(filepath.Clean(exe), filepath.Join(dir, "MQDesk.exe"))
}

// Keep paths out of PowerShell source. Setup checks AppMutex, so wait for the
// desktop process to exit before starting it. Recheck the file after waiting.
//
//go:embed packaging/windows/update.ps1
var installScript string

func startInstaller(path, digest, dbPath string, portable bool) error {
	if !filepath.IsAbs(dbPath) {
		return errors.New("absolute database path required")
	}
	if portable == installedDesktop() {
		return errors.New("installation directory changed")
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	system, err := windows.GetSystemDirectory()
	if err != nil {
		return err
	}
	cmd := exec.Command(filepath.Join(system, `WindowsPowerShell\v1.0\powershell.exe`), "-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", installScript)
	cmd.Dir = system
	cmd.SysProcAttr = &syscall.SysProcAttr{HideWindow: true}
	cmd.Env = append(os.Environ(),
		"MQDESK_DATA_DIR="+filepath.Dir(dbPath), "MQDESK_SETUP="+path, "MQDESK_APP="+exe, "MQDESK_PARENT="+strconv.Itoa(os.Getpid()),
		"MQDESK_HASH="+digest, "MQDESK_DB="+dbPath, "MQDESK_PORTABLE="+strconv.FormatBool(portable))
	if err = cmd.Start(); err != nil {
		return err
	}
	return cmd.Process.Release()
}
