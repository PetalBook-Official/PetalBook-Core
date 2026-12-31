package localapi

import (
	"context"
	"net/http"
)

// Fail answers a request that failed with err, as the routes do.
func (l *Local) Fail(w http.ResponseWriter, err error) { l.h.fail(w, err) }

// CommitDrafts writes the drafts of a space to its files now, also those that
// wait for more typing or for an answer of their person. One that cannot be
// written stays as it is, and the error says so.
func (l *Local) CommitDrafts(ctx context.Context, id string) error {
	sp, release, err := l.spaces.Acquire(ctx, id)
	if err != nil {
		return err
	}
	defer release()
	return l.drafts.CommitAll(ctx, sp, id, LocalUserID)
}
