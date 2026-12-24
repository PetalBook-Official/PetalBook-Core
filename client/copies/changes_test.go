package copies_test

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/space"
)

// changesOf asks for changes and gives what came: the files with their texts, and
// the last line.
func changesOf(ctx context.Context, up copies.Upstream, id string, q space.ChangesRequest) (start space.ChangesStart, got []string, end space.ChangesEnd, err error) {
	end, err = up.Changes(ctx, id, q, func(s space.ChangesStart) error { start = s; return nil }, func(f space.ChangedFile, text []byte) error {
		if f.Text && gitstore.BlobID(text) != f.Blob {
			return errors.New("another text for " + f.Path)
		}
		got = append(got, f.Path)
		return nil
	})
	return start, got, end, err
}

func TestTheAnswerOfChanges(t *testing.T) {
	t.Parallel()
	srv := copiestest.New(t)
	sp := srv.AddSpace("SPACE00001", "Work", "bo", false)
	id := create(t, sp.Sp(), "One", "one\n")
	first := sp.Tip()
	create(t, sp.Sp(), "Two", "two\n")
	up := copies.NewUpstream(srv.URL, &secret{[]string{srv.Token("bo")}})

	start, got, end, err := changesOf(t.Context(), up, sp.ID, space.ChangesRequest{})
	if err != nil || start.Tip != sp.Tip() || start.Files != len(got) || !end.End || end.After != "" || strings.Join(got, " ") != ".petalbook/space.yml One.md Two.md" {
		t.Fatalf("everything: %+v %q %+v %v", start, got, end, err)
	}
	start, got, _, err = changesOf(t.Context(), up, sp.ID, space.ChangesRequest{Since: first, Also: []string{id, "0Z0Z0Z0Z0Z"}, NoText: true})
	if err != nil || !start.Follows || strings.Join(got, " ") != " One.md Two.md" {
		t.Fatalf("what changed: %+v %q %v", start, got, err)
	}
	start, got, _, err = changesOf(t.Context(), up, sp.ID, space.ChangesRequest{At: first, After: ".petalbook/space.yml"})
	if err != nil || start.Tip != first || strings.Join(got, " ") != "One.md" {
		t.Fatalf("the rest of an older one: %+v %q %v", start, got, err)
	}
	_, _, _, err = changesOf(t.Context(), up, sp.ID, space.ChangesRequest{At: strings.Repeat("a", 40)})
	var no *copies.Refusal
	if !errors.As(err, &no) || no.Code != copies.SaysAtUnknown {
		t.Fatalf("a commit that is not there: %v", err)
	}
	wanted := errors.New("no more")
	if _, err := up.Changes(t.Context(), sp.ID, space.ChangesRequest{}, func(space.ChangesStart) error { return nil }, func(space.ChangedFile, []byte) error { return wanted }); err != wanted {
		t.Errorf("an error of the caller's: %v", err)
	}
}

// Whatever comes in place of an answer is no answer: nothing is concluded from
// it, and it ends.
func TestAnswersOfChangesThatAreNone(t *testing.T) {
	t.Parallel()
	const tip = "1111111111111111111111111111111111111111"
	blob := gitstore.BlobID([]byte("text\n"))
	head := func(files, size int) string {
		return `{"tip":"` + tip + `","follows":false,"files":` + strconv.Itoa(files) + `,"bytes":` + strconv.Itoa(size) + "}\n"
	}
	file := func(p string) string {
		return `{"path":"` + p + `","mode":"100644","blob":"` + blob + `","size":5,"text":true}` + "\ntext\n"
	}
	last := func(files, size int, more string) string {
		return `{"end":true,"files":` + strconv.Itoa(files) + `,"bytes":` + strconv.Itoa(size) + more + "}\n"
	}
	good := head(2, 10) + file("A.md") + file("B.md") + last(2, 10, "")
	for name, c := range map[string]struct {
		body  string
		files int // that were given before it was noticed
		at    string
		ctype string
		other bool // not the way's fault
	}{
		"nothing":                       {body: ""},
		"a page of a network":           {body: "<html>Sign in</html>", ctype: "text/html"},
		"one that says it is changes":   {body: "<html>Sign in</html>\n"},
		"no commit":                     {body: `{"tip":"main","files":0,"bytes":0}` + "\n" + last(0, 0, "")},
		"another commit":                {body: good, at: strings.Repeat("2", 40)},
		"no last line":                  {body: head(1, 5) + file("A.md"), files: 1},
		"cut in a text":                 {body: head(1, 5) + strings.TrimSuffix(file("A.md"), "xt\n")},
		"cut in a line":                 {body: head(1, 5) + `{"path":"A.md","mo`},
		"a line without end":            {body: head(1, 5) + `{"path":"` + strings.Repeat("a", 1<<20)},
		"out of order":                  {body: head(2, 10) + file("B.md") + file("A.md") + last(2, 10, ""), files: 1},
		"twice the same":                {body: head(2, 10) + file("A.md") + file("A.md") + last(2, 10, ""), files: 1},
		"no path":                       {body: head(1, 5) + file("") + last(1, 5, "")},
		"no path, after others":         {body: head(2, 5) + file("A.md") + `{"path":"","page":"0A0A0A0A0A","deleted":true}` + "\n" + last(2, 5, ""), files: 1},
		"larger than anything":          {body: head(1, 5) + `{"path":"A.md","mode":"100644","blob":"` + blob + `","size":1152921504606846976,"text":true}` + "\ntext\n", other: true},
		"smaller than nothing":          {body: head(1, 5) + `{"path":"A.md","mode":"100644","blob":"` + blob + `","size":-1,"text":true}` + "\ntext\n"},
		"large, and little of it":       {body: head(1, 5) + `{"path":"A.md","mode":"100644","blob":"` + blob + `","size":60000000,"text":true}` + "\ntext\n"},
		"something after the last line": {body: good + "x", files: 2},
		"more files than it said":       {body: head(1, 5) + file("A.md") + file("B.md") + last(2, 10, ""), files: 1},
		"fewer files than it said":      {body: head(2, 10) + file("A.md") + last(1, 5, ""), files: 1},
		"other totals":                  {body: head(2, 10) + file("A.md") + file("B.md") + last(1, 10, ""), files: 2},
		"other sizes":                   {body: head(2, 10) + file("A.md") + file("B.md") + last(2, 9, ""), files: 2},
		"more, from elsewhere":          {body: head(3, 15) + file("A.md") + file("B.md") + last(2, 10, `,"after":"C.md"`), files: 2},
		"more, and there is none":       {body: head(2, 10) + file("A.md") + file("B.md") + last(2, 10, `,"after":"B.md"`), files: 2},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("PetalBook-Api", "1")
				w.Header().Set("Content-Type", space.ChangesType)
				if c.ctype != "" {
					w.Header().Set("Content-Type", c.ctype)
				}
				io.WriteString(w, c.body)
			}))
			defer srv.Close()
			_, got, end, err := changesOf(t.Context(), copies.NewUpstream(srv.URL, &secret{[]string{"tok"}}), "SPACE00001", space.ChangesRequest{At: c.at})
			var none *copies.Unavailable
			if err == nil || errors.As(err, &none) == c.other || end != (space.ChangesEnd{}) || len(got) != c.files {
				t.Errorf("%q %+v %v", got, end, err)
			}
		})
	}
}

// An answer that stands still ends, and one that goes elsewhere is not followed:
// the token is for the server only.
func TestChangesStandStillOrGoElsewhere(t *testing.T) {
	t.Parallel()
	srv := copiestest.New(t)
	sp := srv.AddSpace("SPACE00001", "Work", "bo", false)
	create(t, sp.Sp(), "One", strings.Repeat("one\n", 1000))
	tok := srv.Token("bo")
	up := copies.NewUpstreamWithin(srv.URL, &secret{[]string{tok}}, 300*time.Millisecond)
	srv.Next(copiestest.Changes, copiestest.Fault{CutAt: 2000, Stall: true})
	_, got, _, err := changesOf(t.Context(), up, sp.ID, space.ChangesRequest{})
	var none *copies.Unavailable
	if !errors.As(err, &none) || !none.Offline || len(got) != 1 {
		t.Errorf("one that stands still: %q %v", got, err)
	}
	var leaked bytes.Buffer
	other := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) { r.Header.Write(&leaked) }))
	defer other.Close()
	srv.Next(copiestest.Changes, copiestest.Fault{Redirect: other.URL}, copiestest.Fault{Foreign: true})
	for range 2 {
		if _, _, _, err := changesOf(t.Context(), up, sp.ID, space.ChangesRequest{}); !errors.As(err, &none) || !none.Offline || strings.Contains(err.Error(), tok) {
			t.Errorf("not the server's: %v", err)
		}
	}
	if leaked.Len() > 0 {
		t.Errorf("another server was asked: %s", leaked.String())
	}
	if _, _, end, err := changesOf(t.Context(), up, sp.ID, space.ChangesRequest{}); err != nil || !end.End {
		t.Errorf("after that: %v", err)
	}
}
