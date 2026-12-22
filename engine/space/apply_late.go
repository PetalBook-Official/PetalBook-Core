package space

import (
	"context"
	"errors"
	"io/fs"
	"log/slog"
	"path/filepath"
	"slices"
	"strings"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/internal/osfile"
)

// An apply of a local space commits before its files take their places. When a
// crash comes in between, the next start puts them there, as for every other
// transaction; but where one was changed by hand before that start, the replay
// leaves the file alone. Here the change is accepted already: its commit names
// it, and the device never sends it again. So it is made once more, on what the
// disk has now: the change by hand is the space's side of the merge.

// lateApply is such an apply.
type lateApply struct {
	tx             uint64 // of the journal
	by             Author
	change, commit string
	files          []jrec // its "p" records
}

// lateApplies takes the applies an earlier run committed, and whose files the
// replay could not all put in their places, out of the records of the journal.
func lateApplies(ctx context.Context, repo gitstore.Store, root string, recs []jrec, log *slog.Logger) (late []lateApply, rest []jrec) {
	change := map[uint64]string{}
	for _, r := range recs {
		if r.Op == "m" && r.To == "" {
			if _, id, ok := strings.Cut(r.Text, "\n"+OfflineTrailer+": "); ok && changeRe.MatchString(id) {
				change[r.Tx] = id
			}
		}
	}
	for _, r := range recs {
		if r.Op == "a" || r.Op == "k" {
			delete(change, r.Tx)
		}
	}
	if len(change) == 0 {
		return nil, recs
	}
	names := newDirNames(root, osOps())
	of := map[uint64]*lateApply{}
	off := map[uint64]bool{}
	for _, r := range recs {
		if change[r.Tx] == "" {
			continue
		}
		switch r.Op {
		case "x":
			of[r.Tx] = &lateApply{tx: r.Tx, by: r.author(), change: change[r.Tx]}
		case "p":
			if l := of[r.Tx]; l != nil {
				l.files = append(l.files, r)
				off[r.Tx] = off[r.Tx] || !replayable(names, r)
			}
		}
	}
	for tx, l := range of {
		if !off[tx] {
			continue
		}
		commit, err := findApplied(ctx, repo, l.change, "", repo.Head(ctx))
		if err != nil {
			log.Error("could not look whether a change was committed", "change", l.change, "error", err)
		}
		if commit != "" {
			l.commit = commit
			late = append(late, *l)
		}
	}
	for _, r := range recs {
		taken := false
		for _, l := range late {
			taken = taken || r.Tx == l.tx
		}
		if !taken {
			rest = append(rest, r)
		}
	}
	return late, rest
}

// replayable reports whether the file of a "p" record is what it was before the
// change or what the change makes it.
func replayable(names *dirNames, r jrec) bool {
	data, err := osfile.ReadFile(filepath.Join(names.root, filepath.FromSlash(r.Path)))
	cur := ""
	switch {
	case err == nil:
		is, err := names.spelled(r.Path)
		if err != nil {
			return false
		}
		if is {
			cur = page.Rev(data)
		}
	case !errors.Is(err, fs.ErrNotExist):
		return false
	}
	return cur == r.Old || cur == r.Rev
}

// finishApply makes a late apply on what the disk has now, as a commit that
// follows the one that names the change. It runs while the space opens, also
// behind a gate that refuses changes: this one was let in.
//
// The contents come from Git, which has all the change wrote. What a file was
// before it, Git has unless that was a change made by hand, and then the text
// of the commit before stands for it: what was changed by hand since is on both
// sides of the merge.
func (s *Space) finishApply(l lateApply) error {
	ctx, repo := s.ctx, s.cm.git.r()
	files := make([]*applyFile, 0, len(l.files))
	var want []string
	for _, r := range l.files {
		f := &applyFile{ApplyFile: ApplyFile{Path: r.Path, BaseBlob: r.Old, Delete: r.Rev == ""}, page: isPagePath(r.Path), blob: r.Rev}
		if f.page && !f.Delete {
			want = append(want, r.Rev)
		}
		files = append(files, f)
	}
	texts, err := repo.ReadBlobsByID(ctx, uniq(want))
	if err != nil {
		return err
	}
	bases := map[string][]byte{}
	for _, f := range files {
		switch {
		case f.page && !f.Delete:
			f.Data = texts[f.blob]
			f.ID = page.Parse(f.Data).Meta().ID()
		case !f.page && !f.Delete:
			commit, p := l.commit, f.Path
			f.read = func() ([]byte, error) {
				data, _, err := repo.ReadBlob(ctx, commit, p)
				return data, err
			}
		}
		if !f.page || f.BaseBlob == "" || bases[f.BaseBlob] != nil {
			continue
		}
		got, err := repo.ReadBlobsByID(ctx, []string{f.BaseBlob})
		if err == nil {
			bases[f.BaseBlob] = got[f.BaseBlob]
			continue
		}
		if parent := repo.CommitOf(ctx, l.commit+"^"); parent != "" {
			if data, _, err := repo.ReadBlob(ctx, parent, f.Path); err == nil {
				bases[f.BaseBlob] = data
				continue
			}
		}
		f.BaseBlob = "" // both sides made it: what differs is kept twice
	}

	s.mu.Lock()
	defer s.mu.Unlock()
	defer s.forgetAssetsDir()
	_, err = mutateLocal(s, l.by, func(tx *txn) (struct{}, error) {
		if err := s.cm.FlushChange(); err != nil {
			return struct{}{}, err
		}
		pl := s.newApplyPlan(files, bases)
		for err := pl.make(); err != nil; err = pl.make() {
			// What is in the way of a file is left there: the others are made.
			var no *ApplyError
			if !errors.As(err, &no) {
				return struct{}{}, err
			}
			rest := slices.DeleteFunc(slices.Clone(pl.files), func(f *applyFile) bool { return f.Path == no.Path })
			if len(rest) == len(pl.files) {
				return struct{}{}, err
			}
			s.log.Error("a file of a change that was accepted cannot be written; its text is in the history",
				"path", no.Path, "change", l.change, "commit", l.commit, "error", err)
			pl = s.newApplyPlan(rest, bases)
		}
		if err := pl.keepAsOnDisk(ctx, repo, repo.Head(ctx)); err != nil {
			return struct{}{}, err
		}
		if len(pl.writes)+len(pl.removes) == 0 {
			return struct{}{}, nil
		}
		_, err := s.writeApply(ctx, tx, repo, pl, applyMessage(pl, ""))
		return struct{}{}, err
	})
	if err != nil {
		return err
	}
	if s.cm.j.has(l.tx) {
		s.cm.AbortAll([]uint64{l.tx}) // done with
	}
	s.log.Info("finished a change whose files were changed outside before it was in place", "change", l.change, "commit", l.commit)
	return nil
}

// keepAsOnDisk adds to the plan the files of the change that stay as the disk
// has them where the commit has something else, so that Git and the disk agree:
// a page that was given another name would else be in Git twice.
func (pl *applyPlan) keepAsOnDisk(ctx context.Context, repo gitstore.Store, head string) error {
	planned := map[string]bool{}
	for _, w := range pl.writes {
		planned[w.rel] = true
	}
	for _, r := range pl.removes {
		planned[r.rel] = true
	}
	for _, f := range pl.files {
		n := pl.now[f.Path]
		if n.blob == "" || n.blob == f.blob || planned[f.Path] {
			continue
		}
		had, err := repo.BlobIDAt(ctx, head, f.Path)
		if err != nil && !errors.Is(err, gitstore.ErrNoSuchFile) {
			return err
		}
		if had == n.blob {
			continue
		}
		abs := filepath.Join(pl.s.root, filepath.FromSlash(f.Path))
		pl.writes = append(pl.writes, applyWrite{rel: f.Path, old: n.blob, blob: n.blob,
			from: &applyFile{ApplyFile: ApplyFile{Path: f.Path, File: abs}}})
	}
	return nil
}
