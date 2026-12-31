package copies_test

import (
	"fmt"
	"maps"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
)

// Every request about the copies of an account names the installation, but for
// what git itself fetches.
func TestEveryRequestNamesItsInstallation(t *testing.T) {
	t.Parallel()
	o := newSolo(t)
	install := o.srv.Registered(o.sp.ID)
	o.d.edit(o.id, o.page, add("typed\n"))
	o.d.pass(time.Hour)
	if err := o.d.svc.SyncNow(t.Context(), o.id); err != nil {
		t.Fatal(err)
	}
	if _, err := o.d.svc.Offers(t.Context(), o.d.svc.Accounts()[0].ID); err != nil {
		t.Fatal(err)
	}
	n := 0
	for i, in := range o.srv.Installs() {
		route := o.srv.Seen()[i]
		switch git := strings.Contains(route, "/api/app/git/"); {
		case git, strings.HasSuffix(route, "/api/session"): // whose token it is, is not known yet
		case in != install || install == "":
			t.Errorf("%s names %q, not %q", route, in, install)
		default:
			n++
		}
	}
	if n == 0 {
		t.Error("nothing was asked")
	}
}

// Two installations with one token: a removal asked for one of them takes its
// copy at the next question, and the other goes on.
func TestARemovalReachesOneInstallation(t *testing.T) {
	t.Parallel()
	o := newSolo(t)
	mine := o.srv.Registered(o.sp.ID)
	d := newDevice(t)
	id := d.keep(o.srv, o.tok, o.sp.ID)
	if his := o.srv.Registered(o.sp.ID); his == mine {
		t.Fatal("both have one id")
	}
	o.srv.RemoveOn(o.sp.ID, mine)
	for range 3 {
		o.d.pass(time.Hour)
		o.d.svc.Poll()
		d.pass(time.Hour)
		d.svc.Poll()
	}
	o.isGone(t)
	if s := d.status(id); s.State != copies.StateOK {
		t.Errorf("the other: %+v", s)
	}
}

// A sign-in that had ended before the start registers one copy once, so that a
// removal asked for since is heard.
func TestAnEndedSignInHearsOfARemoval(t *testing.T) {
	t.Parallel()
	for name, remove := range map[string]bool{"a removal": true, "none": false} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			o := newSolo(t)
			keep := copies.KeepCopies
			o.srv.Credential(o.tok, func(c *copiestest.Credential) { c.Ended, c.Copies = true, &keep })
			o.d.pass(time.Hour)
			o.d.svc.Poll()
			o.d.svc.Poll()
			if remove {
				o.srv.RemoveOn(o.sp.ID, o.srv.Registered(o.sp.ID))
			}
			puts := func() (n int) {
				for _, r := range o.srv.Seen() {
					if strings.HasPrefix(r, "PUT ") {
						n++
					}
				}
				return n
			}
			before := puts()
			// With no answer the first time it is made again.
			o.srv.Next(copiestest.Register, copiestest.Fault{Status: http.StatusInternalServerError})
			o.d.restart()
			for range 4 {
				o.d.svc.Poll()
				o.d.pass(24 * time.Hour)
			}
			if n := puts() - before; n != 2 {
				t.Errorf("registered %d times", n)
			}
			if remove {
				o.isGone(t)
			} else if o.d.status(o.id).ID == "" {
				t.Error("the copy is gone")
			}
		})
	}
}

// With more copies than one question holds, what the server said before it
// refused a later part is done, and the rest is asked for when it said.
func TestHeadsAnsweredInPart(t *testing.T) {
	t.Parallel()
	srv := copiestest.New(t)
	d, tok := newDevice(t), srv.Token("bo")
	const many = copies.MaxHeads + 2
	ids := map[string]*copiestest.Space{}
	for i := range many {
		sp := srv.AddSpace(fmt.Sprintf("SPACE%05d", i), "Work", "bo", false)
		ids[d.keep(srv, tok, sp.ID)] = sp
	}
	order := slices.Sorted(maps.Keys(ids))
	first, last := order[0], order[many-1]
	for _, id := range []string{first, last} {
		create(t, ids[id].Sp(), "New", "from there\n")
	}
	has := func(id string) bool {
		_, err := os.Stat(filepath.Join(d.svc.Root(id), "New.md"))
		return err == nil
	}
	d.pass(time.Hour)
	srv.Reset()
	srv.Next(copiestest.Heads, copiestest.Fault{}, copiestest.Fault{Status: http.StatusTooManyRequests, Code: "rate_limited", RetryAfter: 20})
	d.svc.Poll()
	wait := d.svc.Poll().Sub(d.now())
	if n := srv.Count(copiestest.Heads); n != 2 {
		t.Fatalf("%d heads", n)
	}
	if !has(first) || has(last) {
		t.Errorf("the first part: %v, the second: %v", has(first), has(last))
	}
	if wait > 20*time.Second || wait < 19*time.Second {
		t.Errorf("it goes on in %v", wait)
	}
	// Something written meanwhile does not have it asked before.
	d.edit(first, d.create(first, "Mine", "here\n"), add("more\n"))
	if wait := d.svc.Poll().Sub(d.now()); wait < 19*time.Second {
		t.Errorf("it asks in %v", wait)
	}
	d.pass(20 * time.Second)
	d.svc.Poll()
	d.svc.Poll()
	if n := srv.Count(copiestest.Heads); n != 3 {
		t.Errorf("%d heads: not only the rest was asked for", n)
	}
	if !has(last) {
		t.Error("the rest was not done")
	}
	// Refused with nothing new said, it waits as after any failure.
	srv.Always(copiestest.Heads, copiestest.Fault{Status: http.StatusTooManyRequests, Code: "rate_limited", RetryAfter: 1})
	d.pass(time.Hour)
	d.svc.Poll()
	if wait := d.svc.Poll().Sub(d.now()); wait < 30*time.Second {
		t.Errorf("it asks again in %v", wait)
	}
}

// When a later part goes on failing, the copies of the parts before it are asked
// about again all the same, and a removal of one of them is heard. It is not
// asked more often for that.
func TestAPartThatFailsKeepsNoOtherWaiting(t *testing.T) {
	t.Parallel()
	srv := copiestest.New(t)
	d, tok := newDevice(t), srv.Token("bo")
	const many = copies.MaxHeads + 2
	ids := map[string]*copiestest.Space{}
	for i := range many {
		sp := srv.AddSpace(fmt.Sprintf("SPACE%05d", i), "Work", "bo", false)
		ids[d.keep(srv, tok, sp.ID)] = sp
	}
	order := slices.Sorted(maps.Keys(ids))
	first, last := ids[order[0]].ID, ids[order[many-1]].ID
	srv.RefuseHeadsOf(last)
	d.pass(time.Hour)
	d.svc.Poll()
	d.svc.Poll()
	srv.RemoveOn(first, srv.Registered(first))
	srv.Reset()
	for range 6 {
		d.pass(time.Hour)
		d.svc.Poll()
		d.svc.Poll()
	}
	if d.status(order[0]).ID != "" {
		t.Error("the removal was not heard")
	}
	// As seldom as after any failure that goes on: half an hour is the longest.
	srv.Reset()
	const half = 5
	for range half * 30 {
		d.pass(time.Minute)
		d.svc.Poll()
	}
	if n := srv.Count(copiestest.Heads); n < half || n > 2*(half+1) {
		t.Errorf("%d heads in %d half hours", n, half)
	}
	srv.RefuseHeadsOf("")
	create(t, ids[order[many-1]].Sp(), "New", "from there\n")
	for range 3 {
		d.pass(time.Hour)
		d.svc.Poll()
		d.svc.Poll()
	}
	if _, err := os.Stat(filepath.Join(d.svc.Root(order[many-1]), "New.md")); err != nil {
		t.Errorf("the rest is not in step when it is answered again: %v", err)
	}
}

// An installation that lost its id gets another one, which no copy is registered
// with: with a token of its own it still hears what is asked of its copies.
func TestALostIDHearsARemoval(t *testing.T) {
	t.Parallel()
	o := newSolo(t)
	o.srv.RemoveOn(o.sp.ID, o.srv.Registered(o.sp.ID))
	found, err := filepath.Glob(filepath.Join(o.d.dir, "*", "*", "install"))
	if err != nil || len(found) != 1 {
		t.Fatal(found, err)
	}
	if err := os.Remove(found[0]); err != nil {
		t.Fatal(err)
	}
	o.d.restart()
	for range 3 {
		o.d.pass(time.Hour)
		o.d.svc.Poll()
	}
	o.isGone(t)
}
