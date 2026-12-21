package gitstore

// What a whole-site backup needs of Git. The backup copies a repository's object
// files itself; Git is asked for the refs and HEAD when it copies, and, when it
// restores, to make the repository, read the configuration that was copied, make
// the refs, set HEAD and check that every object a ref reaches is there. Every
// command is built or checked in safegit.go.

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
)

// RefSnapshot is a repository's refs and HEAD at one moment.
type RefSnapshot struct {
	// Refs are the names and object ids of every ref, sorted by name.
	Refs [][2]string
	// HeadRef is the ref HEAD names, "" when HEAD is detached.
	HeadRef string
	// HeadOID is what HEAD resolves to; "" for a branch that has no commit yet.
	HeadOID string
}

// snapshotTries bounds how often SnapshotRefs reads again when HEAD moves to
// another branch while it reads.
const snapshotTries = 5

// SnapshotRefs reads the refs and HEAD. Dir may be a work tree or a git
// directory (bare or the .git of a work tree). HEAD is taken from the refs read,
// so that the two agree when a commit lands in between; the branch HEAD names is
// read before and after the refs, and the refs read again when it changed (a
// checkout of a branch made in between), so that HeadRef is one of Refs.
func (r *Repo) SnapshotRefs(ctx context.Context) (RefSnapshot, error) {
	for range snapshotTries {
		before, beforeErr := r.git(ctx, "symbolic-ref", "-q", "HEAD")
		snap, err := r.readRefs(ctx)
		if err != nil {
			return snap, err
		}
		after, afterErr := r.git(ctx, "symbolic-ref", "-q", "HEAD")
		if before != after || (beforeErr == nil) != (afterErr == nil) {
			continue
		}
		if afterErr != nil {
			// Detached: HEAD is a commit id of its own.
			oid, err := r.git(ctx, "rev-parse", "--verify", "--quiet", "HEAD")
			if err != nil {
				return snap, fmt.Errorf("HEAD names nothing: %w", err)
			}
			if oid == "" {
				return snap, errors.New("HEAD names nothing")
			}
			snap.HeadOID = oid
			return snap, nil
		}
		snap.HeadRef = after
		for _, ref := range snap.Refs {
			if ref[0] == after {
				snap.HeadOID = ref[1]
			}
		}
		// An unborn branch is HEAD only of a repository that has no ref yet.
		if snap.HeadOID == "" && len(snap.Refs) > 0 {
			return snap, fmt.Errorf("HEAD names %s, which is not among the refs read", after)
		}
		return snap, nil
	}
	return RefSnapshot{}, fmt.Errorf("HEAD kept moving while the refs were read (%d tries)", snapshotTries)
}

// readRefs reads every ref, sorted by name.
func (r *Repo) readRefs(ctx context.Context) (RefSnapshot, error) {
	var snap RefSnapshot
	out, err := r.git(ctx, "for-each-ref", "--format=%(objectname) %(refname)")
	if err != nil {
		return snap, err
	}
	for _, line := range strings.Split(out, "\n") {
		if line == "" {
			continue
		}
		oid, name, ok := strings.Cut(line, " ")
		if !ok {
			return snap, fmt.Errorf("unexpected line from for-each-ref: %q", line)
		}
		snap.Refs = append(snap.Refs, [2]string{name, oid})
	}
	sort.Slice(snap.Refs, func(i, j int) bool { return snap.Refs[i][0] < snap.Refs[j][0] })
	return snap, nil
}

// RestoreConfig keeps the settings of a copied repository configuration that a
// restore may keep (safeConfigKey) in this repository's own, which Init has made.
func (r *Repo) RestoreConfig(ctx context.Context, copied []byte) error {
	l, err := r.Layout(ctx)
	if err != nil {
		return err
	}
	file := filepath.Join(l.GitDir, copiedConfigName)
	if err := os.WriteFile(file, copied, 0o600); err != nil {
		return err
	}
	defer os.Remove(file)
	args, err := configListArgs(file)
	if err != nil {
		return err
	}
	out, err := r.run(ctx, Cmd{Args: args})
	if err != nil {
		return fmt.Errorf("the copied git config is not readable: %w", err)
	}
	for _, rec := range strings.Split(out, "\x00") {
		if rec == "" {
			continue
		}
		key, value, _ := strings.Cut(rec, "\n")
		set, err := configSetArgs(key, value)
		if err != nil {
			continue // a key a restore does not keep
		}
		if _, err := r.git(ctx, set...); err != nil {
			return err
		}
	}
	return nil
}

// restoredHeadRef is the ref a restore makes for a detached HEAD that no
// restored ref points at; it keeps that commit reachable.
const restoredHeadRef = "refs/petalbook/restored-head"

// RestoreRefs makes the refs of snap, none of which may exist yet, and sets HEAD
// as it was. The objects must be in the repository. Every write of HEAD either
// points it at a ref or detaches it from a named old value: a detached HEAD is
// pointed at a ref at its commit, then detached there. When no ref of snap is
// at that commit, restoredHeadRef (or, when snap has that name, a numbered one)
// is made for it.
func (r *Repo) RestoreRefs(ctx context.Context, snap RefSnapshot) error {
	refs := snap.Refs
	via := ""
	if snap.HeadRef == "" && snap.HeadOID != "" {
		names := map[string]bool{}
		for _, ref := range refs {
			names[ref[0]] = true
			if ref[1] == snap.HeadOID && via == "" {
				via = ref[0]
			}
		}
		if via == "" {
			via = restoredHeadRef
			for i := 1; names[via]; i++ {
				via = fmt.Sprintf("%s-%d", restoredHeadRef, i)
			}
			refs = append(append([][2]string(nil), refs...), [2]string{via, snap.HeadOID})
		}
	}
	if len(refs) > 0 {
		in, err := createRefsInput(refs)
		if err != nil {
			return err
		}
		if _, err := r.gitIn(ctx, nil, in, createRefsArgs()...); err != nil {
			return err
		}
	}
	switch {
	case snap.HeadRef != "":
		args, err := setHeadArgs(snap.HeadRef)
		if err != nil {
			return err
		}
		_, err = r.git(ctx, args...)
		return err
	case via != "":
		args, err := setHeadArgs(via)
		if err != nil {
			return err
		}
		detach, err := detachHeadArgs(snap.HeadOID)
		if err != nil {
			return err
		}
		if _, err := r.git(ctx, args...); err != nil {
			return err
		}
		_, err = r.git(ctx, detach...)
		return err
	}
	return nil
}

// CheckConnectivity fails when an object that a ref reaches is missing.
func (r *Repo) CheckConnectivity(ctx context.Context) error {
	_, err := r.git(ctx, "fsck", "--connectivity-only", "--no-dangling")
	return err
}
