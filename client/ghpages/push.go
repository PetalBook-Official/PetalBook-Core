package ghpages

import (
	"context"
	"crypto/sha1" //nolint:gosec // Git's own object names
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"sort"
	"strings"
	"unicode/utf8"

	"petalbook.app/core/engine/publish"
)

// ErrTooLarge: the site is larger than GitHub Pages takes (1 GiB), or holds a
// file GitHub's blob API refuses (100 MiB).
var ErrTooLarge = errors.New("the site is too large for GitHub Pages")

// ErrMoved: the branch kept moving under the push, which gave up.
var ErrMoved = errors.New("the branch changed while it was being pushed to")

// Options are what a push needs besides the site.
type Options struct {
	// Message is the commit message.
	Message string
	// MaxBytes is the size limit of the site (MaxSiteBytes when 0).
	MaxBytes int64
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
	// Files is how many files the site has; Changed how many were added or
	// replaced, Removed how many were taken away.
	Files, Changed, Removed int
	Bytes                   int64
}

type manifestFile struct {
	Version int      `json:"version"`
	Files   []string `json:"files"`
}

// treeEntry is one entry of a tree, as the API takes and gives it.
type treeEntry struct {
	Path    string  `json:"path"`
	Mode    string  `json:"mode"`
	Type    string  `json:"type"`
	SHA     *string `json:"sha"`
	Content *string `json:"content,omitempty"`
	Size    int64   `json:"size,omitempty"`
}

// BlobSHA is Git's name for a file's content.
func BlobSHA(data []byte) string {
	h := sha1.New() //nolint:gosec // Git's own object names
	fmt.Fprintf(h, "blob %d\x00", len(data))
	h.Write(data)
	return hex.EncodeToString(h.Sum(nil))
}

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

// Push puts the site on the target's branch in one commit on top of it (never
// forced). The branch is made when it does not exist. Files the manifest of an
// earlier push lists and the site no longer has are removed; files it does not
// list stay. A nil site removes everything the manifest lists.
func Push(ctx context.Context, c *Client, t Target, site *publish.Built, o Options) (Result, error) {
	if site == nil {
		site = &publish.Built{}
	}
	limit := o.MaxBytes
	if limit <= 0 {
		limit = MaxSiteBytes
	}
	if site.Bytes > limit {
		return Result{}, ErrTooLarge
	}
	for _, f := range site.Files {
		if f.Size > maxBlob {
			return Result{}, fmt.Errorf("%s is %d MiB: %w", f.Path, f.Size>>20, ErrTooLarge)
		}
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

func pushOnce(ctx context.Context, c *Client, t Target, site *publish.Built, o Options) (Result, error) {
	rp := repoPath(t.Owner, t.Repo)
	head, err := c.getRef(ctx, t)
	if err != nil && !(IsStatus(err, 404) && !isEmpty(err)) {
		return Result{}, err
	}
	existing := map[string]treeEntry{}
	baseTree := ""
	var oldManifest []string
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
		var tr struct {
			Truncated bool        `json:"truncated"`
			Tree      []treeEntry `json:"tree"`
		}
		if _, err := c.do(ctx, "GET", rp+"/git/trees/"+baseTree+"?recursive=1", nil, &tr); err != nil {
			return Result{}, err
		}
		if tr.Truncated {
			return Result{}, errors.New("the branch holds too many files to read at once")
		}
		for _, e := range tr.Tree {
			if e.Type == "blob" {
				existing[e.Path] = e
			}
		}
		if m, ok := existing[publish.ManifestName]; ok && m.SHA != nil {
			var blob struct {
				Content  string `json:"content"`
				Encoding string `json:"encoding"`
			}
			if _, err := c.do(ctx, "GET", rp+"/git/blobs/"+*m.SHA, nil, &blob); err != nil {
				return Result{}, err
			}
			if raw, err := base64.StdEncoding.DecodeString(strings.ReplaceAll(blob.Content, "\n", "")); err == nil && blob.Encoding == "base64" {
				var mf manifestFile
				if json.Unmarshal(raw, &mf) == nil && mf.Version == 1 {
					oldManifest = mf.Files
				}
			}
		}
	}

	paths := make([]string, 0, len(site.Files))
	for _, f := range site.Files {
		paths = append(paths, f.Path)
	}
	sort.Strings(paths)
	mdata, _ := json.Marshal(manifestFile{Version: 1, Files: paths})
	mdata = append(mdata, '\n')

	var entries []treeEntry
	var pending int64 // bytes of inline content in the entries so far
	var batches [][]treeEntry
	flush := func() {
		if len(entries) > 0 {
			batches = append(batches, entries)
			entries, pending = nil, 0
		}
	}
	add := func(e treeEntry, inline int64) {
		entries = append(entries, e)
		pending += inline
		if len(entries) >= 500 || pending >= 3<<20 {
			flush()
		}
	}
	res := Result{Files: len(site.Files), Bytes: site.Bytes}
	put := func(path string, data []byte) error {
		sum := BlobSHA(data)
		if cur, ok := existing[path]; ok && cur.SHA != nil && *cur.SHA == sum && cur.Mode == "100644" {
			return nil
		}
		res.Changed++
		if utf8.Valid(data) && !strings.ContainsRune(string(data), 0) {
			s := string(data)
			add(treeEntry{Path: path, Mode: "100644", Type: "blob", Content: &s}, int64(len(data)))
			return nil
		}
		var b struct {
			SHA string `json:"sha"`
		}
		if _, err := c.do(ctx, "POST", rp+"/git/blobs", map[string]string{"content": base64.StdEncoding.EncodeToString(data), "encoding": "base64"}, &b); err != nil {
			return err
		}
		add(treeEntry{Path: path, Mode: "100644", Type: "blob", SHA: &b.SHA}, 0)
		return nil
	}
	for _, f := range site.Files {
		data := f.Data
		if f.Asset != "" {
			if o.OpenAsset == nil {
				return Result{}, fmt.Errorf("no way to read %s", f.Asset)
			}
			rc, err := o.OpenAsset(f.Asset)
			if err != nil {
				return Result{}, fmt.Errorf("could not read the attachment %s: %w", f.Asset, err)
			}
			data, err = io.ReadAll(io.LimitReader(rc, maxBlob+1))
			rc.Close()
			if err != nil {
				return Result{}, fmt.Errorf("could not read the attachment %s: %w", f.Asset, err)
			}
			if int64(len(data)) > maxBlob {
				return Result{}, fmt.Errorf("%s is larger than GitHub takes: %w", f.Path, ErrTooLarge)
			}
		}
		if err := put(f.Path, data); err != nil {
			return Result{}, err
		}
	}
	// What an earlier push wrote and this one does not: removed, if it is still there.
	keep := map[string]bool{publish.ManifestName: true}
	for _, p := range paths {
		keep[p] = true
	}
	for _, p := range oldManifest {
		if keep[p] || p == publish.ManifestName {
			continue
		}
		if _, ok := existing[p]; ok {
			add(treeEntry{Path: p, Mode: "100644", Type: "blob", SHA: nil}, 0)
			res.Removed++
		}
	}
	changedFiles := res.Changed
	_, hadManifest := existing[publish.ManifestName]
	if len(site.Files) > 0 || hadManifest {
		if err := put(publish.ManifestName, mdata); err != nil {
			return Result{}, err
		}
	}
	res.Changed = changedFiles
	flush()
	if len(batches) == 0 {
		res.Commit, res.Unchanged = head, true
		return res, nil
	}

	tree := baseTree
	for _, b := range batches {
		body := map[string]any{"tree": b}
		if tree != "" {
			body["base_tree"] = tree
		}
		var tr struct {
			SHA string `json:"sha"`
		}
		if _, err := c.do(ctx, "POST", rp+"/git/trees", body, &tr); err != nil {
			return Result{}, err
		}
		tree = tr.SHA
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
		msg = "Publish from PetalBook"
	}
	if _, err := c.do(ctx, "POST", rp+"/git/commits", map[string]any{"message": msg, "tree": tree, "parents": parents}, &cm); err != nil {
		return Result{}, err
	}
	if head == "" {
		_, err = c.do(ctx, "POST", rp+"/git/refs", map[string]string{"ref": "refs/heads/" + t.Branch, "sha": cm.SHA}, nil)
		res.Created = true
	} else {
		_, err = c.do(ctx, "PATCH", rp+"/git/refs/heads/"+escRef(t.Branch), map[string]any{"sha": cm.SHA, "force": false}, nil)
	}
	if err != nil {
		if IsStatus(err, 422) {
			// Somebody else moved the branch (or made it) between our read and this: look again.
			return Result{}, errRace
		}
		return Result{}, err
	}
	res.Commit = cm.SHA
	return res, nil
}
