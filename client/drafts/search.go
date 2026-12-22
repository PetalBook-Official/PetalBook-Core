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
// bytes. They bound the work of a request (about half a second of one
// processor).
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
// first (a draft that does not fit is passed over), so that no more than one
// body is held and the state's connection is free between drafts. ctx is
// looked at before each.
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
		hits   []Hit    // in the order they were given to the matcher
		spaces []string // the space of each
		room   = MaxSearchBytes
	)
	for _, size := range sizes {
		if len(hits) == MaxSearchDrafts {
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
		title := meta.Title()
		label, untitled := page.Label(title, d.Body)
		hit := Hit{PageID: size.PageID, Label: Label{Title: title, Label: label, Untitled: untitled},
			Subtitle: meta.Subtitle(), Sources: meta.Sources(), Excerpt: page.Excerpt(d.Body)}
		if err := m.Add(title, hit.Subtitle, hit.Sources, d.Body); err != nil {
			return nil, err
		}
		hits, spaces = append(hits, hit), append(spaces, size.SpaceID)
	}
	matched, err := m.Matches()
	if err != nil || len(matched) == 0 {
		return nil, err
	}
	out := map[string][]Hit{}
	for _, i := range matched {
		out[spaces[i]] = append(out[spaces[i]], hits[i])
	}
	return out, nil
}
