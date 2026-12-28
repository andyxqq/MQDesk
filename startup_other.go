//go:build !windows && !darwin

package main

import "errors"

func prepareDesktop()        {}
func installedDesktop() bool { return false }
func startInstaller(string, string, string, bool) error {
	return errors.New("unsupported update platform")
}
