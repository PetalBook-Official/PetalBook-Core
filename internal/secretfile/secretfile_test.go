package secretfile

import (
	"os"
	"path/filepath"
	"testing"
)

func TestWriteIsPrivateAndReplaces(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "creds")
	if err := MkdirAll(dir); err != nil {
		t.Fatal(err)
	}
	if ok, err := Protected(dir); err != nil || !ok {
		t.Fatalf("folder protected = %v, %v", ok, err)
	}
	p := filepath.Join(dir, "token")
	for _, v := range []string{"one", "two"} {
		if err := Write(p, []byte(v)); err != nil {
			t.Fatal(err)
		}
		got, err := os.ReadFile(p)
		if err != nil || string(got) != v {
			t.Fatalf("read %q, %v", got, err)
		}
		if ok, err := Protected(p); err != nil || !ok {
			t.Fatalf("file protected = %v, %v", ok, err)
		}
	}
	left, _ := filepath.Glob(filepath.Join(dir, ".secret-*"))
	if len(left) != 0 {
		t.Fatalf("temporary files left: %v", left)
	}
}
