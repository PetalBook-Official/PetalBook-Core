package main

import "testing"

// terminate ends the serve command's context through its stop function, as
// the signal would. Windows has no SIGTERM to send, and a console Ctrl-C
// reaches every process of the console, the test runner too; what the
// engine does once the context is done, which is what these tests check, is
// the same.
func terminate(t *testing.T, stop func()) {
	t.Helper()
	stop()
}
