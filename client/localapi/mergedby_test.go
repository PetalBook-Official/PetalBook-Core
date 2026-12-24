package localapi

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/engine/space"
)

// accounts is a host that knows the accounts of the addresses at "@acc".
type accounts struct{ Host }

func (accounts) Account(_ *Call, email string) (string, bool) {
	name, host, _ := strings.Cut(email, "@")
	id, _, _ := strings.Cut(name, "+")
	return id, host == "acc"
}

func TestWhoAMergeNames(t *testing.T) {
	t.Parallel()
	at := time.Date(2026, 1, 2, 3, 4, 5, 0, time.UTC)
	change := func(name, email string) space.MergedChange {
		return space.MergedChange{Name: name, Email: email, At: at}
	}
	from := &space.MergedFrom{At: at, Changes: []space.MergedChange{
		change("Ann New", "a+new@acc"), change("Ann Old", "a+old@acc"), // one person, renamed
		change("Me", "me+me@acc"),
		change("Out", "out@example.test"), change("B", "b+b@acc"), change("C", "c+c@acc"),
		change("D", "d+d@acc"), change("E", "e+e@acc"), change("F", "f+f@acc"),
	}}
	h := &Handlers{host: accounts{}}
	a := h.attribution(&Call{UserID: "me"}, from)
	got, _ := json.Marshal(a)
	stamp := `"at":"2026-01-02T03:04:05Z"`
	want := `{"mergedBy":[{"id":"a","name":"Ann New",` + stamp + `},{"name":"Out",` + stamp + `},{"id":"b","name":"B",` + stamp +
		`},{"id":"c","name":"C",` + stamp + `},{"id":"d","name":"D",` + stamp + `}],"mergedMore":2,"mergedSelf":true,"mergedAt":"2026-01-02T03:04:05Z"}`
	if string(got) != want {
		t.Fatalf("got %s\nwant %s", got, want)
	}

	// Where anybody can write a commit, an address names no account.
	from.Outside = true
	got, _ = json.Marshal(h.attribution(&Call{UserID: "me"}, from))
	if strings.Contains(string(got), `"id"`) || strings.Contains(string(got), "@") {
		t.Fatalf("got %s", got)
	}
	if got, _ := json.Marshal(h.attribution(&Call{}, nil)); string(got) != "{}" {
		t.Fatalf("unknown: %s", got)
	}
}
