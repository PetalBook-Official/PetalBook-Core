package main

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/client/copies"
	"petalbook.app/core/client/copies/copiestest"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// A copy of a server's space is a space of the engine like any other: its pages
// are read and written over the engine's own routes, and what is written goes
// to the server, at the latest when the engine stops. A start with the server
// away has everything.
func TestDataKeepsACopyOfAServersSpace(t *testing.T) {
	srv := copiestest.New(t)
	sp := srv.AddSpace("PERSONAL01", "Mine on the server", "bo", false)
	p, err := sp.Sp().Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: "Hello"}}, Body: "from the server\n"})
	if err != nil {
		t.Fatal(err)
	}
	dir := dataDir(t)
	var svc *copies.Service
	hook := func(c *serveConfig) { c.copiesHook = func(s *copies.Service) { svc = s } }
	e := startData(t, dir, hook)
	if _, err := os.Stat(filepath.Join(dir, "accounts")); err == nil {
		t.Error("an engine without an account made a folder for them")
	}
	acc, err := svc.Connect(t.Context(), srv.URL, srv.Token("bo"))
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.ChoosePersonal(t.Context(), acc.ID, true); err != nil {
		t.Fatal(err)
	}
	wait := func(what string, ok func() bool) {
		t.Helper()
		for end := time.Now().Add(60 * time.Second); !ok(); time.Sleep(20 * time.Millisecond) {
			if time.Now().After(end) {
				t.Fatalf("%s: %+v", what, svc.List())
			}
		}
	}
	wait("the first copy", func() bool { l := svc.List(); return len(l) == 1 && l[0].State == copies.StateOK })
	id := e.find("Mine on the server").ID
	got := e.call("GET", "/api/spaces/"+id+"/pages/"+p.ID, "", 200)
	if got["body"] != "from the server\n" {
		t.Fatalf("%v", got)
	}
	e.call("PUT", "/api/spaces/"+id+"/pages/"+p.ID, `{"baseRev":`+quote(got["rev"].(string))+`,"meta":{"title":"Hello"},"body":"from the device\n"}`, 200)
	made := e.writePage(id, "New")
	if err := e.stop(); err != nil {
		t.Fatal(err)
	}
	for _, f := range []struct{ name, text string }{{"Hello.md", "from the device"}, {"New.md", "body of New"}} {
		if b, err := os.ReadFile(filepath.Join(sp.Root, f.name)); err != nil || !strings.Contains(string(b), f.text) {
			t.Errorf("%s on the server: %q, %v", f.name, b, err)
		}
	}
	srv.Close()
	start := time.Now()
	e = startData(t, dir, hook)
	if b := e.call("GET", "/api/spaces/"+id+"/pages/"+made, "", 200)["body"]; b != "body of New\n" {
		t.Errorf("without the server: %q", b)
	}
	t.Logf("the first page %v after a start without the server", time.Since(start))
	e.writePage(id, "Offline")
}

// Git is moving the files of a copy when the engine is told to stop: the other
// spaces are closed meanwhile, with their last sync.
func TestStoppingWhileFilesOfACopyAreMoved(t *testing.T) {
	srv := copiestest.New(t)
	sp := srv.AddSpace("PERSONAL01", "Mine on the server", "bo", false)
	bare := bareRepo(t)
	var svc *copies.Service
	e := remoteEngine(t, dataDir(t), nil, func(c *serveConfig) {
		c.copiesHook = func(s *copies.Service) { svc = s }
		c.syncEvery = 0
	})
	acc, err := svc.Connect(t.Context(), srv.URL, srv.Token("bo"))
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.ChoosePersonal(t.Context(), acc.ID, true); err != nil {
		t.Fatal(err)
	}
	waitFor(t, "the first copy", func() bool { l := svc.List(); return len(l) == 1 && l[0].State == copies.StateOK })
	id, root := e.find("Mine on the server").ID, e.find("Mine on the server").Path
	other := e.newSpace("Other")
	e.call("PUT", "/api/spaces/"+other.ID+"/remote", putBody(bare), 200)
	e.writePage(other.ID, "Last words")

	reached, goOn := holdGit(t, root, "Elsewhere.md")
	if _, err := sp.Sp().Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: "Elsewhere"}}, Body: "x\n"}); err != nil {
		t.Fatal(err)
	}
	sp.Tip()
	go svc.SyncNow(context.WithoutCancel(t.Context()), id)
	waitFor(t, "git to move the files", reached)
	stopped := make(chan error, 1)
	go func() { stopped <- e.stop() }()
	waitFor(t, "the other space to close", func() bool { return hasFile(bare, "Last words") })
	goOn()
	if err := <-stopped; err != nil {
		t.Fatal(err)
	}
	if out := gitIn(t, root, "status", "--porcelain"); out != "" {
		t.Errorf("the files are half moved:\n%s", out)
	}
}
