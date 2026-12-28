//go:build !windows && !darwin && !linux

package main

import "errors"

func prepareDesktop()            {}
func updateTarget() (bool, bool) { return false, false }
func startInstaller(string, string, string, bool) error {
	return errors.New("unsupported update platform")
}
