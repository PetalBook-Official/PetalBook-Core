package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
	"time"

	"petalbook.app/core/client/localapi"
)

func (e *dataEngine) room(t *testing.T) (map[string]localapi.StorageSpace, localapi.Storage) {
	t.Helper()
	var s localapi.Storage
	waitFor(t, "the spaces to be measured", func() bool {
		code, raw := e.do("GET", "/api/storage", "")
		s = localapi.Storage{}
		if err := json.Unmarshal([]byte(raw), &s); code != 200 || err != nil {
			t.Fatalf("%d %v %s", code, err, raw)
		}
		return !s.Measuring
	})
	by := map[string]localapi.StorageSpace{}
	for _, sp := range s.Spaces {
		by[sp.Space] = sp
	}
	return by, s
}

func TestDataSaysHowMuchRoomItsSpacesTake(t *testing.T) {
	dir := dataDir(t)
	e := startData(t, dir)
	made, gone := e.newSpace("Made"), e.newSpace("Gone")
	e.writePage(made.ID, "Page")
	folder := filepath.Join(t.TempDir(), "mine")
	if err := os.MkdirAll(folder, 0o755); err != nil {
		t.Fatal(err)
	}
	mine := e.call("POST", "/api/spaces", `{"path":`+quote(folder)+`}`, 201)["id"].(string)
	by, s := e.room(t)
	if sp := by[made.ID]; sp.Bytes == nil || *sp.Bytes == 0 || *sp.Versions == 0 || *sp.Attachments != 0 || sp.Folder || sp.OnlyHere != nil {
		t.Errorf("%+v", sp)
	}
	if sp := by[mine]; !sp.Folder || sp.Bytes != nil || sp.Attachments != nil || sp.Versions != nil {
		t.Errorf("a folder of the person's: %+v", sp)
	}
	if len(by) != 4 || s.Base == 0 || s.Attachments != nil || time.Since(time.UnixMilli(s.Measured)) > time.Hour {
		t.Errorf("%+v", s)
	}
	for _, method := range []string{"DELETE", "PUT"} {
		if code, raw := e.do(method, "/api/storage/attachments", `{"limit":0}`); code != 404 {
			t.Errorf("%s: %d %s", method, code, raw)
		}
	}
	if s.Device == nil || s.Device.Total <= 0 || s.Device.Free > s.Device.Total {
		t.Errorf("%+v", s.Device)
	}
	e.call("DELETE", "/api/spaces/"+gone.ID+"?files=delete", "", 204)
	if by, _ := e.room(t); len(by) != 3 {
		t.Errorf("%+v", by)
	}
}
