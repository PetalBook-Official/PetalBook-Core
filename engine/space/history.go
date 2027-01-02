package space

import (
	"context"
	"encoding/base64"
	"errors"
	"regexp"
	"strconv"
	"strings"
	"time"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/page"
)

// HistoryItem is one version of a page: a commit that changed its file.
type HistoryItem struct {
	Commit string
	Time   time.Time
	Author string
	Path   string
	// Via is "token" or "mcp" for a change made with an API token or through
	// MCP, "offline" for one made on a device in a copy of the space, and "link"
	// for one by somebody without an account (its Changed-via trailer), ""
	// otherwise.
	Via string
	// Rev is the rev of the file in that version; "" for a deletion.
	Rev string
	// Change is add, edit (the content changed), move (only the path changed)
	// or delete.
	Change string
}

// VersionPage is a page as it was in one version.
type VersionPage struct {
	Commit string
	Time   time.Time
	Author string
	Path   string
	Rev    string
	Meta   page.Meta
	Body   string
}

// ErrNoVersion: the commit is not a version of this page.
var ErrNoVersion = errors.New("no such version of this page")

const (
	// maxVersionScan bounds how many pages of history one lookup of a version
	// walks when the commit is not near the path's own recent history.
	maxVersionScan = 50
	scanPage       = 100
)

var commitIDRe = regexp.MustCompile(`^[0-9a-f]{40}([0-9a-f]{24})?$`)

func classify(v gitstore.Version) string {
	switch v.Status {
	case 'A', 'C':
		return "add"
	case 'D':
		return "delete"
	case 'R':
		if v.Similarity >= 100 {
			return "move"
		}
	}
	return "edit"
}

// histCursor says where a page of history continues (see gitstore.Cursor):
// the commit the walk goes on from and the path there, with the versions of
// that walk already listed (Skip; 0 in a history without merges). Last is the
// version the previous page ended with; "" when the walk starts at Head
// afresh (the page's earlier name was found there).
type histCursor struct {
	Head, Path, Last string
	Skip             int
}

// cursorTag marks this form of cursor; a cursor of another form is refused.
const cursorTag = "h3"

func encodeCursor(c histCursor) string {
	return base64.RawURLEncoding.EncodeToString([]byte(cursorTag + "\n" + c.Last + "\n" + c.Head + "\n" + strconv.Itoa(c.Skip) + "\n" + c.Path))
}

func decodeCursor(s string) (histCursor, error) {
	bad := invalidf("Invalid cursor.")
	raw, err := base64.RawURLEncoding.DecodeString(s)
	parts := strings.SplitN(string(raw), "\n", 5)
	if err != nil || len(parts) != 5 || parts[0] != cursorTag || (parts[1] != "" && !commitIDRe.MatchString(parts[1])) ||
		!commitIDRe.MatchString(parts[2]) || checkRel(parts[4]) != nil || !strings.HasSuffix(strings.ToLower(parts[4]), ".md") {
		return histCursor{}, bad
	}
	skip, err := strconv.Atoi(parts[3])
	if err != nil || skip < 0 || skip > gitstore.MaxCursorSkip || strconv.Itoa(skip) != parts[3] {
		return histCursor{}, bad
	}
	return histCursor{Head: parts[2], Path: parts[4], Last: parts[1], Skip: skip}, nil
}

// walk returns up to limit versions of the page starting where cur says (nil:
// at head, "HEAD" or its commit), and where the next page continues (nil: the history ends).
//
// The page is followed by its id, not only by what Git recognizes as a rename.
// Changing a title renames the file, and when the text changed a lot in the
// same commit Git sees an unrelated new file and its history stops there. So
// when the walk along one path ends in the commit that added it, the commit is
// searched for a file it deleted that carried this page's id, and the walk
// goes on along that path. Such a version is an edit, not the page's creation.
func (s *Space) walk(ctx context.Context, repo gitstore.Versions, id, rel, head string, limit int, cur *histCursor) ([]gitstore.Version, *histCursor, error) {
	accept := belongs(id)
	q := gitstore.HistoryQuery{Start: head, Path: rel, Accept: accept}
	if cur != nil {
		q.After = &gitstore.Cursor{Head: cur.Head, Path: cur.Path, Skip: cur.Skip, Last: cur.Last}
	}
	var out []gitstore.Version
	// lastAdd is the newest-to-oldest walk's final version when it is an
	// addition: the place to look for an earlier name. It may be the version a
	// cursor continued after, which this call did not return.
	for hops := 0; hops < 64; hops++ {
		q.Limit = limit - len(out)
		var (
			vs   []gitstore.Version
			next *gitstore.Cursor
			err  error
		)
		if q.Limit > 0 {
			vs, next, err = repo.FileHistory(ctx, q)
			if errors.Is(err, gitstore.ErrBadCursor) {
				return nil, nil, invalidf("Invalid cursor.")
			}
			if err != nil {
				return nil, nil, err
			}
			out = append(out, vs...)
		}
		if next != nil {
			return out, &histCursor{Head: next.Head, Path: next.Path, Skip: next.Skip, Last: next.Last}, nil
		}
		// This path's history is used up. Where did it begin?
		var first *gitstore.Version
		switch {
		case len(vs) > 0:
			first = &out[len(out)-1]
		case q.Limit > 0 && q.After != nil && q.After.Last != "":
			// Nothing after the version the cursor continues after: that version
			// may be where the path begins. (After a rename the cursor's path is
			// the earlier name, which shows that version as no addition.)
			one, _, err := repo.FileHistory(ctx, gitstore.HistoryQuery{Start: q.After.Last, Path: q.After.Path, Limit: 1, Accept: accept})
			if err != nil {
				if repo.CommitOf(ctx, q.After.Last) != q.After.Last {
					return nil, nil, invalidf("Invalid cursor.") // a cursor this server did not hand out
				}
				return nil, nil, err
			}
			if len(one) == 1 && one[0].Commit == q.After.Last {
				first = &one[0]
			}
		}
		if first == nil || (first.Status != 'A' && first.Status != 'C' && !first.Orphan) {
			return out, nil, nil
		}
		parent, old, err := repo.Predecessor(ctx, first.Commit, isPagePath, accept)
		if err != nil {
			return nil, nil, err
		}
		if old == first.Path {
			old = "" // the same file: the walk was cut short, not ended
		}
		if old == "" && s.olderThan(ctx, repo, first) {
			// Deleted at one path and added at another by a later commit.
			parent, old, err = repo.EarlierName(ctx, first.Commit, isPagePath, accept) // parent: the commit that deleted it, where the walk starts
			if err != nil {
				return nil, nil, err
			}
		}
		if old == "" {
			return out, nil, nil
		}
		if len(vs) > 0 {
			out[len(out)-1].Status = 'M' // the page was renamed and rewritten here, not created
		}
		if len(out) >= limit {
			return out, &histCursor{Head: parent, Path: old}, nil
		}
		q = gitstore.HistoryQuery{Start: parent, Path: old, Accept: accept}
	}
	return out, nil, nil
}

// olderThan is true when the page was made well before the commit that
// added it at this path (its `created` date is days older), the sign of a page
// that came from elsewhere: only then is the history before searched for a
// file that was deleted. A page made where it is needs no search.
func (s *Space) olderThan(ctx context.Context, repo gitstore.Store, v *gitstore.Version) bool {
	data, _, err := repo.ReadBlob(ctx, v.Commit, v.Path)
	if err != nil {
		return false
	}
	created, err := time.Parse("2006-01-02", page.Parse(data).Meta().Created())
	return err == nil && created.Before(v.Time.UTC().AddDate(0, 0, -2))
}

// belongs is the test every version has to pass: the file, as it was then,
// has this page's id in its header. A path that another page was moved or
// created over fails it, so the history of one page never shows another's.
func belongs(id string) func(string, []byte) bool {
	return func(_ string, head []byte) bool { return page.Parse(head).Meta().ID() == id }
}

// History lists the versions of a page, newest first, following the page
// through renames and moves. cursor is the Next of the previous page. One page
// of history costs two git processes, and starts where the cursor says, not at
// the top of the history; a page that has more after it costs one more, which
// says where the walk goes on (see gitstore.Cursor).
func (s *Space) History(ctx context.Context, id string, limit int, cursor string) ([]HistoryItem, string, error) {
	rel, _, _, err := s.load(id, true)
	if err != nil {
		return nil, "", err
	}
	if limit < 1 {
		limit = 30
	}
	var cur *histCursor
	if cursor != "" {
		c, err := decodeCursor(cursor)
		if err != nil {
			return nil, "", err
		}
		cur = &c
	}
	repo, err := s.cm.git.versions()
	if err != nil {
		return nil, "", &NotCachedError{Err: err}
	}
	head := repo.Head(ctx)
	if head == "" {
		return []HistoryItem{}, "", nil
	}
	vs, next, err := s.walk(ctx, repo, id, rel, head, limit, cur)
	if err != nil {
		return nil, "", s.historyErr(err)
	}
	items := make([]HistoryItem, len(vs))
	for i, v := range vs {
		items[i] = HistoryItem{Commit: v.Commit, Time: v.Time, Author: v.Author, Via: viaName(v.Via), Path: v.Path, Rev: v.Rev, Change: classify(v)}
	}
	n := ""
	if next != nil {
		n = encodeCursor(*next)
	}
	return items, n, nil
}

func (s *Space) historyErr(err error) error {
	var nc *NotCachedError
	if errors.As(err, &nc) {
		return err
	}
	if errors.Is(err, gitstore.ErrMissing) {
		return &NotCachedError{Err: err}
	}
	var ge *gitstore.GitError
	if errors.As(err, &ge) {
		s.log.Warn("reading the history failed", "error", err)
	}
	return err
}

// Version returns the page as it was in a commit. It is ErrNoVersion unless
// that commit is one of the versions History lists for this page (and not a
// deletion), whatever the commit is: nothing but this page's own file can be
// read through it.
func (s *Space) Version(ctx context.Context, id, commit string) (*VersionPage, error) {
	if !commitIDRe.MatchString(commit) {
		return nil, ErrNoVersion
	}
	rel, _, _, err := s.load(id, true)
	if err != nil {
		return nil, err
	}
	repo, err := s.cm.git.versions()
	if err != nil {
		return nil, &NotCachedError{Err: err}
	}
	if repo.CommitOf(ctx, commit) != commit { // not an object of this repository, or not a commit
		return nil, ErrNoVersion
	}
	accept := belongs(id)
	// Usually the commit is a recent change of the file where it is now: one
	// look, starting at the commit itself.
	var found *gitstore.Version
	vs, _, err := repo.FileHistory(ctx, gitstore.HistoryQuery{Start: commit, Path: rel, Limit: 1, Accept: accept})
	if err != nil {
		return nil, s.historyErr(err)
	}
	if len(vs) == 1 && vs[0].Commit == commit {
		found = &vs[0]
	}
	// Otherwise the file had another name then: walk the page's history.
	if found == nil {
		var cur *histCursor
		for i := 0; i < maxVersionScan && found == nil; i++ {
			vs, next, err := s.walk(ctx, repo, id, rel, "HEAD", scanPage, cur)
			if err != nil {
				return nil, s.historyErr(err)
			}
			for j := range vs {
				if vs[j].Commit == commit {
					found = &vs[j]
					break
				}
			}
			if next == nil {
				break
			}
			cur = next
		}
	}
	if found == nil || found.Status == 'D' {
		return nil, ErrNoVersion
	}
	data, oid, err := repo.ReadBlob(ctx, commit, found.Path)
	if errors.Is(err, gitstore.ErrNoSuchFile) {
		return nil, ErrNoVersion
	}
	if err != nil {
		return nil, s.historyErr(err)
	}
	doc := page.Parse(data)
	if doc.Meta().ID() != id {
		return nil, ErrNoVersion
	}
	return &VersionPage{Commit: commit, Time: found.Time, Author: found.Author, Path: found.Path, Rev: oid, Meta: doc.Meta(), Body: doc.Body}, nil
}

// viaName is the short name of a Changed-via trailer value, "" for no trailer
// or one this server does not write.
func viaName(trailer string) string {
	switch trailer {
	case ViaToken:
		return "token"
	case ViaMCP:
		return "mcp"
	case ViaOffline:
		return ViaOffline
	case ViaLink:
		return ViaLink
	}
	return ""
}
