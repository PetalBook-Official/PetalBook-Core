package ghpages

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"net/url"
	"sort"
	"strings"
	"unicode/utf8"

	"petalbook.app/core/engine/publish"
)

// ErrTooLarge: the site is larger than GitHub Pages takes (1 GiB). A push does
// not refuse a site for it: the caller leaves files out so that it fits (a
// removal is never blocked by size). It is for what must say so.
var ErrTooLarge = errors.New("the site is too large for GitHub Pages")

// ErrMoved: the branch kept moving under the push, which gave up.
var ErrMoved = errors.New("the branch changed while it was being pushed to")

const (
	// MaxFileBytes is the largest file GitHub's blob API takes.
	MaxFileBytes int64 = 100 << 20
	// inlineMax is the largest text file sent inside a tree request; anything
	// larger, and every binary, is made as a blob of its own as the push goes.
	inlineMax = 256 << 10
	// A tree request holds at most this many entries and this many bytes of
	// inline content, so that a push never holds more of the site than that.
	batchEntries = 200
	batchBytes   = 1 << 20
)

// The reasons a path is not published (Conflict.Reason).
const (
	// ReasonTaken: the path is in the branch and the server did not write it
	// (or a file stands where a folder is wanted, or the reverse).
	ReasonTaken = "taken"
	// ReasonChanged: the server wrote the path, and someone changed it since.
	ReasonChanged = "changed"
	// ReasonFileTooLarge: the file is larger than GitHub takes.
	ReasonFileTooLarge = "too_large"
)

// Recorded is what the server keeps of one path it wrote: the name of the
// content, and whether the file was only adopted (it was in the branch already
// with exactly the content the site has, so nothing was written): an adopted
// file is never removed, whoever put it there.
type Recorded struct {
	SHA     string `json:"sha"`
	Adopted bool   `json:"adopted,omitempty"`
}

// Conflict is a path the push left alone, and why.
type Conflict struct {
	Path, Reason string
}

// Options are what a push needs besides the site.
type Options struct {
	// Message is the commit message.
	Message string
	// Record is what the earlier pushes wrote, by path: the only paths a push may
	// replace or remove, and only while the branch still holds what was written
	// (an adopted path is never replaced or removed). Nothing is read from the
	// branch to learn it.
	Record map[string]Recorded
	// Pending, when set, is given the record as it will be if the push lands (what
	// was recorded, with what this push wrote) after the commit is made and before
	// the branch is moved to it. It is for the caller to keep first: a crash after
	// the move then leaves a record that may list files not there yet (removing a
	// missing path does nothing), never files that cannot be removed. An error
	// stops the push before the branch moves.
	Pending func(intended map[string]Recorded) error
	// MaxFile is the largest file pushed (MaxFileBytes when 0); a larger one is left out.
	MaxFile int64
	// OpenAsset opens the attachment at rel (a path from the root of the space).
	OpenAsset func(rel string) (io.ReadCloser, error)
}

// Result is what a push did.
type Result struct {
	// Commit is the commit the branch is at now.
	Commit string
	// Created: the branch was made by this push.
	Created bool
	// Unchanged: nothing differed, so no commit was made.
	Unchanged bool
	// Files is how many files the site has; Changed how many were added or replaced.
	Files, Changed int
	Bytes          int64
	// Written is what the server has in the branch now, by path: the record to keep.
	Written map[string]Recorded
	// Removed are the paths taken away.
	Removed []string
	// Conflicts are the paths left alone.
	Conflicts []Conflict
}

type treeEntry struct {
	Path    string  `json:"path"`
	Mode    string  `json:"mode"`
	Type    string  `json:"type"`
	SHA     *string `json:"sha"`
	Content *string `json:"content,omitempty"`
	Size    int64   `json:"size,omitempty"`
}

// BlobSHA is Git's name for a file's content.
func BlobSHA(data []byte) string { return publish.BlobSHA(data) }

func (c *Client) getRef(ctx context.Context, t Target) (string, error) {
	var r struct {
		Object struct {
			SHA string `json:"sha"`
		} `json:"object"`
	}
	if _, err := c.do(ctx, "GET", repoPath(t.Owner, t.Repo)+"/git/ref/heads/"+escRef(t.Branch), nil, &r); err != nil {
		return "", err
	}
	return r.Object.SHA, nil
}

// escRef escapes a branch name for a path, keeping its slashes.
func escRef(b string) string {
	parts := strings.Split(b, "/")
	for i, p := range parts {
		parts[i] = url.PathEscape(p)
	}
	return strings.Join(parts, "/")
}

// readTree lists every file of a tree: in one request, or, when GitHub says the
// answer was cut short, folder by folder.
func readTree(ctx context.Context, c *Client, rp, sha string) (map[string]treeEntry, error) {
	var tr struct {
		Truncated bool        `json:"truncated"`
		Tree      []treeEntry `json:"tree"`
	}
	if _, err := c.do(ctx, "GET", rp+"/git/trees/"+sha+"?recursive=1", nil, &tr); err != nil {
		return nil, err
	}
	out := map[string]treeEntry{}
	if !tr.Truncated {
		for _, e := range tr.Tree {
			if e.Type == "blob" {
				out[e.Path] = e
			}
		}
		return out, nil
	}
	var walk func(sha, prefix string) error
	walk = func(sha, prefix string) error {
		var t struct {
			Tree []treeEntry `json:"tree"`
		}
		if _, err := c.do(ctx, "GET", rp+"/git/trees/"+sha, nil, &t); err != nil {
			return err
		}
		for _, e := range t.Tree {
			switch e.Type {
			case "blob":
				out[prefix+e.Path] = e
			case "tree":
				if e.SHA != nil {
					if err := walk(*e.SHA, prefix+e.Path+"/"); err != nil {
						return err
					}
				}
			}
		}
		return nil
	}
	return out, walk(sha, "")
}

// Push puts the site on the target's branch in one commit on top of it (never
// forced). The branch is made when it does not exist. A path is written only
// when it is not in the branch, or is there as the record says the server wrote
// it; a path of the record that the site no longer has is removed only while the
// branch still holds what was written. Any other path is left alone and
// reported. A nil site removes what the record lists.
func Push(ctx context.Context, c *Client, t Target, site *publish.Built, o Options) (Result, error) {
	if site == nil {
		site = &publish.Built{}
	}
	for try := 0; try < 4; try++ {
		res, err := pushOnce(ctx, c, t, site, o)
		if errors.Is(err, errRace) {
			continue
		}
		return res, err
	}
	return Result{}, ErrMoved
}

var errRace = errors.New("the branch moved")

func dirsOf(existing map[string]treeEntry) map[string]bool {
	d := map[string]bool{}
	for p := range existing {
		for i := 0; i < len(p); i++ {
			if p[i] == '/' {
				d[p[:i]] = true
			}
		}
	}
	return d
}

func pushOnce(ctx context.Context, c *Client, t Target, site *publish.Built, o Options) (Result, error) {
	rp := repoPath(t.Owner, t.Repo)
	maxFile := o.MaxFile
	if maxFile <= 0 {
		maxFile = MaxFileBytes
	}
	head, err := c.getRef(ctx, t)
	if err != nil && !(IsStatus(err, 404) && !isEmpty(err)) {
		return Result{}, err
	}
	existing := map[string]treeEntry{}
	baseTree := ""
	if head != "" {
		var cm struct {
			Tree struct {
				SHA string `json:"sha"`
			} `json:"tree"`
		}
		if _, err := c.do(ctx, "GET", rp+"/git/commits/"+head, nil, &cm); err != nil {
			return Result{}, err
		}
		baseTree = cm.Tree.SHA
		if existing, err = readTree(ctx, c, rp, baseTree); err != nil {
			return Result{}, err
		}
	}
	dirs := dirsOf(existing)
	files := append([]publish.File(nil), site.Files...)
	sort.Slice(files, func(i, j int) bool { return files[i].Path < files[j].Path })

	res := Result{Written: map[string]Recorded{}}
	var batch []treeEntry
	var pending int64
	tree := baseTree
	var changedAny bool
	flush := func() error {
		if len(batch) == 0 {
			return nil
		}
		body := map[string]any{"tree": batch}
		if tree != "" {
			body["base_tree"] = tree
		}
		var tr struct {
			SHA string `json:"sha"`
		}
		if _, err := c.do(ctx, "POST", rp+"/git/trees", body, &tr); err != nil {
			return err
		}
		tree = tr.SHA
		batch, pending = nil, 0
		changedAny = true
		return nil
	}
	add := func(e treeEntry, inline int64) error {
		batch = append(batch, e)
		pending += inline
		if len(batch) >= batchEntries || pending >= batchBytes {
			return flush()
		}
		return nil
	}
	// blocked says a file stands where a folder is wanted, or a folder where a file is.
	blocked := func(path string) bool {
		if dirs[path] {
			return true
		}
		for i := 0; i < len(path); i++ {
			if path[i] == '/' {
				if _, ok := existing[path[:i]]; ok {
					return true
				}
			}
		}
		return false
	}
	desired := map[string]bool{}
	for _, f := range files {
		desired[f.Path] = true
	}
	for _, f := range files {
		res.Files++
		res.Bytes += f.Size
		if f.Size > maxFile {
			res.Conflicts = append(res.Conflicts, Conflict{f.Path, ReasonFileTooLarge})
			delete(desired, f.Path)
			continue
		}
		if blocked(f.Path) {
			res.Conflicts = append(res.Conflicts, Conflict{f.Path, ReasonTaken})
			continue
		}
		cur, exists := existing[f.Path]
		rec, inRec := o.Record[f.Path]
		var data []byte
		sha := f.Sha
		if f.Asset != "" {
			if o.OpenAsset == nil {
				return Result{}, fmt.Errorf("no way to read %s", f.Asset)
			}
			rc, err := o.OpenAsset(f.Asset)
			if err != nil {
				return Result{}, fmt.Errorf("could not read the attachment %s: %w", f.Asset, err)
			}
			data, err = io.ReadAll(io.LimitReader(rc, maxFile+1))
			rc.Close()
			if err != nil {
				return Result{}, fmt.Errorf("could not read the attachment %s: %w", f.Asset, err)
			}
			if int64(len(data)) > maxFile {
				res.Conflicts = append(res.Conflicts, Conflict{f.Path, ReasonFileTooLarge})
				continue
			}
			sha = BlobSHA(data)
		}
		ours := inRec && !rec.Adopted
		if exists && cur.SHA != nil && *cur.SHA == sha && cur.Mode == "100644" {
			// Already there as it should be: the server's own, or the same bytes that stand there by someone else's
			// hand, which are kept in the record as adopted and never removed.
			res.Written[f.Path] = Recorded{SHA: sha, Adopted: !ours}
			continue
		}
		if exists && !(ours && cur.SHA != nil && *cur.SHA == rec.SHA) {
			reason := ReasonTaken
			if ours {
				reason = ReasonChanged
			}
			res.Conflicts = append(res.Conflicts, Conflict{f.Path, reason})
			continue
		}
		if f.Asset == "" {
			data = f.Bytes()
			// What is recorded is the content that is sent, not what the first rendering made of it.
			sha = BlobSHA(data)
		}
		res.Changed++
		if len(data) <= inlineMax && utf8.Valid(data) && !strings.ContainsRune(string(data), 0) {
			s := string(data)
			if err := add(treeEntry{Path: f.Path, Mode: "100644", Type: "blob", Content: &s}, int64(len(data))); err != nil {
				return Result{}, err
			}
		} else {
			var b struct {
				SHA string `json:"sha"`
			}
			if _, err := c.do(ctx, "POST", rp+"/git/blobs", map[string]string{"content": base64.StdEncoding.EncodeToString(data), "encoding": "base64"}, &b); err != nil {
				return Result{}, err
			}
			if err := add(treeEntry{Path: f.Path, Mode: "100644", Type: "blob", SHA: &b.SHA}, 0); err != nil {
				return Result{}, err
			}
		}
		res.Written[f.Path] = Recorded{SHA: sha}
	}
	// What the record lists and the site no longer has: removed while the branch holds what was written.
	gone := make([]string, 0, len(o.Record))
	for p := range o.Record {
		if !desired[p] {
			gone = append(gone, p)
		}
	}
	sort.Strings(gone)
	for _, p := range gone {
		cur, ok := existing[p]
		switch {
		case !ok, o.Record[p].Adopted:
		case cur.SHA != nil && *cur.SHA == o.Record[p].SHA:
			if err := add(treeEntry{Path: p, Mode: "100644", Type: "blob", SHA: nil}, 0); err != nil {
				return Result{}, err
			}
			res.Removed = append(res.Removed, p)
		default:
			res.Conflicts = append(res.Conflicts, Conflict{p, ReasonChanged})
		}
	}
	if err := flush(); err != nil {
		return Result{}, err
	}
	if !changedAny {
		res.Commit, res.Unchanged = head, true
		return res, nil
	}
	parents := []string{}
	if head != "" {
		parents = append(parents, head)
	}
	var cm struct {
		SHA string `json:"sha"`
	}
	msg := o.Message
	if msg == "" {
		msg = "Publish pages"
	}
	if _, err := c.do(ctx, "POST", rp+"/git/commits", map[string]any{"message": msg, "tree": tree, "parents": parents}, &cm); err != nil {
		return Result{}, err
	}
	if o.Pending != nil {
		intended := make(map[string]Recorded, len(o.Record)+len(res.Written))
		for p, r := range o.Record {
			intended[p] = r
		}
		for p, r := range res.Written {
			intended[p] = r
		}
		if err := o.Pending(intended); err != nil {
			return Result{}, err
		}
	}
	if head == "" {
		_, err = c.do(ctx, "POST", rp+"/git/refs", map[string]string{"ref": "refs/heads/" + t.Branch, "sha": cm.SHA}, nil)
		res.Created = true
	} else {
		_, err = c.do(ctx, "PATCH", rp+"/git/refs/heads/"+escRef(t.Branch), map[string]any{"sha": cm.SHA, "force": false}, nil)
	}
	if err != nil {
		if IsStatus(err, 422) {
			return Result{}, errRace
		}
		return Result{}, err
	}
	res.Commit = cm.SHA
	return res, nil
}
