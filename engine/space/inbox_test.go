package space

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func putInboxYML(t *testing.T, s *Space, yml string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(s.Root(), ".petalbook", "space.yml"), []byte(yml), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestInboxIsKeptInSpaceYML(t *testing.T) {
	t.Parallel()
	s := open(t)
	if f, ok := s.Inbox(); ok || f != "" {
		t.Fatalf("a new space has the inbox %q, %v", f, ok)
	}
	if err := s.SetInbox(Author{}, "Notes/Quick"); err != nil {
		t.Fatal(err)
	}
	if f, ok := s.Inbox(); !ok || f != "Notes/Quick" {
		t.Fatalf("Inbox = %q, %v", f, ok)
	}
	if y := iconYML(t, s); !strings.Contains(y, "inbox: Notes/Quick") {
		t.Fatalf("space.yml:\n%s", y)
	}
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	if show := git(t, s.Root(), "show", "HEAD:.petalbook/space.yml"); !strings.Contains(show, "inbox: Notes/Quick") {
		t.Fatalf("committed:\n%s", show)
	}
	// A fresh open of the same files (a rebuilt index) reads it again.
	root := s.Root()
	if err := s.Close(); err != nil {
		t.Fatal(err)
	}
	s2 := openAt(t, root)
	if f, ok := s2.Inbox(); !ok || f != "Notes/Quick" {
		t.Fatalf("after reopening: Inbox = %q, %v", f, ok)
	}
}

func TestInboxSetBackToTheDefaultIsWritten(t *testing.T) {
	t.Parallel()
	s := open(t)
	if err := s.SetInbox(Author{}, "Quick"); err != nil {
		t.Fatal(err)
	}
	if err := s.SetInbox(Author{}, DefaultInbox); err != nil {
		t.Fatal(err)
	}
	if f, ok := s.Inbox(); !ok || f != DefaultInbox {
		t.Fatalf("Inbox = %q, %v", f, ok)
	}
	if y := iconYML(t, s); !strings.Contains(y, "inbox: Inbox") {
		t.Fatalf("space.yml:\n%s", y)
	}
	// The same again changes nothing: no second commit.
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	before := git(t, s.Root(), "rev-list", "--count", "HEAD")
	if err := s.SetInbox(Author{}, DefaultInbox); err != nil {
		t.Fatal(err)
	}
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	if after := git(t, s.Root(), "rev-list", "--count", "HEAD"); after != before {
		t.Fatalf("commits %s -> %s", before, after)
	}
}

func TestInboxIsKeptBesideTheIcon(t *testing.T) {
	t.Parallel()
	s := open(t)
	if err := s.SetIconName(Author{}, "heart", "red"); err != nil {
		t.Fatal(err)
	}
	if err := s.SetInbox(Author{}, "Quick"); err != nil {
		t.Fatal(err)
	}
	if err := s.ClearIcon(Author{}); err != nil {
		t.Fatal(err)
	}
	if f, ok := s.Inbox(); !ok || f != "Quick" {
		t.Fatalf("Inbox = %q, %v", f, ok)
	}
}

func TestInboxRefusesWhatIsNotAFolder(t *testing.T) {
	t.Parallel()
	s := open(t)
	for _, bad := range []string{"", "..", "a/../b", "/abs", ".petalbook", ".petalbook/x", "a//b", ".hidden", " Notes", "Notes ", "\tNotes", "   "} {
		if err := s.SetInbox(Author{}, bad); err == nil {
			t.Errorf("SetInbox(%q) was accepted", bad)
		}
	}
	if _, ok := s.Inbox(); ok {
		t.Fatal("a refused inbox was written")
	}
}

// A hand-written file never breaks opening the space: a bad value is the default.
func TestInboxBadValueReadsAsTheDefault(t *testing.T) {
	t.Parallel()
	for name, yml := range map[string]string{
		"dotdot":      "inbox: ../x\n",
		"absolute":    "inbox: /etc\n",
		"petalbook":   "inbox: .petalbook/inbox\n",
		"empty":       "inbox: \"\"\n",
		"null":        "inbox:\n",
		"list":        "inbox: [a]\n",
		"number":      "inbox: 12\n",
		"blank":       "inbox: \"   \"\n",
		"empty piece": "inbox: a//b\n",
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			s := open(t)
			putInboxYML(t, s, yml)
			if f, ok := s.Inbox(); ok || f != "" {
				t.Fatalf("Inbox = %q, %v; want the default", f, ok)
			}
		})
	}
	t.Run("good", func(t *testing.T) {
		t.Parallel()
		s := open(t)
		putInboxYML(t, s, "inbox: 收件箱\n")
		if f, ok := s.Inbox(); !ok || f != "收件箱" {
			t.Fatalf("Inbox = %q, %v", f, ok)
		}
	})
}

// A pull that changes inbox: is seen at the next read.
func TestInboxFollowsAChangeOfTheFile(t *testing.T) {
	t.Parallel()
	s := open(t)
	putInboxYML(t, s, "inbox: One\n")
	if f, _ := s.Inbox(); f != "One" {
		t.Fatalf("Inbox = %q", f)
	}
	putInboxYML(t, s, "inbox: Two folder\nname: x\n")
	if f, _ := s.Inbox(); f != "Two folder" {
		t.Fatalf("Inbox = %q", f)
	}
	putInboxYML(t, s, "name: x\n")
	if f, ok := s.Inbox(); ok || f != "" {
		t.Fatalf("Inbox = %q, %v", f, ok)
	}
}
