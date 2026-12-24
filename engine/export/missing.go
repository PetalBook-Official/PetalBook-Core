package export

import (
	"context"
	"errors"
	"io/fs"
	"os"
	"slices"
	"strings"
	"time"

	"petalbook.app/core/engine/space"
)

// What an export could not include is never left out in silence: each file is in
// Export.Missing, and a zip that lacks any has the list, MissingFile.

// MissingFile is the name of the list in the top folder of a zip.
const MissingFile = "NOT-INCLUDED.txt"

const (
	// maxFetched is how many attachments that are not files of the space itself
	// an export within limits may have: each may have to be fetched.
	maxFetched = 200
	// maxAsked is how many of them are asked for their size when it is not
	// known, and askFor for how long in all: the plan answers a request.
	maxAsked = 20
	askFor   = 5 * time.Second
)

// defaultRetry is for an export that is sent as it is made: somebody waits.
func defaultRetry() *space.Retry {
	return &space.Retry{Pauses: []time.Duration{time.Second, 3 * time.Second}, Patience: 2 * time.Minute, Last: time.Second, CountAll: true}
}

// errTooLargeHere: a file whose size was not known would take the export over
// its limit.
var errTooLargeHere = errors.New("export: the attachment is too large for this export")

// leaveOut notes an attachment that is not in the export, once: page is the
// path of the page that uses it.
func (x *exporter) leaveOut(page, rel string, err error) {
	line := rel
	if page != "" {
		line = page + ": " + rel
	}
	list := &x.missing
	if errors.Is(err, errTooLargeHere) {
		list = &x.tooLarge
	}
	if !slices.Contains(*list, line) {
		*list = append(*list, line)
	}
}

// open opens an attachment, asking a few times for one that has to be fetched.
func (x *exporter) open(ctx context.Context, rel string) (f *os.File, fi fs.FileInfo, err error) {
	err = x.retry.Do(ctx, func(ctx context.Context) (err error) {
		f, fi, _, err = x.sp.OpenFileTag(ctx, rel)
		return err
	})
	if err != nil {
		return nil, nil, err
	}
	if x.lim.MaxBytes > 0 && x.u != nil && x.u.unsized[rel] {
		if x.grown+fi.Size() > x.lim.MaxBytes {
			f.Close()
			return nil, nil, errTooLargeHere
		}
		x.grown += fi.Size()
	}
	return f, fi, nil
}

// askSize asks where the attachment is stored for its size; -1 when that does
// not say.
func (x *exporter) askSize(ctx context.Context, rel string) int64 {
	if x.lim.MaxBytes <= 0 || x.asked >= maxAsked || x.askedFor >= askFor {
		return -1
	}
	p, below, err := x.sp.Passer(rel)
	if err != nil {
		return -1
	}
	x.asked++
	start := time.Now()
	defer func() { x.askedFor += time.Since(start) }()
	ctx, cancel := context.WithTimeout(ctx, askFor-x.askedFor)
	defer cancel()
	info, err := p.StatPart(ctx, below)
	if err != nil {
		return -1
	}
	return info.Size
}

// writeMissing puts the list into a zip that lacks files.
func (x *exporter) writeMissing(zo *zipOut) error {
	var b strings.Builder
	part := func(en, zh string, files []string) {
		if len(files) == 0 {
			return
		}
		if b.Len() > 0 {
			b.WriteString("\n")
		}
		b.WriteString(en + "\n" + zh + "\n\n" + strings.Join(files, "\n") + "\n")
	}
	part("These attachments could not be included (the file could not be read, or its name cannot be used in an archive):",
		"以下附件未能包含在内（文件无法读取，或其名称无法用于压缩包）：", x.missing)
	part("These attachments are too large for a direct download and are not included. An export of the folder or the space generated in the background includes them:",
		"以下附件过大，无法包含在直接下载中。在后台生成文件夹或空间的导出时会包含它们：", x.tooLarge)
	if b.Len() == 0 {
		return nil
	}
	return zo.bytes(MissingFile, []byte(b.String()), x.req.Now)
}
