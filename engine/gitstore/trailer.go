package gitstore

import (
	"context"
	"errors"
	"regexp"
	"strings"
)

var (
	trailerKeyRe   = regexp.MustCompile(`^[A-Za-z][A-Za-z-]{0,63}$`)
	trailerValueRe = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)
)

// FindTrailer is the newest commit of tip's history that ends with the trailer
// "key: value", "" when there is none. since, when not "", leaves out what is
// in the history of that commit. Only commits are read: the cost is that of the
// commits after since, or of the whole history without it.
func (r *Repo) FindTrailer(ctx context.Context, key, value, since, tip string) (string, error) {
	if !trailerKeyRe.MatchString(key) || !trailerValueRe.MatchString(value) {
		return "", errors.New("not a trailer that can be looked for")
	}
	if !commitRe.MatchString(tip) || since != "" && !commitRe.MatchString(since) {
		return "", errors.New("not a commit id")
	}
	line := key + ": " + value
	args := []string{"log", "--grep=^" + line + "$", "--format=%H%x00%B%x00%x00", tip}
	if since != "" {
		args[len(args)-1] = since + ".." + tip
	}
	out, err := r.git(ctx, args...)
	if err != nil {
		return "", err
	}
	for _, rec := range strings.Split(out, "\x00\x00") {
		id, msg, ok := strings.Cut(strings.TrimLeft(rec, "\n"), "\x00")
		if !ok || !commitRe.MatchString(id) {
			continue
		}
		// The same line in the middle of a message is somebody's text.
		msg = strings.TrimRight(msg, "\n")
		last := msg[strings.LastIndex(msg, "\n\n")+1:]
		for _, l := range strings.Split(last, "\n") {
			if l == line && strings.Contains(msg, "\n\n") {
				return id, nil
			}
		}
	}
	return "", nil
}
