package main

import (
	"encoding/json"
	"fmt"
	"sort"
	"testing"
)

type pinInfo struct {
	ID        string  `json:"id"`
	Name      string  `json:"name"`
	Pinned    bool    `json:"pinned"`
	PinnedAt  *string `json:"pinnedAt"`
	VisitedAt *string `json:"visitedAt"`
}

func (e *dataEngine) pinInfos() map[string]pinInfo {
	e.t.Helper()
	_, raw := e.do("GET", "/api/spaces", "")
	var out struct {
		Spaces []pinInfo `json:"spaces"`
	}
	if err := json.Unmarshal([]byte(raw), &out); err != nil {
		e.t.Fatalf("%s: %v", raw, err)
	}
	m := map[string]pinInfo{}
	for _, s := range out.Spaces {
		m[s.ID] = s
	}
	return m
}

func pinnedInOrder(m map[string]pinInfo) []string {
	var l []pinInfo
	for _, s := range m {
		if s.Pinned {
			l = append(l, s)
		}
	}
	sort.Slice(l, func(i, j int) bool { return *l[i].PinnedAt < *l[j].PinnedAt })
	var out []string
	for _, s := range l {
		out = append(out, s.Name)
	}
	return out
}

func TestDataPinsAndVisitsAreKeptAndSurviveARestart(t *testing.T) {
	dir := dataDir(t)
	e := startData(t, dir)
	a, b, c := e.newSpace("Alpha"), e.newSpace("Beta"), e.newSpace("Gamma")
	// Nothing is pinned or visited by making spaces; listing visits nothing.
	for _, s := range e.pinInfos() {
		if s.Pinned || s.PinnedAt != nil {
			t.Fatalf("pinned at the start: %+v", s)
		}
	}
	e.call("PUT", "/api/spaces/"+c.ID+"/pin", "", 204)
	e.call("PUT", "/api/spaces/"+a.ID+"/pin", "", 204)
	e.call("PUT", "/api/spaces/"+a.ID+"/pin", "", 204) // again: nothing changes
	if got := pinnedInOrder(e.pinInfos()); fmt.Sprint(got) != "[Gamma Alpha]" {
		t.Fatalf("pin order %v", got)
	}
	e.call("DELETE", "/api/spaces/"+b.ID+"/pin", "", 204) // not pinned: still 204
	e.call("GET", "/api/spaces/"+b.ID+"/pages", "", 200)
	e.call("GET", "/api/spaces/"+b.ID+"/pages", "", 200)
	m := e.pinInfos()
	if m[b.ID].VisitedAt == nil || m[a.ID].VisitedAt != nil {
		t.Fatalf("only the opened space is visited: %+v", m)
	}
	first := *m[b.ID].VisitedAt
	if code, _ := e.do("PUT", "/api/spaces/NOSUCHSPACE/pin", ""); code != 404 {
		t.Fatalf("unknown space: %d", code)
	}
	if err := e.stop(); err != nil {
		t.Fatal(err)
	}

	e = startData(t, dir)
	m = e.pinInfos()
	if got := pinnedInOrder(m); fmt.Sprint(got) != "[Gamma Alpha]" {
		t.Fatalf("pin order after a restart %v", got)
	}
	if m[b.ID].VisitedAt == nil || *m[b.ID].VisitedAt != first {
		t.Fatalf("the visit is lost by a restart: %+v", m[b.ID])
	}
	e.call("DELETE", "/api/spaces/"+c.ID+"/pin", "", 204)
	if got := pinnedInOrder(e.pinInfos()); fmt.Sprint(got) != "[Alpha]" {
		t.Fatalf("after an unpin %v", got)
	}
}

func TestDataPinLimitIs409WithTheMaximum(t *testing.T) {
	e := startData(t, dataDir(t))
	var ids []string
	for i := 0; i < 20; i++ {
		ids = append(ids, e.newSpace(fmt.Sprintf("S%02d", i)).ID)
	}
	for _, id := range ids {
		e.call("PUT", "/api/spaces/"+id+"/pin", "", 204)
	}
	extra := e.find("My notes").ID
	m := e.call("PUT", "/api/spaces/"+extra+"/pin", "", 409)
	cur, _ := m["current"].(map[string]any)
	if m["error"] != "pin_limit" || cur["max"] != float64(20) {
		t.Fatalf("%v", m)
	}
	e.call("PUT", "/api/spaces/"+ids[0]+"/pin", "", 204) // already pinned
	e.call("DELETE", "/api/spaces/"+ids[0]+"/pin", "", 204)
	e.call("PUT", "/api/spaces/"+extra+"/pin", "", 204)
}

func TestDataSingleSpaceEngineHasNothingToPin(t *testing.T) {
	e := startFixed(t)
	s := e.spaces()[0]
	for _, method := range []string{"PUT", "DELETE"} {
		if code, raw := e.do(method, "/api/spaces/"+s.ID+"/pin", ""); code != 404 {
			t.Fatalf("%s: %d %s", method, code, raw)
		}
	}
	m := e.pinInfos()[s.ID]
	if m.Pinned || m.PinnedAt != nil || m.VisitedAt != nil {
		t.Fatalf("%+v", m)
	}
	e.call("GET", "/api/spaces/"+s.ID+"/pages", "", 200)
	if m := e.pinInfos()[s.ID]; m.VisitedAt != nil {
		t.Fatalf("one space is not visited: %+v", m)
	}
}
