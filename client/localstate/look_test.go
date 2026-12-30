package localstate_test

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	"petalbook.app/core/client/localstate"
)

// A look reads what is only in the log too, and changes nothing.
func TestLook(t *testing.T) {
	ctx := context.Background()
	path := filepath.Join(t.TempDir(), "local.db")
	if _, err := localstate.Look(ctx, path); !os.IsNotExist(err) {
		t.Fatalf("no file: %v", err)
	}
	s, err := localstate.Open(ctx, path)
	if err != nil {
		t.Fatal(err)
	}
	reads := func(when string) {
		t.Helper()
		l, err := localstate.Look(ctx, path)
		if err != nil {
			t.Fatalf("%s: %v", when, err)
		}
		defer l.Close()
		if ok, err := l.Seeded(ctx); err != nil || !ok {
			t.Errorf("%s: %v %v", when, ok, err)
		}
		if err := l.MarkSeeded(ctx); err == nil {
			t.Errorf("%s: it was written", when)
		}
	}
	if err := s.MarkSeeded(ctx); err != nil {
		t.Fatal(err)
	}
	reads("with a log")
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	reads("without one")
	if err := os.WriteFile(path+"-wal", nil, 0o600); err != nil {
		t.Fatal(err)
	}
	reads("with an empty one")
	if list, err := os.ReadDir(filepath.Dir(path)); err != nil || len(list) != 2 {
		t.Errorf("%v %v", list, err)
	}
}
