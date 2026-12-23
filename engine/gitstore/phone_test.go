package gitstore

import (
	"context"
	"errors"
	"testing"
)

// On a phone every git command is refused before a program is looked for. Not
// parallel: it sets what the package takes the system for.
func TestNoProgramIsStartedOnAPhone(t *testing.T) {
	was := noPrograms
	noPrograms = true
	defer func() { noPrograms = was }()
	if _, _, err := RunReal(context.Background(), Cmd{Dir: t.TempDir(), Args: []string{"version"}}); !errors.Is(err, ErrNoRepository) {
		t.Fatalf("not refused: %v", err)
	}
	if err := Open(Options{Dir: t.TempDir()}).Init(context.Background(), "main"); !errors.Is(err, ErrNoRepository) {
		t.Fatalf("a repository is made: %v", err)
	}
}
