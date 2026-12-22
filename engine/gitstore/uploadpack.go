package gitstore

// Serving fetches: the read side of Git's smart HTTP protocol, for the copies
// of a space that its members' devices keep. The caller owns the routes, who
// may use them, the caps and the deadlines:
//
//	GET  <repo>/info/refs?service=git-upload-pack   ServeRefs
//	POST <repo>/git-upload-pack                     ServeFetch
//
// Only protocol version 2 is spoken, which git asks for by itself since 2.28. A
// client that asks for less is refused: it would take the answer for an empty
// repository. In version 2 info/refs names no ref, only what the server can do; the refs are asked for with a POST of their own, the
// command ls-refs. That one is answered here, not by git, from the one commit
// the caller says is the branch's: the branch of the repository can be ahead
// of it, at a commit that its remote may still refuse, and git would show
// that. git is told to hide every ref besides, and is only ever given the
// other command, fetch.
//
// A fetch names objects by their ids, and any object of the repository can be
// named (uploadpack.allowAnySHA1InWant: a partial clone asks for old contents
// that way). So whoever may fetch from a repository may read all of it, except
// that an id has to be known: of a commit that is not shown, nothing may tell
// it. Some arguments of a fetch take a revision ("HEAD:a.md") or the name of a
// ref, which git resolves whatever is hidden, and the answer tells what is
// there. So only the arguments that a copy needs are taken, and in those only
// ids and numbers (fetchArgument). One that git sends with every fetch,
// include-tag, is taken and not passed on: it would bring tags that are hidden
// (parseFetchRequest).
//
// Nothing here goes to the network: what a partial clone lacks is an error
// for the client (GIT_NO_LAZY_FETCH, see baseEnv).

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

// MaxFetchRequest bounds what ReadFetchRequest takes. A line that asks
// for an object is 50 bytes, so this is some 300 000 of them in one request.
const MaxFetchRequest = 16 << 20

var (
	// ErrFetchRequest: the request is not one that git sends to fetch, or asks
	// for something that is not served. Nothing was written.
	ErrFetchRequest = errors.New("not a git fetch request")
	// ErrFetchRequestTooLarge: the request is longer than MaxFetchRequest.
	// Nothing was written.
	ErrFetchRequestTooLarge = errors.New("the git fetch request is too large")
	// ErrFetchProtocol: the client does not ask for protocol version 2 (a git
	// older than 2.28, or one set to an older version). Nothing was written.
	ErrFetchProtocol = errors.New("only version 2 of the git protocol is served; use git 2.28 or newer")
	// ErrNotServable: the space is a folder inside a larger repository, whose
	// other files are not the space's to give out.
	ErrNotServable = errors.New("the space is only a part of its repository, which cannot be served")
)

// ServedTip is what a fetch is shown: one branch at one commit.
type ServedTip struct {
	Branch string // "" when HEAD is detached: then only HEAD is shown
	Commit string // "" when there is no commit yet
}

// ServedTip is the branch HEAD names and the commit it is at.
func (r *Repo) ServedTip(ctx context.Context) (ServedTip, error) {
	ref, err := r.git(ctx, "symbolic-ref", "-q", "HEAD")
	if err != nil {
		var ge *GitError
		if !errors.As(err, &ge) || ge.ExitCode() != 1 {
			return ServedTip{}, err
		}
		commit, err := r.git(ctx, "rev-parse", "--verify", "--quiet", "HEAD^{commit}")
		return ServedTip{Commit: commit}, err
	}
	branch, ok := strings.CutPrefix(ref, "refs/heads/")
	if !ok || validBranch(branch) != nil {
		return ServedTip{}, fmt.Errorf("HEAD names %q, which is not a branch that can be served", ref)
	}
	// Unlike CommitOf, this tells a branch without a commit from a failure: an
	// empty answer has the client believe that there is nothing.
	commit, err := r.git(ctx, "for-each-ref", "--format=%(objectname)", ref)
	if err != nil {
		return ServedTip{}, err
	}
	return ServedTip{Branch: branch, Commit: commit}, nil
}

// servable refuses a repository of which the space is only a folder.
func (r *Repo) servable(ctx context.Context) error {
	l, err := r.Layout(ctx)
	if err == nil && l.Prefix != "" {
		err = ErrNotServable
	}
	return err
}

// ServeRefs writes the answer to GET info/refs?service=git-upload-pack
// (application/x-git-upload-pack-advertisement): what the server can do. It
// names no ref and no commit. protocol is the request's Git-Protocol header.
// On an error nothing was written, unless it is w's own.
func (r *Repo) ServeRefs(ctx context.Context, protocol string, w io.Writer) error {
	if !slices.Contains(strings.Split(protocol, ":"), "version=2") {
		return ErrFetchProtocol
	}
	if err := r.servable(ctx); err != nil {
		return err
	}
	out, err := r.run(ctx, Cmd{Args: uploadPackArgs(true)})
	if err != nil {
		return err
	}
	_, err = io.WriteString(w, out)
	return err
}

// ReadFetchRequest reads the body of a POST git-upload-pack, uncompressed, to
// its end: a client that sends slowly holds neither a git process nor the
// space. It ends when body does, so the caller gives body a deadline.
func ReadFetchRequest(body io.Reader) ([]byte, error) {
	b, err := io.ReadAll(io.LimitReader(body, MaxFetchRequest+1))
	if err != nil {
		return nil, err
	}
	if len(b) > MaxFetchRequest {
		return nil, ErrFetchRequestTooLarge
	}
	return b, nil
}

// ServeFetch answers POST git-upload-pack: req is what ReadFetchRequest read, and
// the answer (application/x-git-upload-pack-result) is written to w as git
// makes it. tip is asked for only when the client asks which commit the
// branch is at; an error of it is returned as it is, with nothing written.
//
// After git has started, what w was given is part of an answer already: an
// error then (the client went away, ctx ended, an object is not here, which git
// has told the client in its own way) is for the log. Canceling ctx ends git and what it started, but ServeFetch does not
// return while a Write of w is going on: the caller gives w a deadline.
func (r *Repo) ServeFetch(ctx context.Context, req []byte, w io.Writer, tip func(context.Context) (ServedTip, error)) error {
	if err := r.servable(ctx); err != nil {
		return err
	}
	command, args, req, err := parseFetchRequest(req)
	if err != nil {
		return err
	}
	switch command {
	case "": // git asks whether it may post at all before it sends a long request
		return nil
	case "ls-refs":
		t, err := tip(ctx)
		if err != nil {
			return err
		}
		_, err = w.Write(lsRefs(t, args))
		return err
	case "fetch":
		_, err := r.run(ctx, Cmd{Args: uploadPackArgs(false), Stdin: req, Stdout: w})
		return err
	}
	return fmt.Errorf("%w: command %q", ErrFetchRequest, command)
}

// parseFetchRequest reads a version 2 request: lines that each begin with
// their length in four hex digits, first the command and the capabilities,
// then, after a delimiter (0001), the arguments, and a flush (0000) at the
// end. It is exactly one request. The command is "" for a lone flush. The
// arguments of a fetch are checked, those of ls-refs returned.
//
// forGit is the request as git is given it: without the argument include-tag,
// which every git sends. It asks for the tags of the commits that are sent,
// and git takes those from refs/tags whatever is hidden (hideRefs), so a client
// would get tags it was never shown. Without it a client gets no tag it does
// not name, as from a server that does not know the argument.
func parseFetchRequest(req []byte) (command string, args []string, forGit []byte, err error) {
	bad := func(why string) (string, []string, []byte, error) {
		return "", nil, nil, fmt.Errorf("%w: %s", ErrFetchRequest, why)
	}
	if string(req) == "0000" {
		return "", nil, req, nil
	}
	b := req
	cut := false // whether forGit is a copy already, of all before b that stays
	inArgs := false
	for {
		if len(b) < 4 {
			return bad("it is cut short")
		}
		n, err := strconv.ParseUint(string(b[:4]), 16, 16)
		if err != nil {
			return bad("a line has no length")
		}
		switch {
		case n == 0:
			if len(b) != 4 {
				return bad("something follows its end")
			}
			if command == "" {
				return bad("it has no command")
			}
			if !cut {
				return command, args, req, nil
			}
			return command, args, append(forGit, b...), nil
		case n == 1:
			if inArgs {
				return bad("a second delimiter")
			}
			inArgs, b = true, b[4:] // the first, so nothing is cut yet
			continue
		case n < 4 || int(n) > len(b):
			return bad("a line has a wrong length")
		}
		at := len(req) - len(b)
		line := b[4:n]
		b = b[n:]
		if inArgs {
			arg := string(bytes.TrimSuffix(line, []byte("\n")))
			if command == "fetch" && arg == "include-tag" {
				if !cut {
					forGit, cut = append(make([]byte, 0, len(req)), req[:at]...), true
				}
				continue
			}
			if cut {
				forGit = append(forGit, req[at:at+int(n)]...)
			}
			switch {
			case command == "ls-refs":
				args = append(args, arg)
			case command == "fetch" && !fetchArgument(arg):
				return bad(fmt.Sprintf("the argument %.60q is not served", arg))
			}
			continue
		}
		if c, ok := bytes.CutPrefix(line, []byte("command=")); ok {
			if command != "" {
				return bad("two commands")
			}
			if command = string(bytes.TrimSuffix(c, []byte("\n"))); command == "" {
				return bad("an empty command")
			}
		}
	}
}

// fetchArgument says whether an argument of a fetch is served: those of
// git's protocol that a copy needs, full or partial, shallow or not. Refused
// are the ones git would look up a name in, which finds what is hidden (the
// filter sparse:oid, deepen-not, want-ref), and other filters.
func fetchArgument(a string) bool {
	switch a {
	case "done", "thin-pack", "no-progress", "ofs-delta", "deepen-relative", "wait-for-done":
		return true
	}
	name, value, _ := strings.Cut(a, " ")
	switch name {
	case "want", "have", "shallow":
		return commitRe.MatchString(value)
	case "deepen", "deepen-since":
		return numberRe.MatchString(value)
	case "filter":
		return value == "blob:none" || blobLimitRe.MatchString(value)
	}
	return false
}

var (
	numberRe    = regexp.MustCompile(`^[0-9]+$`)
	blobLimitRe = regexp.MustCompile(`^blob:limit=[0-9]+[kmg]?$`)
)

// lsRefs is the answer to ls-refs for a repository with nothing but HEAD and
// the branch it names.
func lsRefs(t ServedTip, args []string) []byte {
	var symrefs, unborn bool
	var prefixes []string
	for _, a := range args {
		if p, ok := strings.CutPrefix(a, "ref-prefix "); ok {
			prefixes = append(prefixes, p)
		}
		symrefs = symrefs || a == "symrefs"
		unborn = unborn || a == "unborn"
	}
	wanted := func(ref string) bool {
		for _, p := range prefixes {
			if strings.HasPrefix(ref, p) {
				return true
			}
		}
		return len(prefixes) == 0
	}
	var b bytes.Buffer
	line := func(s string) { fmt.Fprintf(&b, "%04x%s\n", len(s)+5, s) }
	ref, target := "refs/heads/"+t.Branch, ""
	if symrefs && t.Branch != "" {
		target = " symref-target:" + ref
	}
	switch {
	case t.Commit != "":
		if wanted("HEAD") {
			line(t.Commit + " HEAD" + target)
		}
		if t.Branch != "" && wanted(ref) {
			line(t.Commit + " " + ref)
		}
	case unborn && target != "" && wanted("HEAD"):
		line("unborn HEAD" + target)
	}
	b.WriteString("0000")
	return b.Bytes()
}
