package phone

import (
	"bufio"
	"bytes"
	"errors"
	"fmt"
	"maps"
	"math/rand/v2"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"slices"
	"strings"
	"syscall"
	"testing"
	"time"
	"unsafe"

	"golang.org/x/sys/unix"

	"petalbook.app/core/client/copies"
)

// childEnv has a test of this file run its part in another process.
const childEnv = "PETALBOOK_LOCAL_CHILD"

func child(t *testing.T, arg string) *exec.Cmd {
	c := exec.Command(os.Args[0], "-test.run=^"+t.Name()+"$", "-test.v")
	c.Env = append(os.Environ(), childEnv+"="+arg)
	return c
}

// writeAll writes until it is killed, and says each thing that was answered.
func writeAll(t *testing.T, dir string) {
	o := &own{dir: dir}
	if err := o.open(); err != nil {
		fmt.Println("failed", err)
		os.Exit(1)
	}
	at := ""
	for id, name := range o.spaces(t) {
		if name == "我的笔记" {
			at = "/api/spaces/" + id
		}
	}
	for i := 0; ; i++ {
		text := fmt.Sprintf("text-%d-%d", os.Getpid(), i)
		id := o.make(t, at, text, text+"\n")
		fmt.Println("page", at, id, text)
		p := o.ok(t, "GET", at+"/pages/"+id, nil)
		o.ok(t, "PUT", at+"/pages/"+id+"/draft", obj{"prev": "", "baseRev": p["rev"], "meta": p["meta"], "body": text + " typed\n"})
		fmt.Println("draft", at, id, text+" typed")
		other := o.ok(t, "POST", "/api/spaces", obj{"name": text})["id"].(string)
		fmt.Println("space", other)
		o.make(t, "/api/spaces/"+other, text, text+"\n")
		fmt.Println("filled", other, text)
		alone := o.ok(t, "POST", "/api/todos", obj{"title": text})["id"].(string)
		fmt.Println("todo", alone, text)
		o.todo(t, "/api/spaces/"+other, text)
		fmt.Println("todo", "of", text, other)
		if i%2 == 1 {
			fmt.Println("removing", other)
			o.ok(t, "DELETE", "/api/spaces/"+other, nil)
			fmt.Println("removed", other)
		}
	}
}

// Killed anywhere, from the first start on, the engine has all that was answered, one
// first space, and every other space whole or not at all.
func TestAKilledApp(t *testing.T) {
	if dir := os.Getenv(childEnv); dir != "" {
		writeAll(t, dir)
	}
	t.Parallel()
	o := &own{dir: filepath.Join(t.TempDir(), "Pages")}
	type pg struct{ at, id string }
	pages, spaces, removing := map[pg]string{}, map[string]string{}, map[string]bool{}
	todos, todoOf := map[string]string{}, map[string]string{}
	removed := 0
	for round := range 12 {
		c := child(t, o.dir)
		out, err := c.StdoutPipe()
		if err != nil {
			t.Fatal(err)
		}
		if err := c.Start(); err != nil {
			t.Fatal(err)
		}
		// First within the start, then somewhere after so many answers.
		answers := 1 + rand.IntN(26)
		switch {
		case round < 3:
			answers = 0
			time.AfterFunc(time.Duration(20+rand.IntN(150))*time.Millisecond, func() { c.Process.Kill() })
		case round == 11:
			answers = 15
		}
		for in := bufio.NewScanner(out); in.Scan(); {
			if answers--; answers == 0 {
				time.AfterFunc(time.Duration(rand.IntN(8000))*time.Microsecond, func() { c.Process.Kill() })
			}
			f := strings.SplitN(in.Text(), " ", 4)
			switch f[0] {
			case "page", "draft":
				pages[pg{f[1], f[2]}] = f[3]
			case "space":
				spaces[f[1]] = ""
			case "filled":
				spaces[f[1]] = f[2]
			case "todo":
				if f[1] == "of" {
					todoOf[f[3]] = f[2]
				} else {
					todos[f[1]] = f[2]
				}
			case "removing":
				removing[f[1]] = true
			case "removed":
				delete(spaces, f[1])
				delete(removing, f[1])
				removed++
			case "failed", "---":
				t.Fatal(in.Text())
			}
		}
		c.Wait()
		if round%3 == 2 { // the list is lost besides, and what was typed last with it
			for _, end := range []string{"", "-wal", "-shm"} {
				os.Remove(filepath.Join(o.dir, "local.db"+end))
			}
			for p, text := range pages {
				pages[p] = strings.TrimSuffix(text, " typed")
			}
		}
		if err := o.open(); err != nil {
			t.Fatalf("round %d: %v", round, err)
		}
		if err := o.l.Pause(t.Context()); err != nil { // drafts into their pages
			t.Fatal(err)
		}
		o.l.Resume()
		have, first := o.spaces(t), 0
		for _, s := range o.list(t) {
			id, name := s["id"].(string), s["name"].(string)
			if name == "我的笔记" && s["inbox"] == "收件箱" {
				first++
			} else if _, ok := spaces[id]; !ok && len(o.texts(t, "/api/spaces/"+id)) > 1 {
				t.Errorf("round %d: %s %s was removed, and is there", round, id, name)
			}
		}
		if first != 1 {
			t.Fatalf("round %d: %d first spaces: %v", round, first, have)
		}
		for id, text := range spaces {
			if _, ok := have[id]; !ok {
				if !removing[id] {
					t.Errorf("round %d: the space %s is gone", round, id)
				}
				delete(spaces, id)
			} else if got := o.texts(t, "/api/spaces/"+id); text != "" && got[text] != text+"\n" {
				t.Errorf("round %d: the space %s has %q, not %q", round, id, got, text)
			}
		}
		clear(removing)
		// Every to-do that was answered is there, and none of a space that is not.
		open := map[string]string{}
		for next := ""; ; {
			l := o.ok(t, "GET", "/api/todos?limit=100&cursor="+next, nil)
			for _, it := range l["items"].([]any) {
				v := it.(obj)
				open[v["id"].(string)] = v["title"].(string)
				if v["access"] != "ok" {
					t.Errorf("round %d: a to-do of a space that is gone: %v", round, v)
				} else if s, ok := v["space"].(obj); ok {
					open[s["id"].(string)] = v["pageTitle"].(string)
				}
			}
			var more bool
			if next, more = l["next"].(string); !more {
				break
			}
		}
		for id, text := range todos {
			if open[id] != text {
				t.Errorf("round %d: the to-do %s is %q, not %q", round, id, open[id], text)
			}
		}
		for id, text := range todoOf {
			if _, ok := have[id]; ok && open[id] != text {
				t.Errorf("round %d: the to-do of a page is %q, not %q", round, open[id], text)
			}
		}
		for p, text := range pages {
			if got := o.ok(t, "GET", p.at+"/pages/"+p.id, nil)["body"]; got != text+"\n" && got != text+" typed\n" {
				t.Errorf("round %d: a page has %q, not %q", round, got, text)
			}
		}
		o.close(t)
		if t.Failed() {
			return
		}
	}
	if len(pages) == 0 || len(spaces) == 0 || removed == 0 {
		t.Errorf("%d pages, %d spaces, %d removed: nothing was tried", len(pages), len(spaces), removed)
	}
	t.Logf("%d pages, %d spaces, %d removed", len(pages), len(spaces), removed)
}

// versionsUntilKilled saves a page again and again, and removes attachments and puts them
// back, and says each thing before it is asked and once it was answered.
func versionsUntilKilled(t *testing.T, dir string) {
	o := &own{dir: dir}
	if err := o.open(); err != nil {
		fmt.Println("failed", err)
		os.Exit(1)
	}
	at := o.first(t)
	id := ""
	for _, it := range o.ok(t, "GET", at+"/pages?limit=9", nil)["items"].([]any) {
		id = it.(obj)["id"].(string)
	}
	old := o.ok(t, "GET", at+"/checks", nil)["items"].([]any) // what was put back is not old any more
	for i := 0; ; i++ {
		text := fmt.Sprintf("text-%d-%d", os.Getpid(), i)
		o.save(t, at, id, "", text+"\n")
		fmt.Println("saved", text)
		if i >= len(old) {
			continue
		}
		file := old[i].(obj)["path"].(string)
		fmt.Println("asked", file)
		o.ok(t, "POST", at+"/attachments/cleanup", obj{"paths": []string{file}})
		fmt.Println("gone", file)
		if i%2 == 0 {
			fmt.Println("asked", file)
			o.ok(t, "POST", at+"/attachments/restore", obj{"paths": []string{file}})
			fmt.Println("there", file)
		}
	}
}

// Killed anywhere, every version that was answered is in the history, and each
// attachment is in the space or among the removed, as was answered last.
func TestVersionsOfAKilledApp(t *testing.T) {
	if dir := os.Getenv(childEnv); dir != "" {
		versionsUntilKilled(t, dir)
	}
	t.Parallel()
	var clock ago
	clock.set(20 * days)
	o := clock.own(t)
	at := o.first(t)
	id := o.make(t, at, "One", "text-0\n")
	files := map[string]string{}
	for i := range 60 {
		text := fmt.Sprintf("picture %d", i)
		name := fmt.Sprintf("p%d", i)
		files[o.ok(t, "POST", at+"/pages/"+id+"/assets?name="+name+".png", o.send(t, at, name, []byte(text)))["path"].(string)[1:]] = text
	}
	clock.set(0)
	o.close(t)
	saved, sure := []string{"text-0"}, map[string]string{} // what became of an attachment, "asked" when it is not known
	for name := range files {
		sure[name] = "there"
	}
	for round := range 12 {
		c := child(t, o.dir)
		out, err := c.StdoutPipe()
		if err != nil {
			t.Fatal(err)
		}
		if err := c.Start(); err != nil {
			t.Fatal(err)
		}
		answers := 1 + rand.IntN(20)
		for in := bufio.NewScanner(out); in.Scan(); {
			if answers--; answers == 0 {
				time.AfterFunc(time.Duration(rand.IntN(6000))*time.Microsecond, func() { c.Process.Kill() })
			}
			switch f := strings.Fields(in.Text() + " "); {
			case len(f) == 0:
			case f[0] == "saved":
				saved = append(saved, f[1])
			case f[0] == "asked" || f[0] == "there" || f[0] == "gone":
				sure[f[1]] = f[0]
			case f[0] == "failed" || f[0] == "---":
				t.Fatal(in.Text())
			}
		}
		c.Wait()
		if round%4 == 3 {
			if err := os.RemoveAll(filepath.Join(o.dir, "state")); err != nil {
				t.Fatal(err)
			}
		}
		o.start(t)
		got := o.versions(t, at, id)
		if now := o.texts(t, at)["One"]; now != got[0] {
			t.Errorf("round %d: the page is %q, its newest version %q", round, now, got[0])
		}
		slices.Reverse(got)
		n := 0
		for _, text := range got {
			if n < len(saved) && text == saved[n]+"\n" {
				n++
			}
		}
		if n != len(saved) || len(got) > len(saved)+round+1 {
			t.Errorf("round %d: %d of %d saved versions are among the %d", round, n, len(saved), len(got))
		}
		gone := o.removed(t, at)
		for name, text := range files {
			is := "there"
			if slices.Contains(gone, name) {
				is = "gone"
			}
			if sure[name] != is && sure[name] != "asked" {
				t.Errorf("round %d: %s is %s, and the app had said %s", round, name, is, sure[name])
			}
			sure[name] = is
			if is == "there" {
				if b := o.bytes(t, at+"/files/"+name); string(b) != text {
					t.Errorf("round %d: %s is %q", round, name, b)
				}
			}
		}
		o.close(t)
		if t.Failed() {
			return
		}
	}
	o.start(t)
	gone := o.removed(t, at)
	if len(gone) == 0 || len(gone) == len(files) {
		t.Fatalf("%d of %d attachments are removed: nothing was tried", len(gone), len(files))
	}
	o.ok(t, "POST", at+"/attachments/restore", obj{"paths": gone})
	for _, name := range gone {
		if b := o.bytes(t, at+"/files/"+name); string(b) != files[name] {
			t.Errorf("%s came back as %q", name, b)
		}
	}
	t.Logf("%d versions, %d attachments removed", len(saved), len(gone))
}

// fill writes until the disk takes nothing more, and leaves the file.
func fill(t *testing.T, name string) {
	t.Helper()
	f, err := os.Create(name)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	for n := 1 << 20; n > 0; {
		if _, err := f.Write(make([]byte, n)); errors.Is(err, syscall.ENOSPC) {
			n /= 2
		} else if err != nil {
			t.Fatal(err)
		}
	}
}

// On a disk that is full, a real one, everything can be read, exported and deleted, a
// write says why it is refused, and nothing that was there is lost.
func TestAFullDisk(t *testing.T) {
	if os.Getenv(childEnv) == "" {
		t.Parallel()
		c := child(t, t.TempDir())
		c.SysProcAttr = &syscall.SysProcAttr{Cloneflags: syscall.CLONE_NEWUSER | syscall.CLONE_NEWNS,
			UidMappings: []syscall.SysProcIDMap{{HostID: os.Getuid(), Size: 1}}, GidMappings: []syscall.SysProcIDMap{{HostID: os.Getgid(), Size: 1}}}
		out, err := c.CombinedOutput()
		if errors.Is(err, syscall.EPERM) || bytes.Contains(out, []byte("no mount here")) {
			t.Skip("no disk can be mounted here")
		}
		if err != nil {
			t.Fatalf("%v\n%s", err, out)
		}
		return
	}
	disk := os.Getenv(childEnv)
	if err := syscall.Mount("none", disk, "tmpfs", 0, "size=48m"); err != nil {
		t.Fatal("no mount here:", err)
	}
	o := &own{dir: filepath.Join(disk, "Pages")}
	o.start(t)
	at := o.first(t)
	one := o.make(t, at, "One", "one\n")
	bye := o.make(t, at, "Bye", "bye\n")
	was := o.ok(t, "GET", at+"/pages/"+one, nil)
	draft := obj{"prev": "", "baseRev": was["rev"], "meta": was["meta"], "body": "typed\n"}
	o.ok(t, "PUT", at+"/pages/"+one+"/draft", draft)
	other := "/api/spaces/" + o.ok(t, "POST", "/api/spaces", obj{"name": "Other"})["id"].(string)
	o.make(t, other, "Else", strings.Repeat("else ", 100_000))
	o.ok(t, "PUT", "/api/handover/bo", obj{"asked": true, "spaces": obj{}})
	o.todo(t, at, "One")
	o.todo(t, other, "Else")
	var plain []string
	for _, title := range []string{"A", "B", "C", "D"} {
		plain = append(plain, "/api/todos/"+o.ok(t, "POST", "/api/todos", obj{"title": title})["id"].(string))
	}

	big := obj{"folder": "", "meta": obj{"title": "New"}, "body": strings.Repeat("new ", 200_000)}
	for _, fresh := range []bool{false, true} { // running, and after a start on the full disk
		if fresh {
			o.close(t)
		}
		fill(t, filepath.Join(disk, "film"))
		if fresh {
			o.start(t)
			o.texts(t, at) // opened, the space leaves some room free
			fill(t, filepath.Join(disk, "film2"))
		}
		o.refused(t, "POST", at+"/pages", big, 507, "device_full")
		o.refused(t, "PUT", at+"/uploads/a", part([]byte("abc"), 0, 3), 507, "device_full")
		o.refused(t, "PUT", "/api/handover/bo", obj{"asked": false, "spaces": obj{"6J9W429GQW": obj{"state": "done", "folder": strings.Repeat("x", 100_000)}}}, 507, "device_full")
		if got := o.ok(t, "GET", "/api/handover/bo", nil); got["asked"] != true {
			t.Errorf("fresh %v: the record: %v", fresh, got)
		}
		if got := o.texts(t, at); got["One"] != "one\n" {
			t.Errorf("fresh %v: %q", fresh, got)
		}
		// New to-dos are refused, as soon as what the log has for them is used up.
		code := 0
		for i := 0; i < 500 && code != 507; i++ {
			var out obj
			if code = o.do(t, "POST", "/api/todos", obj{"title": strings.Repeat("字", 200)}, &out); code == 201 {
				defer func(id string) { o.do(t, "DELETE", "/api/todos/"+id, nil, nil) }(out["id"].(string))
			}
		}
		if code != 507 {
			t.Errorf("fresh %v: new to-dos go on: %d", fresh, code)
		}
		if got := o.todos(t); !slices.Contains(got, "ok D") {
			t.Errorf("fresh %v: the to-dos: %q", fresh, got)
		}
		if b := o.bytes(t, at+"/export?folder=&format=md&top=0"); !bytes.HasPrefix(b, []byte("PK")) {
			t.Errorf("fresh %v: the export: %q", fresh, b[:min(len(b), 20)])
		}
		_ = o.l.Pause(t.Context()) // may fail: then the drafts stay
		o.l.Resume()
	}
	// Without the list there is nothing to open with, and nothing is lost by that.
	o.close(t)
	keep := map[string][]byte{}
	for _, end := range []string{"", "-wal", "-shm"} {
		name := filepath.Join(o.dir, "local.db"+end)
		if b, err := os.ReadFile(name); err == nil {
			keep[name] = b
			os.Remove(name)
		}
	}
	os.Remove(filepath.Join(o.dir, "state", spareName))
	fill(t, filepath.Join(disk, "film3"))
	if err := o.open(); !errors.Is(err, copies.ErrDiskFull) {
		t.Errorf("without the list, on a full disk: %v", err)
		if err == nil {
			o.close(t)
		}
	}
	for _, end := range []string{"", "-wal", "-shm"} {
		os.Remove(filepath.Join(o.dir, "local.db"+end))
	}
	os.Remove(filepath.Join(disk, "film3"))
	for name, b := range keep {
		if err := os.WriteFile(name, b, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	// A deletion works, and makes room, when there was some to keep for it.
	os.Remove(filepath.Join(disk, "film2"))
	o.start(t)
	o.texts(t, at)
	if fi, err := os.Stat(filepath.Join(o.dir, "state", spareName)); err != nil || fi.Size() == 0 || fi.Size() == spareSize {
		t.Errorf("not a part of the room is kept: %v %v", fi, err)
	}
	fill(t, filepath.Join(disk, "film4"))
	o.ok(t, "PATCH", plain[0], obj{"done": true})
	o.ok(t, "DELETE", plain[1], nil)
	o.ok(t, "DELETE", at+"/pages/"+bye, nil)
	os.Remove(filepath.Join(o.dir, "state", spareName))
	fill(t, filepath.Join(disk, "film5"))
	o.ok(t, "DELETE", other, nil)
	if got := o.spaces(t); len(got) != 1 {
		t.Errorf("%v", got)
	}
	o.close(t)
	for _, name := range []string{"film", "film2", "film4", "film5"} {
		os.Remove(filepath.Join(disk, name))
	}
	// With a little room and nothing kept for a deletion, as after a restore, the room
	// is for what the person writes, and a deletion works as well.
	os.Remove(filepath.Join(o.dir, "state", spareName))
	room := filepath.Join(disk, "room")
	if err := os.WriteFile(room, make([]byte, 3<<20), 0o600); err != nil {
		t.Fatal(err)
	}
	fill(t, filepath.Join(disk, "film"))
	os.Remove(room)
	o.start(t)
	next := o.make(t, at, "Next", "next\n")
	p := o.ok(t, "GET", at+"/pages/"+next, nil)
	o.ok(t, "PUT", at+"/pages/"+next+"/draft", obj{"prev": "", "baseRev": p["rev"], "meta": p["meta"], "body": "a few words\n"})
	if free, err := copies.FreeDisk(disk); err != nil || free < 1<<20 {
		t.Errorf("%d bytes are free: %v", free, err)
	}
	fill(t, filepath.Join(disk, "film2"))
	o.ok(t, "DELETE", at+"/pages/"+next, nil)
	o.close(t)
	os.Remove(filepath.Join(disk, "film"))
	os.Remove(filepath.Join(disk, "film2"))
	o.start(t)
	if err := o.l.Pause(t.Context()); err != nil {
		t.Error(err)
	}
	if got := o.texts(t, at); !maps.Equal(got, map[string]string{"One": "typed\n"}) {
		t.Errorf("after all: %q", got)
	}
	if got := o.spaces(t); len(got) != 1 {
		t.Errorf("%v", got)
	}
	o.ok(t, "POST", at+"/pages", big)
}

// forbid has the kernel kill this process when it asks for a socket or starts a
// program, on whatever thread.
func forbid() error {
	const loadNr, jump, ret = unix.BPF_LD | unix.BPF_W | unix.BPF_ABS, unix.BPF_JMP | unix.BPF_JEQ | unix.BPF_K, unix.BPF_RET | unix.BPF_K
	const jumpIfSet = unix.BPF_JMP | unix.BPF_JSET | unix.BPF_K
	kill, allow := unix.SockFilter{Code: ret, K: unix.SECCOMP_RET_KILL_PROCESS}, unix.SockFilter{Code: ret, K: unix.SECCOMP_RET_ALLOW}
	prog := []unix.SockFilter{{Code: loadNr}}
	for _, nr := range []uint32{unix.SYS_SOCKET, unix.SYS_SOCKETPAIR, unix.SYS_EXECVE, unix.SYS_EXECVEAT} {
		prog = append(prog, unix.SockFilter{Code: jump, Jf: 1, K: nr}, kill)
	}
	// Of clone3 the flags cannot be seen; without it the C library asks for clone.
	prog = append(prog, unix.SockFilter{Code: jump, Jf: 1, K: unix.SYS_CLONE3}, unix.SockFilter{Code: ret, K: unix.SECCOMP_RET_ERRNO | uint32(unix.ENOSYS)})
	// Another process, and not a thread: the flags are the first argument.
	prog = append(prog, unix.SockFilter{Code: jump, Jt: 1, K: unix.SYS_CLONE}, allow,
		unix.SockFilter{Code: loadNr, K: 16}, unix.SockFilter{Code: jumpIfSet, Jt: 1, K: unix.CLONE_THREAD}, kill, allow)
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	if err := unix.Prctl(unix.PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0); err != nil {
		return err
	}
	f := unix.SockFprog{Len: uint16(len(prog)), Filter: &prog[0]}
	if _, _, e := unix.Syscall(unix.SYS_SECCOMP, unix.SECCOMP_SET_MODE_FILTER, unix.SECCOMP_FILTER_FLAG_TSYNC, uintptr(unsafe.Pointer(&f))); e != 0 {
		return e
	}
	return nil
}

// Nothing that the local pages are asked opens a connection or starts a program (Git):
// the process would be killed.
func TestTheLocalPagesAreAlone(t *testing.T) {
	how := os.Getenv(childEnv)
	if how == "" {
		t.Parallel()
		if out, err := child(t, "use").CombinedOutput(); err != nil {
			if bytes.Contains(out, []byte("no filter here")) {
				t.Skip("the kernel takes no filter")
			}
			t.Errorf("%v\n%s", err, out)
		}
		for _, how := range []string{"dial", "run"} {
			var ee *exec.ExitError
			if err := child(t, how).Run(); !errors.As(err, &ee) || ee.Sys().(syscall.WaitStatus).Signal() != syscall.SIGSYS {
				t.Errorf("%s was not found out: %v", how, err)
			}
		}
		return
	}
	if err := forbid(); err != nil {
		t.Fatal("no filter here:", err)
	}
	switch how {
	case "dial":
		if c, err := net.Dial("tcp", "127.0.0.1:1"); err == nil {
			c.Close()
		}
	case "run":
		_ = exec.Command("true").Run()
	default:
		o := newOwn(t)
		useAll(t, o)
		if err := o.l.Pause(t.Context()); err != nil {
			t.Error(err)
		}
		o.l.Resume()
		o.restart(t)
		o.first(t)
	}
}
