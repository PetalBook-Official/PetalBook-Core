package space

import (
	"os"
	"testing"

	"petalbook.app/core/testguard"
	"petalbook.app/core/testguard/notemp"
)

// A test that runs away with memory fails here at a fixed size instead of
// growing until the machine's OOM killer stops it (see testguard).
func TestMain(m *testing.M) {
	testguard.Heap()
	notemp.Everywhere() // as in an app on Android
	os.Exit(m.Run())
}
