package gitstore

// Starting again: the history of a partial clone cannot be pushed to another
// repository when contents of old versions are missing and the repository that
// had them is gone. The current version can: as the first commit of a new
// history.

import (
	"context"
	"errors"
	"fmt"
)

// NotWholeError: files of the current version whose contents the clone lacks.
type NotWholeError struct{ Paths []string }

func (e *NotWholeError) Error() string {
	return fmt.Sprintf("the contents of %d files of the current version are not here", len(e.Paths))
}

// ErrBranchThere: the repository has the branch already.
var ErrBranchThere = errors.New("the repository has the branch already")

// CommitTreeOn makes a commit with the given tree on top of parent ("" for a
// first commit). No ref names it, and the index and the work tree stay as they
// are.
func (r *Repo) CommitTreeOn(ctx context.Context, tree, parent, message string, author, committer Identity) (string, error) {
	args, err := commitTreeArgs(tree, parent)
	if err != nil {
		return "", err
	}
	env := []string{
		"GIT_AUTHOR_NAME=" + author.Name, "GIT_AUTHOR_EMAIL=" + author.Email,
		"GIT_COMMITTER_NAME=" + committer.Name, "GIT_COMMITTER_EMAIL=" + committer.Email,
	}
	return r.gitIn(ctx, env, []byte(message+"\n"), args...)
}

// BeginAgain pushes the version HEAD is at to the branch of the repository at
// url, as the first commit of a new history, and returns that commit. The clone
// is only read: what it follows and where its branch is do not change (dir is a
// scratch repository, see Scratch; the caller removes it). pushing, which may be
// nil, is told the commit before anything is sent.
//
// Refused before anything is sent: *NotWholeError when a file of the version is
// not here, ErrBranchThere when the repository has the branch.
func (r *Repo) BeginAgain(ctx context.Context, dir, url, branch, message string, author, committer Identity, pushing func(commit string) error) (string, error) {
	head, tree, err := r.headAndTree(ctx)
	if err != nil {
		return "", err
	}
	if head == "" {
		return "", errors.New("no commit to begin again from")
	}
	if err := r.wholeAt(ctx, head); err != nil {
		return "", err
	}
	s, err := r.Scratch(ctx, dir)
	if err != nil {
		return "", err
	}
	if err := s.SetRemote(ctx, url); err != nil {
		return "", err
	}
	has, err := s.HasBranch(ctx, branch)
	if err != nil {
		return "", err
	}
	if has {
		return "", ErrBranchThere
	}
	commit, err := s.CommitTreeOn(ctx, tree, "", message, author, committer)
	if err != nil {
		return "", err
	}
	if err := s.SetHead(ctx, commit); err != nil {
		return "", err
	}
	if pushing != nil {
		if err := pushing(commit); err != nil {
			return "", err
		}
	}
	return commit, s.Push(ctx, branch)
}

// wholeAt is a *NotWholeError when the clone lacks the contents of a file of the commit.
func (r *Repo) wholeAt(ctx context.Context, commit string) error {
	missing, err := r.MissingForMove(ctx, "", commit)
	if err != nil || len(missing) == 0 {
		return err
	}
	lacks := make(map[string]bool, len(missing))
	for _, id := range missing {
		lacks[id] = true
	}
	es, err := r.ListTree(ctx, commit)
	if err != nil {
		return err
	}
	e := &NotWholeError{}
	for _, f := range es {
		if lacks[f.ID] {
			e.Paths = append(e.Paths, f.Path)
		}
	}
	return e
}
