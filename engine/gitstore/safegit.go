package gitstore

// PetalBook never rewrites or deletes anything on the remote. Every push is a
// fast-forward push of HEAD to one branch, and this file is the only place
// that knows what such a command line looks like: pushArgs builds it, and
// refuseDestructive (which runs in front of every real git call) refuses
// anything that could force, delete or mirror. The static test in
// safegit_test.go keeps these words out of every other non-test source file.
//
// This is the file that carries the safety guarantee. It is kept as close as
// possible to the one in RackBook's gitstore; additions to the allow list are
// marked "added:" with the reason.

import (
	"errors"
	"fmt"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
)

var branchRe = regexp.MustCompile(`^[\p{L}\p{N}][\p{L}\p{N}._/-]*$`)

// ValidBranch reports whether b is a branch name the store will use.
func ValidBranch(b string) error { return validBranch(b) }

func validBranch(b string) error {
	if !branchRe.MatchString(b) || strings.Contains(b, "..") || strings.Contains(b, "//") ||
		strings.HasSuffix(b, "/") || strings.HasSuffix(b, ".lock") || strings.HasSuffix(b, ".") {
		return fmt.Errorf("refusing to push to unusable branch name %q", b)
	}
	return nil
}

// pushArgs is the only builder of push command lines. The result is always
// `push --quiet origin HEAD:refs/heads/<branch>`: no force, no "+" or ":"
// refspec, no deletion.
func pushArgs(branch string) ([]string, error) {
	if err := validBranch(branch); err != nil {
		return nil, err
	}
	return []string{"push", "--quiet", "origin", "HEAD:refs/heads/" + branch}, nil
}

// keepRefPrefix is where commits that never reached the remote are kept when
// the clone has to move to the remote's history (see KeepUnpushed).
const keepRefPrefix = "refs/petalbook/unpushed/"

var (
	keepRefRe = regexp.MustCompile(`^refs/petalbook/unpushed/[0-9A-Za-z._-]{1,64}$`)
	commitRe  = regexp.MustCompile(`^[0-9a-f]{40}([0-9a-f]{24})?$`)
)

// keepRefArgs builds the one ref-creating command: a new ref under
// refs/petalbook/unpushed/ pointing at a full commit id. Never a deletion and
// never an existing ref outside that namespace.
// added: crash recovery and an accepted rewrite must keep unpushed work
// reachable before the clone moves to the remote.
func keepRefArgs(name, commit string) ([]string, error) {
	ref := keepRefPrefix + name
	if !keepRefRe.MatchString(ref) || strings.Contains(name, "..") || strings.HasSuffix(name, ".lock") || !commitRe.MatchString(commit) {
		return nil, fmt.Errorf("refusing to make the ref %q at %q", ref, commit)
	}
	return []string{"update-ref", ref, commit}, nil
}

// advanceHeadArgs builds the command that makes a new commit the head of the
// branch: a compare-and-swap of HEAD (which names the branch) from the commit
// it was built on to the new one. old is "" when there is no commit yet; the
// ref must then not exist. Nothing else about HEAD is ever written this way:
// no deletion, no other ref, no move without saying what it moves from.
// added: commits are assembled without reading the work tree (commitChanges).
func advanceHeadArgs(commit, old string) ([]string, error) {
	if old == "" {
		old = strings.Repeat("0", len(commit))
	}
	if !commitRe.MatchString(commit) || !commitRe.MatchString(old) || len(commit) != len(old) || strings.Trim(commit, "0") == "" {
		return nil, fmt.Errorf("refusing to move HEAD to %q from %q", commit, old)
	}
	return []string{"update-ref", "HEAD", commit, old}, nil
}

// commitTreeArgs builds the command that makes a commit object of a tree,
// with the commit before it as its only parent ("" for the first commit) and
// the message on standard input.
func commitTreeArgs(tree, parent string) ([]string, error) {
	if parent == "" {
		return commitTreeArgsN(tree)
	}
	return commitTreeArgsN(tree, parent)
}

// commitTreeArgsN is commitTreeArgs for a commit with any number of parents
// (up to two: a merge).
// added: the commit that merges the other copy of a space into this one.
func commitTreeArgsN(tree string, parents ...string) ([]string, error) {
	if !commitRe.MatchString(tree) || len(parents) > 2 {
		return nil, fmt.Errorf("refusing to make a commit of %q on %q", tree, parents)
	}
	// A repository's own configuration may ask for signed commits; there is
	// no key here to sign with, and a commit that can never be made would
	// hold every later one up.
	args := []string{"-c", "commit.gpgsign=false", "commit-tree", tree}
	for _, p := range parents {
		if !commitRe.MatchString(p) {
			return nil, fmt.Errorf("refusing to make a commit of %q on %q", tree, parents)
		}
		args = append(args, "-p", p)
	}
	return append(args, "-F", "-"), nil
}

// A whole-site backup restores a space's repository from files (Repo.RestoreRefs
// and its neighbours in backup.go). Everything such a restore may run is built or
// checked here:
//
//   - the refs are made with one `update-ref --stdin` whose input is only
//     `create <ref> <id>` lines (createRefsInput; execRunner.Run looks at the input
//     with refuseStdin), and create fails when the ref exists: nothing is moved or
//     deleted;
//   - HEAD is set to name a ref (setHeadArgs), and detached only at the commit
//     it already resolves to, the old value named (detachHeadArgs): no HEAD
//     write without an old value;
//   - the copied configuration is read as a list (configListArgs) and the keys of
//     it that safeConfigKey allows are written (configSetArgs).
// added: restoring a whole-site backup.

// restoreRefOK says whether ref is a name a restore creates: under refs/, with
// none of the characters or forms git refuses in a ref name.
func restoreRefOK(ref string) bool {
	if !restoreRefRe.MatchString(ref) || strings.Contains(ref, "..") || strings.Contains(ref, "@{") ||
		strings.Contains(ref, "//") || strings.HasSuffix(ref, "/") || strings.HasSuffix(ref, ".") || strings.HasSuffix(ref, ".lock") {
		return false
	}
	for _, part := range strings.Split(ref, "/") {
		if strings.HasPrefix(part, ".") || strings.HasSuffix(part, ".lock") {
			return false
		}
	}
	return true
}

var restoreRefRe = regexp.MustCompile(`^refs/[^\s\x00-\x1f~^:?*\[\\]+$`)

// createRefsInput is the input of `update-ref --stdin` for a restore: one
// `create <ref> <id>` line for each ref, each a name under refs/ and a full id.
func createRefsInput(refs [][2]string) ([]byte, error) {
	var b strings.Builder
	for _, r := range refs {
		if !restoreRefOK(r[0]) || !commitRe.MatchString(r[1]) || strings.Trim(r[1], "0") == "" {
			return nil, fmt.Errorf("refusing to make the ref %q at %q", r[0], r[1])
		}
		b.WriteString("create " + r[0] + " " + r[1] + "\n")
	}
	return []byte(b.String()), nil
}

// createRefsArgs is the command that takes createRefsInput.
func createRefsArgs() []string { return []string{"update-ref", "--stdin"} }

// refuseStdin judges the input of the commands whose effect it decides:
// `update-ref --stdin` may only be told to create refs, and upload-pack only
// to answer one fetch (never to list refs), whose arguments name objects by
// their ids alone (fetchArgument), and never for the tags along with them
// (include-tag).
func refuseStdin(args []string, stdin []byte) error {
	sub, rest := subcommand(args)
	if sub == "upload-pack" {
		advertise, _ := uploadPackForm(args)
		if advertise && len(stdin) == 0 {
			return nil
		}
		if command, _, forGit, err := parseFetchRequest(stdin); advertise || err != nil || command != "fetch" || len(forGit) != len(stdin) {
			return fmt.Errorf("%w: upload-pack with an input that is not one fetch", errDestructive)
		}
		return nil
	}
	if sub != "update-ref" || len(rest) != 1 || rest[0] != "--stdin" {
		return nil
	}
	for _, line := range strings.Split(strings.TrimSuffix(string(stdin), "\n"), "\n") {
		f := strings.Split(line, " ")
		if len(f) != 3 || f[0] != "create" || !restoreRefOK(f[1]) || !commitRe.MatchString(f[2]) || strings.Trim(f[2], "0") == "" {
			return fmt.Errorf("%w: update-ref --stdin line %q", errDestructive, line)
		}
	}
	return nil
}

// setHeadArgs makes HEAD name a branch (or another ref under refs/).
func setHeadArgs(ref string) ([]string, error) {
	if !restoreRefOK(ref) {
		return nil, fmt.Errorf("refusing to point HEAD at %q", ref)
	}
	return []string{"symbolic-ref", "HEAD", ref}, nil
}

// detachHeadArgs detaches HEAD at the commit it resolves to now: the old value
// is named and equals the new one, so git refuses unless HEAD is already at
// commit, and HEAD never moves to another commit this way. A restore first
// points HEAD at a ref whose value is commit (setHeadArgs).
func detachHeadArgs(commit string) ([]string, error) {
	if !commitRe.MatchString(commit) || strings.Trim(commit, "0") == "" {
		return nil, fmt.Errorf("refusing to detach HEAD at %q", commit)
	}
	return []string{"update-ref", "--no-deref", "HEAD", commit, commit}, nil
}

// copiedConfigName is the file, in the git directory, that a restore puts the
// copied configuration in to read it.
const copiedConfigName = "config.copied"

// configListArgs reads the copied configuration as a list of keys and values:
// with no include, so nothing outside the file is read.
func configListArgs(file string) ([]string, error) {
	if !filepath.IsAbs(file) || filepath.Base(file) != copiedConfigName {
		return nil, fmt.Errorf("refusing to read the configuration %q", file)
	}
	return []string{"config", "--file", file, "--no-includes", "--list", "-z"}, nil
}

// configSetArgs writes one key of the copied configuration into the
// repository's own, which exists: --add, or --replace-all for the keys that
// `git init` has made already.
func configSetArgs(key, value string) ([]string, error) {
	if !safeConfigKey(key, value) || strings.ContainsAny(key, " \t") {
		return nil, fmt.Errorf("refusing to write the configuration key %q", key)
	}
	verb := "--add"
	if strings.HasPrefix(key, "core.") || strings.HasPrefix(key, "extensions.") {
		verb = "--replace-all"
	}
	return []string{"config", "--local", verb, key, value}, nil
}

// safeConfigKey says whether a key of a copied config is one a restore keeps: the
// format of the repository, the remotes with the settings of a partial clone, and
// what a branch follows. Everything else (a work tree elsewhere, filters, hooks,
// aliases, includes, commands) is left out: the server passes what it needs on
// each command.
func safeConfigKey(key, value string) bool {
	switch {
	case key == "core.repositoryformatversion":
		return true
	case strings.HasPrefix(key, "extensions."):
		return key != "extensions.refstorage" && key != "extensions.worktreeconfig"
	}
	parts := strings.Split(key, ".")
	if len(parts) < 3 {
		return false
	}
	last := parts[len(parts)-1]
	switch parts[0] {
	case "remote":
		switch last {
		case "fetch", "promisor", "partialclonefilter":
			return true
		case "url":
			// A transport that runs a program (ext::, fd::) is not a place to fetch from.
			return !strings.Contains(value, "::")
		}
	case "branch":
		return last == "remote" || last == "merge"
	}
	return false
}

// maintainArgs are the commands of Repo.Maintain, the only builder of them;
// refuseDestructive accepts exactly these shapes.
func maintainArgs() [][]string {
	return [][]string{
		{"repack", "-d", "-q", "--geometric=2"},
		{"prune-packed", "-q"},
		{"commit-graph", "write", "--reachable", "--split"},
	}
}

// bitmapRepackArgs is the repack of Repo.MaintainWithBitmap: the one of
// maintainArgs, which also writes an index over all packs with a reachability
// bitmap. Both are caches: what is packed and what is kept is the same.
// added: serving fetches of a large space without walking its whole history.
func bitmapRepackArgs() []string {
	return []string{"repack", "-d", "-q", "--geometric=2", "--write-midx", "--write-bitmap-index"}
}

// uploadPackArgs builds the two command lines that serve a fetch (uploadpack.go):
// the advertisement of what the server can do, and the answer to one request on
// standard input. They only read the repository, the one of the directory git
// runs in. The settings are part of the form: no other command may be given
// them, and this one no others (uploadpack.packObjectsHook names a program).
// Every ref is hidden, because the application answers which commit the
// branch is at. Standard input must be a single fetch (refuseStdin), and the
// runner sets the protocol version.
// added: serving fetches of a space to its members' devices.
func uploadPackArgs(advertise bool) []string {
	args := []string{
		"-c", "uploadpack.allowFilter=true",
		"-c", "uploadpack.allowAnySHA1InWant=true",
		"-c", "uploadpack.hideRefs=refs",
		"upload-pack", "--stateless-rpc",
	}
	if advertise {
		args = append(args, "--advertise-refs")
	}
	return append(args, ".")
}

// uploadPackForm says whether args are exactly one of uploadPackArgs, and
// which.
func uploadPackForm(args []string) (advertise, ok bool) {
	switch {
	case slices.Equal(args, uploadPackArgs(false)):
		return false, true
	case slices.Equal(args, uploadPackArgs(true)):
		return true, true
	}
	return false, false
}

var errDestructive = errors.New("refusing a git command that could rewrite or delete history")

// allowedConfigKeys are the only "-c key=value" settings passed by callers.
// core.fsync is for what has to be there after a power cut (Options.Flush).
var allowedConfigKeys = map[string]bool{"commit.gpgsign": true, "core.splitindex": true, "safe.directory": true, "core.quotepath": true, "core.autocrlf": true, "core.fsync": true}

// lockingWrites are the commands that write the index, a ref or the
// configuration under a lock file. A canceled context stops git (see
// runChild): SIGTERM lets git remove its lock, but a stop between moving HEAD
// and the end of the command still leaves the commit made half way, and a
// git that does not end in time is killed outright, lock and all. So
// canceling does not stop these (they are local and short; Repo.run); only a
// deadline does.
var lockingWrites = map[string]bool{
	"update-ref": true, "update-index": true, "reset": true, "checkout": true, "read-tree": true,
	"rm": true, "add": true, "merge": true, "config": true, "remote": true, "init": true,
}

// flushes are the commands that write objects, the index or branches, and that
// put them on the disk for Options.Flush.
var flushes = map[string]bool{
	"add": true, "update-index": true, "write-tree": true, "commit-tree": true, "hash-object": true, "mktree": true,
	"fetch": true, "update-ref": true, "reset": true, "checkout": true, "read-tree": true, "rm": true, "merge": true,
}

// Subcommand returns the git subcommand of a command line and its arguments,
// skipping the global options the runner allows.
func Subcommand(args []string) (string, []string) { return subcommand(args) }

// subcommand returns the git subcommand and its arguments. Only the global
// options PetalBook itself uses may precede it: -C <dir>, -c <allowed key>=<value>
// and --no-pager. For anything else (--git-dir, --attr-source, --foo x, ...) it
// returns "", which refuseDestructive refuses. The settings of the upload-pack
// forms are known only in those forms.
func subcommand(args []string) (string, []string) {
	if _, ok := uploadPackForm(args); ok {
		i := slices.Index(args, "upload-pack")
		return args[i], args[i+1:]
	}
	for i := 0; i < len(args); i++ {
		a := args[i]
		switch {
		case a == "-C" && i+1 < len(args):
			i++
		case a == "-c" && i+1 < len(args):
			key, _, ok := strings.Cut(args[i+1], "=")
			if !ok || !allowedConfigKeys[strings.ToLower(key)] {
				return "", nil
			}
			i++
		case a == "--no-pager":
		case strings.HasPrefix(a, "-"):
			return "", nil
		default:
			return a, args[i+1:]
		}
	}
	return "", nil
}

// allowedOptions lists, for every subcommand PetalBook runs, the only option
// tokens it may be given (a trailing "*" matches a prefix). Anything else that
// starts with "-" is refused, which keeps out --upload-pack, --receive-pack,
// --exec, --output, -u, -o/--push-option, --ext-diff, --textconv and every
// other option that runs a program or writes somewhere. Everything after a bare
// "--" is a path. A new need has to be added here on purpose. push, remote,
// update-ref and config are checked exactly below instead (config: only
// `config --local --unset-all` of a key that makes a clone partial).
//
// The additions to RackBook's list, and why:
//
//	add, rm      --pathspec-from-file=- / --pathspec-file-nul: commit exactly a list
//	             of paths given on stdin, so the list is not limited by argv size.
//	             -A, --cached, -r, -q, --ignore-unmatch: stage a change or a deletion
//	             of those paths (never the whole tree).
//	cat-file     --batch: read many blobs of the history in one process.
//	checkout     --pathspec-from-file=- ...: restore the files of a discarded change in one command.
//	reset        --pathspec-from-file=- ...: the index of these files only (Repo.ResetIndex).
//	diff         --cached/--name-status/-z/--no-renames/-M: what a commit changed, and what
//	             moved between two commits (the index update after a pull).
//	fetch        --no-tags: fetch only the branch, not every tag of the remote.
//	init         --quiet and --initial-branch=*: a new space's repository.
//	log          --follow, --name-status, -z, --no-color, --format=*: page history.
//	ls-remote    --heads: whether the remote has the branch yet (connecting).
//	ls-tree      -r, -z, --name-only: which of the discarded files exist in the parent commit.
//	diff-tree    --stdin: what many commits have at some paths, in one command.
//	rev-list     --left-right: how far ahead and behind in one command.
//	rev-list     --parents: whether the stretch of history a page of a file's
//	             history walked had a merge (where the next page starts).
//	read-tree HEAD, ls-files -s -z, update-index --index-info, write-tree,
//	commit-tree, update-ref HEAD: a commit is assembled in an index of its own
//	             from the last commit and the staged entries of the change, and
//	             the branch moved to it (Repo.commitChanges). No file of the
//	             work tree is read but those of the change; what grows with the
//	             space is only the index in memory (about 60 ms for 20 000
//	             files). Their arguments are checked exactly in refuseDestructive.
//	fetch --filter=blob:none, --stdin, --no-write-fetch-head: a partial clone
//	             (milestone 3.1) is made with a filter, and the contents of the
//	             files that are missing are fetched by their ids, in the form
//	             Git's own lazy fetch uses, with the server's credential.
//	cat-file --batch-check: which of a list of ids are not in the clone.
//	rev-list --all: with --objects --missing=print, what a clone lacks in any
//	             ref before a pinned space's clone stops being partial.
//	log, diff    --raw, --no-abbrev: the blob ids of a change, so that the
//	             contents a partial clone lacks can be named; log -M100%: only
//	             exact renames, which need no content (--follow would otherwise
//	             read the files to compare them).
//	log          --diff-filter=*, --name-only, --grep=*: when a file came into
//	             the space (its first commit), and which commits removed attachments on
//	             purpose (their message carries a marker line).
//	status       --untracked-files=normal: files in the work tree that no commit has.
//	status       --untracked-files=all: the same, every file by its name;
//	             --ignored: also the ones an ignore rule hides.
//	status       --porcelain, -z, --untracked-files=no: modified tracked files when a space opens.
//
//	hash-object  -w --no-filters --stdin-paths: the contents of an attachment, read from
//	             where it is, become a blob (an attachment repository, below). The
//	             same, and --stdin, for the files of a commit that is cut from the
//	             contents the server wrote, not the work tree (CommitPathsAs).
//	mktree       --batch, with -z --missing: the new trees of a commit built from the
//	             folders it changes (commitByFolders), all in one command.
//	mktree       -z --missing: a tree made of entries whose contents this clone does not
//	             have; with ls-tree (no -r), commit-tree and update-ref HEAD, the commit that
//	             adds files to an attachment repository, or takes a space's attachments
//	             out of its repository, is built without a work tree or an index.
//	cat-file blob <id>: the contents of a file fetched by its id, copied to the cache.
//	cat-file --filters --path=<path> <id>, hash-object --stdin-paths without
//	             --no-filters: what a checkout would write for a file, and what
//	             an add would take of it, to tell what a checkout that was cut
//	             short wrote from an edit. They run the filters a checkout runs.
//
//	merge-base <a> <b> (no options), ls-tree -z <commit> -- <paths>, commit-tree
//	             with two -p parents, and diff --raw: the merge of a space's own
//	             copy with the repository's (Repo.CommitMerge). The merge commit
//	             is built from objects, and HEAD, the index and the work tree move
//	             to it with a reset; the push of it is the plain one, as always.
//
//	repack -d -q --geometric=2, prune-packed -q, commit-graph write --reachable --split: Repo.Maintain
//	             packs the loose objects commits leave behind. Exactly these three
//	             forms (checked in refuseDestructive): repack without -a only packs
//	             what is loose and reachable and never drops an unreachable object,
//	             prune-packed only deletes loose objects that a pack holds, and the
//	             commit graph is a cache. gc, prune and repack -a/-A/-k/--cruft, which
//	             could remove an object a commit in flight has written but not yet
//	             referenced, stay refused.
//
//	repack --write-midx --write-bitmap-index: the same repack, with an index over
//	             all packs and a reachability bitmap (Repo.MaintainWithBitmap).
//	upload-pack --stateless-rpc [--advertise-refs] . : serving fetches of a
//	             space to its members' devices (uploadpack.go). It only reads.
//	             The whole command line, its -c settings included, is one of two
//	             (uploadPackArgs), and its input one fetch. receive-pack, which
//	             would let a client write, stays refused.
//
// Dropped from RackBook's list because nothing here needs them: --fixed-strings,
// merge-base's use for pull requests.
var allowedOptions = map[string][]string{
	"add":          {"--", "-A", "--pathspec-from-file=-", "--pathspec-file-nul"},
	"update-index": {"--add", "--replace", "-z", "--stdin", "--index-info"},
	"read-tree":    {},
	"write-tree":   {},
	"commit-tree":  {},
	"config":       {},
	"ls-files":     {"-s", "-z", "--"},
	"rm":           {"--", "--cached", "-r", "-q", "--ignore-unmatch", "--pathspec-from-file=-", "--pathspec-file-nul"},
	"cat-file":     {"--batch", "--batch-check"},
	"checkout":     {"--quiet", "--", "--pathspec-from-file=-", "--pathspec-file-nul"},
	"diff-tree":    {"--stdin", "-r", "-z", "--no-renames"},
	"diff":         {"--cached", "--name-status", "-z", "-M", "--no-renames", "--raw", "--no-abbrev", "--"},
	"fetch":        {"--quiet", "--no-tags", "--filter=blob:none", "--stdin", "--no-write-fetch-head"},
	"init":         {"--quiet", "-q", "--initial-branch=*", "--object-format=sha256"},
	"log":          {"-n", "--format=*", "--follow", "--name-status", "-z", "--no-color", "-M100%", "--no-renames", "--raw", "--no-abbrev", "--diff-filter=*", "--name-only", "--grep=*", "--"},
	"ls-remote":    {"--heads"},
	"ls-tree":      {"-r", "-z", "--name-only", "--"},
	"merge":        {"--quiet", "--ff-only"},
	"merge-base":   {"--is-ancestor"},
	"push":         {},
	"remote":       {},
	"update-ref":   {},
	"hash-object":  {"-w", "--no-filters", "--stdin-paths", "--stdin"},
	"mktree":       {"-z", "--missing", "--batch"},
	"check-attr":   {"-z", "--stdin"},
	"version":      {},
	"for-each-ref": {"--format=*"},
	"reset":        {"--quiet", "--hard", "--pathspec-from-file=-", "--pathspec-file-nul"},
	"rev-list":     {"--count", "--left-right", "--not", "--objects", "--missing=print", "--all", "--parents", "--"},
	"rev-parse":    {"--is-inside-work-tree", "--abbrev-ref", "--absolute-git-dir", "--show-prefix", "--revs-only", "--verify", "--quiet", "--short"},
	"status":       {"--porcelain", "-z", "--untracked-files=no", "--untracked-files=normal", "--untracked-files=all", "--ignored"},
	// An export of a space (3.5): the files of a commit as a tar, and a bundle
	// of the whole history. Both only read the repository (the bundle writes
	// one file, named by the caller, outside it).
	"archive": {},
	"bundle":  {},
	// Packing (Repo.Maintain); their arguments are checked exactly below.
	"repack":       {},
	"prune-packed": {},
	"commit-graph": {},
	// Restoring a whole-site backup; their arguments are checked exactly below.
	"symbolic-ref": {},
	"fsck":         {},
	// Serving a fetch (uploadpack.go); the whole command line is checked below.
	"upload-pack": {},
}

// partialConfigKeys are the keys of a clone's own configuration that make it
// partial: the only ones `git config` is run for, to remove them or to read
// whether the clone is one (partialKeysPattern).
var partialConfigKeys = map[string]bool{"remote.origin.partialclonefilter": true, "remote.origin.promisor": true, "extensions.partialclone": true}

// partialKeysPattern is the one pattern `git config --get-regexp` is run with:
// the keys that say origin is a promisor remote of the clone.
const partialKeysPattern = `^(remote\.origin\.promisor|extensions\.partialclone)$`

func optionAllowed(sub, opt string) bool {
	for _, a := range allowedOptions[sub] {
		if a == opt || (strings.HasSuffix(a, "*") && strings.HasPrefix(opt, strings.TrimSuffix(a, "*"))) {
			return true
		}
	}
	return false
}

// remoteArgsOK checks the four forms of `remote` the store uses: get-url,
// add, set-url (a URL that passed ValidateURL, which never starts with a dash)
// and removal of origin.
// added: connecting a space to a repository, and disconnecting it again; all
// of them change only this clone's own configuration.
func remoteArgsOK(rest []string) bool {
	switch {
	case len(rest) == 2 && rest[0] == "get-url" && rest[1] == "origin":
		return true
	case len(rest) == 2 && rest[0] == "remove" && rest[1] == "origin":
		return true
	case len(rest) == 3 && (rest[0] == "add" || rest[0] == "set-url") && rest[1] == "origin":
		return rest[2] != "" && !strings.HasPrefix(rest[2], "-")
	}
	return false
}

// refuseDestructive is a last line of defense in the real runner. A push must
// be exactly what pushArgs builds, only the subcommands of allowedOptions may
// run, and each may only use its own options.
func refuseDestructive(args []string) error {
	sub, rest := subcommand(args)
	if _, ok := allowedOptions[sub]; !ok {
		return fmt.Errorf("%w: git %s (only -C, -c <known key>, --no-pager may precede the subcommand; subcommands: see allowedOptions)", errDestructive, sub)
	}
	switch sub {
	case "push":
		if len(rest) != 3 || rest[0] != "--quiet" || rest[1] != "origin" || !strings.HasPrefix(rest[2], "HEAD:refs/heads/") ||
			validBranch(strings.TrimPrefix(rest[2], "HEAD:refs/heads/")) != nil {
			return fmt.Errorf("%w: push %s", errDestructive, strings.Join(rest, " "))
		}
	case "remote":
		if !remoteArgsOK(rest) {
			return fmt.Errorf("%w: remote %s", errDestructive, strings.Join(rest, " "))
		}
	case "config":
		// Two shapes: the removal of a key that makes a clone partial, when a
		// pinned space's clone is made full (Repo.LeavePartial), and the read
		// of whether it is one (Repo.IsPartial).
		if len(rest) == 3 && rest[0] == "--local" && rest[1] == "--get-regexp" && rest[2] == partialKeysPattern {
			break
		}
		// And the two of a restore: the copied file read as a list, and a key
		// that safeConfigKey allows written into the new repository.
		if len(rest) == 5 && rest[0] == "--file" {
			if want, err := configListArgs(rest[1]); err == nil && strings.Join(want[1:], "\x00") == strings.Join(rest, "\x00") {
				break
			}
		}
		if len(rest) == 4 && rest[0] == "--local" && (rest[1] == "--add" || rest[1] == "--replace-all") {
			if want, err := configSetArgs(rest[2], rest[3]); err == nil && want[2] == rest[1] {
				break
			}
		}
		if len(rest) != 3 || rest[0] != "--local" || rest[1] != "--unset-all" || !partialConfigKeys[rest[2]] {
			return fmt.Errorf("%w: config %s", errDestructive, strings.Join(rest, " "))
		}
	case "update-ref":
		// Four shapes and no other (the two below, and the two of a restore above): HEAD moved from a named commit to a new one
		// (never deleted, never without the old value), or a new ref made under
		// refs/petalbook/unpushed/.
		if len(rest) == 1 && rest[0] == "--stdin" {
			break // its input is judged by refuseStdin
		}
		if len(rest) >= 2 && rest[0] == "--no-deref" && rest[1] == "HEAD" {
			if len(rest) != 4 {
				return fmt.Errorf("%w: update-ref %s", errDestructive, strings.Join(rest, " "))
			}
			if want, err := detachHeadArgs(rest[2]); err != nil || strings.Join(want[1:], "\x00") != strings.Join(rest, "\x00") {
				return fmt.Errorf("%w: update-ref %s", errDestructive, strings.Join(rest, " "))
			}
			break
		}
		if len(rest) == 3 && rest[0] == "HEAD" {
			if _, err := advanceHeadArgs(rest[1], rest[2]); err != nil {
				return fmt.Errorf("%w: update-ref %s", errDestructive, strings.Join(rest, " "))
			}
			break
		}
		if len(rest) != 2 || !strings.HasPrefix(rest[0], keepRefPrefix) {
			return fmt.Errorf("%w: update-ref %s", errDestructive, strings.Join(rest, " "))
		}
		if _, err := keepRefArgs(strings.TrimPrefix(rest[0], keepRefPrefix), rest[1]); err != nil {
			return fmt.Errorf("%w: update-ref %s", errDestructive, strings.Join(rest, " "))
		}
	case "symbolic-ref":
		// Reading HEAD's branch, or pointing HEAD at a ref under refs/.
		if len(rest) == 2 && rest[0] == "-q" && rest[1] == "HEAD" {
			break
		}
		if len(rest) != 2 || rest[0] != "HEAD" || !restoreRefOK(rest[1]) {
			return fmt.Errorf("%w: symbolic-ref %s", errDestructive, strings.Join(rest, " "))
		}
	case "fsck":
		// Exactly: fsck --connectivity-only --no-dangling (it only reads).
		if len(rest) != 2 || rest[0] != "--connectivity-only" || rest[1] != "--no-dangling" {
			return fmt.Errorf("%w: fsck %s", errDestructive, strings.Join(rest, " "))
		}
	case "archive":
		// Exactly: archive --format=tar <a commit id>. The id is never an option.
		if len(rest) != 2 || rest[0] != "--format=tar" || !commitIDLike(rest[1]) {
			return fmt.Errorf("%w: archive %s", errDestructive, strings.Join(rest, " "))
		}
	case "bundle":
		// Exactly: bundle create <file> --all, the file an absolute path.
		if len(rest) != 3 || rest[0] != "create" || rest[2] != "--all" || !filepath.IsAbs(rest[1]) || strings.HasPrefix(rest[1], "-") {
			return fmt.Errorf("%w: bundle %s", errDestructive, strings.Join(rest, " "))
		}
	case "repack":
		// Exactly: repack -d -q --geometric=2: loose objects are packed, and small
		// packs merged into larger ones (every object of a merged pack is kept).
		// No -a/-A (those rewrite every pack and, with
		// -d, may drop unreachable objects), no -k, no cruft.
		// Or the same with the bitmap (bitmapRepackArgs).
		if !slices.Equal(rest, maintainArgs()[0][1:]) && !slices.Equal(rest, bitmapRepackArgs()[1:]) {
			return fmt.Errorf("%w: repack %s", errDestructive, strings.Join(rest, " "))
		}
	case "upload-pack":
		// Exactly the command lines of uploadPackArgs, settings included.
		if _, ok := uploadPackForm(args); !ok {
			return fmt.Errorf("%w: git %s", errDestructive, strings.Join(args, " "))
		}
	case "prune-packed":
		if len(rest) != 1 || rest[0] != "-q" {
			return fmt.Errorf("%w: prune-packed %s", errDestructive, strings.Join(rest, " "))
		}
	case "commit-graph":
		// Exactly: commit-graph write --reachable --split. Split writes a new
		// layer for the new commits and merges layers only by git's size rule.
		if len(rest) != 3 || rest[0] != "write" || rest[1] != "--reachable" || rest[2] != "--split" {
			return fmt.Errorf("%w: commit-graph %s", errDestructive, strings.Join(rest, " "))
		}
	case "write-tree", "read-tree":
		// write-tree takes nothing; read-tree only the commit to read.
		if (sub == "write-tree" && len(rest) != 0) || (sub == "read-tree" && (len(rest) != 1 || rest[0] != "HEAD")) {
			return fmt.Errorf("%w: %s %s", errDestructive, sub, strings.Join(rest, " "))
		}
	case "commit-tree":
		// commit-tree <tree> [-p <commit>]... -F -, at most two parents.
		ok := len(rest) >= 3 && (len(rest)-3)%2 == 0 && len(rest) <= 7 && rest[len(rest)-2] == "-F" && rest[len(rest)-1] == "-"
		var parents []string
		for i := 1; ok && i < len(rest)-2; i += 2 {
			ok = rest[i] == "-p"
			parents = append(parents, rest[i+1])
		}
		if ok {
			if _, err := commitTreeArgsN(rest[0], parents...); err != nil {
				ok = false
			}
		}
		if !ok {
			return fmt.Errorf("%w: commit-tree %s", errDestructive, strings.Join(rest, " "))
		}
	case "cat-file":
		// --filters runs a program, one that a checkout runs too: only for one
		// file, in exactly the form of CatCheckedOut.
		if len(rest) == 3 && rest[0] == "--filters" && strings.HasPrefix(rest[1], "--path=") && hexRe.MatchString(rest[2]) {
			return nil
		}
		fallthrough
	default:
		for i := 0; i < len(rest); i++ {
			a := rest[i]
			if a == "--" {
				break
			}
			if sub == "log" && a == "-n" {
				i++ // the count that follows is a value
				continue
			}
			if strings.HasPrefix(a, "-") && !optionAllowed(sub, a) {
				return fmt.Errorf("%w: git %s %s (option not allowed)", errDestructive, sub, a)
			}
		}
	}
	return nil
}

// commitIDLike is true for a full commit id (40 or 64 hex characters).
func commitIDLike(s string) bool {
	if len(s) != 40 && len(s) != 64 {
		return false
	}
	for _, c := range s {
		if !(c >= '0' && c <= '9' || c >= 'a' && c <= 'f') {
			return false
		}
	}
	return true
}
