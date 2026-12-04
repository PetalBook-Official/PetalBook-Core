//go:build !windows

package main

import (
	"syscall"
	"testing"
)

// terminate sends this process SIGTERM, which the serve command's context
// (signal.NotifyContext, made with stop) takes as the order to stop.
func terminate(t *testing.T, _ func()) {
	t.Helper()
	if err := syscall.Kill(syscall.Getpid(), syscall.SIGTERM); err != nil {
		t.Fatal(err)
	}
}
