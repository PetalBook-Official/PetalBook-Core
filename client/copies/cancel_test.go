package copies_test

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/engine/space"
)

// A git command that is stopped, or cannot be started, has not answered: it
// must not be taken for a no. Each command of a sync is killed in turn, alone
// (a machine without memory) or with all that follow it (the engine closes and
// the last send took too long). Nothing is lost: not what was typed here, and
// not what is new on the server, which this device would send as deleted if it
// thought that it has it.
func TestGitIsStoppedAtAnyCommand(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("the git in front of git is a shell script")
	}
	real, err := exec.LookPath("git")
	if err != nil {
		t.Fatal(err)
	}
	// The script counts the commands in the folder of a copy that has a file
	// "faults" two folders up, which says at which one to die and whether to go
	// on dying.
	bin := t.TempDir()
	if err := os.WriteFile(bin+"/git", fmt.Appendf(nil, `#!/bin/sh
f=
[ "$1" = -C ] && f="$2/../../faults"
if [ -n "$f" ] && [ -f "$f" ]; then
	read at all <"$f"
	echo x >>"$f.n"
	n=$(wc -l <"$f.n")
	if [ "$n" -eq "$at" ] || { [ "$n" -gt "$at" ] && [ "$all" = all ]; }; then
		echo "$n $*" >>"$f.hit"
		kill -9 $$
	fi
fi
exec %q "$@"
`, real), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin+string(os.PathListSeparator)+os.Getenv("PATH"))
	const commands = 60 // more than a sync that sends and receives takes
	for _, mode := range []string{"once", "all"} {
		for at := 1; at <= commands; at++ {
			t.Run(fmt.Sprintf("%s/%d", mode, at), func(t *testing.T) {
				t.Parallel()
				srv := copiestest.New(t)
				web := srv.AddSpace("SPACE00001", "Work", "bo", false)
				page := create(t, web.Sp(), "Page", text)
				a := newDevice(t)
				id := a.keep(srv, srv.Token("bo"), web.ID)
				create(t, web.Sp(), "Notes", "new on the web\n")
				edit(t, web.Sp(), page, add("written on the web\n"))
				web.Tip()
				a.edit(id, page, func(b string) string { return "typed here\n" + b })
				a.create(id, "Notes", "new here\n")
				a.in(id, func(sp *space.Space) {
					if err := sp.Flush(); err != nil {
						t.Fatal(err)
					}
				})
				f := filepath.Join(a.svc.Root(id), "..", "..", "faults")
				if err := os.WriteFile(f, fmt.Appendf(nil, "%d %s\n", at, mode), 0o644); err != nil {
					t.Fatal(err)
				}
				serr := a.svc.SyncNow(t.Context(), id)
				hit, _ := os.ReadFile(f + ".hit")
				if len(hit) == 0 {
					t.Skip("there are fewer commands")
				}
				os.Remove(f)
				a.restart()
				a.sync(id)
				a.sync(id)
				a.same(id, web)
				if s := a.status(id); s.State != copies.StateOK || s.Unsent != 0 {
					t.Errorf("%+v", s)
				}
				for _, want := range []string{"typed here", "new here", "new on the web", "written on the web"} {
					if !strings.Contains(fmt.Sprint(files(t, web.Root)), want) {
						t.Errorf("%q is lost", want)
					}
				}
				if t.Failed() {
					line, _, _ := strings.Cut(string(hit), "\n")
					t.Logf("killed: %.300s\nthe sync said: %v", line, serr)
				}
			})
		}
	}
}
