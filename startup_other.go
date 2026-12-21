//go:build !windows

package main

import "errors"

func prepareDesktop()                                   {}
func installedDesktop() bool                            { return false }
func startInstaller(string, string, string, bool) error { return errors.New("Windows only") }
