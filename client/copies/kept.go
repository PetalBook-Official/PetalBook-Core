package copies

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
	"time"

	"petalbook.app/core/internal/osfile"
)

// What is kept beside a copy without Git: texts that a server which was put back to
// an older state replaced or took away here, and files for which the space had no
// place. It may be the last there is of them, and nothing sends it.
//
// It lies in a folder for each day. One goes goneKeep after all that is in it was
// shown: the person was told how many there are, or has saved them. An export alone is
// not that, since they may give up when they are asked where it is to go. That time is
// counted as for a space that is gone (gone.go), so a wrong date does not shorten it.
// What was never shown stays, and so does a day in which something is new.

// aside is what of that the row remembers.
type aside struct {
	// New is how many files are in days that were not shown.
	New  int        `json:"new,omitempty"`
	Days []asideDay `json:"days,omitempty"` // those that were
}

// asideDay is a folder that was shown when it held Files.
type asideDay struct {
	Day, Files string
	Seen       time.Time
	For        time.Duration
}

// goingDay is before the name of a folder that is being deleted.
const goingDay = ".going-"

// asideDays gives the files by their days, each as a mark of what is in it.
func asideDays(files []keptFile) (marks map[string]string, count map[string]int) {
	marks, count = map[string]string{}, map[string]int{}
	in := map[string]string{}
	for _, f := range files { // in the order of their paths
		day, _, _ := strings.Cut(f.path, "/")
		in[day] += fmt.Sprintf("%q %d\n", f.path, f.size)
		count[day]++
	}
	for day, s := range in {
		h := sha256.Sum256([]byte(s))
		marks[day] = hex.EncodeToString(h[:])
	}
	return marks, count
}

// lookAside counts what is kept beside a copy. shown are files that the person knows
// of now, nil for none. With clear, what was shown long enough ago is deleted.
func (s *Service) lookAside(ctx context.Context, id string, shown []keptFile, clear bool) error {
	if s.opt.Beside == nil {
		return nil
	}
	s.asideMu.Lock()
	defer s.asideMu.Unlock()
	r, ok := s.row(id)
	if !ok {
		return ErrNoCopy
	}
	files, err := s.keptFiles(id)
	if err != nil {
		return err
	}
	marks, count := asideDays(files)
	told, _ := asideDays(shown)
	ran, now := s.opt.Running(), s.now()
	s.mu.Lock()
	between := time.Duration(0)
	if c := s.copies[id]; c != nil && c.asideAt != nil {
		between = ran - *c.asideAt
	}
	s.mu.Unlock()
	next, write := aside{}, len(shown) > 0
	var over []string
	for _, d := range r.Aside.Days {
		if marks[d.Day] != d.Files {
			continue // it is gone, or there is more in it
		}
		g := goneCount{Seen: d.Seen, For: d.For}.add(now, between)
		if g.over() && clear {
			over = append(over, d.Day)
			delete(marks, d.Day)
			continue
		}
		write = write || g.For-d.For >= goneNote
		next.Days = append(next.Days, asideDay{Day: d.Day, Files: d.Files, Seen: g.Seen, For: g.For})
		delete(marks, d.Day)
	}
	if !write && len(over) == 0 {
		// As little as that is counted with a later look.
		next.Days = nil
		for _, d := range r.Aside.Days {
			if count[d.Day] > 0 && marks[d.Day] == "" {
				next.Days = append(next.Days, d)
			}
		}
	}
	for day, mark := range marks {
		if told[day] == mark {
			g := goneCount{}.add(now, 0)
			next.Days = append(next.Days, asideDay{Day: day, Files: mark, Seen: g.Seen})
		} else {
			next.New += count[day]
		}
	}
	dir := s.opt.Beside(id)[besideKept]
	for _, day := range over {
		// Under another name first: half of it would look like something else.
		if err := os.Rename(filepath.Join(dir, day), filepath.Join(dir, goingDay+day)); err != nil {
			return err
		}
	}
	if clear {
		if err := sweepAside(dir); err != nil {
			return err
		}
	}
	if err := s.update(ctx, id, func(r *row) { r.Aside = next }, nil); err != nil {
		return err
	}
	s.mu.Lock()
	if c := s.copies[id]; c != nil && (write || len(over) > 0 || c.asideAt == nil) {
		c.asideAt = &ran
	}
	s.mu.Unlock()
	return nil
}

// sweepAside deletes the folders that go, also those of before a stop.
func sweepAside(dir string) error {
	list, err := os.ReadDir(dir)
	if errors.Is(err, fs.ErrNotExist) {
		return nil
	} else if err != nil {
		return err
	}
	n := 0
	for _, e := range list {
		if strings.HasPrefix(e.Name(), goingDay) {
			n++
			if err := os.RemoveAll(filepath.Join(dir, e.Name())); err != nil {
				return err
			}
		}
	}
	if n == 0 {
		return nil
	}
	return osfile.SyncDir(dir)
}

// ShowedAside notes that the person was told of n files that are kept beside a copy
// (Unsent.Aside), or has them in an export that was saved. When there are others by now, nothing is noted. It gives the
// number that is to be shown still.
func (s *Service) ShowedAside(ctx context.Context, id string, n int) (int, error) {
	if err := s.lookAside(ctx, id, nil, false); err != nil {
		return 0, err
	}
	if r, _ := s.row(id); r.Aside.New == n && n > 0 {
		files, err := s.keptFiles(id)
		if err != nil {
			return 0, err
		}
		marks, count := asideDays(files)
		for _, d := range r.Aside.Days {
			if marks[d.Day] == d.Files {
				delete(count, d.Day)
			}
		}
		is := 0
		for _, k := range count {
			is += k
		}
		if is == n {
			if err := s.lookAside(ctx, id, files, false); err != nil {
				return 0, err
			}
		}
	}
	r, ok := s.row(id)
	if !ok {
		return 0, ErrNoCopy
	}
	return r.Aside.New, nil
}
