package gitstore

import (
	"context"
	"testing"
)

func TestFindTrailer(t *testing.T) {
	t.Parallel()
	needGit(t)
	dir := t.TempDir()
	r := New(Options{Dir: dir})
	ctx := context.Background()
	if err := r.Init(ctx, "main"); err != nil {
		t.Fatal(err)
	}
	commit := func(msg string) string {
		sh(t, dir, "commit", "-q", "--allow-empty", "-m", msg)
		return sh(t, dir, "rev-parse", "HEAD")
	}
	first := commit("one\n\nOffline-change: before")
	want := commit("two\n\nChanged-via: offline\nOffline-change: abc_1-x")
	commit("three\n\nOffline-change: abc_1-x\n\nis a line of this text")
	commit("Offline-change: subject")
	tip := commit("four\n\nOffline-change: abc_1-xy")
	for _, c := range []struct{ value, since, want string }{
		{"abc_1-x", "", want}, {"abc_1-x", first, want}, {"abc_1-x", want, ""},
		{"before", "", first}, {"before", first, ""}, {"subject", "", ""}, {"none", "", ""},
	} {
		got, err := r.FindTrailer(ctx, "Offline-change", c.value, c.since, tip)
		if err != nil || got != c.want {
			t.Errorf("%q since %q: %q, %v", c.value, c.since, got, err)
		}
	}
	for _, v := range []string{"", ".*", "a b", "a\nb"} {
		if _, err := r.FindTrailer(ctx, "Offline-change", v, "", tip); err == nil {
			t.Errorf("%q was looked for", v)
		}
	}
	if _, err := r.FindTrailer(ctx, "Offline-change", "x", "--all", tip); err == nil {
		t.Error("an option was taken for a commit")
	}
}
