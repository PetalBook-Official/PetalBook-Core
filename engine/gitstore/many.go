package gitstore

import (
	"bufio"
	"context"
	"errors"
	"fmt"
	"io"
	"strconv"
	"strings"
)

// Questions about many commits at once. Each is answered by one or two git
// processes, however many commits a request names.

// stream runs a command and gives read its output as it comes. What read leaves
// is thrown away; the command's own error comes first.
func (r *Repo) stream(ctx context.Context, c Cmd, read func(*bufio.Reader) error) error {
	pr, pw := io.Pipe()
	c.Stdout = pw
	errc := make(chan error, 1)
	go func() {
		_, err := r.run(ctx, c)
		pw.CloseWithError(err)
		errc <- err
	}()
	br := bufio.NewReaderSize(pr, 64<<10)
	rerr := read(br)
	io.Copy(io.Discard, br)
	if err := <-errc; err != nil {
		return err
	}
	return rerr
}

func commitIDs(ids []string) error {
	for _, id := range ids {
		if !commitRe.MatchString(id) {
			return errors.New("not a commit id")
		}
	}
	return nil
}

// InHistory says which of the commits are tip or in its history. One that the
// repository does not have is not.
func (r *Repo) InHistory(ctx context.Context, tip string, commits []string) (map[string]bool, error) {
	if err := commitIDs(append([]string{tip}, commits...)); err != nil {
		return nil, err
	}
	const few = 3
	in := make(map[string]bool, len(commits))
	for _, c := range commits {
		in[c] = false
	}
	if len(in) <= few {
		for c := range in {
			is, err := r.IsAncestor(ctx, c, tip)
			if err != nil {
				return nil, err
			}
			in[c] = is
		}
		return in, nil
	}
	err := r.stream(ctx, Cmd{Args: []string{"rev-list", tip, "--"}}, func(br *bufio.Reader) error {
		for {
			line, err := br.ReadString('\n')
			if err != nil {
				return nil // git says whether that was all
			}
			id := strings.TrimSuffix(line, "\n")
			if _, asked := in[id]; asked {
				in[id] = true
			}
		}
	})
	return in, err
}

// BlobsIn is the blob id of files in commits: want are the paths by commit. A
// file that a commit does not have is left out. tip is a commit near them, for
// which all of the tree is listed; of the others only what differs from it is
// read. No contents are needed, so a partial clone answers too.
func (r *Repo) BlobsIn(ctx context.Context, tip string, want map[string][]string) (map[string]map[string]string, error) {
	out := make(map[string]map[string]string, len(want))
	if len(want) == 0 {
		return out, nil
	}
	asked := map[string]bool{}
	var pairs strings.Builder
	for c, paths := range want {
		if err := commitIDs([]string{c, tip}); err != nil {
			return nil, err
		}
		out[c] = make(map[string]string, len(paths))
		for _, p := range paths {
			asked[p] = true
		}
		pairs.WriteString(c + " " + tip + "\n")
	}
	es, err := r.ListTreeUnder(ctx, tip, ".")
	if err != nil {
		return nil, err
	}
	at := map[string]string{}
	for _, e := range es {
		if asked[e.Path] {
			at[e.Path] = e.ID
		}
	}
	for c, paths := range want {
		for _, p := range paths {
			if id := at[p]; id != "" {
				out[c][p] = id
			}
		}
	}
	mine := make(map[string]map[string]bool, len(want))
	for c, paths := range want {
		mine[c] = make(map[string]bool, len(paths))
		for _, p := range paths {
			mine[c][p] = true
		}
	}
	// "<commit> <tip>" compares the commit with tip as if that were its parent:
	// the new side is the commit's. Each begins with its id.
	commit := ""
	err = r.stream(ctx, Cmd{Args: []string{"diff-tree", "--stdin", "-r", "-z", "--no-renames"}, Stdin: []byte(pairs.String())}, func(br *bufio.Reader) error {
		for {
			tok, err := br.ReadString(0)
			if err != nil {
				return nil
			}
			tok = strings.TrimSuffix(tok, "\x00")
			if id, rest, ok := strings.Cut(tok, "\n"); ok && commitRe.MatchString(id) {
				commit, tok = id, rest
			} else if commitRe.MatchString(tok) {
				commit = tok
				continue
			}
			f := strings.Fields(strings.TrimPrefix(tok, ":"))
			if !strings.HasPrefix(tok, ":") || len(f) != 5 || out[commit] == nil {
				return fmt.Errorf("unexpected diff-tree output %q", tok)
			}
			p, err := br.ReadString(0)
			if err != nil {
				return nil
			}
			if p = strings.TrimSuffix(p, "\x00"); !mine[commit][p] {
				continue
			}
			if f[4] == "D" {
				delete(out[commit], p)
			} else {
				out[commit][p] = f[3]
			}
		}
	})
	return out, err
}

// Trailers is the value of the trailer key of each of the commits, "" for one
// without it.
func (r *Repo) Trailers(ctx context.Context, key string, commits []string) (map[string]string, error) {
	out := make(map[string]string, len(commits))
	if len(commits) == 0 {
		return out, nil
	}
	if err := commitIDs(commits); err != nil {
		return nil, err
	}
	err := r.stream(ctx, Cmd{Args: []string{"cat-file", "--batch"}, Stdin: []byte(strings.Join(commits, "\n") + "\n")}, func(br *bufio.Reader) error {
		for range commits {
			line, err := br.ReadString('\n')
			if err != nil {
				return err
			}
			f := strings.Fields(line)
			if len(f) == 2 && f[1] == "missing" {
				continue
			}
			var size int64
			if len(f) == 3 {
				size, err = strconv.ParseInt(f[2], 10, 64)
			}
			if len(f) != 3 || err != nil || size > MaxOutput {
				return fmt.Errorf("unexpected cat-file output %q", line)
			}
			text := make([]byte, size+1)
			if _, err := io.ReadFull(br, text); err != nil {
				return err
			}
			if _, msg, ok := strings.Cut(string(text[:size]), "\n\n"); ok && f[1] == "commit" {
				for _, l := range trailerLines(msg) {
					if v, ok := strings.CutPrefix(l, key+": "); ok {
						out[f[0]] = v
					}
				}
			}
		}
		return nil
	})
	return out, err
}

// trailerLines are the lines a message ends with, after its last empty line: the
// same line in the middle of it is somebody's text.
func trailerLines(msg string) []string {
	msg = strings.TrimRight(msg, "\n")
	i := strings.LastIndex(msg, "\n\n")
	if i < 0 {
		return nil
	}
	return strings.Split(msg[i+2:], "\n")
}
