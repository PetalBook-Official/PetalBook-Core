package gitstore

import (
	"context"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// durable is the repository with every object its commands write flushed to
// the disk before they end. Git by itself leaves loose objects to the system,
// which is right for what the work tree still has; a commit that only a record
// in a database names has to be there after a power cut.
func (r *Repo) durable() *Repo {
	d := r.WithCredential(r.opt.Cred)
	d.flush = true
	return d
}

// flushArgs are the options before a command that writes loose objects, for
// durable.
var flushArgs = []string{"-c", "core.fsync=committed,loose-object"}

// CommitOn makes a commit whose tree is base's with the files taken out and
// put, and whose parent is base, and returns its id. HEAD, the index and the
// work tree do not move, and no ref names the commit. Its objects are on the
// disk when it returns. The contents put by their ids need not be here.
func (r *Repo) CommitOn(ctx context.Context, base string, put map[string]MergePut, remove []string, message string, author, committer Identity) (string, error) {
	if !commitRe.MatchString(base) {
		return "", errors.New("not a commit id")
	}
	tree := r.TreeOf(ctx, base)
	if tree == "" {
		return "", errors.New("the commit to build on has no tree")
	}
	d := r.durable()
	changes := make(map[string]pathChange, len(put)+len(remove))
	for _, p := range remove {
		if !validTreePath(p) {
			return "", errors.New("unusable path")
		}
		changes[p] = pathChange{}
	}
	for p, f := range put {
		if !validTreePath(p) {
			return "", errors.New("unusable path")
		}
		id := f.ID
		if id == "" {
			var err error
			if id, err = d.gitIn(ctx, nil, f.Data, "hash-object", "-w", "--no-filters", "--stdin"); err != nil {
				return "", err
			}
		}
		if !hexRe.MatchString(id) {
			return "", errors.New("not an object id")
		}
		mode := f.Mode
		if mode == "" {
			mode = "100644"
		}
		changes[p] = pathChange{id: id, mode: mode}
	}
	if len(tree) != 40 {
		return "", errors.New("the repository is of another object format")
	}
	if len(changes) > 0 {
		b, err := r.buildTrees(ctx, tree, sortedPaths(changes), changes)
		if errors.Is(err, errNotHere) {
			return "", errors.New("the change would leave nothing in the space")
		} else if err != nil {
			return "", err
		}
		if b.root != tree {
			if err := d.writeTrees(ctx, b); err != nil {
				return "", err
			}
		}
		tree = b.root
	}
	args, err := commitTreeArgsN(tree, base)
	if err != nil {
		return "", err
	}
	env := []string{
		"GIT_AUTHOR_NAME=" + author.Name, "GIT_AUTHOR_EMAIL=" + author.Email,
		"GIT_COMMITTER_NAME=" + committer.Name, "GIT_COMMITTER_EMAIL=" + committer.Email,
	}
	return d.gitIn(ctx, env, []byte(message+"\n"), args...)
}

// UntrackedAll is Untracked with every file by its own name, also those of a
// folder that holds nothing else, and with the files that an ignore rule hides:
// everything in the folder that no commit has. A repository inside this one is
// one name that ends in "/".
func (r *Repo) UntrackedAll(ctx context.Context) ([]string, error) {
	out, err := r.run(ctx, Cmd{Args: []string{"status", "--porcelain", "-z", "--untracked-files=all", "--ignored"}})
	if err != nil {
		return nil, err
	}
	var files []string
	for _, rec := range strings.Split(out, "\x00") {
		if strings.HasPrefix(rec, "?? ") || strings.HasPrefix(rec, "!! ") {
			files = append(files, rec[3:])
		}
	}
	return files, nil
}

// StaleGitLocks removes the locks a git that is gone left in the repository
// (RemoveStaleLocks, with its rule on their age), and returns the locks of the
// index and of HEAD that are still there: while there is one, the work tree
// cannot be moved.
func (r *Repo) StaleGitLocks(ctx context.Context, now time.Time) (left []string, err error) {
	gd, err := r.absGitDir(ctx)
	if err != nil {
		return nil, err
	}
	if _, err := RemoveStaleLocks(gd, StaleLockAge, now); err != nil {
		return nil, err
	}
	for _, n := range []string{"index.lock", "HEAD.lock"} {
		if _, err := os.Lstat(filepath.Join(gd, n)); err == nil {
			left = append(left, n)
		}
	}
	return left, nil
}

// CatCheckedOut writes to w what a checkout would write to the file at path for
// the blob: its contents after the line ends and filters the attributes ask for.
func (r *Repo) CatCheckedOut(ctx context.Context, id, path string, w io.Writer) error {
	if !hexRe.MatchString(id) || !validTreePath(path) {
		return errors.New("not an object id or a usable path")
	}
	_, _, err := r.runner().Run(ctx, Cmd{Dir: r.opt.Dir, Args: []string{"cat-file", "--filters", "--path=" + path, id}, Stdout: w, AllowUnsafe: r.opt.AllowUnsafe})
	if err != nil {
		return &GitError{Sub: "cat-file", Err: err}
	}
	return nil
}

// CheckedIn are the blob ids the files at paths would be committed with as they
// are in the work tree: after the line ends and filters the attributes ask for.
// All must be regular files; one whose name has a line end is left out. Nothing
// is stored.
func (r *Repo) CheckedIn(ctx context.Context, paths []string) (map[string]string, error) {
	var in strings.Builder
	var asked []string
	for _, p := range paths {
		if !strings.ContainsAny(p, "\n\x00") {
			asked = append(asked, p)
			in.WriteString(p + "\n")
		}
	}
	if len(asked) == 0 {
		return nil, nil
	}
	out, err := r.gitIn(ctx, nil, []byte(in.String()), "hash-object", "--stdin-paths")
	if err != nil {
		return nil, err
	}
	ids := strings.Fields(out)
	if len(ids) != len(asked) {
		return nil, errors.New("hash-object did not answer for every file")
	}
	m := make(map[string]string, len(asked))
	for i, p := range asked {
		m[p] = ids[i]
	}
	return m, nil
}
