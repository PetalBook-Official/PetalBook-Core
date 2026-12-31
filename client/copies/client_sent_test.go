package copies_test

import (
	"strings"
	"testing"
	"time"
)

// Every request of a copy says which app it is from, but for what git itself
// fetches.
func TestEveryRequestSaysItsClient(t *testing.T) {
	t.Parallel()
	o := newSolo(t)
	o.d.pass(time.Hour)
	if err := o.d.svc.SyncNow(t.Context(), o.id); err != nil {
		t.Fatal(err)
	}
	n := 0
	for i, c := range o.srv.Clients() {
		if c == "desktop/0.4.0 (os linux; bridge 1; engine 0.3.0)" {
			n++
		} else if route := o.srv.Seen()[i]; !strings.Contains(route, "/api/app/git/") {
			t.Errorf("%s says %q", route, c)
		}
	}
	if n == 0 {
		t.Error("nobody said anything")
	}
}
