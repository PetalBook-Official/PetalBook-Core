package copies

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"
)

const (
	commitA = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
	commitB = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"
)

// Only the end of the membership takes a copy at once.
func TestHowTheAccessWasLost(t *testing.T) {
	t.Parallel()
	for reason, want := range map[string]removal{UnsharedMembership: releaseCopy, UnsharedSpace: keepCopy, "": keepCopy, "a later word": keepCopy, "Membership": keepCopy} {
		if v := decideHead(situation{}, Head{State: HeadUnshared, Reason: reason}); v.Remove != want || v.Access != accessRead || v.Reason != ReasonUnshared {
			t.Errorf("%q: %+v", reason, v)
		}
	}
	if v := decideHead(situation{Other: reachYes}, Head{State: HeadUnshared, Reason: UnsharedMembership}); v != (verdict{Known: true}) {
		t.Errorf("reached another way: %+v", v)
	}
}

func TestDecideHead(t *testing.T) {
	t.Parallel()
	write := verdict{Known: true, Access: accessWrite, Send: true}
	fetch := write
	fetch.Fetch = true
	ro := verdict{Known: true, Access: accessRead, Reason: ReasonNoPermission}
	roFetch := ro
	roFetch.Fetch = true
	lost := verdict{Known: true, Access: accessRead, Reason: ReasonUnshared}
	unshared := lost
	unshared.Remove = releaseCopy
	held := verdict{Known: true, Access: accessRead, Reason: ReasonGone}
	gone := held
	gone.Remove = releaseCopy
	writeCurrent, fetchCurrent := write, fetch // the server is where this device knows it
	writeCurrent.Current, fetchCurrent.Current = true, true
	for _, c := range []struct {
		name  string
		s     situation
		state string
		tip   string
		want  verdict
	}{
		{"nothing new", situation{}, HeadOK, commitA, writeCurrent},
		{"moved", situation{}, HeadOK, commitB, fetch},
		{"unsent", situation{Unsent: true}, HeadOK, commitA, fetchCurrent},
		{"by hand", situation{ByHand: true}, HeadOK, commitA, fetchCurrent},
		{"unknown tip is no change", situation{}, HeadOK, "", write},
		{"unknown tip, unsent", situation{Unsent: true}, HeadOK, "", fetch},
		{"read-only", situation{Unsent: true}, HeadReadOnly, commitA, ro},
		{"read-only, moved", situation{}, HeadReadOnly, commitB, roFetch},
		{"off", situation{Unsent: true}, HeadOff, "", verdict{Known: true, Send: true, Reason: ReasonOff, Remove: sendThenRelease}},
		{"disabled", situation{Unsent: true}, HeadDisabled, commitB, verdict{Known: true, Access: accessRead, Reason: ReasonDisabled}},
		{"restoring", situation{Unsent: true}, HeadRestoring, "", verdict{Known: true}},
		{"restoring, and was not known", situation{Gone: true}, HeadRestoring, "", verdict{Known: true, Access: accessRead, Reason: ReasonRestoring}},
		{"unshared", situation{}, HeadUnshared, "", lost},
		{"unshared, not known before", situation{Gone: true}, HeadUnshared, "", lost},
		{"unshared, for long", situation{Waited: true}, HeadUnshared, "", unshared},
		{"unshared for long, perhaps reached another way", situation{Waited: true, Other: reachUnknown}, HeadUnshared, "", lost},
		{"unshared, reached another way", situation{Other: reachYes}, HeadUnshared, "", verdict{Known: true}},
		{"gone", situation{}, HeadGone, "", held},
		{"gone, for long", situation{Waited: true}, HeadGone, "", gone},
		{"gone for long, reached another way", situation{Waited: true, Other: reachYes}, HeadGone, "", verdict{Known: true}},
		{"gone for long, perhaps reached another way", situation{Waited: true, Other: reachUnknown}, HeadGone, "", held},
		{"gone, reached another way", situation{Other: reachYes}, HeadGone, "", verdict{Known: true}},
		{"gone, perhaps reached another way", situation{Other: reachUnknown}, HeadGone, "", verdict{Known: true, Access: accessRead, Reason: ReasonGone}},
		{"gone for long, and for another too", situation{Waited: true, Other: reachGone}, HeadGone, "", gone},
		{"gone, another says to remove it", situation{Other: reachRemoved}, HeadGone, "", removalAsked},
		{"off, another says to remove it", situation{Other: reachRemoved}, HeadOff, "", removalAsked},
		{"remove", situation{Unsent: true, Other: reachYes}, HeadRemove, "", verdict{Known: true, Reason: ReasonRemoved, Remove: removeCopy, Confirm: true}},
		{"no state", situation{}, "", commitB, verdict{}},
		{"a state of a later version", situation{}, "wipe", commitB, verdict{}},
	} {
		c.s.Space, c.s.Shared = "S1", commitA
		if got := decideHead(c.s, Head{Space: "S1", Tip: c.tip, State: c.state}); got != c.want {
			t.Errorf("%s: %+v, want %+v", c.name, got, c.want)
		}
	}
	if got := decideHead(situation{Space: "S1"}, Head{Space: "S2", State: HeadRemove}); got != (verdict{}) {
		t.Errorf("the answer for another space: %+v", got)
	}
}

func TestDecideEnded(t *testing.T) {
	t.Parallel()
	ro := verdict{Known: true, Access: accessRead, Reason: ReasonSignedOut}
	rel := ro
	rel.Remove = releaseCopy
	rm := verdict{Known: true, Reason: ReasonRemoved, Remove: removeCopy, Confirm: true}
	unknown := verdict{Access: accessRead, Reason: ReasonSignedOut}
	held := verdict{Known: true, Access: accessRead, Reason: ReasonGone}
	for _, c := range []struct {
		name   string
		copies string
		remove []string
		other  reach
		mine   bool
		want   verdict
	}{
		{"does not say", "", nil, reachNone, true, unknown},
		{"does not say, another reaches it", "", nil, reachYes, true, verdict{}},
		{"says something new", "wipe", nil, reachNone, true, unknown},
		{"keep", KeepCopies, nil, reachNone, true, ro},
		{"keep, another reaches it", KeepCopies, nil, reachYes, true, verdict{Known: true}},
		{"release", ReleaseCopies, nil, reachNone, true, rel},
		{"release, another reaches it", ReleaseCopies, nil, reachYes, true, verdict{Known: true}},
		{"release, another may reach it", ReleaseCopies, nil, reachUnknown, true, ro},
		{"release, another says to remove it", ReleaseCopies, nil, reachRemoved, true, rm},
		{"keep, another says to remove it", KeepCopies, nil, reachRemoved, true, rm},
		{"keep, another says it is gone", KeepCopies, nil, reachGone, true, held},
		{"does not say, another says it is gone", "", nil, reachGone, true, held},
		{"release, another says it is gone", ReleaseCopies, nil, reachGone, true, rel},
		{"another says it is gone, a copy of another credential", KeepCopies, nil, reachGone, false, verdict{}},
		{"another says to remove it, a copy of another credential", KeepCopies, nil, reachRemoved, false, verdict{}},
		{"release, a copy of another credential", ReleaseCopies, nil, reachNone, false, verdict{}},
		{"remove", RemoveCopies, nil, reachNone, true, rm},
		{"remove takes every copy of the account", RemoveCopies, nil, reachYes, false, rm},
		{"this one", KeepCopies, []string{"S0", "S1"}, reachYes, false, rm},
		{"this one, and nothing else said", "", []string{"S1"}, reachNone, true, rm},
		{"another one", KeepCopies, []string{"S2"}, reachNone, true, ro},
	} {
		s := situation{Space: "S1", Shared: commitA, Unsent: true, Other: c.other}
		if got := decideEnded(s, &Ended{Copies: c.copies, Remove: c.remove}, c.mine); got != c.want {
			t.Errorf("%s: %+v, want %+v", c.name, got, c.want)
		}
	}
}

// Whatever comes, a copy is deleted for one of the words that say so and for
// nothing else.
func FuzzDecideNeverRemovesWithoutBeingTold(f *testing.F) {
	for _, s := range []string{`{"copies":"remove"}`, `{"copies":null}`, `{"remove":[""]}`, `{"state":"gone"}`, `{"state":"unshared"}`, `{"state":"GONE"}`, `<html>`, `{"copies":"release "}`} {
		f.Add(s, uint8(0), true)
	}
	f.Fuzz(func(t *testing.T, text string, other uint8, mine bool) {
		var e wireError
		var h struct{ ID, State, Tip string }
		if json.Unmarshal([]byte(text), &e) != nil {
			e = wireError{}
		}
		if json.Unmarshal([]byte(text), &h) != nil {
			h.State = text
		}
		s := situation{Space: "S1", Other: reach(other % 5), Waited: other&8 != 0}
		away := s.Other == reachNone || s.Other == reachGone
		en := &Ended{Remove: e.Remove}
		if e.Copies != nil {
			en.Copies = *e.Copies
		}
		named := false
		for _, r := range e.Remove {
			named = named || r == "S1"
		}
		if v := decideEnded(s, en, mine); v.Remove != keepCopy && !named && en.Copies != RemoveCopies && (en.Copies != ReleaseCopies || !away || !mine) && (s.Other != reachGone || !s.Waited || !mine) && (s.Other != reachRemoved || !mine) {
			t.Errorf("%q: %+v", text, v)
		}
		if v := decideHead(s, Head{Space: "S1", State: h.State, Tip: h.Tip}); v.Remove != keepCopy && h.State != HeadRemove && h.State != HeadOff && s.Other != reachRemoved &&
			(h.State != HeadUnshared && (h.State != HeadGone || !s.Waited) || !away) {
			t.Errorf("%q: %+v", text, v)
		}
	})
}

func TestIsCommit(t *testing.T) {
	t.Parallel()
	got := []bool{isCommit(commitA), isCommit(""), isCommit("HEAD"), isCommit(strings.ToUpper(commitA)), isCommit(commitA + "a")}
	if !reflect.DeepEqual(got, []bool{true, false, false, false, false}) {
		t.Error(got)
	}
}
