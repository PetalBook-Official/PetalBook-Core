package gitstore

import "context"

// Maintain packs the loose objects that commits leave behind. Commits are
// built with plumbing (commitChanges), which never makes Git pack anything, so
// without this a clone only grows in files: about 90 KB of loose objects per
// commit, and about 250 KB in a folder of 10 000 files.
//
// It runs three commands:
//
//	repack -d -q --geometric=2
//	                   packs the loose objects that a ref (or the index) reaches
//	                   into a new pack, and merges small packs so that each is at
//	                   least twice the size of the next (a few packs, never one per
//	                   run). Every object of a merged pack is kept; no -a, so
//	                   nothing unreachable is dropped.
//	prune-packed -q    deletes the loose copies of objects a pack now holds.
//	commit-graph write --reachable --split
//	                   a cache that makes walking the history cheaper. Split: a
//	                   run adds a layer for the commits made since the last one
//	                   and merges layers only when git's size rule says so (each
//	                   layer at least twice the one above), so a run costs what
//	                   the new commits cost, not the whole history.
//
// It never removes an object that is not in a pack, and it writes no ref and
// not the index: only new packs, the deletion of packs it merged and of loose
// objects a pack now holds, and the commit graph. That is why it needs no lock
// and may run alongside a commit, a fetch or a push of the same repository
// (the callers run it in the background). Git's own guarantees carry it:
// repack writes the new pack before deleting any old one, a reader that has a
// pack open keeps it, and a run that is killed leaves only temporary files
// (tmp_pack_*, commit-graph lock) and a repository that passes fsck. Cancel
// ctx to stop it.
//
// One thing a concurrent writer does see: repack -d and prune-packed remove
// each objects/xx directory they leave empty, and a git writing an object
// into that directory just then fails ("unable to create temporary file").
// Repo.run runs such a write again (lostObjectDir). mktree fails that way with
// exit status 0 (Repo.runOnce).
func (r *Repo) Maintain(ctx context.Context) error {
	for _, args := range maintainArgs() {
		if _, err := r.git(ctx, args...); err != nil {
			return err
		}
	}
	return nil
}
