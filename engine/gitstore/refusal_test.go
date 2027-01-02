package gitstore

import (
	"context"
	"errors"
	"testing"
)

// A platform's limit is not a refused credential, though it says 403 too.
func TestALimitIsNotARefusal(t *testing.T) {
	for _, said := range []string{
		"remote: API rate limit exceeded\nfatal: unable to access 'https://h/r.git/': The requested URL returned error: 403",
		"fatal: unable to access 'https://h/r.git/': The requested URL returned error: 429",
		"remote: You have exceeded a secondary rate limit.",
	} {
		if k := KindOf(classify("fetch", &GitError{Sub: "fetch", Stderr: said})); k != KindOffline {
			t.Errorf("%q is %v", said, k)
		}
	}
}

// A credential that cannot be made ready says so.
func TestACredentialThatCannotBeMadeReady(t *testing.T) {
	r := New(Options{Dir: t.TempDir(), Cred: &Token{Username: "u", URL: "https://h/r.git", Get: func() (string, error) { return "", errors.New("no key") }}})
	_, err := r.netWith(context.Background(), 0, nil, nil, "fetch")
	if !errors.Is(err, ErrCredentialUnusable) {
		t.Fatal(err)
	}
}
