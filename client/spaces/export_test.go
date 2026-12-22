package spaces

import (
	"context"
	"time"

	"petalbook.app/core/engine/space"
)

// ScrubForTest is the scrubbing of errors the remote service does, for tests.
func ScrubForTest(r *RemoteService, id string, err error) error { return r.scrubErr(id, err) }

// NoteForTest records the outcome of a sync as the service does, and says
// whether the space now counts as having failed a moment ago (which skips the
// last sync before it is closed).
func NoteForTest(r *RemoteService, ctx context.Context, id string, err error) (failedRecently bool) {
	r.note(ctx, id, nil, space.SyncResult{}, err)
	r.mu.Lock()
	defer r.mu.Unlock()
	rec := r.recs[id]
	return rec != nil && rec.state != SyncOK && r.now().Sub(rec.failedAt) < time.Minute
}

// NoteSpaceForTest records the outcome of a sync of the open space sp, as the
// service does (what a pull brought is looked at then).
func NoteSpaceForTest(r *RemoteService, ctx context.Context, id string, sp *space.Space, err error) {
	r.note(ctx, id, sp, space.SyncResult{}, err)
}

// SyncDueForTest is one tick of the timer: it syncs the open spaces that are
// due, and returns when they have.
func SyncDueForTest(r *RemoteService, ctx context.Context) { r.sweep(ctx) }
