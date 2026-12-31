package wire_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"slices"
	"syscall"
	"testing"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/localstate"
	"petalbook.app/core/client/phone"
	"petalbook.app/core/client/phone/wire"
	"petalbook.app/core/internal/convert"
)

// One table over all error words, which the shells of all systems go by.
func TestEveryErrorHasItsWord(t *testing.T) {
	cancelled, cancel := context.WithCancel(context.Background())
	cancel()
	var seen []string
	for _, tc := range []struct {
		err          error
		ctx          context.Context
		word, server string
	}{
		{err: phone.ErrNotNow, word: "not_now"},
		{err: phone.ErrOtherPerson, word: "other_person"},
		{err: phone.ErrOpen, word: "open"},
		{err: phone.ErrClosed, word: "closed"},
		{err: copies.ErrClosed, word: "closed"},
		{err: io.ErrClosedPipe, word: "closed"},
		{err: context.Canceled, word: "closed"}, // the engine under a call that goes on
		{err: copies.ErrPaused, word: "paused"},
		{err: fmt.Errorf("%w: %w", phone.ErrLeft, copies.ErrDiskFull), word: "left"},
		{err: fmt.Errorf("x: %w", copies.ErrUnsent), word: "unsent"},
		{err: copies.ErrNoCopy, word: "no_copy"},
		{err: fmt.Errorf("%w: %w", localstate.ErrVersion, convert.ErrNewer), word: "newer"},
		{err: fmt.Errorf("%w: %w", copies.ErrDiskFull, convert.ErrNewer), word: "newer"},
		{err: copies.ErrDiskFull, word: "disk_full"},
		{err: fmt.Errorf("x: %w", &fs.PathError{Op: "write", Path: "x", Err: syscall.ENOSPC}), word: "disk_full"},
		{err: &copies.Ended{Code: "account_disabled"}, word: "ended", server: "account_disabled"},
		{err: &copies.Refusal{Code: "no_permission"}, word: "refused", server: "no_permission"},
		{err: &copies.Unavailable{Offline: true, Err: io.EOF}, word: "offline"},
		{err: &copies.Unavailable{Offline: true, Err: context.DeadlineExceeded}, word: "offline"}, // a dead network
		{err: &copies.Unavailable{Err: io.EOF}, ctx: cancelled, word: "canceled"},
		{err: context.DeadlineExceeded, ctx: cancelled, word: "canceled"},
		{err: context.DeadlineExceeded, word: "failed"}, // a wait of the engine's own, as for a space in use
		{err: wire.ErrCanceled, word: "canceled"},
		{err: errors.New("anything else"), word: "failed"},
	} {
		ctx := tc.ctx
		if ctx == nil {
			ctx = context.Background()
		}
		f := wire.FaultOf(ctx, tc.err)
		if f.Word != tc.word || f.Server != tc.server || f.Message == "" {
			t.Errorf("%v: %+v, not %q %q", tc.err, f, tc.word, tc.server)
		}
		seen = append(seen, f.Word)
	}
	slices.Sort(seen)
	all := slices.Sorted(slices.Values(wire.Words))
	if got := slices.Compact(seen); !slices.Equal(got, all) {
		t.Errorf("the words are %v, the table has %v", all, got)
	}
}

func TestSignOutChoices(t *testing.T) {
	for how, way := range map[string]copies.Leaving{"": copies.NotAsked, "send": copies.SendFirst, "export": copies.ExportFirst, "discard": copies.DiscardThem} {
		if got, err := wire.Leaving(how); err != nil || got != way {
			t.Errorf("%q: %v %v", how, got, err)
		}
	}
	if _, err := wire.Leaving("delete"); err == nil {
		t.Error("an unknown choice is taken")
	}
}

func TestTokenAnswer(t *testing.T) {
	for _, tc := range []struct{ in, token, kind string }{
		{`{"token":"abc"}`, "abc", ""},
		{`{"Token":"abc"}`, "abc", ""},
		{`{"notNow":true}`, "", "not_now"},
		{`{"ended":{"code":"x","message":"m","copies":"remove","remove":["S"]}}`, "", "ended"},
		{`{}`, "", "none"},
		{`nonsense`, "", "none"},
	} {
		tok, err := wire.ParseTokenAnswer([]byte(tc.in)).Result()
		kind := ""
		var ended *phone.Ended
		switch {
		case errors.Is(err, phone.ErrNotNow):
			kind = "not_now"
		case errors.As(err, &ended):
			kind = "ended"
			if ended.Code != "x" || ended.Msg != "m" || ended.Copies != "remove" || !slices.Equal(ended.Remove, []string{"S"}) {
				t.Errorf("%s: %+v", tc.in, ended)
			}
		case err != nil:
			kind = "none"
		}
		if tok != tc.token || kind != tc.kind {
			t.Errorf("%s: %q %v", tc.in, tok, err)
		}
	}
}

func TestOptions(t *testing.T) {
	var o wire.Options
	if err := json.Unmarshal([]byte(`{"dir":"/d","origin":"https://x.example","person":"p","name":"n","device":"dev","version":"1.2","os":"linux","engine":"abc","bridge":1,"cacheLimit":7,"writes":true,"metered":true,"temp":"/t"}`), &o); err != nil {
		t.Fatal(err)
	}
	got := o.Phone("desktop")
	want := copies.Client{Platform: "desktop", Version: "1.2", OS: "linux", Bridge: 1, Engine: "abc"}
	if got.Dir != "/d" || got.Origin != "https://x.example" || got.Person != "p" || got.Name != "n" || got.Device != "dev" || got.CacheLimit != 7 || !got.Writes || !got.Metered || got.Client != want || o.Temp != "/t" {
		t.Errorf("%+v", got)
	}
}
