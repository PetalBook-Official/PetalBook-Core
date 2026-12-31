// Package push is what the server and the apps share about notices that reach a
// closed app (docs/api.md, "Push"): which kind of notice belongs to which group,
// what a notice says before and after it is opened, and how its details are
// sealed for one device. It sends nothing; that is the server's.
package push

import (
	"embed"
	"encoding/json"
	"fmt"
	"regexp"
	"strings"

	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/locale"
)

// A Group is what a person turns on or off.
type Group string

const (
	Shares        Group = "shares"
	Reminders     Group = "reminders"
	Account       Group = "account"
	Announcements Group = "announcements"
	Results       Group = "results"
)

// Groups is every group, in the order the settings list them.
var Groups = []Group{Shares, Reminders, Account, Announcements, Results}

// OnByDefault says whether a group is on for a person who chose nothing.
func (g Group) OnByDefault() bool { return g != Results }

// groupOf has every kind that can be pushed. An announcement is pushed only when
// it is urgent, which its kind does not say.
var groupOf = map[string]Group{
	userstate.NotifyInvite:     Shares,
	userstate.NotifyMention:    Shares,
	userstate.NotifyPageShared: Shares,

	userstate.NotifyTodo: Reminders,

	userstate.NotifyJoinApproved:       Account,
	userstate.NotifyAccountChanged:     Account,
	userstate.NotifyPasswordSet:        Account,
	userstate.NotifyEmailReleased:      Account,
	userstate.NotifyViewedAs:           Account,
	userstate.NotifyEmergencySignin:    Account,
	userstate.NotifyEmergencyUnready:   Account,
	userstate.NotifyEmergencyAction:    Account,
	userstate.NotifyDeletionCanceled:   Account,
	userstate.NotifyAppDisconnected:    Account,
	userstate.NotifyOfflineCopyRemoval: Account,
	userstate.NotifyModerationNotice:   Account,

	userstate.NotifyAnnouncement: Announcements,

	userstate.NotifySync:                   Results,
	userstate.NotifySpaceTakenOver:         Results,
	userstate.NotifySpaceTransferred:       Results,
	userstate.NotifySpaceRefetched:         Results,
	userstate.NotifyLinkReauth:             Results,
	userstate.NotifyDomainLapsed:           Results,
	userstate.NotifyJoinRequested:          Results,
	userstate.NotifyQuotaNear:              Results,
	userstate.NotifyQuotaOver:              Results,
	userstate.NotifyAttachmentsAutoRemoved: Results,
	userstate.NotifyPublishingTakenDown:    Results,
	userstate.NotifyPublishingFailed:       Results,
	userstate.NotifyPublishingWithheld:     Results,
	userstate.NotifyPagesLeftOnGitHub:      Results,
	userstate.NotifySpaceMovedTenant:       Results,
	userstate.NotifyTenantMerged:           Results,
	userstate.NotifyFeedbackReceived:       Results,
	userstate.NotifyFeedbackReply:          Results,
	userstate.NotifyExportReady:            Results,
	userstate.NotifyExportFailed:           Results,
	userstate.NotifyReportReceived:         Results,
	userstate.NotifyReportClosed:           Results,
	userstate.NotifyStorageDue:             Results,
	userstate.NotifyStorageMoved:           Results,
}

// GroupOf returns the group of a kind of notice, and false for one that is never
// pushed: the problems of a space, and a kind that is not known.
func GroupOf(kind string) (Group, bool) {
	g, ok := groupOf[kind]
	return g, ok
}

// texts are the sentences of one language: of each group the one that says no
// more than what sort of thing happened, and the title of each kind. A title is
// kept under its kind, or under "kind:field" (that field of the payload is
// true) or "kind:field=value"; of several the first whose names are all in the
// payload is taken.
type texts struct {
	Groups  map[Group]string    `json:"groups"`
	Details map[string][]string `json:"details"`
}

//go:embed texts/*.json
var files embed.FS

var byLanguage = func() map[string]texts {
	out := map[string]texts{}
	for _, l := range locale.Offered() {
		b, err := files.ReadFile("texts/" + l.Tag + ".json")
		if err != nil {
			panic(err)
		}
		var t texts
		if err := json.Unmarshal(b, &t); err != nil {
			panic(fmt.Errorf("push texts of %s: %w", l.Tag, err))
		}
		out[l.Tag] = t
	}
	return out
}()

func textsFor(lang string) texts {
	if t, ok := byLanguage[locale.ContentOf(lang)]; ok {
		return t
	}
	return byLanguage[locale.Default]
}

// Sentence is what a notice of the group says to everybody who sees the device,
// and to whoever carries it there. An unknown group reads as Results.
func Sentence(lang string, g Group) string {
	t := textsFor(lang)
	if s, ok := t.Groups[g]; ok {
		return s
	}
	return t.Groups[Results]
}

var name = regexp.MustCompile(`\{[A-Za-z]+\}`)

// Details is who and what a notice is about, from the facts it is stored with:
// for the person alone, so it leaves the server only sealed. ok is false where
// there is nothing to say beyond the sentence of the group.
func Details(lang, kind string, payload map[string]any) (title, body string, ok bool) {
	t := textsFor(lang)
	forms := t.Details[kind]
	for key, f := range t.Details {
		if cond, is := strings.CutPrefix(key, kind+":"); is && holds(payload, cond) {
			forms = f
		}
	}
	for _, form := range forms {
		full := true
		title = name.ReplaceAllStringFunc(form, func(n string) string {
			v, _ := payload[n[1:len(n)-1]].(string)
			full = full && strings.TrimSpace(v) != ""
			return v
		})
		if !full {
			continue
		}
		// A to-do says where it is, as the phone's own reminder does.
		if kind == userstate.NotifyTodo && payload["pageGone"] != true {
			body, _ = payload["space"].(string)
		}
		return title, body, true
	}
	return "", "", false
}

func holds(payload map[string]any, cond string) bool {
	field, value, has := strings.Cut(cond, "=")
	if has {
		return payload[field] == value
	}
	return payload[field] == true
}
