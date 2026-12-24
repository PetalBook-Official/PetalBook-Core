package gitstore

import (
	"context"
	"errors"
	"strconv"
	"strings"
	"time"
)

// RecentCommit is a commit and the files it changed.
type RecentCommit struct {
	Time time.Time
	// Author and Email are the author's, as the commit has them.
	Author, Email string
	Files         []RecentFile
}

// RecentFile is one file of a RecentCommit: added ('A'), modified ('M') or
// deleted ('D'), with the ids of its contents before and after (all zeros for
// the side that is not there). A rename is a D and an A.
type RecentFile struct {
	Status       byte
	OldID, NewID string
	Path         string
}

// Recent lists at most n commits from HEAD, newest first, with every file each
// changed. It is one `git log` that walks no further than those n commits,
// however long the history is, and reads trees only (a partial clone fetches
// nothing). A merge commit is listed without files.
func (r *Repo) Recent(ctx context.Context, n int) ([]RecentCommit, error) {
	if n < 1 {
		return nil, errors.New("no commits asked for")
	}
	out, err := r.run(ctx, Cmd{Args: []string{"log", "--no-renames", "--raw", "--no-abbrev", "-z", "--no-color",
		"-n", strconv.Itoa(n), "--format=%H%x00%ct%x00%an%x00%ae", "HEAD", "--"}})
	if err != nil {
		return nil, err
	}
	return parseRecent(out), nil
}

func parseRecent(out string) []RecentCommit {
	tok := strings.Split(out, "\x00")
	var cs []RecentCommit
	for i := 0; i < len(tok); {
		h := strings.TrimLeft(tok[i], "\n")
		if !hexRe.MatchString(h) || i+4 > len(tok) {
			i++
			continue
		}
		t, _ := strconv.ParseInt(tok[i+1], 10, 64)
		c := RecentCommit{Time: time.Unix(t, 0).UTC(), Author: tok[i+2], Email: tok[i+3]}
		i += 4
		for i+1 < len(tok) {
			e := strings.TrimLeft(tok[i], "\n")
			if !strings.HasPrefix(e, ":") {
				break
			}
			if f := strings.Fields(e[1:]); len(f) == 5 {
				c.Files = append(c.Files, RecentFile{Status: f[4][0], OldID: f[2], NewID: f[3], Path: tok[i+1]})
			}
			i += 2
		}
		cs = append(cs, c)
	}
	return cs
}
