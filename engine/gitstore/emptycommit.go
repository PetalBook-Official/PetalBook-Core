package gitstore

import (
	"context"
	"errors"
)

// CommitEmpty makes a commit with the tree of HEAD on top of HEAD: a change
// that had nothing to write, and that its commit still has to name. The index
// and the work tree stay as they are.
func (r *Repo) CommitEmpty(ctx context.Context, message string, author, committer Identity) (string, error) {
	if what, err := r.Busy(ctx); err != nil {
		return "", err
	} else if what != "" {
		return "", &BusyError{what}
	}
	head, tree, err := r.headAndTree(ctx)
	if err != nil {
		return "", err
	}
	if head == "" {
		return "", errors.New("no commit to build on")
	}
	args, err := commitTreeArgs(tree, head)
	if err != nil {
		return "", err
	}
	env := []string{
		"GIT_AUTHOR_NAME=" + author.Name, "GIT_AUTHOR_EMAIL=" + author.Email,
		"GIT_COMMITTER_NAME=" + committer.Name, "GIT_COMMITTER_EMAIL=" + committer.Email,
	}
	commit, err := r.gitIn(ctx, env, []byte(message+"\n"), args...)
	if err != nil {
		return "", err
	}
	if args, err = advanceHeadArgs(commit, head); err != nil {
		return "", err
	}
	if _, err := r.git(ctx, args...); err != nil {
		return "", err
	}
	return commit, nil
}
