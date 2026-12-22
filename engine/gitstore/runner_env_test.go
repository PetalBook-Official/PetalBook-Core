package gitstore

import (
	"slices"
	"testing"
)

// Windows spells its variables Path, SystemRoot and ProgramData and ignores
// their case. Without Path no ssh but git's own is found, and Win32 OpenSSH ends
// without a word when it has no ProgramData.
func TestEnvironmentPassedToGit(t *testing.T) {
	t.Parallel()
	in := []string{"Path=C:\\a", "SystemRoot=C:\\W", "ProgramData=C:\\P", "Git_Dir=x", "GIT_SSH_COMMAND=x", "=C:=C:\\", "Secret=x"}
	if got, want := passedEnv("windows", in), in[:3]; !slices.Equal(got, want) {
		t.Errorf("on Windows: %q, want %q", got, want)
	}
	in = []string{"PATH=/bin", "Path=/x", "http_proxy=p", "GIT_DIR=x"}
	if got, want := passedEnv("linux", in), []string{"PATH=/bin", "http_proxy=p"}; !slices.Equal(got, want) {
		t.Errorf("elsewhere: %q, want %q", got, want)
	}
}
