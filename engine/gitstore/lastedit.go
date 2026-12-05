package gitstore

import (
	"bufio"
	"context"
	"errors"
	"io"
	"strconv"
	"strings"
	"time"
)

// Edit is the newest commit that changed a file: the name its author has in
// the commit (never the address) and when it was made.
type Edit struct {
	Name string
	At   time.Time
}

// LastEdits reads, with one `git log`, the newest commit of every file that
// the commits of rng (a revision, or from..to) changed, and so tells a whole
// space's last editors at the cost of one process, not one per file. The log
// is read as it is printed, newest commit first, and the first commit that
// names a path is the one kept; a rename counts for the new path, a deletion
// for none. want says which paths are of interest (nil: all), and enough is
// asked after each commit with how many of them were found: when it says yes,
// git is stopped, so a read for pages whose last edit is recent does not walk
// the whole history. tip is the newest commit it read, "" when rng has none.
func (r *Repo) LastEdits(ctx context.Context, rng string, want func(path string) bool, enough func(found int) bool) (edits map[string]Edit, tip string, err error) {
	if rng == "" || strings.HasPrefix(rng, "-") {
		return nil, "", errors.New("unusable revision")
	}
	ctx, stop := context.WithCancel(ctx)
	defer stop()
	pr, pw := io.Pipe()
	errc := make(chan error, 1)
	go func() {
		_, err := r.run(ctx, Cmd{Args: []string{"log", "-z", "--name-status", "-M100%", "--no-color", "--format=%x01%H%x00%ct%x00%an", rng, "--"}, Stdout: pw})
		pw.CloseWithError(err)
		errc <- err
	}()
	out := map[string]Edit{}
	gone := map[string]bool{}
	var cur Edit
	finish := func() bool { return false }
	br := bufio.NewReaderSize(pr, 64<<10)
	next := func() (string, error) {
		s, err := br.ReadString(0)
		return strings.TrimSuffix(s, "\x00"), err
	}
	stopped := false
	var perr error
	for !stopped {
		tok, err := next()
		if err != nil {
			if err != io.EOF {
				perr = err
			}
			break
		}
		tok = strings.TrimLeft(tok, "\n")
		switch {
		case strings.HasPrefix(tok, "\x01"):
			// A commit: its id, its time, then its author's name.
			if finish() {
				stopped = true
				break
			}
			ct, err := next()
			if err != nil {
				perr = err
				stopped = true
				break
			}
			name, err := next()
			if err != nil {
				perr = err
				stopped = true
				break
			}
			if tip == "" {
				tip = tok[1:]
			}
			sec, _ := strconv.ParseInt(ct, 10, 64)
			cur = Edit{Name: name, At: time.Unix(sec, 0).UTC()}
			finish = func() bool { return enough != nil && enough(len(out)) }
		case tok == "":
		default:
			// A status, then one path, or two for a rename or a copy.
			n := 1
			if tok[0] == 'R' || tok[0] == 'C' {
				n = 2
			}
			ps := make([]string, 0, 2)
			for i := 0; i < n; i++ {
				p, err := next()
				if err != nil {
					perr = err
					stopped = true
					break
				}
				ps = append(ps, p)
			}
			if stopped || !isStatus(tok) {
				break
			}
			// What a commit deletes or renames away is gone from then on:
			// the older commits that name it are not its last edit.
			last := ps[len(ps)-1]
			if tok[0] == 'R' {
				gone[ps[0]] = true
			}
			if tok[0] == 'D' {
				gone[last] = true
				break
			}
			if _, seen := out[last]; !seen && !gone[last] && (want == nil || want(last)) {
				out[last] = cur
			}
		}
	}
	if !stopped && perr == nil && finish() {
		stopped = true
	}
	stop()
	io.Copy(io.Discard, pr) // let the process end
	err = <-errc
	if perr != nil {
		return nil, "", perr
	}
	if err != nil && !stopped {
		return nil, "", err
	}
	return out, tip, nil
}
