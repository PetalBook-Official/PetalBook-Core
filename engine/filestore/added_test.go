package filestore

import (
	"bytes"
	"context"
	"io"
	"math/rand/v2"
	"runtime"
	"strings"
	"testing"

	"petalbook.app/core/engine/space"
)

// The phone goes down at any step of the adding of a large file: at the next start
// the file is there and is not sent, or there is nothing of it, and never a record
// of a file that is not there.
func TestAKillWhileALargeFileIsAdded(t *testing.T) {
	t.Parallel()
	data := bytes.Repeat([]byte("\x89film"), 40_000)
	d := newDevice(t)
	d.put("Page.md", pageText(idA, "Page", "text\n"))
	d.open()
	type kill struct {
		at string
		d  *device
	}
	var kills []kill
	d.step = func(name string) {
		kills = append(kills, kill{name, d.copyTo(t.TempDir())})
	}
	a, err := d.s.PutAssetFrom(space.Author{}, idA, "film.mp4", bytes.NewReader(data), 0, nil)
	if err != nil {
		t.Fatal(err)
	}
	d.step = nil
	kills = append(kills, kill{"answered", d.copyTo(t.TempDir())})
	there := 0
	for _, k := range kills {
		k.d.open()
		got, have := k.d.files()[a.Rel]
		files, err := k.d.st.UnsentFiles(context.Background())
		if err != nil {
			t.Fatal(err)
		}
		switch {
		case !have && len(files) == 0:
		case have && got == string(data) && len(files) == 1 && files[0].InFolder && files[0].Path == a.Rel && files[0].Size == int64(len(data)):
			there++
		default:
			t.Errorf("%s: %d bytes there, not sent: %+v", k.at, len(got), files)
		}
		if len(k.d.kept()) != 0 {
			t.Errorf("%s: kept: %d", k.at, len(k.d.kept()))
		}
	}
	if there == 0 || there == len(kills) || !strings.HasPrefix(a.Rel, "assets/") {
		t.Errorf("%d of %d have it", there, len(kills))
	}
}

// A large file that is taken away again before it was sent leaves no record.
func TestALargeFileIsTakenAwayAgain(t *testing.T) {
	t.Parallel()
	d := newDevice(t)
	d.put("Page.md", pageText(idA, "Page", "text\n"))
	d.open()
	a, err := d.s.PutAssetFrom(space.Author{}, idA, "film.mp4", bytes.NewReader(bytes.Repeat([]byte("\x89film"), 40_000)), 0, nil)
	if err != nil {
		t.Fatal(err)
	}
	if there, err := d.st.Beside(t.Context()); err != nil || len(there) != 0 {
		t.Errorf("one that is not sent is of the server: %v, %v", there, err)
	}
	if err := d.st.LetGo(t.Context(), a.Rel); err != nil {
		t.Fatal(err)
	}
	if _, ok := d.files()[a.Rel]; !ok {
		t.Fatal("a file that is not sent was let go")
	}
	if err := d.drop(a.Rel); err != nil {
		t.Fatal(err)
	}
	if files, err := d.st.UnsentFiles(t.Context()); err != nil || len(files) != 0 {
		t.Errorf("%+v, %v", files, err)
	}
}

// A start with a film that waits reads it, and does not have it in memory: neither to
// compare it with its record nor to end a change that a stop cut short.
func TestAStartWithALargeFileNeedsNoMemory(t *testing.T) {
	d := newDevice(t)
	d.put("Page.md", pageText(idA, "Page", "text\n"))
	d.open()
	const size = 64 << 20
	var stopped *device
	d.step = func(name string) {
		if name == "files written" && stopped == nil {
			stopped = d.copyTo(t.TempDir())
		}
	}
	a, err := d.s.PutAssetFrom(space.Author{}, idA, "film.mp4", io.LimitReader(rand.NewChaCha8([32]byte{1}), size), 0, nil)
	if err != nil || a.Size != size || stopped == nil {
		t.Fatal(err, a.Size)
	}
	d.step = nil
	d.close()
	for name, d := range map[string]*device{"at rest": d, "a change cut short": stopped} {
		var before, after runtime.MemStats
		runtime.ReadMemStats(&before)
		d.open()
		runtime.ReadMemStats(&after)
		if n := after.TotalAlloc - before.TotalAlloc; n > size/4 {
			t.Errorf("%s: a start took %d MB of memory", name, n>>20)
		}
		if files, err := d.st.UnsentFiles(t.Context()); err != nil || len(files) != 1 || files[0].Size != size {
			t.Errorf("%s: %+v, %v", name, files, err)
		}
	}
}

// The app ends at any step of taking a refused file out of the space: the file is in
// the space or beside it, and what was begun can be done again.
func TestAKillWhileAFileIsSetAside(t *testing.T) {
	t.Parallel()
	for _, size := range []int{100, 200_000} {
		data := bytes.Repeat([]byte("\x89"), size)
		d := newDevice(t)
		d.put("Page.md", pageText(idA, "Page", "text\n"))
		d.open()
		a, err := d.s.PutAssetFrom(space.Author{}, idA, "film.mp4", bytes.NewReader(data), 0, nil)
		if err != nil {
			t.Fatal(err)
		}
		var kills []*device
		d.step = func(string) { kills = append(kills, d.copyTo(t.TempDir())) }
		if err := d.st.SetAside(t.Context(), a.Rel); err != nil {
			t.Fatal(err)
		}
		d.step = nil
		if len(kills) == 0 {
			t.Fatal("no step")
		}
		for _, k := range append(kills, d.copyTo(t.TempDir())) {
			k.open()
			if err := k.st.SetAside(t.Context(), a.Rel); err != nil {
				t.Fatal(err)
			}
			files, err := k.st.UnsentFiles(t.Context())
			if err != nil || len(files) != 0 {
				t.Errorf("%d bytes: %+v, %v", size, files, err)
			}
			kept := k.kept()
			if _, in := k.files()[a.Rel]; in || len(kept) != 1 {
				t.Errorf("%d bytes: in the space %v, kept %d", size, in, len(kept))
			}
			for _, got := range kept {
				if got != string(data) {
					t.Errorf("%d bytes kept of %d", len(got), size)
				}
			}
		}
	}
}
