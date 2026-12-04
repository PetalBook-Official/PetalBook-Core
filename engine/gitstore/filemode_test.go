package gitstore

import "testing"

// Where files have no executable bit (Windows), a file that reads as plain
// keeps the executable mode Git has for it; where they have one, what the
// file says is what is recorded.
func TestAFileKeepsTheExecutableModeGitHasWhereFilesHaveNoExecutableBit(t *testing.T) {
	for _, c := range []struct {
		seen, had string
		execBit   bool
		want      string
	}{
		{modeFile, modeExec, false, modeExec},
		{modeFile, modeFile, false, modeFile},
		{modeFile, "", false, modeFile},
		{modeFile, modeLink, false, modeFile},
		{modeLink, modeExec, false, modeLink},
		{modeFile, modeExec, true, modeFile},
		{modeExec, modeFile, true, modeExec},
	} {
		if got := seenMode(c.seen, c.had, c.execBit); got != c.want {
			t.Errorf("seen %s, had %q, executable bit %v: %s, want %s", c.seen, c.had, c.execBit, got, c.want)
		}
	}
}
