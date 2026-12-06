package localapi

import (
	"encoding/json"
	"testing"
)

// An archived space's storage block says when, and a restoring one how far.
func TestSpaceStorageArchiveShapes(t *testing.T) {
	t.Parallel()
	at := "2026-12-01T00:00:00Z"
	b, err := json.Marshal(SpaceStorage{Cache: "restoring", Assets: "space", ArchivedAt: &at, Restore: &RestoreNote{Phase: "fetching", ETA: 12}})
	if err != nil {
		t.Fatal(err)
	}
	var m map[string]any
	if err := json.Unmarshal(b, &m); err != nil {
		t.Fatal(err)
	}
	if m["archivedAt"] != at {
		t.Fatalf("archivedAt = %v", m["archivedAt"])
	}
	r, _ := m["restore"].(map[string]any)
	if r["phase"] != "fetching" || r["eta"] != float64(12) {
		t.Fatalf("restore = %v", m["restore"])
	}
	b, _ = json.Marshal(SpaceStorage{Cache: "full", Assets: "space"})
	m = nil
	_ = json.Unmarshal(b, &m)
	if _, ok := m["archivedAt"]; ok {
		t.Fatal("archivedAt is present for a space that is not archived")
	}
	if _, ok := m["restore"]; ok {
		t.Fatal("restore is present for a space that is not restoring")
	}
}

// A restoring error carries the seconds the restore needs.
func TestErrorBodyRestoringCarriesETA(t *testing.T) {
	t.Parallel()
	b, _ := json.Marshal(ErrorBody{Error: "restoring", Phase: "light", ETA: 7})
	var m map[string]any
	_ = json.Unmarshal(b, &m)
	if m["eta"] != float64(7) || m["phase"] != "light" {
		t.Fatalf("body = %s", b)
	}
	b, _ = json.Marshal(ErrorBody{Error: "not_found"})
	m = nil
	if err := json.Unmarshal(b, &m); err != nil {
		t.Fatal(err)
	}
	if _, ok := m["eta"]; ok {
		t.Fatal("eta is present on another error")
	}
}
