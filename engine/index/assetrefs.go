package index

import (
	"database/sql"
	"errors"
	"net/url"
	"path"
	"regexp"
	"strings"

	"petalbook.app/core/engine/page"
)

// The files under assets/ that pages refer to, kept in the asset_refs table
// (one row per page and file) so that "is this file referred to by any page"
// is one lookup. It exists for the removal of attachments no page refers to,
// which deletes user files: a reference missed here is a file lost, so what
// counts is wider than what the missing_asset check reads and is not capped
// (see allAssetRefs).

// RefKey is how a path under assets/ is kept in the table and looked up: with
// the case folded and the text in Unicode's composed form, so that a file whose
// name a file system stores in another form, or in another case, is still the
// one a page names.
func RefKey(rel string) string { return page.NameKey(rel) }

// AssetRefs are the files under assets/ (paths from the root of the space) a
// page with this body, in this folder, and this cover (the header's address, or
// "") refers to. It is what the index keeps of a page, for the drafts of a
// page that is not saved yet.
func AssetRefs(body, cover, folder string) []string {
	return allAssetRefs(body, cover, folder)
}

// allAssetRefs finds every file under assets/ a page's text refers to, in
// order of appearance and without repeats:
//
//   - the images and links of the body, as the missing_asset check reads them,
//     without its limit of rows;
//   - the cover;
//   - every mention of a path that starts with "assets/" anywhere in the
//     text, code blocks, HTML attributes and reference-style definitions
//     included: a file named in the text is not one nobody refers to.
func allAssetRefs(body, cover, folder string) []string {
	var out []string
	seen := map[string]bool{}
	add := func(rel string) {
		if rel != "" && !seen[rel] {
			seen[rel] = true
			out = append(out, rel)
		}
	}
	for _, r := range assetRefsMax(body, folder, -1) {
		add(r.rel)
	}
	if cover != "" {
		if rel, ok := resolveAsset(cover, folder); ok {
			add(rel)
		}
	}
	for _, rel := range looseAssetRefs(body) {
		add(rel)
	}
	return out
}

// WrittenAssetRefs are the files under assets/ (paths from the root of the
// space) a page shows or names, spelled as the page writes them: for a list of
// files to show a person. Unlike AssetRefs it does not guess: code blocks are
// left out, and a mention in running text counts only up to the first word that
// ends as a file name does.
func WrittenAssetRefs(body, cover, folder string) []string {
	var out []string
	seen := map[string]bool{}
	add := func(rel string) {
		if rel != "" && !seen[RefKey(rel)] {
			seen[RefKey(rel)] = true
			out = append(out, rel)
		}
	}
	for _, r := range assetRefsMax(body, folder, -1) {
		add(r.rel)
	}
	if cover != "" {
		if rel, ok := resolveAsset(cover, folder); ok {
			add(rel)
		}
	}
	var fence byte
	for _, line := range strings.Split(body, "\n") {
		if t := strings.TrimSpace(line); len(t) >= 3 && (t[0] == '`' || t[0] == '~') && strings.Count(t[:3], string(t[0])) == 3 {
			if fence == 0 {
				fence = t[0]
			} else if fence == t[0] {
				fence = 0
			}
			continue
		}
		if fence != 0 {
			continue
		}
		for from := 0; ; {
			i := strings.Index(line[from:], "assets/")
			if i < 0 {
				break
			}
			i += from
			from = i + len("assets/")
			if partOfAnother(line[:i]) {
				continue
			}
			run := line[i:]
			if j := strings.IndexAny(run, ")>(<\"'`[]\r"); j >= 0 {
				run = run[:j]
			}
			before := strings.TrimRight(line[:i], "./")
			add(namedFile(run, strings.HasSuffix(before, `"`) || strings.HasSuffix(before, "'") || strings.HasSuffix(before, "<")))
		}
	}
	return out
}

// partOfAnother reports whether an "assets/" after before is inside a longer
// name or an address of another site.
func partOfAnother(before string) bool {
	if before == "" {
		return false
	}
	if c := before[len(before)-1]; c == '-' || c == '_' || c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' {
		return true
	}
	if j := strings.LastIndexAny(before, " \t(<\"'`[="); j >= 0 {
		before = before[j+1:]
	}
	return strings.Contains(before, ":")
}

var fileExtension = regexp.MustCompile(`\.[A-Za-z0-9]{0,9}[A-Za-z][A-Za-z0-9]{0,9}$`)

// namedFile is the file a run of text that starts with "assets/" names, "" for
// none. A run between quotes or angle brackets is the name; of any other it is
// the shortest beginning, up to a space, that ends as a file name does.
func namedFile(run string, delimited bool) string {
	for end := 0; end <= len(run); end++ {
		if end < len(run) && (delimited || run[end] != ' ' && run[end] != '\t') {
			continue
		}
		rel, ok := resolveAsset(strings.TrimRight(run[:end], ".,;:!?*_ \t"), "")
		if ok && fileExtension.MatchString(rel) {
			return rel
		}
	}
	return ""
}

// ReferringPages are the paths of the pages that refer to a file under assets/.
func (x *Index) ReferringPages() (paths []string, err error) {
	err = x.one(func(db querier) error {
		rows, err := db.Query(`SELECT path FROM pages WHERE rowid IN (SELECT page FROM asset_refs) ORDER BY path`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var p string
			if err := rows.Scan(&p); err != nil {
				return err
			}
			paths = append(paths, p)
		}
		return rows.Err()
	})
	return paths, err
}

// maxMentionBytes is the longest run of text after "assets/" read as a path.
const maxMentionBytes = 1024

// maxMentionCuts is how many places of one mention a path may end at, for a
// name with spaces in it (see looseAssetRefs).
const maxMentionCuts = 16

// looseAssetRefs finds the paths under assets/ the text mentions: every run of
// characters after "assets/" up to a character that ends an address (a line
// break, a quote, a bracket or parenthesis, an angle bracket, a backtick). A
// name may hold spaces, so the run is also read as ending before each space
// (up to maxMentionCuts of them), and a path is taken as written and as
// percent-decoded, with and without a query or fragment.
func looseAssetRefs(text string) []string {
	if !strings.Contains(text, "assets/") {
		return nil
	}
	var out []string
	add := func(addr string) {
		addr = strings.TrimRight(addr, ".,;:!?*_ \t")
		if addr == "" {
			return
		}
		if rel, ok := resolveAsset(addr, ""); ok {
			out = append(out, rel)
		}
		// As written: a name may hold a "#" or a "?" or a "%".
		if c := path.Clean(addr); strings.HasPrefix(c, "assets/") {
			out = append(out, c)
		}
		if dec, err := url.PathUnescape(addr); err == nil && dec != addr {
			if c := path.Clean(dec); strings.HasPrefix(c, "assets/") {
				out = append(out, c)
			}
		}
	}
	for rest := text; ; {
		i := strings.Index(rest, "assets/")
		if i < 0 {
			break
		}
		rest = rest[i:]
		end := len(rest)
		if end > maxMentionBytes {
			end = maxMentionBytes
		}
		if j := strings.IndexAny(rest[:end], "\n\r)>(<\"'`[]"); j >= 0 {
			end = j
		}
		run := rest[:end]
		add(run)
		cuts := 0
		for k := 0; k < len(run) && cuts < maxMentionCuts; k++ {
			if run[k] == ' ' || run[k] == '\t' {
				add(run[:k])
				cuts++
			}
		}
		rest = rest[len("assets/"):]
	}
	return out
}

// Unreferenced answers which of the files (paths from the root of the space,
// under assets/) no page refers to, in the order given. It reads the index
// only, in one snapshot.
func (x *Index) Unreferenced(rels []string) ([]string, error) {
	if len(rels) == 0 {
		return nil, nil
	}
	r, err := x.begin()
	if err != nil {
		return nil, err
	}
	defer r.end()
	st, err := r.tx.Prepare(`SELECT 1 FROM asset_refs WHERE path = ? LIMIT 1`)
	if err != nil {
		return nil, err
	}
	defer st.Close()
	var out []string
	for _, rel := range rels {
		var one int
		switch err := st.QueryRow(RefKey(rel)).Scan(&one); {
		case err == nil:
		case errors.Is(err, sql.ErrNoRows):
			out = append(out, rel)
		default:
			return nil, err
		}
	}
	return out, nil
}

// ProblemPaths lists the files the index knows are not pages (no id, a header
// that cannot be read, an id another file has, a file that could not be read),
// at most limit; more is set when there are others. Their text refers to files
// too, and a page that is mended later must not find them gone.
func (x *Index) ProblemPaths(limit int) (paths []string, more bool, err error) {
	r, err := x.begin()
	if err != nil {
		return nil, false, err
	}
	defer r.end()
	rows, err := r.db.Query(`SELECT path FROM problems ORDER BY path LIMIT ?`, limit+1)
	if err != nil {
		return nil, false, err
	}
	defer rows.Close()
	for rows.Next() {
		var p string
		if err := rows.Scan(&p); err != nil {
			return nil, false, err
		}
		paths = append(paths, p)
	}
	if err := rows.Err(); err != nil {
		return nil, false, err
	}
	if len(paths) > limit {
		return paths[:limit], true, nil
	}
	return paths, false, nil
}
