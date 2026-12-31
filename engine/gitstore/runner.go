// Package gitstore is the Git side of a space that follows a remote
// repository: the restricted git runner, credentials for https and ssh,
// fetching, committing only given paths, pushing, rewritten-history
// detection, and page history. It depends on nothing else in the application,
// so it can become a shared module.
//
// Every git process in the application is started by execRunner in this file,
// after refuseDestructive (safegit.go) has looked at the command line.
package gitstore

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// Cmd is one git invocation: the arguments after "git" (the runner adds
// "-C Dir" and its fixed -c options), extra environment and stdin.
type Cmd struct {
	Dir   string
	Args  []string
	Env   []string // set by this package only (identity, credentials)
	Stdin []byte
	// Stdout, when set, receives standard output as it is produced instead of
	// it being buffered (history reads use this to look only at what they need).
	// It may take as long as it likes: all of the output is written to it, also
	// what is left when git has ended, until the context ends.
	Stdout io.Writer
	// Secrets are scrubbed from the error text.
	Secrets []string
	// AllowUnsafe adds local paths, file:// and http:// to the allowed transports.
	// Tests only.
	AllowUnsafe bool
}

// Runner runs git. It is the only place that starts a git process; tests
// replace it with a recorder or a hook.
type Runner interface {
	Run(ctx context.Context, c Cmd) (stdout, stderr string, err error)
}

// RunReal runs a command with the real git (after the allow-list check). A
// Runner that wraps another one (a test hook) ends in this.
func RunReal(ctx context.Context, c Cmd) (string, string, error) { return execRunner{}.Run(ctx, c) }

// Path is where the git program is, for a caller that has to hand it to
// something else (a test server that serves repositories with it); the
// application itself starts git only through a Runner.
func Path() (string, error) {
	if p := configured.Load(); p != nil {
		return *p, nil
	}
	if _, err := exec.LookPath("git"); err != nil {
		return "", err
	}
	return gitProgram(), nil
}

var (
	darwinOnce sync.Once
	darwinReal string // "" when xcrun did not give a usable path
)

func xcrunFindGit() (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, "/usr/bin/xcrun", "--find", "git")
	cmd.Env = xcrunEnv()
	cmd.WaitDelay = time.Second
	out, err := cmd.Output()
	return string(out), err
}

// configured is the git program named by the host (SetProgram); nil means
// PATH decides. One atomic load per git command.
var configured atomic.Pointer[string]

// SetProgram names the git program to start instead of what PATH finds (the
// engine's --git). The path must be absolute and name an executable file; ""
// goes back to PATH. It does not look at what the program is: CheckProgram
// does. The allow-list of safegit.go applies to every command run with it
// all the same.
func SetProgram(path string) error {
	if path == "" {
		configured.Store(nil)
		return nil
	}
	if !filepath.IsAbs(path) {
		return fmt.Errorf("git program %q: the path must be absolute", path)
	}
	fi, err := os.Stat(path)
	if err != nil {
		return fmt.Errorf("git program %q: %w", path, err)
	}
	if !fi.Mode().IsRegular() || !executableMode(path, fi.Mode()) {
		return fmt.Errorf("git program %q: not an executable file", path)
	}
	configured.Store(&path)
	return nil
}

// executableMode says whether a regular file can be run: an execute bit, or on
// Windows, where there are none, a program's extension.
func executableMode(path string, m os.FileMode) bool {
	if runtime.GOOS == "windows" {
		ext := strings.ToLower(filepath.Ext(path))
		return ext == ".exe" || ext == ".com"
	}
	return m.Perm()&0o111 != 0
}

// CheckProgram runs "git version" with the program in use, through the
// runner and so past the allow-list, and returns the version line. It fails
// when the program does not start or does not say it is git.
func CheckProgram(ctx context.Context) (string, error) {
	out, _, err := RunReal(ctx, Cmd{Args: []string{"version"}})
	if err != nil {
		return "", fmt.Errorf("git program %q does not run: %w", gitProgram(), err)
	}
	line := strings.TrimSpace(out)
	if !strings.HasPrefix(line, "git version ") {
		return "", fmt.Errorf("git program %q is not git: %q", gitProgram(), line)
	}
	return line, nil
}

// gitProgram is the git program to start: the one SetProgram named, else what PATH finds, replaced on macOS
// by the real git behind the shim. When git is not found it is "git", so the
// start fails the way it always did.
func gitProgram() string {
	if p := configured.Load(); p != nil {
		return *p
	}
	found, err := exec.LookPath("git")
	if err != nil {
		return "git"
	}
	if runtime.GOOS != "darwin" || found != darwinShim {
		return found
	}
	darwinOnce.Do(func() {
		if p := resolveDarwinGit("darwin", found, xcrunFindGit, isExecutableFile); p != found {
			darwinReal = p
		}
	})
	if darwinReal != "" {
		return darwinReal
	}
	return found
}

// MaxOutput bounds what one git command may print into memory.
const MaxOutput = 64 << 20

type execRunner struct{}

// defaultRunner runs the real git. Tests may replace it.
var defaultRunner Runner = execRunner{}

// passEnv are the variables of the server's own environment that git (and
// ssh, and curl under it) may see. Everything else, in particular every GIT_*
// variable that could point git elsewhere, is dropped.
var passEnv = map[string]bool{
	"PATH": true, "HOME": true, "USER": true, "LOGNAME": true, "TMPDIR": true, "TMP": true, "TEMP": true, "TZ": true,
	"SYSTEMROOT": true, "PROGRAMDATA": true, // Win32 OpenSSH does not start without PROGRAMDATA
	"SSL_CERT_FILE": true, "SSL_CERT_DIR": true, "GIT_SSL_CAINFO": true, "GIT_SSL_CAPATH": true,
	"HTTP_PROXY": true, "HTTPS_PROXY": true, "NO_PROXY": true, "ALL_PROXY": true,
	"http_proxy": true, "https_proxy": true, "no_proxy": true, "all_proxy": true,
}

// passedEnv is the part of environ that passEnv lets through. Windows ignores
// the case of a name (it says Path, not PATH), so there the list does too.
func passedEnv(goos string, environ []string) []string {
	var env []string
	for _, kv := range environ {
		k, _, _ := strings.Cut(kv, "=")
		if goos == "windows" {
			k = strings.ToUpper(k)
		}
		if passEnv[k] {
			env = append(env, kv)
		}
	}
	return env
}

// protocols is GIT_ALLOW_PROTOCOL: nothing but https and ssh can be fetched
// from or pushed to, whatever a remote's URL or a submodule says.
const protocols = "https:ssh"

func baseEnv(unsafe bool) []string {
	env := passedEnv(runtime.GOOS, os.Environ())
	allow := protocols
	if unsafe {
		allow = "file:http:https:ssh"
	}
	return append(env,
		"LC_ALL=C", "LANG=C",
		"GIT_TERMINAL_PROMPT=0",
		"GIT_ALLOW_PROTOCOL="+allow,
		// The server's behavior must not depend on whoever's configuration it finds.
		"GIT_CONFIG_NOSYSTEM=1", "GIT_CONFIG_GLOBAL="+os.DevNull,
		// A path is a path. Without this git reads the paths it is given as
		// patterns: committing "[ab].md" would also take "a.md" and "b.md".
		"GIT_LITERAL_PATHSPECS=1",
		"GIT_OPTIONAL_LOCKS=0",
		// Git never goes to the network on its own: a partial clone's missing
		// objects are an error the server handles, not a silent request without
		// the server's credential or deadline (see FetchBlobs).
		"GIT_NO_LAZY_FETCH=1")
}

// commitBuilding are the commands that stage and assemble a commit.
var commitBuilding = map[string]bool{
	"add": true, "rm": true, "diff": true, "ls-files": true, "update-index": true,
	"read-tree": true, "write-tree": true, "commit-tree": true,
}

type limitWriter struct {
	buf bytes.Buffer
	max int
}

func (w *limitWriter) Write(p []byte) (int, error) {
	if w.buf.Len()+len(p) > w.max {
		return 0, errors.New("git printed too much")
	}
	return w.buf.Write(p)
}

// commandLine is what follows "git" for these arguments run in dir: the
// runner's fixed options, then the caller's arguments.
func commandLine(dir string, args []string) []string {
	// Hooks never run (not even pre-push) and files are committed byte for
	// byte, whatever the platform default is.
	full := []string{"-C", dir, "-c", "core.quotepath=off", "-c", "core.hooksPath=" + os.DevNull,
		"-c", "core.autocrlf=false", "-c", "safe.directory=*",
		// On Windows Git refuses a path of more than 260 characters without this: a page name of up to 255
		// bytes in the folder of a space is soon one. Elsewhere it says nothing.
		"-c", "core.longpaths=true"}
	// While a commit is being built, names are taken as they are written. A
	// file system may ignore case; Git must not then, or a file renamed to
	// another spelling of its own name keeps the old one in the repository:
	// which name a file has is decided by Repo.CommitPaths, from the directory
	// listing. Everything else (checking out, fast-forwarding, status) runs
	// on the repository's own setting: there Git has to know that the disk
	// takes two spellings for one file, or a rename by case coming from the
	// remote looks like a file in the way.
	if sub, _ := subcommand(args); commitBuilding[sub] {
		full = append(full, "-c", "core.ignorecase=false")
	}
	return append(full, args...)
}

// noPrograms: an app on a phone may start no other program. Spaces are kept
// there without Git (engine/filestore); a command that is asked for all the same
// is refused.
var noPrograms = runtime.GOOS == "ios" || runtime.GOOS == "android"

func (execRunner) Run(ctx context.Context, c Cmd) (string, string, error) {
	if noPrograms {
		return "", "", ErrNoRepository
	}
	if err := refuseDestructive(c.Args); err != nil {
		return "", "", err
	}
	if err := refuseStdin(c.Args, c.Stdin); err != nil {
		return "", "", err
	}
	cmd := exec.CommandContext(ctx, gitProgram(), commandLine(c.Dir, c.Args)...)
	cmd.Env = append(baseEnv(c.AllowUnsafe), c.Env...)
	sub, _ := subcommand(c.Args)
	if sub == "upload-pack" {
		// Set here so that it cannot be left out: an older version of the
		// protocol lists the refs in its first answer.
		cmd.Env = append(cmd.Env, "GIT_PROTOCOL=version=2")
	}
	if c.Stdin != nil {
		cmd.Stdin = bytes.NewReader(c.Stdin)
	}
	// How long after git's end, or the context's, its output is still waited for.
	cmd.WaitDelay = 3 * time.Second
	var out limitWriter
	out.max = MaxOutput
	var errb limitWriter
	errb.max = 1 << 20
	cmd.Stderr = &errb
	// A local write under a lock (lockingWrites) is short, and a git killed
	// in the middle of one leaves its lock and a half-made change behind, so
	// it is let finish when the server dies; every other command ends with it.
	run := func() error { return runChild(cmd, !lockingWrites[sub]) }
	var err error
	if c.Stdout != nil {
		err = runStreamed(ctx, cmd, c.Stdout, run)
	} else {
		cmd.Stdout = &out
		err = run()
	}
	if err != nil && ctx.Err() != nil {
		err = fmt.Errorf("%w: %v", ctx.Err(), err)
	}
	return out.buf.String(), scrub(errb.buf.String(), c.Secrets), err
}

// runStreamed calls run, which runs cmd to its end, and copies its standard
// output to w. os/exec would do the copy, but it cuts it off WaitDelay after
// the end of the process, whether or not anything was canceled: a client on a
// slow line is still taking what is in the pipe then. Here only the end of ctx
// cuts it off. A Write of w that is going on is waited for in any case. When w
// fails, the pipe is closed, which ends git.
func runStreamed(ctx context.Context, cmd *exec.Cmd, w io.Writer, run func() error) error {
	pr, pw, err := os.Pipe()
	if err != nil {
		return err
	}
	cmd.Stdout = pw
	copied := make(chan error, 1)
	go func() {
		_, err := io.Copy(w, pr)
		pr.Close()
		copied <- err
	}()
	err = run()
	pw.Close() // git's end is closed too, so the copy comes to its end
	var copyErr error
	select {
	case copyErr = <-copied:
	case <-ctx.Done():
		pr.Close()
		copyErr = <-copied
	}
	if err == nil {
		err = copyErr
	}
	return err
}

// GitError is a failed git command. Its text never contains the credentials
// the command ran with.
type GitError struct {
	Sub    string
	Stderr string
	Err    error
}

func (e *GitError) Error() string {
	msg := strings.TrimSpace(e.Stderr)
	if msg == "" {
		msg = e.Err.Error()
	}
	return fmt.Sprintf("git %s: %s", e.Sub, firstLines(msg, 3))
}

func (e *GitError) Unwrap() error { return e.Err }

// ExitCode is git's exit status, or -1 when git did not run to completion.
func (e *GitError) ExitCode() int {
	var ee *exec.ExitError
	if errors.As(e.Err, &ee) {
		return ee.ExitCode()
	}
	return -1
}

func firstLines(s string, n int) string {
	l := strings.Split(strings.TrimSpace(s), "\n")
	if len(l) > n {
		l = append(l[:n], "...")
	}
	return strings.Join(l, "; ")
}
