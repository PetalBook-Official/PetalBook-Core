package push

import (
	"slices"
	"strings"
	"testing"

	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/locale"
)

func TestEveryKindHasAGroup(t *testing.T) {
	never := []string{userstate.NotifyProblems}
	for _, kind := range userstate.NotifyKindNames {
		if _, ok := GroupOf(kind); ok == slices.Contains(never, kind) {
			t.Errorf("%s: pushed is %v; a new kind goes into groupOf, or into the kinds that are never pushed", kind, ok)
		}
	}
	for kind := range groupOf {
		if !userstate.KnownNotifyKind(kind) {
			t.Errorf("%s is no kind of notice", kind)
		}
	}
	if _, ok := GroupOf("made_up"); ok {
		t.Error("an unknown kind is pushed")
	}
}

func TestTexts(t *testing.T) {
	// What these say is made of counts and names of limits; they keep the sentence of their group.
	without := []string{userstate.NotifyQuotaNear, userstate.NotifyQuotaOver, userstate.NotifyPublishingWithheld,
		userstate.NotifyFeedbackReceived, userstate.NotifyFeedbackReply, userstate.NotifyReportReceived,
		userstate.NotifyStorageDue, userstate.NotifyStorageMoved}
	for _, l := range locale.Offered() {
		tx := byLanguage[l.Tag]
		if len(tx.Groups) != len(Groups) {
			t.Errorf("%s: %d sentences for %d groups", l.Tag, len(tx.Groups), len(Groups))
		}
		for _, g := range Groups {
			if s := Sentence(l.Tag, g); strings.TrimSpace(s) == "" || strings.Contains(s, "{") {
				t.Errorf("%s: the sentence of %s is %q", l.Tag, g, s)
			}
		}
		has := map[string]bool{}
		for key := range tx.Details {
			kind, _, _ := strings.Cut(key, ":")
			has[kind] = true
			if _, ok := GroupOf(kind); !ok {
				t.Errorf("%s: details of %s, which is not pushed", l.Tag, key)
			}
			if len(tx.Details[key]) != len(byLanguage[locale.Default].Details[key]) {
				t.Errorf("%s: %s has other forms than in %s", l.Tag, key, locale.Default)
			}
		}
		for kind := range groupOf {
			if has[kind] == slices.Contains(without, kind) {
				t.Errorf("%s: details of %s: %v", l.Tag, kind, has[kind])
			}
		}
	}
	if Sentence("en-GB", Reminders) != "To-do reminder" || Sentence("xx", Reminders) != "To-do reminder" || Sentence("zh-CN", "made_up") != Sentence("zh-CN", Results) {
		t.Error("a language or a group that is not known has no sentence")
	}
}

func TestDetails(t *testing.T) {
	type p = map[string]any
	for _, c := range []struct {
		kind        string
		payload     p
		title, body string
	}{
		{"page_shared", p{"by": "Ada", "title": "Plan"}, "Ada shared “Plan” with you", ""},
		{"page_shared", p{"by": "Ada", "title": ""}, "Ada shared “Untitled page” with you", ""},
		{"page_shared", p{"by": "", "byUsername": "ada", "title": "Plan"}, "ada shared “Plan” with you", ""},
		{"page_shared", p{"by": "Ada", "title": "", "invited": true}, "Ada shared a page with you", ""},
		{"invite", p{"space": "Team"}, "Added to the space “Team”", ""},
		// What a name looks like is not read as a place for another one.
		{"invite", p{"by": "{space}", "space": "Team"}, "{space} added you to “Team”", ""},
		{"todo", p{"title": "Call", "space": "Team"}, "Call", "Team"},
		{"todo", p{"title": "Call", "space": "Team", "pageGone": true}, "Call", ""},
		{"sync", p{"space": "Team", "event": "ok"}, "The sync of “Team” works again", ""},
		{"account_deletion_canceled", p{"cause": "apple"}, "Account deletion canceled", ""},
		{"app_disconnected", p{"by": "space", "space": "Team"}, "Third-party apps can no longer use “Team”", ""},
		{"app_disconnected", p{"by": "admin", "tokens": 1.0}, "An administrator disconnected your apps or tokens", ""},
	} {
		title, body, ok := Details("en-US", c.kind, c.payload)
		if !ok || title != c.title || body != c.body {
			t.Errorf("%s %v: %q %q %v", c.kind, c.payload, title, body, ok)
		}
	}
	for _, c := range []struct {
		kind    string
		payload p
	}{{"quota_near", p{"quota": "bytes"}}, {"todo", p{"title": " "}}, {"sync", p{"space": "Team"}}, {"invite", nil}, {"made_up", nil}} {
		if title, _, ok := Details("en-US", c.kind, c.payload); ok {
			t.Errorf("%s %v says %q", c.kind, c.payload, title)
		}
	}
}
