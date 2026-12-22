package gitstore

import (
	"context"
	"errors"
	"fmt"
	"path"
	"sort"
	"strings"
)

// What a space needs to merge two copies of its history: the common ancestor,
// the contents of the files that differ (by blob id, in one process), whether
// some paths exist in a commit, and the merge commit itself.

// MergeBase is the best common ancestor of two commits, "" when their
// histories are unrelated.
func (r *Repo) MergeBase(ctx context.Context, a, b string) (string, error) {
	if !commitRe.MatchString(a) || !commitRe.MatchString(b) {
		return "", errors.New("not a commit id")
	}
	out, err := r.git(ctx, "merge-base", a, b)
	if err != nil {
		var ge *GitError
		if errors.As(err, &ge) && ge.ExitCode() == 1 {
			return "", nil
		}
		return "", err
	}
	if !commitRe.MatchString(out) {
		return "", fmt.Errorf("unexpected merge-base output %q", out)
	}
	return out, nil
}

// ReadBlobsByID reads the contents of blobs by their ids, in one command. An
// id the repository does not have is an error.
func (r *Repo) ReadBlobsByID(ctx context.Context, ids []string) (map[string][]byte, error) {
	out := make(map[string][]byte, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	for _, id := range ids {
		if !hexRe.MatchString(id) {
			return nil, fmt.Errorf("not an object id: %q", id)
		}
	}
	hs, err := r.readBlobs(ctx, ids, 0, true)
	if err != nil {
		return nil, err
	}
	for i, h := range hs {
		if !h.found {
			return nil, fmt.Errorf("%w: %s", ErrNoSuchFile, ids[i])
		}
		out[ids[i]] = h.full
	}
	return out, nil
}

// ExistingPaths says which of the paths a commit has a file for. Nothing is
// read but trees. (Git lists a folder as itself only when no path below it is
// asked for in the same command, so ask for files.)
func (r *Repo) ExistingPaths(ctx context.Context, commit string, paths []string) (map[string]bool, error) {
	if !commitRe.MatchString(commit) {
		return nil, errors.New("not a commit id")
	}
	have := map[string]bool{}
	const chunk = 100
	for i := 0; i < len(paths); i += chunk {
		part := paths[i:min(i+chunk, len(paths))]
		args := []string{"ls-tree", "-z", commit, "--"}
		for _, p := range part {
			if !validTreePath(p) {
				return nil, fmt.Errorf("unusable path %q", p)
			}
			args = append(args, p)
		}
		out, err := r.run(ctx, Cmd{Args: args})
		if err != nil {
			return nil, err
		}
		for _, rec := range strings.Split(out, "\x00") {
			if _, p, ok := strings.Cut(rec, "\t"); ok {
				have[p] = true
			}
		}
	}
	return have, nil
}

// MergePut is a file the merge commit has that the commit it is made on does
// not have as it is: Data is stored, or ID names a blob the repository has
// already. Mode is "" for an ordinary file.
type MergePut struct {
	ID   string
	Data []byte
	Mode string
}

// CommitMerge makes the commit that joins theirs to HEAD: its tree is HEAD's
// with the files taken out and put, its parents are HEAD and theirs (in that
// order). HEAD, the index and the work tree are moved to it, as a reset does:
// the caller has made sure no file of the work tree has changes that are not
// committed. Nothing is changed when the commit cannot be made. moving, when not
// nil, is told the commit before anything moves to it; its error stops the move.
func (r *Repo) CommitMerge(ctx context.Context, theirs string, put map[string]MergePut, remove []string, message string, author, committer Identity, moving func(commit string) error) (string, error) {
	r = r.durable() // moving may note the commit, and nothing else names it yet
	head := r.Head(ctx)
	if head == "" || !commitRe.MatchString(theirs) {
		return "", errors.New("a merge needs two commits")
	}
	tree := r.TreeOf(ctx, head)
	if tree == "" {
		return "", errors.New("the commit to merge into has no tree")
	}
	ids := map[string]string{}
	modes := map[string]string{}
	paths := make([]string, 0, len(put))
	for p := range put {
		paths = append(paths, p)
	}
	sort.Strings(paths)
	for _, p := range paths {
		for d := path.Dir(p); d != "."; d = path.Dir(d) {
			if _, ok := put[d]; ok { // the tree would hold one of the two only
				return "", fmt.Errorf("%q cannot be a file and the folder of %q", d, p)
			}
		}
		f := put[p]
		id := f.ID
		if id == "" {
			var err error
			if id, err = r.gitIn(ctx, nil, f.Data, "hash-object", "-w", "--no-filters", "--stdin"); err != nil {
				return "", err
			}
		}
		ids[p] = id
		if f.Mode != "" && f.Mode != "100644" {
			modes[p] = f.Mode
		}
	}
	// Takings-out first, then putting in: a file may take the name of a folder
	// that is going, and the other way round.
	var err error
	empty := false
	if len(remove) > 0 {
		if tree, empty, err = r.EditTree(ctx, tree, TreeEdit{Remove: remove}); err != nil {
			return "", err
		}
		if empty {
			tree = ""
		}
	}
	if len(ids) > 0 {
		if tree, empty, err = r.EditTree(ctx, tree, TreeEdit{Put: ids, Modes: modes}); err != nil {
			return "", err
		}
	}
	if empty || tree == "" {
		return "", errors.New("the merge would leave nothing in the space")
	}
	args, err := commitTreeArgsN(tree, head, theirs)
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
	if moving != nil {
		if err := moving(commit); err != nil {
			return "", err
		}
	}
	// Once begun it ends by itself, also when the caller's time is over.
	mctx, end := MoveContext(ctx)
	defer end()
	if err := r.ResetHard(mctx, commit); err != nil {
		return "", err
	}
	return commit, nil
}
