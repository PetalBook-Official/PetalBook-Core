package filestore

import (
	"bytes"
	"context"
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
