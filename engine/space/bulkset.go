package space

import (
	"bytes"
	"encoding/json"
	"fmt"
	"strings"

	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/page"
)

// Changing one field of several pages (docs/api.md, "Changing a field of
// several pages"): the batch ops set and tags. Like the other batch ops they
// are one change, so one commit; unlike them they can be refused for a page's
// own sake, and then nothing is changed.

// MaxBulkNamed is the most refused pages a refusal names.
const MaxBulkNamed = 50

// MaxBulkTags is the most tags one batch change adds, and the most it removes.
const MaxBulkTags = 20

// BulkRefusal is a page a batch change would be refused for, and why.
type BulkRefusal struct{ ID, Reason string }

// BulkRefusedError is a batch change that was refused for what it would do to
// some pages: nothing was changed. Pages names the first MaxBulkNamed, Total
// is how many there are.
type BulkRefusedError struct {
	Pages []BulkRefusal
	Total int
}

func (e *BulkRefusedError) Error() string {
	if e.Total == 1 {
		return "A page would be refused the change, so nothing was changed."
	}
	return fmt.Sprintf("%d pages would be refused the change, so nothing was changed.", e.Total)
}

// BulkResult says how many pages a batch change was asked about and how many
// it changed (a page that has the value already counts, and is not touched).
type BulkResult struct{ Pages, Changed int }

// bulkEdit makes the header a page is to have from the one it has now, before
// the checks of a save: it is saveMeta's input.
type bulkEdit func(old page.Meta, rel string) (page.Meta, error)

// BatchSet gives the header key of every page the value: a property, or one of
// title, subtitle, source, created, icon and color. A value that is no value
// (null, blank text, an empty list) takes the key away. Each page is checked
// as saving it would be, and against its type's field; if any would be
// refused, a *BulkRefusedError says which and nothing changes. The rest of
// each header, its order and its comments stay as they are.
func (s *Space) BatchSet(by Author, ids []string, key string, value any) (BulkResult, error) {
	if err := checkBatch(ids); err != nil {
		return BulkResult{}, err
	}
	builtin, err := checkBulkKey(key, value)
	if err != nil {
		return BulkResult{}, err
	}
	// What the type checks a value as is what JSON makes of it.
	var seen any
	if raw, err := json.Marshal(page.Meta{{Key: key, Value: value}}); err == nil {
		var m map[string]any
		if json.Unmarshal(raw, &m) == nil {
			seen = m[key]
		}
	}
	edit := func(old page.Meta, rel string) (page.Meta, error) {
		req := old.Clone()
		if !builtin {
			return applyProps(req, page.Meta{{Key: key, Value: value}}, nil), nil
		}
		if i := req.Index(key); i >= 0 {
			if !page.ValuesEqual(req[i].Value, value) {
				req[i].Value = value
			}
			return req, nil
		}
		return append(req, page.Field{Key: key, Value: value}), nil
	}
	label := "Set " + clip(oneLine(key), 50)
	var fits func(rel string, meta page.Meta) string
	if !builtin && !propCleared(value) {
		var resolver *TypeResolver
		fits = func(rel string, meta page.Meta) string {
			if resolver == nil {
				r := s.TypeResolver()
				resolver = &r
			}
			t := resolver.For(folderOf(rel), meta.Type())
			if t == "" {
				return ""
			}
			info, ok := s.typeInfoCached(t)
			if !ok {
				return ""
			}
			if !ruleOf(info).Fits(key, seen) {
				return fmt.Sprintf("%s does not fit the field of that name in the type %s.", key, t)
			}
			return ""
		}
	}
	return s.bulk(by, ids, label, edit, fits)
}

// BatchTags adds the tags in add that a page lacks and removes those in remove
// that it has, as one change (see BatchSet for what is checked). Each list is 0
// to MaxBulkTags tags, there must be one at least, and no tag is in both. A
// single tag written as text stays text while it is the page's only one.
func (s *Space) BatchTags(by Author, ids []string, add, remove []string) (BulkResult, error) {
	if err := checkBatch(ids); err != nil {
		return BulkResult{}, err
	}
	add, err := cleanBulkTags(add)
	if err != nil {
		return BulkResult{}, err
	}
	remove, err = cleanBulkTags(remove)
	if err != nil {
		return BulkResult{}, err
	}
	if len(add)+len(remove) == 0 {
		return BulkResult{}, invalidf("Give a tag to add or to remove.")
	}
	for _, t := range add {
		for _, r := range remove {
			if t == r {
				return BulkResult{}, invalidf("The tag %q is to be both added and removed.", t)
			}
		}
	}
	edit := func(old page.Meta, rel string) (page.Meta, error) { return editTags(old, add, remove) }
	return s.bulk(by, ids, "Change tags", edit, nil)
}

// cleanBulkTags trims the tags of one list, drops the ones named twice and
// refuses what is no tag or too many.
func cleanBulkTags(tags []string) ([]string, error) {
	if len(tags) > MaxBulkTags {
		return nil, invalidf("At most %d tags can be added, and as many removed, at once.", MaxBulkTags)
	}
	var out []string
	seen := map[string]bool{}
	for _, t := range tags {
		t = strings.TrimSpace(t)
		if err := checkTagName(t); err != nil {
			return nil, err
		}
		if !seen[t] {
			seen[t] = true
			out = append(out, t)
		}
	}
	return out, nil
}

// editTags is the header with the tags changed. The form is kept: a list stays
// a list, and text stays text as long as it holds one tag; no tags at all take
// the key away.
func editTags(old page.Meta, add, remove []string) (page.Meta, error) {
	out := old.Clone()
	i := out.Index("tags")
	var elems []any
	asText := false
	if i >= 0 {
		switch v := out[i].Value.(type) {
		case nil:
		case string:
			asText = true
			elems = []any{v}
		case []any:
			elems = v
		default:
			return nil, invalidf("The tags of the page are not a list of text.")
		}
	}
	drop := map[string]bool{}
	for _, t := range remove {
		drop[t] = true
	}
	have := map[string]bool{}
	var list []any
	for _, e := range elems {
		if s, ok := e.(string); ok {
			t := strings.TrimSpace(s)
			if drop[t] {
				continue
			}
			have[t] = true
		}
		list = append(list, e)
	}
	for _, t := range add {
		if !have[t] {
			have[t] = true
			list = append(list, t)
		}
	}
	if len(list) == len(elems) && len(list) > 0 {
		same := true
		for k := range list {
			same = same && page.ValuesEqual(list[k], elems[k])
		}
		if same {
			return out, nil
		}
	}
	switch {
	case len(list) == 0 && i < 0:
		return out, nil
	case len(list) == 0:
		return append(out[:i], out[i+1:]...), nil
	}
	var v any = list
	if asText && len(list) == 1 {
		if s, ok := list[0].(string); ok {
			v = s
		}
	}
	if i < 0 {
		return append(out, page.Field{Key: "tags", Value: v}), nil
	}
	out[i].Value = v
	return out, nil
}

// checkBulkKey says whether the key of a BatchSet can be set, and whether it
// is one of the header fields with a meaning of its own, and refuses a value
// such a field cannot hold.
func checkBulkKey(key string, value any) (builtin bool, err error) {
	switch key {
	case "title", "subtitle", "created", "icon", "color":
		if _, ok := value.(string); !ok && value != nil {
			return true, invalidf("%s must be text.", key)
		}
		return true, nil
	case "source":
		switch v := value.(type) {
		case nil, string:
		case []any:
			for _, e := range v {
				if _, ok := e.(string); !ok {
					return true, invalidf("source must be text, or a list of text.")
				}
			}
		default:
			return true, invalidf("source must be text, or a list of text.")
		}
		return true, nil
	case "id", "type", "tags", "cover", "page_width":
		return false, invalidf("%q cannot be set here: a page's id and type stay, tags have their own op, and a cover and a width are set by saving the page.", key)
	}
	return false, checkPropKey(key)
}

// bulk is the change of BatchSet and BatchTags: edit makes each page's header,
// fits (when not nil) says why a page's new header is not for its type, "" when
// it is. Every page is looked at before one is written.
func (s *Space) bulk(by Author, ids []string, label string, edit bulkEdit, fits func(rel string, meta page.Meta) string) (BulkResult, error) {
	for _, id := range ids {
		s.refresh(id)
	}
	return mutate(s, by, func(tx *txn) (BulkResult, error) {
		for _, id := range ids {
			if _, _, _, err := s.load(id, false); err != nil {
				return BulkResult{}, err
			}
		}
		var refused []BulkRefusal
		var todo []string
		for _, id := range ids {
			changed, reason := s.bulkPreview(tx, id, edit, fits)
			if reason != "" {
				refused = append(refused, BulkRefusal{ID: id, Reason: reason})
			} else if changed {
				todo = append(todo, id)
			}
		}
		if len(refused) > 0 {
			total := len(refused)
			if total > MaxBulkNamed {
				refused = refused[:MaxBulkNamed]
			}
			return BulkResult{}, &BulkRefusedError{Pages: refused, Total: total}
		}
		res := BulkResult{Pages: len(ids), Changed: len(todo)}
		if len(todo) == 0 {
			return res, nil
		}
		noun := "pages"
		if len(todo) == 1 {
			noun = "page"
		}
		msg := fmt.Sprintf("%s on %d %s", label, len(todo), noun)
		if via := cleanVia(by.Via); via != "" {
			msg += "\n\nChanged-via: " + via
		}
		message := func([]gitstore.Change) string { return msg }
		if !tx.remote {
			// What was pending is committed first, by its own authors: the
			// commit of this change holds nothing else.
			if err := s.cm.FlushChange(); err != nil {
				return BulkResult{}, fmt.Errorf("could not commit what was waiting before the change: %w", err)
			}
		}
		for _, id := range todo {
			_, err := s.saveWith(tx, id, "", rebaseNone, nil, func(old page.Meta, body string) (page.Meta, string, error) {
				rel, _ := s.idx.PathByID(id)
				m, err := edit(old, rel)
				return m, body, err
			})
			if err != nil {
				return BulkResult{}, err
			}
		}
		if tx.remote {
			tx.message = message
			return res, nil
		}
		if err := s.cm.FlushChangeAs(message); err != nil {
			return BulkResult{}, fmt.Errorf("the pages were changed but could not be committed yet: %w", err)
		}
		return res, nil
	})
}

// bulkPreview is what saving the page with edit's header would do, without
// writing: whether the file would change, or why the save would be refused.
func (s *Space) bulkPreview(tx *txn, id string, edit bulkEdit, fits func(rel string, meta page.Meta) string) (changed bool, reason string) {
	rel, data, _, err := s.load(id, false)
	if err != nil {
		return false, err.Error()
	}
	doc := page.Parse(data)
	if len(doc.Problems()) > 0 {
		return false, "The page's header cannot be read."
	}
	old := doc.Meta()
	req, err := edit(old.Clone(), rel)
	if err == nil {
		var meta page.Meta
		if meta, err = saveMeta(id, old, req); err == nil {
			if fits != nil {
				if why := fits(rel, meta); why != "" {
					return false, why
				}
			}
			if err = doc.SetMeta(meta); err != nil {
				err = invalidf("%v.", err)
			} else {
				newData := s.withIDs(rel, doc.Bytes())
				if err = tx.by.checkFileSize(rel, int64(len(newData)), int64(len(data))); err == nil {
					return !bytes.Equal(newData, data) || old.Title() != meta.Title(), ""
				}
			}
		}
	}
	if inv, ok := err.(*InvalidError); ok {
		return false, inv.Msg
	}
	return false, err.Error()
}
