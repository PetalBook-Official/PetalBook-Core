package space

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"petalbook.app/core/engine/gitstore"
)

// passingAssets is an attachment repository that can pass files through.
type passingAssets struct {
	direct, unknown bool
}

func (b *passingAssets) Lookup(rel string) (AssetInfo, bool) {
	return AssetInfo{ID: "abc", Size: -1}, rel == "p/a.png"
}
func (b *passingAssets) Direct() bool        { return b.direct }
func (b *passingAssets) Unknown(string) bool { return b.unknown }
func (b *passingAssets) Put(context.Context, []AssetFile, gitstore.Identity, gitstore.Identity) error {
	return errors.New("not here")
}
func (b *passingAssets) Open(context.Context, string) (*os.File, AssetInfo, error) {
	return nil, AssetInfo{}, errors.New("not here")
}
func (b *passingAssets) OpenPart(context.Context, string, AssetRange) (*AssetPart, error) {
	return &AssetPart{}, nil
}
func (b *passingAssets) StatPart(context.Context, string) (AssetInfo, error) {
	return AssetInfo{}, nil
}

func TestWhichFilesArePassed(t *testing.T) {
	t.Parallel()
	s, err := Open(Options{Root: filepath.Join(t.TempDir(), "space"), Name: "Notes", CommitIdle: time.Hour, CommitMax: 2 * time.Hour})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	own := func(rel string) {
		p := filepath.Join(s.Root(), filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte("own"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	own("assets/p/a.png")
	own("assets/p/own.png")
	for _, c := range []struct {
		name, rel       string
		direct, unknown bool
		passed          bool
	}{
		{"in the table", "assets/p/a.png", true, false, true},
		{"while copying, the own file first", "assets/p/a.png", false, false, false},
		{"not in the table", "assets/p/none.png", true, false, false},
		{"not known, own file", "assets/p/own.png", true, true, false},
		{"not known, no own file", "assets/p/none.png", true, true, true},
		{"outside assets", "p/a.png", true, true, false},
		{"a dot file", "assets/p/.a.png", true, true, false},
	} {
		b := &passingAssets{direct: c.direct, unknown: c.unknown}
		s.SetAssets(b)
		p, below, err := s.Passer(c.rel)
		if c.passed && (err != nil || p != AssetPasser(b) || below != c.rel[len(AssetsDir)+1:]) {
			t.Errorf("%s: %v, %q", c.name, err, below)
		}
		if !c.passed && !errors.Is(err, ErrNotPassed) {
			t.Errorf("%s: %v", c.name, err)
		}
	}
	s.SetAssets(nil)
	if _, _, err := s.Passer("assets/p/a.png"); !errors.Is(err, ErrNotPassed) {
		t.Errorf("no repository: %v", err)
	}
}
