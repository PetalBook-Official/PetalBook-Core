package gitstore

import (
	"bufio"
	"bytes"
	"context"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"path"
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
// file that a commit does not have is left out; a commit that is not there is an
// error.
//
// It looks at the folders of these files and at nothing else, and reads a folder
// that is the same in many commits once: one git process finds the folders, one
// reads them. Asking for "<commit>:<path>" would not do: in a partial clone Git
// says of a file whose contents it does not have the same as of one that never was.
func (r *Repo) BlobsIn(ctx context.Context, want map[string][]string) (map[string]map[string]string, error) {
	type folder struct{ commit, dir string }
	out := make(map[string]map[string]string, len(want))
	names := map[folder][]string{}
	var folders []folder // in the order they are asked in; dir "" is there for each commit
	var in strings.Builder
	for c, paths := range want {
		if err := commitIDs([]string{c}); err != nil {
			return nil, err
		}
		out[c] = make(map[string]string, len(paths))
		add := func(dir string) folder {
			f := folder{c, dir}
			if _, ok := names[f]; !ok {
				names[f] = nil
				folders = append(folders, f)
				in.WriteString(c + ":" + dir + "\n")
			}
			return f
		}
		add("")
		for _, p := range paths {
			if !validTreePath(p) {
				return nil, fmt.Errorf("not a usable path: %q", p)
			}
			dir, name := path.Split(p)
			if strings.Contains(dir, "\n") { // not to be asked in a line
				id, err := r.BlobIDAt(ctx, c, p)
				if err == nil {
					out[c][p] = id
				} else if !errors.Is(err, ErrNoSuchFile) {
					return nil, err
				} else if err := ctx.Err(); err != nil {
					return nil, err
				}
				continue
			}
			f := add(strings.TrimSuffix(dir, "/"))
			names[f] = append(names[f], name)
		}
	}
	if len(folders) == 0 {
		return out, nil
	}

	isAt := map[string][]folder{} // which folders a tree is
	var trees []string
	n := 0
	err := r.stream(ctx, Cmd{Args: []string{"cat-file", "--batch-check"}, Stdin: []byte(in.String())}, func(br *bufio.Reader) error {
		for ; ; n++ {
			line, err := br.ReadString('\n')
			if err != nil {
				return nil
			}
			if n == len(folders) {
				return fmt.Errorf("unexpected cat-file output %q", line)
			}
			at := folders[n]
			f := strings.Fields(line)
			if len(f) != 3 || !commitRe.MatchString(f[0]) || f[1] != "tree" {
				if at.dir == "" {
					return fmt.Errorf("commit %s cannot be read", at.commit)
				}
				continue // missing, or a file
			}
			if len(names[at]) == 0 {
				continue
			}
			if isAt[f[0]] == nil {
				trees = append(trees, f[0])
			}
			isAt[f[0]] = append(isAt[f[0]], at)
		}
	})
	if err != nil {
		return nil, err
	}
	if n != len(folders) {
		return nil, errors.New("cat-file did not answer everything")
	}
	if len(trees) == 0 {
		return out, nil
	}

	read := 0
	err = r.stream(ctx, Cmd{Args: []string{"cat-file", "--batch"}, Stdin: []byte(strings.Join(trees, "\n") + "\n")}, func(br *bufio.Reader) error {
		for ; read < len(trees); read++ {
			id := trees[read]
			line, err := br.ReadString('\n')
			if err != nil {
				return nil
			}
			size, ok := strings.CutPrefix(line, id+" tree ")
			left, err := strconv.Atoi(strings.TrimSuffix(size, "\n"))
			if !ok || err != nil {
				return fmt.Errorf("unexpected cat-file output %q", line)
			}
			asked := map[string][]folder{}
			for _, f := range isAt[id] {
				for _, name := range names[f] {
					asked[name] = append(asked[name], f)
				}
			}
			if err := readTree(br, left, len(id)/2, func(mode, name, oid []byte) {
				fs := asked[string(name)]
				if len(fs) == 0 || string(mode) == "40000" || string(mode) == "160000" {
					return
				}
				blob := hex.EncodeToString(oid)
				for _, f := range fs {
					out[f.commit][path.Join(f.dir, string(name))] = blob
				}
			}); err != nil {
				return fmt.Errorf("tree %s: %w", id, err)
			}
			if _, err := br.Discard(1); err != nil { // the line end after it
				return err
			}
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	if read != len(trees) {
		return nil, errors.New("cat-file did not answer everything")
	}
	return out, nil
}

// readTree reads the size bytes of a tree as Git keeps it: for each entry
// "<mode> <name>", a zero byte and the idLen bytes of the id. What entry gets is
// good until it returns.
func readTree(br *bufio.Reader, size, idLen int, entry func(mode, name, id []byte)) error {
	var buf []byte
	for size > 0 {
		// A name may be longer than any file system allows; the buffer holds 64 KiB.
		head, err := br.ReadSlice(0)
		if err != nil {
			return err
		}
		buf = append(buf[:0], head[:len(head)-1]...) // Peek may move what head points at
		head = buf
		id, err := br.Peek(idLen)
		if err != nil {
			return err
		}
		mode, name, ok := bytes.Cut(head, []byte(" "))
		if size -= len(head) + 1 + idLen; !ok || size < 0 {
			return errors.New("not a tree")
		}
		entry(mode, name, id)
		br.Discard(idLen)
	}
	return nil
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
