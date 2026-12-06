package space

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

// A space moved into storage the server manages gets its id and tenant in
// space.yml, beside what people wrote there, in a commit; writing the same
// again changes nothing.
func TestSetIdentityWritesTheIdAndTheTenantBesideWhatIsThere(t *testing.T) {
	t.Parallel()
	s := open(t)
	if err := s.SetName(Author{}, "Garden notes"); err != nil {
		t.Fatal(err)
	}
	file := filepath.Join(s.Root(), ".petalbook", "space.yml")
	read := func() string {
		data, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		return string(data)
	}
	if err := s.SetIdentity(Author{}, Identity{SpaceID: "6GJ5486MEM", TenantID: "01TN000004"}); err != nil {
		t.Fatal(err)
	}
	got := read()
	for _, want := range []string{"name: Garden notes", "id: 6GJ5486MEM", "tenant: 01TN000004"} {
		if !strings.Contains(got, want) {
			t.Fatalf("space.yml lacks %q:\n%s", want, got)
		}
	}
	if s.Name() != "Garden notes" {
		t.Fatalf("the name changed to %q", s.Name())
	}
	info, _ := os.Stat(file)
	if err := s.SetIdentity(Author{}, Identity{SpaceID: "6GJ5486MEM", TenantID: "01TN000004"}); err != nil {
		t.Fatal(err)
	}
	if again, _ := os.Stat(file); read() != got || !again.ModTime().Equal(info.ModTime()) {
		t.Fatal("writing the same identity again wrote the file")
	}
	// Only the tenant changes: the id stays, written once.
	if err := s.SetIdentity(Author{}, Identity{TenantID: "01TN000009"}); err != nil {
		t.Fatal(err)
	}
	got = read()
	if strings.Count(got, "id: 6GJ5486MEM") != 1 || !strings.Contains(got, "tenant: 01TN000009") || strings.Contains(got, "01TN000004") {
		t.Fatalf("space.yml:\n%s", got)
	}
}
