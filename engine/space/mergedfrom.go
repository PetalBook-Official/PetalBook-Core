package space

// Whose changes a merged save brought into the text. It is read from the last
// commits of the space, and from what is not committed yet, outside the space's
// lock. It is told only when it is certain: the walk has to come to a version
// the base has all of, or nothing is said.

import (
	"context"
	"slices"
	"strings"
	"time"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/page"
)

// MergedFrom is whose changes a merge brought in. Email is what the commit has:
// it is for the host to tell accounts and people apart, and no answer of the
// API may carry it.
type MergedFrom struct {
	// Changes are the others', newest first, at most one for each address.
	Changes []MergedChange
	// Self: changes of the saver's own, made elsewhere, are among them.
	Self bool
	// At is the time of the newest change, the saver's own included.
	At time.Time
	// Outside: the space follows or synchronizes with a repository, so an
	// address in a commit may be anybody's writing.
	Outside bool
}

// MergedChange is the newest merged change of one author.
type MergedChange struct {
	Name, Email string
	At          time.Time
}

// mergedWindow bounds the commits of the space looked at (a variable for the
// tests).
var mergedWindow = 200

const (
	// mergedRenames bounds the files read to find the name a page had before.
	mergedRenames = 5
	// keptAnchors bounds the bases in no commit whose anchors are remembered.
	keptAnchors = 1000
)

// anchor remembers that a text kept as a base, at rev, has all the file had at
// revs: it is in no commit, so the history does not say where it stands.
func (b *mergeBases) anchor(id, rev string, revs ...string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.anchors == nil || len(b.anchors) >= keptAnchors {
		b.anchors = map[string][]string{}
	}
	b.anchors[id+"-"+rev] = revs
}

func (b *mergeBases) anchored(id, rev string) []string {
	b.mu.Lock()
	defer b.mu.Unlock()
	return b.anchors[id+"-"+rev]
}

// pendingAuthor is who changed rel last, when that is not committed yet, and
// the path the file had at the last commit when it has moved since.
func (c *committer) pendingAuthor(rel string) (by Author, from string, ok bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	by, ok = c.paths[rel]
	return by, c.moves[rel], ok
}

// mergedFrom is whose changes page id's file, at rel and rev cur, has that the
// text at baseRev does not, for a save by by. nil when it is not known.
func (s *Space) mergedFrom(by Author, id, rel, cur, baseRev string, mtime time.Time) *MergedFrom {
	if s.cm == nil {
		return nil
	}
	stop := append([]string{baseRev}, s.mb.anchored(id, baseRev)...)
	if slices.Contains(stop, cur) {
		return nil
	}
	repo, err := s.cm.git.versions()
	if err != nil {
		return nil
	}
	self, _ := s.cm.git.identities(by)
	f := &MergedFrom{Outside: s.Syncs() || s.rem.Load() != nil}
	seen := map[string]bool{}
	add := func(name, email string, at time.Time) {
		key := strings.ToLower(email)
		own := key == strings.ToLower(self.Email)
		if !own && email == s.cm.git.email {
			return // the service's own writing is nobody's change
		}
		if f.At.IsZero() {
			f.At = at
		}
		switch {
		case own: // also where nobody is named and the service is the author
			f.Self = true
		case !seen[key]:
			seen[key] = true
			f.Changes = append(f.Changes, MergedChange{Name: name, Email: email, At: at})
		}
	}

	ctx, cancel := context.WithTimeout(s.ctx, baseReadTime)
	defer cancel()
	pending, from, isPending := s.cm.pendingAuthor(rel)
	commits, err := repo.Recent(ctx, mergedWindow)
	if err != nil {
		s.log.Warn("could not read who made the changes a save is merged with", "error", err)
		return nil
	}
	path := rel
	if isPending {
		a, _ := s.cm.git.identities(pending)
		add(a.Name, a.Email, mtime.UTC())
		if from != "" {
			path = from
		}
	}
	for _, c := range commits {
		i := slices.IndexFunc(c.Files, func(f gitstore.RecentFile) bool { return f.Path == path })
		if i < 0 {
			continue
		}
		file := c.Files[i]
		if file.Status == 'D' {
			continue
		}
		if slices.Contains(stop, file.NewID) {
			return f
		}
		before := file.OldID
		if file.Status == 'A' {
			// The page had another name, or this is where it was made.
			old, ok := renamedFrom(ctx, repo, id, stop, file, c.Files)
			if !ok {
				return nil
			}
			path, before = old.Path, old.OldID
		}
		if before != file.NewID {
			add(c.Author, c.Email, c.Time)
		}
		if slices.Contains(stop, before) {
			return f
		}
	}
	return nil // the base is further back than was looked, or in no commit
}

// renamedFrom is the file a commit deleted that added, at file, page id's file
// under another name.
func renamedFrom(ctx context.Context, repo gitstore.Versions, id string, stop []string, file gitstore.RecentFile, all []gitstore.RecentFile) (gitstore.RecentFile, bool) {
	var deleted []gitstore.RecentFile
	for _, f := range all {
		if f.Status != 'D' || !isPagePath(f.Path) {
			continue
		}
		if f.OldID == file.NewID || slices.Contains(stop, f.OldID) {
			return f, true
		}
		deleted = append(deleted, f)
	}
	if len(deleted) == 0 || len(deleted) > mergedRenames {
		return gitstore.RecentFile{}, false
	}
	ids := make([]string, len(deleted))
	for i, f := range deleted {
		ids[i] = f.OldID
	}
	blobs, err := repo.ReadBlobsByID(ctx, ids)
	if err != nil {
		return gitstore.RecentFile{}, false
	}
	for _, f := range deleted {
		if page.Parse(blobs[f.OldID]).Meta().ID() == id {
			return f, true
		}
	}
	return gitstore.RecentFile{}, false
}
