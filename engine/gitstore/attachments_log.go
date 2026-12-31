package gitstore

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
)

// What the removal of attachments needs of the history (engine/space,
// cleanup.go): when a file came into the space, which commits removed files on
// purpose, and the sizes of the contents that were removed. Each is one git
// command, whatever the number of files.

// AddedTimes says when the files below dir were added: for each, the time of
// the newest commit that added it (a file removed and added again is as old as
// its last adding). It is a walk of all of dir's history, one `git log`: not
// cut at a date, because Git stops a walk at the first commit older than the
// date and a commit made with a clock that is behind would hide the ones
// before it. A file the history never added (not committed yet) is not in the
// answer.
func (r *Repo) AddedTimes(ctx context.Context, dir string) (map[string]time.Time, error) {
	if dir == "" || strings.ContainsAny(dir, "\x00\n") || strings.HasPrefix(dir, "-") {
		return nil, fmt.Errorf("unusable folder %q", dir)
	}
	out := map[string]time.Time{}
	if r.Head(ctx) == "" {
		return out, nil
	}
	args := []string{"log", "--diff-filter=A", "--no-renames", "--name-only", "-z", "--no-color", "--format=%x01%ct"}
	args = append(args, "HEAD", "--", dir)
	text, err := r.run(ctx, Cmd{Args: args})
	if err != nil {
		return nil, err
	}
	// With -z, a commit is "\x01<time>", then its paths, each its own record
	// (the first one begins with the newline that ends the format).
	var at time.Time
	for _, tok := range strings.Split(text, "\x00") {
		if rest, ok := strings.CutPrefix(tok, "\x01"); ok {
			sec, err := strconv.ParseInt(rest, 10, 64)
			if err != nil {
				return nil, errors.New("unexpected git log output")
			}
			at = time.Unix(sec, 0).UTC()
			continue
		}
		p := strings.TrimPrefix(tok, "\n")
		if p == "" || at.IsZero() {
			continue
		}
		if _, seen := out[p]; !seen { // newest first: the first is the last adding
			out[p] = at
		}
	}
	return out, nil
}

// Removal is a file that a commit, found by its message, removed.
type Removal struct {
	Commit string
	Time   time.Time
	Author string
	// Path is the file's path, OldID the id of its contents before the commit.
	Path, OldID string
}

// Removals lists the files that commits removed below dir, newest commit
// first, for the commits whose message has a line that starts with marker (a
// trailer's key and colon). A commit that changed more than it removed lists
// only what it removed. One `git log` over the history, which only reads the
// messages and the trees; the caller keeps the commits it wants by time (a
// walk cut at a date would stop at a commit made with a clock that is behind).
func (r *Repo) Removals(ctx context.Context, dir, marker string) ([]Removal, error) {
	if dir == "" || strings.ContainsAny(dir, "\x00\n") || strings.HasPrefix(dir, "-") || marker == "" || strings.ContainsAny(marker, "\x00\n\\[]*.^$") {
		return nil, fmt.Errorf("unusable folder or marker")
	}
	if r.Head(ctx) == "" {
		return nil, nil
	}
	args := []string{"log", "--diff-filter=D", "--no-renames", "--raw", "--no-abbrev", "-z", "--no-color",
		"--grep=^" + marker, "--format=%x01%H%x00%ct%x00%an"}
	args = append(args, "HEAD", "--", dir)
	text, err := r.run(ctx, Cmd{Args: args})
	if err != nil {
		return nil, err
	}
	var out []Removal
	var cur Removal
	tok := strings.Split(text, "\x00")
	for i := 0; i < len(tok); i++ {
		t := tok[i]
		if rest, ok := strings.CutPrefix(t, "\x01"); ok {
			// A commit: "\x01<id>", its time, its author.
			if i+2 >= len(tok) {
				break
			}
			sec, err := strconv.ParseInt(tok[i+1], 10, 64)
			if err != nil {
				return nil, errors.New("unexpected git log output")
			}
			cur = Removal{Commit: rest, Time: time.Unix(sec, 0).UTC(), Author: tok[i+2]}
			i += 2
			continue
		}
		// A raw record, ":<modes> <old id> <new id> D", then the path.
		if f := strings.Fields(strings.TrimLeft(t, "\n")); len(f) == 5 && strings.HasPrefix(f[0], ":") && f[4] == "D" && i+1 < len(tok) && cur.Commit != "" {
			rm := cur
			rm.OldID, rm.Path = f[2], tok[i+1]
			out = append(out, rm)
			i++
		}
	}
	return out, nil
}

// BlobSizes gives the size of the contents with each id (an id the repository
// does not have is left out). One `git cat-file --batch-check`.
func (r *Repo) BlobSizes(ctx context.Context, ids []string) (map[string]int64, error) {
	out := make(map[string]int64, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	var in strings.Builder
	for _, id := range ids {
		if !hexRe.MatchString(id) {
			return nil, fmt.Errorf("not an object id: %q", id)
		}
		in.WriteString(id + "\n")
	}
	text, err := r.gitIn(ctx, nil, []byte(in.String()), "cat-file", "--batch-check")
	if err != nil {
		return nil, err
	}
	for _, line := range strings.Split(text, "\n") {
		f := strings.Fields(line)
		if len(f) != 3 || f[1] != "blob" {
			continue // "<id> missing"
		}
		if n, err := strconv.ParseInt(f[2], 10, 64); err == nil {
			out[f[0]] = n
		}
	}
	return out, nil
}

// BlobIDAt is the id of the contents of the file at path in the commit's tree,
// ErrNoSuchFile when there is none.
func (r *Repo) BlobIDAt(ctx context.Context, commit, path string) (string, error) {
	if !commitRe.MatchString(commit) || !validTreePath(path) {
		return "", errors.New("not a commit id or a usable path")
	}
	id, err := r.git(ctx, "rev-parse", "--verify", "--quiet", commit+":"+path)
	if err != nil || !hexRe.MatchString(id) {
		return "", ErrNoSuchFile
	}
	return id, nil
}

// LastBlobs gives, for each path under dir that the history of HEAD has had,
// the content id of what was there last. One `git log`.
func (r *Repo) LastBlobs(ctx context.Context, dir string) (map[string]string, error) {
	if dir == "" || strings.ContainsAny(dir, "\x00\n") || strings.HasPrefix(dir, "-") {
		return nil, fmt.Errorf("unusable folder")
	}
	out := map[string]string{}
	if r.Head(ctx) == "" {
		return out, nil
	}
	text, err := r.run(ctx, Cmd{Args: []string{"log", "--no-renames", "--raw", "--no-abbrev", "-z", "--no-color", "--format=", "HEAD", "--", dir}})
	if err != nil {
		return nil, err
	}
	tok := strings.Split(text, "\x00")
	for i := 0; i+1 < len(tok); i++ {
		// A raw record, ":<modes> <old id> <new id> <status>", then the path.
		f := strings.Fields(strings.TrimLeft(tok[i], "\n"))
		if len(f) != 5 || !strings.HasPrefix(f[0], ":") {
			continue
		}
		id := f[3]
		if f[4] == "D" {
			id = f[2]
		}
		if _, newer := out[tok[i+1]]; !newer {
			out[tok[i+1]] = id
		}
		i++
	}
	return out, nil
}
