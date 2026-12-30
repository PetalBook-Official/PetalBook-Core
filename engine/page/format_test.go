package page

import "testing"

func TestNewer(t *testing.T) {
	for text, want := range map[string]bool{
		"":                                            false,
		"petalbook_format:\n":                         false,
		"petalbook_format: 0\n":                       false,
		"petalbook_format: 1\n":                       false,
		"petalbook_format: 2\n":                       true,
		"petalbook_format: 2.0\n":                     true,
		"petalbook_format: 1.5\n":                     false,
		"petalbook_format: \"3\"\n":                   true,
		"petalbook_format: \" 3 \"\n":                 true,
		"petalbook_format: next\n":                    false,
		"petalbook_format: -2\n":                      false,
		"petalbook_format: [2]\n":                     false,
		"petalbook_format: 99999999999999999999999\n": true,
		"title: petalbook_format 2\n":                 false,
	} {
		if got := Newer([]byte("---\nid: A000000001\n" + text + "---\nx\n")); got != want {
			t.Errorf("%q: %v", text, got)
		}
	}
	if Newer([]byte("petalbook_format: 2\n")) || !IsReservedKey(FormatKey) {
		t.Error("a text without a header, or the key is not reserved")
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
