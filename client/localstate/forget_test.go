package localstate_test

import (
	"context"
	"path/filepath"
	"testing"
	"time"

	"petalbook.app/core/client/localstate"
	"petalbook.app/core/client/userstate"
)

func count(t *testing.T, s *localstate.State, table, space string) int {
	t.Helper()
	var n int
	if err := s.Q().QueryRow(context.Background(), `SELECT COUNT(*) FROM `+table+` WHERE space_id = ?`, space).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

func TestForgetSpaceRemovesOnlyThatSpacesRows(t *testing.T) {
	ctx := context.Background()
	s, err := localstate.Open(ctx, filepath.Join(t.TempDir(), "local.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	now := time.Now()
	for _, sp := range []string{"A", "B"} {
		if _, err := userstate.PutDraft(ctx, s.Q(), userstate.Draft{SpaceID: sp, PageID: "p", UserID: "local", Meta: "{}", Body: "x"}, "", time.Second, time.Minute); err != nil {
			t.Fatal(err)
		}
		if _, err := userstate.AddFavorite(ctx, s.Q(), "local", sp, userstate.Favorite{Kind: "page", Target: "p"}, now); err != nil {
			t.Fatal(err)
		}
		if err := userstate.RecordFolderMove(ctx, s.Q(), sp, "a", "b", now); err != nil {
			t.Fatal(err)
		}
	}
	if err := s.Tx(ctx, "", func(q userstate.Q) error { return userstate.ForgetSpace(ctx, q, "A") }); err != nil {
		t.Fatal(err)
	}
	for _, table := range []string{"drafts", "favorites", "folder_moves"} {
		if a, b := count(t, s, table, "A"), count(t, s, table, "B"); a != 0 || b != 1 {
			t.Errorf("%s: space A has %d rows, space B has %d", table, a, b)
		}
	}
}

func TestSeededIsRememberedAndTheSchemaHasTheRegistry(t *testing.T) {
	ctx := context.Background()
	s, err := localstate.Open(ctx, filepath.Join(t.TempDir(), "local.db"))
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	if ok, err := s.Seeded(ctx); err != nil || ok {
		t.Fatalf("a new file is not seeded: %v %v", ok, err)
	}
	for i := 0; i < 2; i++ {
		if err := s.MarkSeeded(ctx); err != nil {
			t.Fatal(err)
		}
	}
	if ok, err := s.Seeded(ctx); err != nil || !ok {
		t.Fatalf("seeded: %v %v", ok, err)
	}
	var n int
	if err := s.Q().QueryRow(ctx, `SELECT COUNT(*) FROM spaces`).Scan(&n); err != nil || n != 0 {
		t.Fatalf("spaces table: %d %v", n, err)
	}
	if localstate.Version != 7 { // another one has a step, and a sample of it (TestForms)
		t.Fatalf("version %d", localstate.Version)
	}
}
