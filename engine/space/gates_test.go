package space

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/page"
)

// A space that is read only may still be let take attachments out, bring
// removed ones back and keep its preferences, each by a gate of its own.
func TestAttachmentRemovalAndPreferencesHaveGatesOfTheirOwn(t *testing.T) {
	ctx := context.Background()
	for name, narrow := range map[string]bool{"of their own": true, "the write gate": false} {
		t.Run(name, func(t *testing.T) {
			refused := errors.New("read only")
			closed := false
			s := open(t, func(o *Options) {
				o.WriteGate = func() error {
					if closed {
						return refused
					}
					return nil
				}
				if narrow {
					o.RemovalGate = func() error { return nil }
					o.PrefsGate = func() error { return nil }
				}
			})
			p, err := s.Create(Author{}, CreateInput{Meta: page.Meta{{Key: "title", Value: "A"}}})
			if err != nil {
				t.Fatal(err)
			}
			const a, b = "assets/x/a.png", "assets/x/b.png"
			seed(t, s, 48*time.Hour, map[string]string{a: "A", b: "B"})
			had, err := os.ReadFile(filepath.Join(s.Root(), filepath.FromSlash(p.Path)))
			if err != nil {
				t.Fatal(err)
			}
			s.now = func() time.Time { return time.Now().Add(8 * 24 * time.Hour) }
			closed = true

			allowed := func(what string, err error) {
				t.Helper()
				if narrow && err != nil {
					t.Fatalf("%s: %v", what, err)
				}
				if !narrow && !errors.Is(err, refused) {
					t.Fatalf("%s with no gate of its own: %v", what, err)
				}
			}
			res, err := s.RemoveUnreferencedAttachments(ctx, Author{}, CleanupInput{Paths: []string{a}})
			allowed("removing", err)
			if narrow && len(res.Removed) != 1 {
				t.Fatalf("removing: %+v", res)
			}
			if narrow {
				_, err = s.RestoreAttachments(ctx, Author{}, []string{a})
				allowed("bringing back", err)
			}
			head := headOf(t, s)
			_, err = s.Apply(ctx, Author{}, "change-1", []ApplyFile{{Delete: true, Base: &ApplyBase{Commit: head, Path: b, Blob: gitstore.BlobID([]byte("B"))}}})
			allowed("removing by a device's change", err)
			// A change whose attachments are all kept apart has no file of the space.
			_, err = s.Apply(ctx, Author{}, "change-0", nil)
			allowed("a change with no file of the space", err)
			allowed("the preferences", s.WritePrefs(Author{}, func(m map[string]any) bool { m["k"] = "v"; return true }))
			allowed("asking about the preferences", s.PrefsWritable())

			// Everything else is refused as before.
			if _, err := s.PutAsset(Author{}, p.ID, "c.png", []byte("C")); !errors.Is(err, refused) {
				t.Fatalf("adding: %v", err)
			}
			if err := s.Writable(); !errors.Is(err, refused) {
				t.Fatalf("writable: %v", err)
			}
			head = headOf(t, s)
			_, err = s.Apply(ctx, Author{}, "change-2", []ApplyFile{
				{Delete: true, Page: p.ID, Base: &ApplyBase{Commit: head, Path: p.Path, Blob: gitstore.BlobID(had)}},
				{Delete: true, Base: &ApplyBase{Commit: head, Path: a, Blob: gitstore.BlobID([]byte("A"))}},
			})
			if !errors.Is(err, refused) {
				t.Fatalf("a change with more than attachments: %v", err)
			}
		})
	}
}
