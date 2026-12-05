package gitstore

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestSetProgramRefusals(t *testing.T) {
	t.Cleanup(func() { SetProgram("") })
	dir := t.TempDir()
	plain := filepath.Join(dir, "git-notes.txt") // no execute bit, and not a program's extension
	if err := os.WriteFile(plain, []byte("x"), 0o644); err != nil {
		t.Fatal(err)
	}
	for name, p := range map[string]string{
		"relative":      "git",
		"relative dir":  filepath.Join("bin", "git"),
		"missing":       filepath.Join(dir, "no-such-git"),
		"directory":     dir,
		"not a program": plain,
	} {
		if err := SetProgram(p); err == nil || !strings.Contains(err.Error(), "git program") {
			t.Errorf("%s: %v", name, err)
		}
		if got := gitProgram(); got == p {
			t.Errorf("%s: refused, yet in use", name)
		}
	}
}

func TestSetProgramIsUsedBeforePath(t *testing.T) {
	t.Cleanup(func() { SetProgram("") })
	exe, err := os.Executable() // any executable file will do: it is not run here
	if err != nil {
		t.Fatal(err)
	}
	if err := SetProgram(exe); err != nil {
		t.Fatal(err)
	}
	if got := gitProgram(); got != exe {
		t.Fatalf("gitProgram = %q, want %q", got, exe)
	}
	if got, err := Path(); err != nil || got != exe {
		t.Fatalf("Path = %q %v", got, err)
	}
	// "" goes back to what PATH finds.
	if err := SetProgram(""); err != nil {
		t.Fatal(err)
	}
	if got := gitProgram(); got == exe {
		t.Fatal("still the named program")
	}
}

func TestCheckProgram(t *testing.T) {
	git, err := exec.LookPath("git")
	if err != nil {
		t.Skip("git is not installed")
	}
	t.Cleanup(func() { SetProgram("") })
	git, _ = filepath.Abs(git)
	if err := SetProgram(git); err != nil {
		t.Fatal(err)
	}
	if v, err := CheckProgram(context.Background()); err != nil || !strings.HasPrefix(v, "git version ") {
		t.Fatalf("%q %v", v, err)
	}
	// A program that is not git is found out.
	exe, _ := os.Executable()
	if err := SetProgram(exe); err != nil {
		t.Fatal(err)
	}
	if _, err := CheckProgram(context.Background()); err == nil {
		t.Fatal("the test binary passed for git")
	}
}
