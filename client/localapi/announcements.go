package localapi

import (
	"encoding/json"
	"strings"
	"time"

	"petalbook.app/core/client/userstate"
)

// The site's announcements in the notification center (docs/api.md,
// "Announcements"). They are derived: the host works out which apply to the
// caller, and nothing is written for a person until they read or close one.
// An engine of this device has none.

// announcementPrefix starts the id of an announcement in the list:
// `announcement:<announcement id>`.
const announcementPrefix = "announcement:"

// Announcement is one that applies to the caller.
type Announcement struct {
	ID string
	// Place is where it stands among the notifications: an id of the same
	// form as theirs, which sorts by time.
	Place string
	Level string
	// Color is the color of the level, or the one chosen where a level has a choice.
	Color string
	Title string
	Lang  string
	At    time.Time
	Read  bool
	// Test: a draft its writer shows to themselves.
	Test bool
}

// AnnouncementBar is one whose bar is to be shown to the caller.
type AnnouncementBar struct {
	ID    string `json:"id"`
	Level string `json:"level"`
	Color string `json:"color"`
	Title string `json:"title"`
	Lang  string `json:"lang"`
	Until string `json:"until"`
	Test  bool   `json:"test,omitempty"`
}

// Announcements are the announcements as they stand for the caller.
type Announcements struct {
	// Items are newest first by Place.
	Items []Announcement
	// Bars are in the order they are to be shown.
	Bars []AnnouncementBar
	// MarkRead records that the caller read the announcements with these ids,
	// each one of Items. It may be nil when there are no Items.
	MarkRead func(ids []string) error
}

func (a Announcements) unread() int {
	n := 0
	for _, it := range a.Items {
		if !it.Read {
			n++
		}
	}
	return n
}

// markRead marks the announcements named by these list ids, or all of them
// for nil, that apply and are not read yet; the Items say so afterwards.
func (a *Announcements) markRead(keys []string) error {
	var want map[string]bool
	if keys != nil {
		want = make(map[string]bool, len(keys))
		for _, k := range keys {
			want[strings.TrimPrefix(k, announcementPrefix)] = true
		}
	}
	var ids []string
	var at []int
	for i, it := range a.Items {
		if !it.Read && (want == nil || want[it.ID]) {
			ids, at = append(ids, it.ID), append(at, i)
		}
	}
	if len(ids) == 0 {
		return nil
	}
	if err := a.MarkRead(ids); err != nil {
		return err
	}
	for _, i := range at {
		a.Items[i].Read = true
	}
	return nil
}

// listed are the announcements of a page: those the filter takes, older than
// the cursor.
func (a Announcements) listed(kind string, unreadOnly bool, cursor string) []Announcement {
	if kind != "" && kind != userstate.NotifyAnnouncement {
		return nil
	}
	var out []Announcement
	for _, it := range a.Items {
		if (cursor == "" || it.Place < cursor) && (!unreadOnly || !it.Read) {
			out = append(out, it)
		}
	}
	return out
}

func announcementItem(a Announcement) notificationResp {
	at := RFC3339(a.At)
	said := map[string]any{"level": a.Level, "color": a.Color, "title": a.Title, "lang": a.Lang}
	if a.Test {
		said["test"] = true
	}
	payload, _ := json.Marshal(said)
	return notificationResp{ID: announcementPrefix + a.ID, Kind: userstate.NotifyAnnouncement, Ref: a.ID,
		Payload: json.RawMessage(payload), At: &at, Read: a.Read, Derived: true}
}

// mergePage is a page of at most limit items from the stored rows and the
// announcements, both newest first, and the cursor of the next page. rows
// holds one more than limit when there are more.
func mergePage(rows []userstate.Notification, anns []Announcement, limit int) ([]notificationResp, string) {
	var out []notificationResp
	last := ""
	for len(out) < limit && (len(rows) > 0 || len(anns) > 0) {
		if len(anns) > 0 && (len(rows) == 0 || anns[0].Place > rows[0].ID) {
			out, last, anns = append(out, announcementItem(anns[0])), anns[0].Place, anns[1:]
			continue
		}
		n := rows[0]
		at := RFC3339(n.Created)
		out = append(out, notificationResp{ID: n.ID, Kind: n.Kind, Ref: n.Ref, Payload: json.RawMessage(n.Payload), At: &at, Read: n.Read})
		last, rows = n.ID, rows[1:]
	}
	if len(rows) == 0 && len(anns) == 0 {
		last = ""
	}
	return out, last
}
