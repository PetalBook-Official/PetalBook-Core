package page

import (
	"encoding/json"
	"os"
	"testing"
)

// The web app reads the same cases (web/src/lib/pageFormat.test.ts): `value` is what
// the API makes of `yaml`.
func TestNewer(t *testing.T) {
	raw, err := os.ReadFile("testdata/formats.json")
	if err != nil {
		t.Fatal(err)
	}
	var cases []struct {
		YAML  string
		Newer bool
	}
	if err := json.Unmarshal(raw, &cases); err != nil || len(cases) == 0 {
		t.Fatal(err)
	}
	for _, c := range cases {
		if got := Newer([]byte("---\nid: A000000001\npetalbook_format: " + c.YAML + "\n---\nx\n")); got != c.Newer {
			t.Errorf("%q: %v", c.YAML, got)
		}
	}
	if Newer([]byte("---\ntitle: petalbook_format 2\n---\n")) || Newer([]byte("petalbook_format: 2\n")) || !IsReservedKey(FormatKey) {
		t.Error("a title, a text without a header, or the key is not reserved")
	}
}

// The header is written anew, with its own line ends; the text after it is not.
func TestWithMetaKeepsTheBody(t *testing.T) {
	for _, c := range []struct{ data, want string }{
		{"---\ntitle: A\n---\n\nx  \n", "---\ntitle: B\n---\n\nx  \n"},
		{"---\r\ntitle: A\r\n---\r\nx\r\ny\n", "---\ntitle: B\n---\nx\r\ny\n"},
		{"\ufeff---\ntitle: A\n---\nx", "\ufeff---\ntitle: B\n---\nx"},
		{"---\ntitle: A\n---", "---\ntitle: B\n---\n"},
		{"---\ntitle: A\n---\n", "---\ntitle: B\n---\n"},
		{"---\ntitle: A\n---\n---\nid: x\n---\n", "---\ntitle: B\n---\n---\nid: x\n---\n"},
	} {
		got, err := WithMeta([]byte(c.data), Meta{{Key: "title", Value: "B"}})
		if err != nil || string(got) != c.want {
			t.Errorf("%q: %q %v, want %q", c.data, got, err, c.want)
		}
	}
}
