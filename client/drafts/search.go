package drafts

import (
	"cmp"
	"context"
	"errors"
	"slices"
	"strings"

	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/index"
	"petalbook.app/core/engine/page"
)

// The limits of one search of a person's drafts: the newest drafts are read,
// until there are this many or their headers and bodies come to this many
// bytes. They bound the work of a request: about a second of one processor for
// ordinary text, and several for one very large draft of short lines, since the
// Markdown is read line by line.
const (
	MaxSearchDrafts = 200
	MaxSearchBytes  = 2 << 20
)

// Hit is a page that the draft of it matches, as the draft has it.
type Hit struct {
	PageID   string
	Label    Label
	Subtitle string
	Sources  []string
	Excerpt  string
}

// Search matches the text q against the user's own drafts in the spaces named,
// which are those they may read, as the index matches pages: title, subtitle,
// source and body, or the title alone when titleOnly. The hits of a space are
// by relevance among the drafts; nil when there are none. It says nothing of
// the files: the caller leaves out the pages that their files match (see
// index.Unmatched).
//
// Nothing is kept between searches. One query lists the sizes of the drafts;
// those chosen by the limits are then read one at a time by their key, newest
// first (a draft that does not fit is passed over), so that the state's
// connection is free between drafts. The bodies, MaxSearchBytes at most, are
// held until it is known which match: the label and the excerpt each read a
// whole body, and are worked out for those alone. ctx is looked at before each
// draft.
func (s *Service) Search(ctx context.Context, userID string, spaceIDs []string, q string, titleOnly bool) (map[string][]Hit, error) {
	m, ok := index.NewMatcher(q, titleOnly)
	if !ok || userID == "" || len(spaceIDs) == 0 {
		return nil, nil
	}
	defer m.Close()
	sizes, err := userstate.UserDraftSizes(ctx, s.db.Q(), userID)
	if err != nil {
		return nil, err
	}
	in := make(map[string]bool, len(spaceIDs))
	for _, id := range spaceIDs {
		in[id] = true
	}
	sizes = slices.DeleteFunc(sizes, func(d userstate.DraftSize) bool { return !in[d.SpaceID] })
	slices.SortFunc(sizes, func(a, b userstate.DraftSize) int {
		return cmp.Or(b.Updated.Compare(a.Updated), strings.Compare(a.SpaceID, b.SpaceID), strings.Compare(a.PageID, b.PageID))
	})
	var (
		read []draftText // in the order they were given to the matcher
		room = MaxSearchBytes
	)
	for _, size := range sizes {
		if len(read) == MaxSearchDrafts {
			break
		}
		if size.Bytes > room {
			continue
		}
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		d, err := userstate.GetDraft(ctx, s.db.Q(), size.SpaceID, size.PageID, userID)
		if errors.Is(err, userstate.ErrNotFound) {
			continue // committed or discarded since
		}
		if err != nil {
			return nil, err
		}
		var meta page.Meta
		if err := meta.UnmarshalJSON([]byte(d.Meta)); err != nil {
			// Not the error: it can quote the header.
			s.log.Warn("a draft's header could not be read for a search; it is not searched", "space", size.SpaceID, "page", size.PageID)
			continue
		}
		room -= size.Bytes
		if err := m.Add(meta.Title(), meta.Subtitle(), meta.Sources(), d.Body); err != nil {
			return nil, err
		}
		read = append(read, draftText{size.SpaceID, size.PageID, meta, d.Body})
	}
	matched, err := m.Matches()
	if err != nil || len(matched) == 0 {
		return nil, err
	}
	out := map[string][]Hit{}
	for _, i := range matched {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		d := read[i]
		title := d.meta.Title()
		label, untitled := page.Label(title, d.body)
		out[d.spaceID] = append(out[d.spaceID], Hit{PageID: d.pageID, Label: Label{Title: title, Label: label, Untitled: untitled},
			Subtitle: d.meta.Subtitle(), Sources: d.meta.Sources(), Excerpt: page.Excerpt(d.body)})
	}
	return out, nil
}

// draftText is a draft that a search has read.
type draftText struct {
	spaceID, pageID string
	meta            page.Meta
	body            string
}
