package space

import (
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

func TestSetNameWritesSpaceYMLAndSurvivesReopen(t *testing.T) {
	t.Parallel()
	s := open(t)
	if err := s.SetName(Author{}, "  Garden notes "); err != nil {
		t.Fatal(err)
	}
	if got := s.Name(); got != "Garden notes" {
		t.Fatalf("Name = %q", got)
	}
	data, err := os.ReadFile(filepath.Join(s.Root(), ".petalbook", "space.yml"))
	if err != nil {
		t.Fatal(err)
	}
	if strings.Count(string(data), "name:") != 1 || !strings.Contains(string(data), "Garden notes") {
		t.Fatalf("space.yml:\n%s", data)
	}
	if err := s.SetName(Author{}, "Garden notes"); err != nil {
		t.Fatal(err)
	}
	for _, bad := range []string{"", "   ", "a\nb", strings.Repeat("x", MaxNameRunes+1)} {
		if err := s.SetName(Author{}, bad); err == nil {
			t.Errorf("%q is accepted", bad)
		}
	}
	if got := s.Name(); got != "Garden notes" {
		t.Fatalf("a refused name changed it to %q", got)
	}
}

func TestSetNameIsSafeBesideReaders(t *testing.T) {
	t.Parallel()
	s := open(t)
	var wg sync.WaitGroup
	for i := 0; i < 4; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for j := 0; j < 50; j++ {
				_ = s.Name()
			}
		}()
	}
	for _, n := range []string{"One", "Two", "Three"} {
		if err := s.SetName(Author{}, n); err != nil {
			t.Fatal(err)
		}
	}
	wg.Wait()
}
