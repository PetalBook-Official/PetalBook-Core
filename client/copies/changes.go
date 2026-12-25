package copies

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime"
	"net/url"
	"strings"

	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// The answer of `changes`, read from the line (engine/space/changes.go writes
// it, docs/api.md has its form). Nothing in it is trusted: not a size, not an
// order, not that it ends.

const (
	// maxChangesLine bounds a line of JSON: a path and a few numbers.
	maxChangesLine = 64 << 10
	// maxChangesText is the largest text that is taken in. The server's limit
	// on a page is far below it.
	maxChangesText = 64 << 20
)

// errTextTooLarge is about the space, not about the way to it: asked for again,
// the file is as large.
var errTextTooLarge = errors.New("a page of the space is too large for this device")

func (h *httpUpstream) Changes(ctx context.Context, spaceID string, req space.ChangesRequest, start func(space.ChangesStart) error, each func(space.ChangedFile, []byte) error) (space.ChangesEnd, error) {
	var end space.ChangesEnd
	outer := ctx
	ctx, moved, done := h.moving(ctx, h.filesIdle)
	defer done()
	path := "/api/app/spaces/" + url.PathEscape(spaceID) + "/changes"
	if q := changesQuery(req); q != "" {
		path += "?" + q
	}
	resp, err := h.send(ctx, moved, "GET", path, "", nil)
	if err != nil {
		return end, err
	}
	defer resp.Body.Close()
	if ct, _, _ := mime.ParseMediaType(resp.Header.Get("Content-Type")); ct != space.ChangesType {
		return end, offline(fmt.Errorf("the answer is %q, not changes", ct))
	}
	// Writing down what came takes its time, in which nothing comes.
	end, err = readChanges(resp.Body, req, start, func(f space.ChangedFile, text []byte) error {
		defer moved()
		return each(f, text)
	})
	if err != nil && ctx.Err() != nil && outer.Err() == nil {
		return end, offline(errors.New("the answer stood still"))
	}
	return end, err
}

func changesQuery(r space.ChangesRequest) string {
	q := url.Values{}
	for name, v := range map[string]string{"since": r.Since, "at": r.At, "after": r.After, "change": r.Change, "ask": strings.Join(r.Ask, ","), "also": strings.Join(r.Also, ",")} {
		if v != "" {
			q.Set(name, v)
		}
	}
	if r.NoText {
		q.Set("contents", "none")
	}
	return q.Encode()
}

// changesLine is a line after the first: about a file, or the last one.
type changesLine struct {
	space.ChangedFile
	End   bool   `json:"end"`
	Files int    `json:"files"`
	Bytes int64  `json:"bytes"`
	After string `json:"after"`
}

// readChanges reads one answer. An error of start or each is returned as it is;
// what is wrong with the answer is an *Unavailable.
func readChanges(r io.Reader, req space.ChangesRequest, start func(space.ChangesStart) error, each func(space.ChangedFile, []byte) error) (end space.ChangesEnd, err error) {
	in := bufio.NewReaderSize(r, maxChangesLine)
	line := func(v any) error {
		b, err := in.ReadSlice('\n')
		if errors.Is(err, bufio.ErrBufferFull) {
			return wrongChanges("a line does not end")
		} else if err != nil {
			return offline(fmt.Errorf("the answer was cut off: %w", err))
		}
		if json.Unmarshal(b, v) != nil {
			return wrongChanges("a line cannot be read")
		}
		return nil
	}
	var st space.ChangesStart
	if err := line(&st); err != nil {
		return end, err
	}
	switch {
	case !isCommit(st.Tip) || st.Files < 0 || st.Bytes < 0:
		return end, wrongChanges("it does not say where the space is")
	case req.At != "" && st.Tip != req.At:
		return end, wrongChanges("it is of another commit than was asked for")
	}
	if err := start(st); err != nil {
		return end, err
	}
	last, files, size := req.After, 0, int64(0)
	paths := false // one had a path: those without one come first
	for {
		var l changesLine
		if err := line(&l); err != nil {
			return end, err
		}
		if l.End {
			end = space.ChangesEnd{End: true, Files: l.Files, Bytes: l.Bytes, After: l.After}
			break
		}
		f := l.ChangedFile
		switch {
		case f.Path == "" && (paths || !f.Deleted || !page.ValidID(f.Page)):
			return end, wrongChanges("a file has no path")
		case f.Path != "" && f.Path <= last:
			return end, wrongChanges("the files are not in order")
		case f.Text && (f.Deleted || f.Path == "" || f.Size < 0):
			return end, wrongChanges("a file cannot have the text it is said to have")
		case f.Text && f.Size > maxChangesText:
			return end, fmt.Errorf("%w: %s", errTextTooLarge, f.Path)
		}
		if files++; files > st.Files {
			return end, wrongChanges("there are more files than it said")
		}
		if f.Path != "" {
			last, paths = f.Path, true
		}
		var text []byte
		if f.Text {
			// It grows with what comes: the size is only what somebody says.
			b := bytes.NewBuffer(make([]byte, 0, min(f.Size, 1<<20)+bytes.MinRead))
			if n, err := io.Copy(b, io.LimitReader(in, f.Size)); err != nil {
				return end, offline(fmt.Errorf("the answer was cut off: %w", err))
			} else if n != f.Size {
				return end, offline(errors.New("the answer was cut off in a text"))
			}
			text = b.Bytes()
			size += f.Size
		}
		if err := each(f, text); err != nil {
			return end, err
		}
	}
	switch _, err := in.ReadByte(); {
	case err == nil:
		return space.ChangesEnd{}, wrongChanges("something follows its last line")
	case !errors.Is(err, io.EOF):
		return space.ChangesEnd{}, offline(err)
	case end.Files != files || end.Bytes != size || end.After == "" && (files != st.Files || size != st.Bytes) || end.After != "" && (end.After != last || files == 0 || files == st.Files):
		return space.ChangesEnd{}, wrongChanges("it had not what it said")
	}
	return end, nil
}

// wrongChanges is an answer that no server of ours gives: something on the way
// changed it.
func wrongChanges(what string) error {
	return offline(errors.New("the answer about the changes is not one: " + what))
}
