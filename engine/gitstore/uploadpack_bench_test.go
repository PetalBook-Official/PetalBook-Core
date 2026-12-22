package gitstore

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"os"
	"os/exec"
	"strings"
	"testing"
)

// largeRepo is a space of 50 000 pages (about 4 kB each, in 500 folders) with
// 2 000 commits of one page each after the first, packed as Maintain packs.
func largeRepo(b *testing.B) *Repo {
	b.Helper()
	const pages, commits = 50000, 2000
	r := New(Options{Dir: b.TempDir()})
	if err := r.Init(context.Background(), "main"); err != nil {
		b.Fatal(err)
	}
	var in bytes.Buffer
	x := uint32(1)
	text := func(n int) string {
		var t strings.Builder
		for t.Len() < n {
			x = x*1664525 + 1013904223
			fmt.Fprintf(&t, "%x ", x>>12)
		}
		return t.String()
	}
	file := func(i int) {
		s := text(4000)
		fmt.Fprintf(&in, "M 100644 inline d%03d/p%05d.md\ndata %d\n%s\n", i%500, i, len(s), s)
	}
	commit := func(i int) {
		fmt.Fprintf(&in, "commit refs/heads/main\ncommitter Ann <ann@example.test> %d +0000\ndata 1\nc\n", 1700000000+i)
	}
	commit(0)
	for i := range pages {
		file(i)
	}
	for i := 1; i <= commits; i++ {
		commit(i)
		file(i * 7919 % pages)
	}
	cmd := exec.Command("git", "-C", r.Dir(), "fast-import", "--quiet")
	cmd.Env = append(os.Environ(), "GIT_CONFIG_GLOBAL="+os.DevNull, "GIT_CONFIG_SYSTEM="+os.DevNull)
	cmd.Stdin = &in
	if out, err := cmd.CombinedOutput(); err != nil {
		b.Fatalf("%v\n%s", err, out)
	}
	if err := r.Maintain(context.Background()); err != nil {
		b.Fatal(err)
	}
	return r
}

type byteCount int64

func (c *byteCount) Write(p []byte) (int, error) { *c += byteCount(len(p)); return len(p), nil }

// BenchmarkServe is what a space of 50 000 pages costs to serve: the calls a
// device makes, with and without the bitmap that nothing writes yet.
func BenchmarkServe(b *testing.B) {
	ctx := context.Background()
	r := largeRepo(b)
	head := r.Head(ctx)
	parent := sh(b, r.Dir(), "rev-parse", "HEAD~1")
	var blobs strings.Builder
	for _, l := range strings.Split(sh(b, r.Dir(), "ls-tree", "-r", "HEAD"), "\n") {
		blobs.WriteString("0032want " + strings.Fields(l)[2] + "\n")
	}
	head4 := "0012command=fetch\n0001000eofs-delta\n"
	reqs := []struct{ name, req string }{
		{"FirstCopyNoContents", head4 + "0015filter blob:none\n0032want " + head + "\n0009done\n0000"},
		{"ContentsOfTheTip", head4 + blobs.String() + "0009done\n0000"},
		{"OneNewCommit", head4 + "0032want " + head + "\n0032have " + parent + "\n0009done\n0000"},
	}
	run := func(b *testing.B) {
		b.Run("Refs", func(b *testing.B) {
			for b.Loop() {
				if err := r.ServeRefs(ctx, "version=2", io.Discard); err != nil {
					b.Fatal(err)
				}
			}
		})
		b.Run("Tip", func(b *testing.B) {
			for b.Loop() {
				if err := r.ServeFetch(ctx, strings.NewReader(pkt("command=ls-refs")), io.Discard, r.ServedTip); err != nil {
					b.Fatal(err)
				}
			}
		})
		for _, q := range reqs {
			b.Run(q.name, func(b *testing.B) {
				var n byteCount
				for b.Loop() {
					if err := r.ServeFetch(ctx, strings.NewReader(q.req), &n, nil); err != nil {
						b.Fatal(err)
					}
				}
				b.ReportMetric(float64(n)/float64(b.N)/1e6, "MB/op")
			})
		}
	}
	b.Run("Plain", run)
	b.Run("RepackWithBitmap", func(b *testing.B) {
		for b.Loop() {
			if err := r.MaintainWithBitmap(ctx); err != nil {
				b.Fatal(err)
			}
		}
	})
	b.Run("Bitmap", run)
}
