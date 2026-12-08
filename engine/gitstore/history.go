package gitstore

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"slices"
	"strconv"
	"strings"
	"time"
)

// HeadWindow is how much of the start of a file is read to decide whether a
// version belongs to a page: the header is at the start. A file whose header
// (between `---` lines) goes on past it is read on to the header's end, up to
// MaxHead: almost every header fits in the window, and the rest of the file
// is never kept.
const (
	HeadWindow = 16 << 10
	MaxHead    = 256 << 10
)

// Version is one commit that changed a file, as followed through renames.
type Version struct {
	Commit string
	Time   time.Time
	Author string
	// Via is the value of the commit's Changed-via trailer ("" if it has none).
	Via string
	// Path is the file's path in this commit (for a deletion, the path it had).
	Path string
	// From is, for a rename (R), the path the file had before it.
	From string
	// Parents are the commit's parents.
	Parents    []string
	Status     byte // A, M, D, R, T
	Similarity int  // for R: how much of the content is unchanged, in percent
	// Rev is the blob id of the file in this commit; "" for a deletion.
	Rev string
	// OldID and NewID are the ids of the file's contents before and after this
	// commit, known only to a read of a partial clone (see logFollowRaw).
	OldID, NewID string
	// Orphan is set on a modification whose file, in the parent commit, was not
	// the wanted one (Accept refused it): the file came to this path in this
	// commit from somewhere else, which Git's following does not see (two
	// files swapped places, for one). The walk ends with such a version, and
	// Predecessor says where it came from.
	Orphan bool
}

// HistoryQuery selects a page of versions.
type HistoryQuery struct {
	// Start is the commit to walk back from and Path the file's path there.
	Start, Path string
	Limit       int
	// Accept is given the path and the start of the file as it was in a
	// version (for a deletion: as it was just before), through the end of its
	// header (see HeadWindow), and says whether the file is the one wanted.
	// Versions it refuses are left out, which is how a path that another file
	// was moved or created over is told apart.
	Accept func(path string, head []byte) bool
	// After continues the walk where a page ended; Start and Path are then
	// not used.
	After *Cursor
}

// Cursor says where the next page continues: the commits the walk had still
// to visit, in the order it had them, and the path it followed. A walk of a
// history with merges has one for every branch it has not finished, so that
// the next page goes on with all of them exactly as one long walk would.
type Cursor struct {
	Heads []string
	Path  string
	// Last is the last version the page returned.
	Last string
}

// ErrBadCursor: a cursor names a commit the repository does not have.
var ErrBadCursor = errors.New("the cursor names a commit that is not in the repository")

// batchCap is how many commits one `git log` call reads; more are read when
// versions were refused.
const (
	minBatch = 30
	maxBatch = 200
	// maxScanned bounds the work for one page when most versions are refused.
	maxScanned = 2000
)

// FileHistory returns up to q.Limit versions, newest first, and the cursor of
// the next page (nil when there is none). Each page costs one `git log` (more
// only when versions were refused), one `git cat-file --batch` and, when there
// is a next page and the stretch of history the page walked has branches or
// commits that did not change the file, one `git rev-list` over those commits
// to say where it continues (walkOn). A page starts at the cursor, not at the
// top of the history.
func (r *Repo) FileHistory(ctx context.Context, q HistoryQuery) ([]Version, *Cursor, error) {
	if q.Limit < 1 {
		q.Limit = 30
	}
	heads, path := []string{q.Start}, q.Path
	if q.After != nil {
		heads, path = q.After.Heads, q.After.Path
		if len(heads) == 0 {
			return nil, nil, errors.New("not a commit id")
		}
		for _, h := range heads {
			if !commitRe.MatchString(h) {
				return nil, nil, errors.New("not a commit id")
			}
		}
	} else if q.Start != "HEAD" && !commitRe.MatchString(q.Start) {
		return nil, nil, errors.New("not a commit id")
	}
	// A path that starts with a dash is fine: it comes after "--" on the command line.
	if path == "" || strings.ContainsAny(path, "\n\x00") {
		return nil, nil, errors.New("unusable path")
	}
	var out []Version
	// from[i] is where the walk that found out[i] started: the next page
	// continues from there, past out[i].
	var from [][]string
	scanned := 0
	ens := r.ensure()
	// fromRaw[i] is the batch out[i] was found in, for walkOn.
	var fromRaw [][]Version
	// cursorAfter is where the walk goes on after out[i].
	cursorAfter := func(i int) (*Cursor, error) {
		next, err := r.walkOn(ctx, from[i], fromRaw[i], out[i].Commit)
		if err != nil {
			return nil, err
		}
		if len(next) == 0 {
			return nil, nil
		}
		return &Cursor{Heads: next, Path: pathAfter(out[i]), Last: out[i].Commit}, nil
	}
	for {
		want := q.Limit + 1 - len(out)
		n := min(max(want+want/2+2, minBatch), maxBatch)
		if ens != nil {
			// A partial clone fetches the contents of what it lists: no more than
			// the page needs (the limit and half of it).
			n = min(want+want/2+2, maxBatch)
		}
		var raw []Version
		var err error
		if ens != nil {
			raw, err = r.logFollowRaw(ctx, heads, path, n+1)
		} else {
			raw, err = r.logFollow(ctx, heads, path, n+1)
		}
		if err != nil {
			if q.After != nil && len(out) == 0 {
				// Only now (it costs a process) see whether the cursor named
				// commits the repository does not have.
				if ok, cerr := r.allCommits(ctx, heads); cerr == nil && !ok {
					return nil, nil, ErrBadCursor
				}
			}
			return nil, nil, err
		}
		exhausted := len(raw) < n+1
		if len(raw) > n {
			raw = raw[:n]
		}
		if len(raw) == 0 {
			break
		}
		if ens != nil {
			var need []string
			for _, v := range raw {
				if v.Status == 'D' {
					need = append(need, v.OldID)
				} else {
					need = append(need, v.NewID)
					if (v.Status == 'M' || v.Status == 'T') && q.Accept != nil {
						need = append(need, v.OldID) // usually the next version's: fetched once
					}
				}
			}
			if err := r.EnsureBlobs(ctx, need, ens); err != nil {
				return nil, nil, err
			}
		}
		specs := make([]string, len(raw), 2*len(raw))
		for i, v := range raw {
			if v.Status == 'D' {
				specs[i] = v.Commit + "^:" + v.Path
			} else {
				specs[i] = v.Commit + ":" + v.Path
			}
		}
		// A modification is checked against the file it modified: the head of
		// the path in the parent commit, in the same request.
		parentAt := make([]int, len(raw))
		if q.Accept != nil {
			for i, v := range raw {
				parentAt[i] = -1
				if v.Status == 'M' || v.Status == 'T' {
					parentAt[i] = len(specs)
					specs = append(specs, v.Commit+"^:"+v.Path)
				}
			}
		}
		hs, err := r.readHeads(ctx, specs, HeadWindow)
		if err != nil {
			return nil, nil, err
		}
		for i, v := range raw {
			scanned++
			h := hs[i]
			if !h.found || (q.Accept != nil && !q.Accept(v.Path, h.head)) {
				continue
			}
			if v.Status != 'D' {
				v.Rev = h.oid
			}
			if parentAt[i] > 0 {
				ph := hs[parentAt[i]]
				v.Orphan = !ph.found || !q.Accept(v.Path, ph.head)
			}
			out = append(out, v)
			from = append(from, heads)
			fromRaw = append(fromRaw, raw)
			if v.Orphan || len(out) == q.Limit+1 {
				// An orphan ends the history of this path; the caller looks for
				// where the page came from.
				if len(out) <= q.Limit {
					return out, nil, nil
				}
				next, err := cursorAfter(q.Limit - 1)
				if err != nil {
					return nil, nil, err
				}
				return out[:q.Limit], next, nil
			}
		}
		if exhausted || scanned >= maxScanned {
			break
		}
		last := raw[len(raw)-1]
		next, err := r.walkOn(ctx, heads, raw, last.Commit)
		if err != nil {
			return nil, nil, err
		}
		if len(next) == 0 {
			break
		}
		heads, path = next, pathAfter(last)
	}
	return out, nil, nil
}

// pathAfter is the path `git log --follow` goes on with after a version: the
// earlier name after a rename.
func pathAfter(v Version) string {
	if (v.Status == 'R' || v.Status == 'C') && v.From != "" {
		return v.From
	}
	return v.Path
}

// walkOn says which commits a walk from heads has still to visit once it has
// visited last, which is one of raw, the versions it listed. In a stretch of
// history without branches that is plain from raw (each version's one parent
// is the next one: no commit came in between) and costs nothing; otherwise
// resume works it out.
func (r *Repo) walkOn(ctx context.Context, heads []string, raw []Version, last string) ([]string, error) {
	if len(heads) == 1 && len(raw) > 0 && raw[0].Commit == heads[0] {
		for i, v := range raw {
			if len(v.Parents) > 1 || (v.Commit != last && (len(v.Parents) == 0 || i+1 >= len(raw) || raw[i+1].Commit != v.Parents[0])) {
				break
			}
			if v.Commit == last {
				return v.Parents, nil
			}
		}
	}
	return r.resume(ctx, heads, last)
}

// resume says which commits a walk from heads has still to visit once it has
// visited last: the walk `git log` makes (newest commit date first, ties in
// the order commits were met) is replayed with `git rev-list --parents` over
// the same commits, which costs as many commits as the page walked, and stops
// at last. The commits are in the order they were met, which is the order
// they are given to the next `git log` for it to go on exactly as this one
// would have: Git sorts the commits it starts from by date, keeping the order
// of equal ones. Nothing is left (nil) when last was the end of the walk.
func (r *Repo) resume(ctx context.Context, heads []string, last string) ([]string, error) {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	pr, pw := io.Pipe()
	errc := make(chan error, 1)
	go func() {
		_, err := r.run(ctx, Cmd{Args: append(append([]string{"rev-list", "--parents"}, heads...), "--"), Stdout: pw})
		pw.CloseWithError(err)
		errc <- err
	}()
	// The walk's queue: every commit met (seen), and of those the ones not yet
	// visited with the order they were met in.
	seq := 0
	seen := map[string]int{}
	waiting := map[string]bool{}
	for _, h := range heads {
		if !hexRe.MatchString(h) {
			// HEAD, the one start that is a name: the walk visits it first,
			// and it is never waiting after that.
			continue
		}
		if _, ok := seen[h]; !ok {
			seen[h] = seq
			waiting[h] = true
			seq++
		}
	}
	br := bufio.NewReaderSize(pr, 64<<10)
	found := false
	var perr error
	for !found {
		line, err := br.ReadString('\n')
		if err != nil {
			if err != io.EOF || line == "" {
				perr = err
				break
			}
		}
		f := strings.Fields(line)
		if len(f) == 0 || !hexRe.MatchString(f[0]) {
			perr = fmt.Errorf("unexpected rev-list output %q", line)
			break
		}
		delete(waiting, f[0])
		for _, p := range f[1:] {
			if _, ok := seen[p]; !ok {
				seen[p] = seq
				waiting[p] = true
				seq++
			}
		}
		found = f[0] == last
	}
	cancel()
	pr.CloseWithError(errors.New("read enough"))
	err := <-errc
	if !found {
		if perr == nil || perr == io.EOF {
			perr = err
		}
		if perr == nil || perr == io.EOF {
			perr = fmt.Errorf("commit %s is not in the walk", last)
		}
		return nil, perr
	}
	next := make([]string, 0, len(waiting))
	for c := range waiting {
		next = append(next, c)
	}
	slices.SortFunc(next, func(a, b string) int { return seen[a] - seen[b] })
	return next, nil
}

// allCommits says whether every id names a commit of the repository: one
// `git cat-file --batch-check`.
func (r *Repo) allCommits(ctx context.Context, ids []string) (bool, error) {
	out, err := r.run(ctx, Cmd{Args: []string{"cat-file", "--batch-check"}, Stdin: []byte(strings.Join(ids, "\n") + "\n")})
	if err != nil {
		return false, err
	}
	lines := strings.Split(strings.TrimRight(out, "\n"), "\n")
	if len(lines) != len(ids) {
		return false, nil
	}
	for _, l := range lines {
		if f := strings.Fields(l); len(f) != 3 || f[1] != "commit" {
			return false, nil
		}
	}
	return true, nil
}

// logFollow runs `git log --follow` for one file and parses what it prints.
// Output of -z with a format is, per commit, the format fields separated by
// NUL, then the name-status entries (status, path[, path]) each separated by NUL.
func (r *Repo) logFollow(ctx context.Context, heads []string, path string, n int) ([]Version, error) {
	args := []string{"log", "--follow", "--name-status", "-z", "--no-color", "-n", strconv.Itoa(n),
		"--format=%H %P%x00%ct%x00%an%x00%(trailers:key=Changed-via,valueonly=true,unfold=true,separator=%x2c)"}
	out, err := r.run(ctx, Cmd{Args: append(append(args, heads...), "--", path)})
	if err != nil {
		return nil, err
	}
	return parseLog(out), nil
}

// logFollowRaw is logFollow for a partial clone: it asks for the ids of the
// contents (--raw) so that the ones that are missing can be fetched, and for
// exact renames only, which need no content (a similarity search would read
// the files). A page renamed and edited in one commit is then followed by its
// id (Predecessor), as it already is when Git's search gives up.
func (r *Repo) logFollowRaw(ctx context.Context, heads []string, path string, n int) ([]Version, error) {
	args := []string{"log", "--follow", "-M100%", "--raw", "--no-abbrev", "-z", "--no-color", "-n", strconv.Itoa(n),
		"--format=%H %P%x00%ct%x00%an%x00%(trailers:key=Changed-via,valueonly=true,unfold=true,separator=%x2c)"}
	out, err := r.run(ctx, Cmd{Args: append(append(args, heads...), "--", path)})
	if err != nil {
		return nil, err
	}
	return parseLogRaw(out), nil
}

func atoi(s string) (int, error) { return strconv.Atoi(s) }

// logHeader reads the first fields of a log entry.
func logHeader(ct, an, trailers string) (time.Time, string, string) {
	t, _ := strconv.ParseInt(ct, 10, 64)
	via, _, _ := strings.Cut(strings.TrimSpace(trailers), ",")
	return time.Unix(t, 0).UTC(), an, via
}

func parseLog(out string) []Version {
	tok := strings.Split(out, "\x00")
	var vs []Version
	for i := 0; i < len(tok); {
		h, parents := commitAndParents(tok[i])
		if !hexRe.MatchString(h) || i+4 > len(tok) {
			i++
			continue
		}
		ct, _ := strconv.ParseInt(tok[i+1], 10, 64)
		via, _, _ := strings.Cut(strings.TrimSpace(tok[i+3]), ",")
		v := Version{Commit: h, Parents: parents, Time: time.Unix(ct, 0).UTC(), Author: tok[i+2], Via: via}
		i += 4
		// The entries of this commit: --follow shows only the followed file.
		for i < len(tok) {
			st := strings.TrimLeft(tok[i], "\n")
			if st == "" || !isStatus(st) {
				break
			}
			switch st[0] {
			case 'R', 'C':
				if i+2 >= len(tok) {
					return vs
				}
				v.Status, v.From, v.Path = st[0], tok[i+1], tok[i+2]
				v.Similarity, _ = strconv.Atoi(st[1:])
				i += 3
			default:
				if i+1 >= len(tok) {
					return vs
				}
				v.Status, v.Path = st[0], tok[i+1]
				i += 2
			}
		}
		if v.Status != 0 {
			vs = append(vs, v)
		}
	}
	return vs
}

// commitAndParents reads the first field of a log entry, "%H %P": the
// commit and its parents (none when the format has no %P).
func commitAndParents(field string) (string, []string) {
	f := strings.Fields(field)
	if len(f) == 0 {
		return "", nil
	}
	for _, p := range f[1:] {
		if !hexRe.MatchString(p) {
			return "", nil
		}
	}
	return f[0], f[1:]
}

func isStatus(s string) bool {
	if s[0] < 'A' || s[0] > 'Z' {
		return false
	}
	for _, c := range s[1:] {
		if c < '0' || c > '9' {
			return false
		}
	}
	return true
}

type head struct {
	found bool
	oid   string
	head  []byte
	full  []byte
}

// readHeads reads the objects named by specs ("<commit>:<path>") through one
// `git cat-file --batch`, keeping the first window bytes of each, or more when
// a header goes on past them: up to its closing `---` line (at most MaxHead
// bytes). The rest of each file is read past and dropped, as before; no file
// is read twice. A path in a commit that has no such file (or is not a file)
// is not found.
func (r *Repo) readHeads(ctx context.Context, specs []string, window int) ([]head, error) {
	return r.readBlobs(ctx, specs, window, false)
}

func (r *Repo) readBlobs(ctx context.Context, specs []string, window int, full bool) ([]head, error) {
	for _, s := range specs {
		if strings.ContainsAny(s, "\n\x00") {
			return nil, errors.New("unusable path")
		}
	}
	pr, pw := io.Pipe()
	errc := make(chan error, 1)
	go func() {
		_, err := r.run(ctx, Cmd{Args: []string{"cat-file", "--batch"}, Stdin: []byte(strings.Join(specs, "\n") + "\n"), Stdout: pw})
		pw.CloseWithError(err)
		errc <- err
	}()
	br := bufio.NewReaderSize(pr, 64<<10)
	out := make([]head, len(specs))
	var perr error
	for i := range specs {
		line, err := br.ReadString('\n')
		if err != nil {
			perr = err
			break
		}
		f := strings.Fields(strings.TrimRight(line, "\n"))
		if len(f) != 3 || f[1] != "blob" {
			continue // "<spec> missing", or a tree or commit
		}
		size, err := strconv.ParseInt(f[2], 10, 64)
		if err != nil || size < 0 {
			perr = fmt.Errorf("unexpected cat-file output %q", line)
			break
		}
		keep := min(size, int64(window))
		if full {
			if size > MaxOutput {
				perr = errors.New("the file is too large")
				break
			}
			keep = size
		}
		buf := make([]byte, keep)
		if _, err := io.ReadFull(br, buf); err != nil {
			perr = err
			break
		}
		if !full && size > keep && headerOpen(buf) {
			// The header goes on: read on, a window at a time, to its end.
			for size > keep && keep < MaxHead && headerOpen(buf) {
				more := min(size-keep, int64(window), MaxHead-keep)
				buf = append(buf, make([]byte, more)...)
				if _, err := io.ReadFull(br, buf[keep:]); err != nil {
					perr = err
					break
				}
				keep += more
			}
			if perr != nil {
				break
			}
		}
		if size > keep {
			if _, err := io.CopyN(io.Discard, br, size-keep); err != nil {
				perr = err
				break
			}
		}
		if _, err := br.ReadByte(); err != nil { // the newline after the content
			perr = err
			break
		}
		out[i] = head{found: true, oid: f[0], head: buf, full: buf}
	}
	io.Copy(io.Discard, pr) // let the process finish
	err := <-errc
	if perr != nil {
		return nil, perr
	}
	if err != nil {
		return nil, err
	}
	return out, nil
}

// headerOpen says whether data starts with a header (a `---` line, after a
// byte order mark if there is one) whose closing line (`---` or `...`) it
// does not reach: the reading of a page file would not find its header in it.
// Lines are told as engine/page tells them: a CRLF ends a line like an LF,
// and only spaces and tabs after the dashes are ignored.
func headerOpen(data []byte) bool {
	data = bytes.TrimPrefix(data, []byte("\xef\xbb\xbf"))
	line, rest, ok := bytes.Cut(data, []byte("\n"))
	if !ok || !isFence(line, false) {
		return false
	}
	for {
		line, next, ok := bytes.Cut(rest, []byte("\n"))
		if !ok {
			// The last line may be cut short by the window; it is a closing
			// line only when the file ends there, which a read that stops short
			// does not know: read on.
			return true
		}
		if isFence(line, true) {
			return false
		}
		rest = next
	}
}

// isFence is engine/page's isFenceLine for a line cut at an LF: the CR of a
// CRLF is not part of the line, any other CR is.
func isFence(line []byte, closing bool) bool {
	l := string(bytes.TrimRight(bytes.TrimSuffix(line, []byte("\r")), " \t"))
	return l == "---" || (closing && l == "...")
}

// ReadBlob reads a whole file as it was in a commit, and its blob id. A
// missing file is fs.ErrNotExist-like: ErrNoSuchFile.
func (r *Repo) ReadBlob(ctx context.Context, commit, path string) ([]byte, string, error) {
	if !commitRe.MatchString(commit) {
		return nil, "", errors.New("not a commit id")
	}
	if ens := r.ensure(); ens != nil && !strings.ContainsAny(path, "\n\x00") {
		// A blob a partial clone lacks must not read as a file that is not
		// there: its id is known from the tree, and it is fetched first.
		if id, err := r.git(ctx, "rev-parse", "--verify", "--quiet", commit+":"+path); err == nil && hexRe.MatchString(id) {
			if err := r.EnsureBlobs(ctx, []string{id}, ens); err != nil {
				return nil, "", err
			}
		}
	}
	hs, err := r.readBlobs(ctx, []string{commit + ":" + path}, 0, true)
	if err != nil {
		return nil, "", err
	}
	if !hs[0].found {
		return nil, "", ErrNoSuchFile
	}
	return hs[0].full, hs[0].oid, nil
}

// ErrNoSuchFile: the commit has no such file.
var ErrNoSuchFile = errors.New("no such file in that commit")

// maxPredecessorCandidates bounds how many deleted files of one commit are
// looked at when searching for a file's earlier name.
const maxPredecessorCandidates = 500

// Predecessor looks, in the commit that added a file (or, for an Orphan
// version, modified it), for the file it was before: one that the same commit
// deleted (or modified: files that swapped places) and that accept recognises (by the
// start of its content as it was in the parent). Git's own rename detection
// gives up when most of the content changed in the same commit, which is what
// happens when a title is changed together with the text; an identity kept
// inside the file does not have that limit. It returns the parent commit and
// the earlier path, or "" when there is none.
func (r *Repo) Predecessor(ctx context.Context, commit string, candidate func(path string) bool, accept func(path string, head []byte) bool) (parent, path string, err error) {
	if !commitRe.MatchString(commit) {
		return "", "", errors.New("not a commit id")
	}
	parent = r.CommitOf(ctx, commit+"^")
	if parent == "" {
		return "", "", nil // the first commit: nothing came before
	}
	var changes []Change
	var ids []string
	if ens := r.ensure(); ens != nil {
		raw, err := r.DiffRaw(ctx, parent, commit)
		if err != nil {
			return "", "", err
		}
		for _, c := range raw {
			changes = append(changes, Change{Status: c.Status, Old: c.Old, New: c.New})
			ids = append(ids, c.OldID)
		}
	} else if changes, err = r.DiffNames(ctx, parent, commit); err != nil {
		return "", "", err
	}
	var paths, specs, want []string
	for i, c := range changes {
		if (c.Status != 'D' && c.Status != 'M') || (candidate != nil && !candidate(c.New)) {
			continue
		}
		paths = append(paths, c.New)
		specs = append(specs, parent+":"+c.New)
		if ids != nil {
			want = append(want, ids[i])
		}
		if len(paths) == maxPredecessorCandidates {
			break
		}
	}
	if len(paths) == 0 {
		return "", "", nil
	}
	if ens := r.ensure(); ens != nil {
		// The heads of the files this commit deleted, in one request.
		if err := r.EnsureBlobs(ctx, want, ens); err != nil {
			return "", "", err
		}
	}
	heads, err := r.readHeads(ctx, specs, HeadWindow)
	if err != nil {
		return "", "", err
	}
	for i, h := range heads {
		if h.found && accept(paths[i], h.head) {
			return parent, paths[i], nil
		}
	}
	return "", "", nil
}

const (
	// maxDeleteScan bounds how many commits are read when searching for a file
	// that was deleted before the page appeared under its present name.
	maxDeleteScan = 300
	// maxDeleteCandidates bounds the files of those commits that are looked at
	// (in a partial clone fewer, since each is a blob to fetch).
	maxDeleteCandidates        = 500
	maxDeleteCandidatesPartial = 64
)

// EarlierName looks, in the commits just before one, for a file that was
// deleted and that accept recognises: the page was deleted at one path and
// added at another by a later commit, so that no commit shows a rename. It
// reads at most maxDeleteScan commits (one `git log`) and the heads of at most
// maxDeleteCandidates deleted files (one request). It returns the commit that
// deleted the file (the newest such one) and its path, or "" when there is none.
func (r *Repo) EarlierName(ctx context.Context, commit string, candidate func(path string) bool, accept func(path string, head []byte) bool) (deleted, path string, err error) {
	if !commitRe.MatchString(commit) {
		return "", "", errors.New("not a commit id")
	}
	parent := r.CommitOf(ctx, commit+"^")
	if parent == "" {
		return "", "", nil
	}
	out, err := r.run(ctx, Cmd{Args: []string{"log", "--no-renames", "--raw", "--no-abbrev", "-z", "--no-color", "-n", strconv.Itoa(maxDeleteScan),
		"--format=%H%x00%ct%x00%an%x00%(trailers:key=Changed-via,valueonly=true,unfold=true,separator=%x2c)", parent}})
	if err != nil {
		return "", "", err
	}
	ens := r.ensure()
	limit := maxDeleteCandidates
	if ens != nil {
		limit = maxDeleteCandidatesPartial
	}
	var specs, paths, commits, ids []string
	for _, v := range parseLogChanges(out) {
		if v.Status != 'D' || (candidate != nil && !candidate(v.Path)) {
			continue
		}
		specs = append(specs, v.Commit+"^:"+v.Path)
		paths = append(paths, v.Path)
		commits = append(commits, v.Commit)
		ids = append(ids, v.OldID)
		if len(specs) == limit {
			break
		}
	}
	if len(specs) == 0 {
		return "", "", nil
	}
	if ens != nil {
		if err := r.EnsureBlobs(ctx, ids, ens); err != nil {
			return "", "", err
		}
	}
	heads, err := r.readHeads(ctx, specs, HeadWindow)
	if err != nil {
		return "", "", err
	}
	for i, h := range heads {
		if h.found && accept(paths[i], h.head) {
			return commits[i], paths[i], nil
		}
	}
	return "", "", nil
}

// parseLogChanges reads `git log --raw -z --no-renames` with the format of
// logFollow: one Version per changed file of each commit (so a commit comes
// out once for every file it changed).
func parseLogChanges(out string) []Version {
	tok := strings.Split(out, "\x00")
	var vs []Version
	for i := 0; i < len(tok); {
		h := strings.TrimLeft(tok[i], "\n")
		if !hexRe.MatchString(h) || i+4 > len(tok) {
			i++
			continue
		}
		t, an, via := logHeader(tok[i+1], tok[i+2], tok[i+3])
		i += 4
		for i < len(tok) {
			e := strings.TrimLeft(tok[i], "\n")
			if !strings.HasPrefix(e, ":") {
				break
			}
			f := strings.Fields(e[1:])
			if len(f) != 5 || i+1 >= len(tok) {
				return vs
			}
			vs = append(vs, Version{Commit: h, Time: t, Author: an, Via: via, Status: f[4][0], OldID: f[2], NewID: f[3], Path: tok[i+1]})
			i += 2
		}
	}
	return vs
}
