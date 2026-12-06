package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"testing"
	"time"
)

type searchAnswer struct {
	Groups []struct {
		Space struct {
			ID   string `json:"id"`
			Name string `json:"name"`
		} `json:"space"`
		Items []struct {
			ID    string `json:"id"`
			Title string `json:"title"`
		} `json:"items"`
		More bool `json:"more"`
	} `json:"groups"`
	Searched int    `json:"searched"`
	Total    int    `json:"total"`
	Next     string `json:"next"`
	Skipped  struct {
		Archived int `json:"archived"`
		Disabled int `json:"disabled"`
	} `json:"skipped"`
}

func (e *dataEngine) search(q, cursor string, want int) searchAnswer {
	e.t.Helper()
	p := "/api/search?q=" + url.QueryEscape(q)
	if cursor != "" {
		p += "&cursor=" + url.QueryEscape(cursor)
	}
	code, raw := e.do("GET", p, "")
	if code != want {
		e.t.Fatalf("GET %s: %d %s (want %d)", p, code, raw, want)
	}
	var out searchAnswer
	if want == 200 {
		if err := json.Unmarshal([]byte(raw), &out); err != nil {
			e.t.Fatalf("%s: %v", raw, err)
		}
	}
	return out
}

func groupNames(a searchAnswer) []string {
	var out []string
	for _, g := range a.Groups {
		out = append(out, g.Space.Name)
	}
	return out
}

func TestDataSearchGroupsBySpaceInTheOrderOfVisitsPinsAndNames(t *testing.T) {
	e := startData(t, dataDir(t))
	ids := map[string]string{}
	for _, n := range []string{"Delta", "Alpha", "Charlie", "Bravo", "Echo"} {
		s := e.newSpace(n)
		ids[n] = s.ID
		time.Sleep(5 * time.Millisecond) // visits are told apart by the millisecond
		for i := 0; i < 7; i++ {
			e.writePage(s.ID, fmt.Sprintf("%s needle %d", n, i))
		}
	}
	e.writePage(ids["Bravo"], "nothing here")
	// Writing the pages visited every space, in the order they were made; a
	// pin changes nothing for a space that was visited (the order of the
	// pinned and of the rest is the unit test's).
	e.call("PUT", "/api/spaces/"+ids["Echo"]+"/pin", "", 204)
	e.call("PUT", "/api/spaces/"+ids["Charlie"]+"/pin", "", 204)

	a := e.search("needle", "", 200)
	if a.Total != 6 || a.Searched != 6 || a.Next != "" {
		t.Fatalf("%+v", a)
	}
	// "My notes", the seeded space, has no match and no group. Every space was
	// visited by the writes above, the last written the most recently.
	if got := fmt.Sprint(groupNames(a)); got != "[Echo Bravo Charlie Alpha Delta]" {
		t.Fatalf("order %s", got)
	}
	for _, g := range a.Groups {
		if len(g.Items) != 5 || !g.More {
			t.Fatalf("%s: %d items, more %v", g.Space.Name, len(g.Items), g.More)
		}
	}
	// A space with few matches has no more.
	one := e.search("nothing", "", 200)
	if len(one.Groups) != 1 || one.Groups[0].Space.Name != "Bravo" || one.Groups[0].More || len(one.Groups[0].Items) != 1 {
		t.Fatalf("%+v", one)
	}
	// Searching is not a visit: nothing visited changed.
	if m := e.pinInfos(); m[ids["Alpha"]].VisitedAt == nil {
		t.Fatalf("Alpha was visited by its writes: %+v", m[ids["Alpha"]])
	}
}

func TestDataSearchChecksQAndTheCursor(t *testing.T) {
	e := startData(t, dataDir(t))
	for _, q := range []string{"", "a", " a ", string(make([]byte, 201))} {
		code, raw := e.do("GET", "/api/search?q="+url.QueryEscape(q), "")
		if code != 400 {
			t.Fatalf("q=%q: %d %s", q, code, raw)
		}
	}
	e.search("ab", "garbage", 400)
	if code, _ := e.do("GET", "/api/search", ""); code != 400 {
		t.Fatalf("no q: %d", code)
	}
}

func TestDataSearchAnEngineOfOneSpaceAnswersTheSameShape(t *testing.T) {
	e := startFixed(t)
	id := e.spaces()[0].ID
	e.writePage(id, "needle one")
	a := e.search("needle", "", 200)
	if a.Total != 1 || a.Searched != 1 || a.Next != "" || len(a.Groups) != 1 || a.Groups[0].Space.ID != id || len(a.Groups[0].Items) != 1 || a.Groups[0].More {
		t.Fatalf("%+v", a)
	}
	if none := e.search("zzzz", "", 200); len(none.Groups) != 0 || none.Searched != 1 {
		t.Fatalf("%+v", none)
	}
}

func TestDataSearchRefusesATokenAndAViewAs(t *testing.T) {
	e := startData(t, dataDir(t))
	for _, h := range [][2]string{{"Authorization", "Bearer abc"}, {"PetalBook-View-As", "u1"}} {
		req, err := http.NewRequest("GET", e.base+"/api/search?q=ab", nil)
		if err != nil {
			t.Fatal(err)
		}
		req.Header.Set(h[0], h[1])
		resp, err := http.DefaultClient.Do(req)
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
		if resp.StatusCode != 401 && resp.StatusCode != 403 {
			t.Fatalf("%s: %d", h[0], resp.StatusCode)
		}
	}
}
