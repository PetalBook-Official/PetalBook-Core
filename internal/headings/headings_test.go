package headings

import (
	"encoding/json"
	"fmt"
	"os"
	"reflect"
	"strings"
	"testing"
)

type fixtureHeading struct {
	Level  int    `json:"level"`
	Text   string `json:"text"`
	Anchor string `json:"anchor"`
}

func TestFixtures(t *testing.T) {
	data, err := os.ReadFile("../../web/src/markdown/__fixtures__/headings.json")
	if err != nil {
		t.Fatal(err)
	}
	var f struct {
		Cases []struct {
			Name     string           `json:"name"`
			Markdown string           `json:"markdown"`
			Headings []fixtureHeading `json:"headings"`
		} `json:"cases"`
	}
	if err := json.Unmarshal(data, &f); err != nil {
		t.Fatal(err)
	}
	if len(f.Cases) == 0 {
		t.Fatal("no cases")
	}
	for _, c := range f.Cases {
		t.Run(c.Name, func(t *testing.T) {
			var have []fixtureHeading
			for _, h := range Of(c.Markdown) {
				have = append(have, fixtureHeading{h.Level, h.Text, h.Anchor})
			}
			if len(have) == 0 && len(c.Headings) == 0 {
				return
			}
			if !reflect.DeepEqual(have, c.Headings) {
				t.Fatalf("got  %+v\nwant %+v", have, c.Headings)
			}
		})
	}
}

func TestSlug(t *testing.T) {
	for in, want := range map[string]string{
		"":             "",
		"Hello World":  "hello-world",
		"  padded ":    "--padded-",
		"tab\there":    "tabhere",
		"A_B-C":        "a_b-c",
		"日本語のテキスト":     "日本語のテキスト",
		"한국어 제목":       "한국어-제목",
		"C++ & C#":     "c--c",
		"émoji 😀 here": "émoji--here",
		"Ünïcödé":      "ünïcödé",
		"İstanbul":     "istanbul",
	} {
		if got := Slug(in); got != want {
			t.Errorf("Slug(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestMakerCountsEachBase(t *testing.T) {
	var m Maker
	var got []string
	for _, s := range []string{"x", "y", "x", "y", "x", "???", "x"} {
		got = append(got, m.Next(s))
	}
	if want := "x y x-1 y-1 x-2  x-3"; strings.Join(got, " ") != want {
		t.Errorf("got %q, want %q", strings.Join(got, " "), want)
	}
}

func TestCap(t *testing.T) {
	var b strings.Builder
	for i := 0; i < MaxPerPage+10; i++ {
		fmt.Fprintf(&b, "## H%d\n\n", i)
	}
	if n := len(Of(b.String())); n != MaxPerPage {
		t.Errorf("%d headings, want %d", n, MaxPerPage)
	}
}

func TestMayHaveSkipsPagesWithoutHeadings(t *testing.T) {
	if Of("plain text\n\n* a\n* b\n") != nil {
		t.Error("headings in a page without any")
	}
}
