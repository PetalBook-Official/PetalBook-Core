package space

import (
	"context"
	"encoding/json"
	"errors"
	"io/fs"
	"log/slog"
	"maps"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/merge"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/internal/osfile"
)

// An apply of a local space commits before its files take their places. When a
// crash comes in between, the next start puts them there, as for every other
// transaction; but where one was changed by hand before that start, the replay
// leaves the file alone. Here the change is accepted already: its commit names
// it, and the device never sends it again. So it is made once more, on what the
// disk has now: the change by hand is the space's side of the merge. The same
// goes for an apply whose files could not be written once it was committed.
//
// Nothing of it is left out. A file whose place something else took meanwhile
// gets another name, or the folder above. What came of it is kept for the
// device, which asks for the answer it never got (lateOutcome). And if the
// change cannot be finished now (Git is busy, the disk is full), the journal
// holds it, whatever is saved in the meantime, and it is tried again before the
// next change and at the next start.

// lateApply is such an apply.
type lateApply struct {
	tx             uint64 // of the journal
	frames         int    // how many follow its "x"
	by             Author
	change, commit string
	files          []jrec // its "p" records
}

// lateApplies takes the applies an earlier run committed, and whose files the
// replay could not all put in their places, out of the records of the journal.
// committed are the other applies that were committed, for the replay to fail
// on after all.
func lateApplies(ctx context.Context, repo gitstore.Repository, root string, recs []jrec, log *slog.Logger) (late []lateApply, committed map[uint64]lateApply, rest []jrec) {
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
		return nil, nil, recs
	}
	names := newDirNames(root, osOps())
	of := map[uint64]*lateApply{}
	off := map[uint64]bool{}
	committed = map[uint64]lateApply{}
	for _, r := range recs {
		if change[r.Tx] == "" {
			continue
		}
		switch r.Op {
		case "x":
			of[r.Tx] = &lateApply{tx: r.Tx, frames: r.N, by: r.author(), change: change[r.Tx]}
		case "p":
			if l := of[r.Tx]; l != nil {
				l.files = append(l.files, r)
				off[r.Tx] = off[r.Tx] || !replayable(names, r)
			}
		}
	}
	for tx, l := range of {
		commit, err := findApplied(ctx, repo, l.change, "", repo.Head(ctx))
		if err != nil {
			log.Error("could not look whether a change was committed", "change", l.change, "error", err)
		}
		if commit == "" {
			continue
		}
		l.commit = commit
		if off[tx] {
			late = append(late, *l)
		} else {
			committed[tx] = *l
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
	return late, committed, rest
}

// replayable reports whether the file of a "p" record is what it was before the
// change or what the change makes it. A link on the way, or in the place of the
// file, is neither: the replay would write through it.
func replayable(names *dirNames, r jrec) bool {
	if fi, blocked, err := lstatIn(names.root, r.Path); err != nil && !errors.Is(err, fs.ErrNotExist) || blocked != "" || fi != nil && !fi.Mode().IsRegular() {
		return false
	}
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

// finishLate finishes the late applies, in their order, up to one that cannot
// be: that and those after it stay for the next time, a while from now. Under mu.
func (s *Space) finishLate() {
	if len(s.late) == 0 || time.Now().Before(s.lateNext) {
		return
	}
	for len(s.late) > 0 {
		l := s.late[0]
		if err := s.finishApply(l); err != nil {
			s.log.Error("a change that was accepted could not be finished; it is tried again, and its text is in the history",
				"change", l.change, "commit", l.commit, "error", err)
			s.lateNext = time.Now().Add(10 * time.Second)
			return
		}
		s.late = s.late[1:]
	}
}

// finishApply makes a late apply on what the disk has now, as a commit that
// follows the one that names the change. It runs while the space opens, also
// behind a gate that refuses changes: this one was let in. Under mu.
//
// The contents come from Git, which has all the change wrote. What a file was
// before it, Git has unless that was a change made by hand, and then the text
// of the commit before stands for it: what was changed by hand since is on both
// sides of the merge.
func (s *Space) finishApply(l lateApply) error {
	ctx := s.ctx
	repo, err := s.cm.git.git()
	if err != nil {
		return err
	}
	var want []string
	for _, r := range l.files {
		if isPagePath(r.Path) && r.Rev != "" {
			want = append(want, r.Rev)
		}
	}
	texts, err := repo.ReadBlobsByID(ctx, uniq(want))
	if err != nil {
		return err
	}
	changes := make([]PathChange, 0, len(l.files))
	was := map[string][]byte{} // by path
	for _, r := range l.files {
		c := PathChange{File: ApplyFile{Path: r.Path, Delete: r.Rev == ""}, WasBlob: r.Old}
		if !isPagePath(r.Path) {
			changes = append(changes, c)
			continue
		}
		if r.Rev != "" {
			c.File.Data = texts[r.Rev]
			c.File.Page = page.Parse(c.File.Data).Meta().ID()
		}
		if r.Old != "" {
			got, err := repo.ReadBlobsByID(ctx, []string{r.Old})
			text, ok := got[r.Old]
			if err != nil {
				ok = false
				if parent := repo.CommitOf(ctx, l.commit+"^"); parent != "" {
					text, _, err = repo.ReadBlob(ctx, parent, r.Path)
					ok = err == nil
				}
			}
			if ok {
				was[r.Path], c.WasPage = text, page.Parse(text).Meta().ID()
			} else {
				c.WasBlob = "" // both sides made it: what differs is kept twice
			}
		}
		if c.WasBlob != "" || !c.File.Delete {
			changes = append(changes, c)
		}
	}
	rev := map[string]string{}
	for _, r := range l.files {
		rev[r.Path] = r.Rev
	}
	var files []*applyFile
	for _, in := range FilesOfPaths(l.commit, changes) {
		f := &applyFile{ApplyFile: in}
		if f.Base != nil {
			f.from, f.was, f.wasText = f.Base.Path, f.Base.Blob, was[f.Base.Path]
		}
		f.page = f.Page != "" || !f.Delete && isPagePath(f.Path)
		if !f.Delete {
			f.blob = rev[f.Path]
			if !f.page {
				f.read = func() ([]byte, error) {
					data, _, err := repo.ReadBlob(ctx, l.commit, f.Path)
					return data, err
				}
			}
		}
		files = append(files, f)
	}

	defer s.forgetAssetsDir()
	_, err = mutateLocal(s, l.by, func(tx *txn) (struct{}, error) {
		if err := s.cm.FlushChange(); err != nil {
			return struct{}{}, err
		}
		pl := s.newApplyPlan(files, nil)
		pl.late = true
		if err := pl.make(); err != nil {
			return struct{}{}, err
		}
		if err := pl.keepAsOnDisk(ctx, repo, repo.Head(ctx)); err != nil {
			return struct{}{}, err
		}
		// Before anything is written: after a crash in between, the next start
		// finds the files there and no conflict.
		if len(pl.conflicts)+len(pl.fileConflicts) > 0 {
			if err := s.keepOutcome(applyOutcome{l.change, pl.conflicts, pl.fileConflicts}); err != nil {
				return struct{}{}, err
			}
		}
		if len(pl.writes)+len(pl.removes)+len(pl.goneInGit) == 0 {
			return struct{}{}, nil
		}
		_, err := s.writeApply(ctx, tx, repo, pl, applyMessage(pl, "", "", nil))
		if err == nil && pl.unplaced {
			err = errors.New("its files could not be written")
		}
		return struct{}{}, err
	})
	if err != nil {
		return err
	}
	s.cm.finished(l.tx)
	s.log.Info("finished a change whose files were changed outside before it was in place", "change", l.change, "commit", l.commit)
	return nil
}

// keepAsOnDisk has Git and the disk agree about the files that took part and
// that the plan leaves as they are: a page that was given another name would else
// be in Git twice, and a page somebody changed by hand to just what the device
// sends would be in Git as it was before. A file goes to Git as the disk has it,
// and a path with no file goes from Git. Of a late change, a page found
// elsewhere goes there only when Git does not have it: its text is somebody's
// edit, for a commit of its own.
func (pl *applyPlan) keepAsOnDisk(ctx context.Context, repo gitstore.Repository, head string) error {
	planned := map[string]bool{}
	for _, w := range pl.writes {
		planned[w.rel] = true
	}
	for _, r := range pl.removes {
		planned[r.rel] = true
	}
	wrote := map[string]string{}
	for _, f := range pl.files {
		if f.from != "" {
			wrote[f.from] = ""
		}
	}
	for _, f := range pl.files {
		if !f.Delete {
			wrote[f.Path] = f.blob
		}
	}
	var paths []string
	for _, p := range slices.Sorted(maps.Keys(pl.now)) {
		if blob, ok := wrote[p]; !planned[p] && !(pl.late && ok && pl.now[p].blob == blob) {
			paths = append(paths, p)
		}
	}
	if len(paths) == 0 || head == "" {
		return nil
	}
	in, err := blobsAt(ctx, repo, head, paths)
	if err != nil {
		return err
	}
	for _, p := range paths {
		n, had := pl.now[p], in[p]
		_, ok := wrote[p]
		switch {
		case had == n.blob, pl.late && !ok && n.blob != "" && had != "":
		case n.blob == "":
			pl.goneInGit = append(pl.goneInGit, p)
		default:
			abs := filepath.Join(pl.s.root, filepath.FromSlash(p))
			pl.writes = append(pl.writes, applyWrite{rel: p, old: n.blob, blob: n.blob,
				from: &applyFile{ApplyFile: ApplyFile{Path: p, File: abs}}})
		}
	}
	return nil
}

// applyOutcome is what a late apply came to where that is not what the device
// sent.
type applyOutcome struct {
	Change        string
	Conflicts     []merge.Conflict
	FileConflicts []FileConflict
}

// maxOutcomes is how many are kept, the latest: each is of a crash.
const maxOutcomes = 100

func (s *Space) outcomesPath() string { return filepath.Join(s.stateDir, "late-changes.json") }

// outcomes are those kept; a file that cannot be read has none.
func (s *Space) outcomes() (out []applyOutcome) {
	data, err := osfile.ReadFile(s.outcomesPath())
	if err == nil {
		err = json.Unmarshal(data, &out)
	}
	if err != nil {
		if !errors.Is(err, fs.ErrNotExist) {
			s.log.Error("what became of changes that were finished late cannot be read", "error", err)
		}
		return nil
	}
	return out
}

// lateOutcome is what the change came to, if it was finished late and not all
// of it is as the device sent it. Under mu.
func (s *Space) lateOutcome(change string) (applyOutcome, bool) {
	for _, o := range s.outcomes() {
		if o.Change == change {
			return o, true
		}
	}
	return applyOutcome{}, false
}

func (s *Space) keepOutcome(o applyOutcome) error {
	if j := s.cm.j; j != nil && j.guard != nil {
		if err := j.guard(); err != nil {
			return err
		}
	}
	all := slices.DeleteFunc(s.outcomes(), func(had applyOutcome) bool { return had.Change == o.Change })
	all = append(all, o)
	data, err := json.Marshal(all[max(0, len(all)-maxOutcomes):])
	if err != nil {
		return err
	}
	return writeAtomic(s.outcomesPath(), data)
}
