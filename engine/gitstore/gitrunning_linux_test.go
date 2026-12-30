package gitstore

import (
	"encoding/binary"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"syscall"
	"testing"
)

// Whose git may hold a lock in a directory, where its own directory cannot be seen.
func TestWhoMayWriteWhereGitWorks(t *testing.T) {
	uid, gid := os.Getuid(), os.Getgid()
	if uid == 0 {
		t.Skip("the directories would be root's")
	}
	other, group := uid+4321, gid+4321
	status := func(uid, gid int, groups, caps string) string {
		return fmt.Sprintf("Name:\tgit\nUid:\t%[1]d\t%[1]d\t%[1]d\t%[1]d\nGid:\t%[2]d\t%[2]d\t%[2]d\t%[2]d\nGroups:\t%[3]s \nCapPrm:\t%[4]s\n", uid, gid, groups, caps)
	}
	const none = "0000000000000000"
	stranger := status(other, group, fmt.Sprint(group), none)
	for _, c := range []struct {
		name, status string
		mode         os.FileMode
		want         bool
	}{
		{"another person", stranger, 0o755, false},
		{"another person, the owner's group may write", stranger, 0o775, false},
		{"another person, everybody may write", stranger, 0o777, true},
		{"one of the group", status(other, group, fmt.Sprint(gid), none), 0o775, true},
		{"one of the group, which may not write", status(other, gid, "", none), 0o755, false},
		{"the owner", status(uid, group, "", none), 0o755, true},
		{"root", status(0, 0, "", none), 0o755, true},
		{"one with capabilities", status(other, group, "", "0000000000000002"), 0o755, true},
		{"nothing known of it", "Name:\tgit\n", 0o755, true},
		{"its groups not known", strings.Replace(stranger, "Groups:", "Other:", 1), 0o755, true},
	} {
		t.Run(c.name, func(t *testing.T) {
			dir := t.TempDir()
			if err := os.Chmod(dir, c.mode); err != nil {
				t.Fatal(err)
			}
			if got := mayWrite(c.status, []string{t.TempDir() + "/none", dir}); got != c.want {
				t.Errorf("may write: %v, want %v", got, c.want)
			}
		})
	}
}

// A lock may be in any directory of the refs, and one of these may be open to more people
// than the directory above it.
func TestWhoMayWriteFurtherIn(t *testing.T) {
	uid, gid := os.Getuid(), os.Getgid()
	if uid == 0 {
		t.Skip("the directories would be root's")
	}
	stranger := fmt.Sprintf("Uid:\t%[1]d\t%[1]d\t%[1]d\t%[1]d\nGid:\t%[2]d\t%[2]d\t%[2]d\t%[2]d\nGroups:\t\nCapPrm:\t0000000000000000\n", uid+4321, gid+4321)
	for _, in := range []string{"", "refs", "refs/heads", "refs/heads/a/b", "logs/refs", "objects/info/commit-graphs"} {
		t.Run(in, func(t *testing.T) {
			dir := t.TempDir()
			for _, d := range []string{"refs/heads/a/b", "logs/refs", "objects/info/commit-graphs"} {
				if err := os.MkdirAll(filepath.Join(dir, d), 0o755); err != nil {
					t.Fatal(err)
				}
			}
			if mayWrite(stranger, []string{dir}) {
				t.Fatal("a stranger may write in it")
			}
			if err := os.Chmod(filepath.Join(dir, in), 0o777); err != nil {
				t.Fatal(err)
			}
			if !mayWrite(stranger, []string{dir}) {
				t.Error("a directory that is open to everybody was not seen")
			}
		})
	}
}

// What the bits do not say is "may write": an access list, and a file system that is not
// known to go by them.
func TestWhereTheBitsAreNotAll(t *testing.T) {
	dir := t.TempDir()
	if !onThisComputer(dir) {
		t.Skip("the temporary directory is on a file system that is not known")
	}
	if onThisComputer("/proc") || onThisComputer(filepath.Join(dir, "none")) {
		t.Error("/proc or a directory that is not there counts as a known file system")
	}
	if hasAccessList(dir) {
		t.Error("a new directory has an access list")
	}
	// Version 2: the owner, one more person, the group, the mask, everybody else.
	entry := func(tag, perm uint16, id uint32) []byte {
		b := binary.LittleEndian.AppendUint16(nil, tag)
		b = binary.LittleEndian.AppendUint16(b, perm)
		return binary.LittleEndian.AppendUint32(b, id)
	}
	const nobody = 0xffffffff
	list := slices.Concat([]byte{2, 0, 0, 0}, entry(1, 7, nobody), entry(2, 7, 4321), entry(4, 5, nobody), entry(16, 7, nobody), entry(32, 5, nobody))
	if err := syscall.Setxattr(dir, "system.posix_acl_access", list, 0); err != nil {
		t.Skip("no access lists here:", err)
	}
	if !hasAccessList(dir) {
		t.Error("the access list was not seen")
	}
	stranger := "Uid:\t4321\t4321\t4321\t4321\nGid:\t4321\t4321\t4321\t4321\nGroups:\t\nCapPrm:\t0000000000000000\n"
	if !mayWrite(stranger, []string{dir}) {
		t.Error("whom the list lets write may not")
	}
}
