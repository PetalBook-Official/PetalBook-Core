// Command interface packs a built web interface for the apps, writes the signed
// list of the interfaces on offer, and checks both as an app does
// (docs/design/apps.md §10). Run it from the repository root:
//
//	go run ./scripts/interface stamp <built folder>
//	go run ./scripts/interface build -commit <rev> -out <folder>
//	go run ./scripts/interface pack -platform ios -dir <public folder> -record <file> <built folder>
//	go run ./scripts/interface list -platform ios -dir <public folder> -record <file> -key <key file> -offer <version>:<from>[:<before>]
//	go run ./scripts/interface check -platform ios -key <hex> [-reserve <hex>] [-app <version>] <public folder>
//	go run ./scripts/interface key -out <new key file>
//
// The very first pack also takes -new-record, and the first of each further
// platform -new-platform. CONTRIBUTING.md has the steps.
package main

import (
	"context"
	"crypto/ed25519"
	"crypto/rand"
	"crypto/x509"
	"encoding/pem"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"
)

// now is replaced by the tests.
var now = time.Now

// stampForm is an interface's version: the moment it was built, in UTC.
const stampForm = "20060102.150405"

// The files at the top of every interface.
const (
	indexFile   = "index.html"
	versionFile = "version.txt"
	navFile     = "navEntries.json"
)

func main() {
	// SIGPIPE: else a closed output ends the program before it takes its lock away.
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM, syscall.SIGHUP, syscall.SIGPIPE)
	defer stop()
	if err := run(ctx, os.Args[1:], os.Stdout, os.Stderr); err != nil {
		fmt.Fprintln(os.Stderr, "interface:", err)
		os.Exit(1)
	}
}

func run(ctx context.Context, args []string, out, errOut io.Writer) error {
	if len(args) == 0 {
		return errors.New("which mode: stamp, build, pack, list, check or key")
	}
	mode, args := args[0], args[1:]
	f := flag.NewFlagSet(mode, flag.ContinueOnError)
	f.SetOutput(errOut)
	// parse reads the flags, wants every named one set and n arguments after them.
	parse := func(n int, need ...string) error {
		if err := f.Parse(args); err != nil {
			return err
		}
		for _, name := range need {
			if f.Lookup(name).Value.String() == "" {
				return fmt.Errorf("%s needs -%s", mode, name)
			}
		}
		if f.NArg() != n {
			return fmt.Errorf("%s takes %d argument(s) after the flags, not %d", mode, n, f.NArg())
		}
		return nil
	}
	switch mode {
	case "stamp":
		if err := parse(1); err != nil {
			return err
		}
		version, err := stamp(ctx, f.Arg(0))
		if err != nil {
			return err
		}
		fmt.Fprintln(out, version)
		return nil
	case "build":
		commit, folder := f.String("commit", "", "the commit to build"), f.String("out", "", "a new or empty folder")
		if err := parse(0, "commit", "out"); err != nil {
			return err
		}
		version, err := build(ctx, *commit, *folder, errOut)
		if err != nil {
			return err
		}
		fmt.Fprintln(out, version)
		return nil
	case "pack", "list":
		var p publication
		f.StringVar(&p.platform, "platform", "", "ios, android or desktop")
		f.StringVar(&p.dir, "dir", "", "the public folder, served as /app/ui/")
		f.StringVar(&p.record, "record", "", "the record of what was published")
		f.BoolVar(&p.newRecord, "new-record", false, "make the record: the first use only")
		f.BoolVar(&p.newPlatform, "new-platform", false, "the first use for this platform, in a record that is there")
		if mode == "pack" {
			if err := parse(1, "platform", "dir", "record"); err != nil {
				return err
			}
			return p.pack(f.Arg(0), out)
		}
		keyFile := f.String("key", "", "the private key file")
		serial := f.Int64("serial", 0, "the list's serial, instead of the highest so far + 1")
		var offers []string
		f.Func("offer", "<version>:<from>[:<before>], once for each offer", func(s string) error {
			offers = append(offers, s)
			return nil
		})
		if err := parse(0, "platform", "dir", "record", "key"); err != nil {
			return err
		}
		given := false
		f.Visit(func(set *flag.Flag) { given = given || set.Name == "serial" })
		if !given {
			serial = nil
		}
		return p.list(*keyFile, offers, serial, out)
	case "check":
		var c checker
		f.StringVar(&c.platform, "platform", "", "ios, android or desktop")
		f.StringVar(&c.key, "key", "", "the public key in use, 64 hex digits")
		f.StringVar(&c.reserve, "reserve", "", "the public key in reserve")
		f.StringVar(&c.app, "app", "", "the app's version; without it every offer is checked")
		f.StringVar(&c.have, "have", "", "the interface the app has")
		f.Int64Var(&c.lowest, "lowest", 0, "the list's serial has to be above this")
		if err := parse(1, "platform", "key"); err != nil {
			return err
		}
		c.dir = f.Arg(0)
		return c.check(out)
	case "key":
		file := f.String("out", "", "the new private key file")
		if err := parse(0, "out"); err != nil {
			return err
		}
		public, err := makeKey(*file)
		if err != nil {
			return err
		}
		fmt.Fprintf(out, "%x\n", public)
		return nil
	}
	return fmt.Errorf("no mode %q: stamp, build, pack, list, check or key", mode)
}

// stamp makes a built web/dist an interface: it adds the version and the
// entries of the apps' bar. It trusts the caller to have just built the present
// commit, as it cannot see what dist was built from; build can.
func stamp(ctx context.Context, folder string) (string, error) {
	abs, err := filepath.Abs(folder)
	if err != nil {
		return "", err
	}
	if _, err := os.Stat(filepath.Join(abs, indexFile)); err != nil {
		return "", fmt.Errorf("not a built web app: %w", err)
	}
	core := filepath.Dir(filepath.Dir(abs)) // <core>/web/dist
	changed, err := git(ctx, core, "status", "--porcelain", "--untracked-files=all", "--", ".")
	if err != nil {
		return "", err
	}
	if changed != "" {
		return "", fmt.Errorf("uncommitted or untracked files, so the build is of no commit:\n%s", changed)
	}
	nav, err := os.ReadFile(filepath.Join(core, "web", "src", "lib", navFile))
	if err != nil {
		return "", err
	}
	version := now().UTC().Format(stampForm)
	if err := os.WriteFile(filepath.Join(abs, navFile), nav, 0o644); err != nil {
		return "", err
	}
	return version, os.WriteFile(filepath.Join(abs, versionFile), []byte(version+"\n"), 0o644)
}

// build builds one commit in a clone of its own, so that nothing of the
// present working tree is in it or changed by it.
func build(ctx context.Context, rev, out string, log io.Writer) (string, error) {
	entries, err := os.ReadDir(out)
	if err != nil && !errors.Is(err, fs.ErrNotExist) {
		return "", err
	}
	if len(entries) > 0 {
		return "", fmt.Errorf("%s is not empty", out)
	}
	commit, err := git(ctx, ".", "rev-parse", "--verify", "--end-of-options", rev+"^{commit}")
	if err != nil {
		return "", err
	}
	tmp, err := os.MkdirTemp("", "interface-build-")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(tmp)
	// The clone borrows this repository's objects, those of every branch.
	tree := filepath.Join(tmp, "tree")
	if _, err := git(ctx, ".", "clone", "--quiet", "--shared", "--no-checkout", ".", tree); err != nil {
		return "", err
	}
	if _, err := git(ctx, tree, "checkout", "--quiet", "--detach", commit); err != nil {
		return "", err
	}
	web := filepath.Join(tree, "web")
	for _, args := range [][]string{{"ci"}, {"run", "build"}} {
		npm := exec.CommandContext(ctx, "npm", args...)
		npm.Dir, npm.Stdout, npm.Stderr = web, log, log
		if err := npm.Run(); err != nil {
			return "", fmt.Errorf("npm %s: %w", strings.Join(args, " "), err)
		}
	}
	dist := filepath.Join(web, "dist")
	version, err := stamp(ctx, dist)
	if err != nil {
		return "", err
	}
	return version, os.CopyFS(out, os.DirFS(dist))
}

func git(ctx context.Context, dir string, args ...string) (string, error) {
	cmd := exec.CommandContext(ctx, "git", append([]string{"-C", dir}, args...)...)
	var out, errOut strings.Builder
	cmd.Stdout, cmd.Stderr = &out, &errOut
	if err := cmd.Run(); err != nil {
		return "", fmt.Errorf("git %s: %w: %s", args[0], err, strings.TrimSpace(errOut.String()))
	}
	return strings.TrimSpace(out.String()), nil
}

// makeKey writes a new private key to a new file and returns the public one.
func makeKey(file string) (ed25519.PublicKey, error) {
	if err := outsideGit(file); err != nil {
		return nil, err
	}
	public, private, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return nil, err
	}
	der, err := x509.MarshalPKCS8PrivateKey(private)
	if err != nil {
		return nil, err
	}
	f, err := os.OpenFile(file, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return nil, err
	}
	// Chmod: the umask may have taken bits away.
	err = errors.Join(f.Chmod(0o600), pem.Encode(f, &pem.Block{Type: "PRIVATE KEY", Bytes: der}), f.Sync(), f.Close())
	if err != nil {
		os.Remove(file)
		return nil, err
	}
	return public, nil
}

// outsideGit refuses a private key in a git work tree, where it could be
// committed.
func outsideGit(file string) error {
	abs, err := filepath.Abs(file)
	if err != nil {
		return err
	}
	dir, err := filepath.EvalSymlinks(filepath.Dir(abs))
	if err != nil {
		return errors.New("the private key file's folder cannot be opened")
	}
	for ; ; dir = filepath.Dir(dir) {
		if _, err := os.Lstat(filepath.Join(dir, ".git")); err == nil {
			return errors.New("the private key file is inside a git work tree")
		}
		if filepath.Dir(dir) == dir {
			return nil
		}
	}
}

// readKey reads the private key. Its errors say nothing of what is in the file.
func readKey(file string) (ed25519.PrivateKey, error) {
	refuse := func(why string) (ed25519.PrivateKey, error) {
		return nil, errors.New("the private key file " + why)
	}
	// Before opening: a pipe would never open. A link is not a plain file.
	before, err := os.Lstat(file)
	if err != nil || !before.Mode().IsRegular() {
		return refuse("is not there, or is not a plain file")
	}
	f, err := os.Open(file)
	if err != nil {
		return refuse("cannot be opened")
	}
	defer f.Close()
	info, err := f.Stat()
	if err != nil || !os.SameFile(before, info) || info.Mode() != 0o600 {
		return refuse("must be a plain file with mode 0600 (chmod 600)")
	}
	data, err := io.ReadAll(io.LimitReader(f, 4096))
	if err != nil {
		return refuse("cannot be read")
	}
	block, rest := pem.Decode(data)
	if block == nil || block.Type != "PRIVATE KEY" || len(strings.TrimSpace(string(rest))) != 0 {
		return refuse("is not one PKCS#8 private key in PEM")
	}
	parsed, err := x509.ParsePKCS8PrivateKey(block.Bytes)
	key, ok := parsed.(ed25519.PrivateKey)
	if err != nil || !ok {
		return refuse("is not an Ed25519 key")
	}
	return key, nil
}
