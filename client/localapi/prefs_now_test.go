package localapi

import (
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"petalbook.app/core/engine/space"
)

// What the person answered about the tour is in the file at once: held for the
// quiet time, it would be asked again after the engine was killed. Other
// preferences wait for the quiet time as before.
func TestTheToursAnswerIsWrittenAtOnce(t *testing.T) {
	l := local(t, LocalOptions{PrefsQuiet: time.Hour})
	patch := func(body string) {
		t.Helper()
		r := httptest.NewRequest("PATCH", "/api/prefs", strings.NewReader(body))
		r.Host = "127.0.0.1:8080"
		r.Header.Set("Content-Type", "application/json")
		w := httptest.NewRecorder()
		l.ServeHTTP(w, r)
		if w.Code != 200 || !strings.Contains(w.Body.String(), `"personal":true`) {
			t.Fatalf("%d %s", w.Code, w.Body.String())
		}
	}
	file := func() string {
		b, _ := os.ReadFile(filepath.Join(l.opt.Space.Root(), filepath.FromSlash(space.PrefsFile)))
		return string(b)
	}
	patch(`{"set":{"pb.files.mixed":true}}`)
	time.Sleep(200 * time.Millisecond)
	if got := file(); got != "" {
		t.Fatalf("an ordinary preference was written before the quiet time: %q", got)
	}
	// The timer of the batch above is running: the answer does not wait for it.
	patch(`{"set":{"pb.onboarding.local":{"state":"skipped","at":"2026-12-22T00:00:00Z"}}}`)
	for end := time.Now().Add(5 * time.Second); !strings.Contains(file(), "pb.onboarding.local"); {
		if time.Now().After(end) {
			t.Fatalf("not written: %q", file())
		}
		time.Sleep(20 * time.Millisecond)
	}
}
