package main

import (
	"bytes"
	"compress/flate"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
)

// The app's limits, in bytes.
const (
	maxList     = 1_000_000
	maxArchive  = 100_000_000
	maxUnpacked = 300_000_000
)

// publicTop is everything at the top of a build, a folder with "/": what vite
// makes, what stamp adds and what is in web/public. An archive with anything
// else is refused, so a new file in web/public goes here too (a test says so).
// Names are only added: a correction is built from an older commit.
var publicTop = []string{
	indexFile, versionFile, navFile, "assets/",
	"apple-touch-icon.png", "favicon.svg", "icon-192.png", "icon-512.png", "icon-maskable-512.png",
	"manifest.webmanifest", "push-worker.js", "theme-init.js",
}

// public refuses a file that must not be published, whatever an app would say.
func public(path string) error {
	parts := strings.Split(path, "/")
	top := parts[0]
	if len(parts) > 1 {
		top += "/"
	}
	switch {
	case slices.ContainsFunc(parts, func(p string) bool { return strings.HasPrefix(p, ".") }):
		return fmt.Errorf("%q must not be public: it begins with a dot", path)
	case strings.HasSuffix(strings.ToLower(path), ".map"):
		return fmt.Errorf("%q must not be public: it is a source map", path)
	case !slices.Contains(publicTop, top):
		return fmt.Errorf("%q is not part of a build; the names at the top are publicTop in scripts/interface/check.go", path)
	}
	return nil
}

// version is 1 to 4 numbers, compared as numbers; what is left out is zero.
type version [4]int

func parseVersion(s string) (version, error) {
	var v version
	parts := strings.Split(s, ".")
	for i, part := range parts {
		n, err := strconv.ParseUint(part, 10, 32)
		if len(parts) > len(v) || len(part) > 9 || err != nil {
			return v, fmt.Errorf("%q is not a version", s)
		}
		v[i] = int(n)
	}
	return v, nil
}

func (v version) compare(w version) int { return slices.Compare(v[:], w[:]) }

// appRange is from a version up to, not including, another; open without one.
type appRange struct {
	from, before version
	open         bool
}

func parseRange(from, before string) (r appRange, err error) {
	if r.from, err = parseVersion(from); err != nil {
		return r, err
	}
	if r.open = before == ""; r.open {
		return r, nil
	}
	if r.before, err = parseVersion(before); err == nil && r.from.compare(r.before) >= 0 {
		err = fmt.Errorf("no app version is from %s and before %s", from, before)
	}
	return r, err
}

func (r appRange) has(v version) bool {
	return v.compare(r.from) >= 0 && (r.open || v.compare(r.before) < 0)
}

func (r appRange) overlaps(s appRange) bool { return r.has(s.from) || s.has(r.from) }

type checker struct {
	platform, dir, key, reserve, app, have string
	lowest                                 int64
}

func (c checker) check(out io.Writer) error {
	if err := checkPlatform(c.platform); err != nil {
		return err
	}
	var app, have version
	var err error
	if c.app != "" {
		if app, err = parseVersion(c.app); err != nil {
			return err
		}
	}
	if c.have != "" {
		if have, err = parseVersion(c.have); err != nil {
			return err
		}
	}
	l, signer, err := c.list()
	if err != nil {
		return err
	}
	fmt.Fprintf(out, "%s list, serial %d, signed with the %s key, %d offer(s)\n", l.Platform, l.Serial, signer, len(l.Interfaces))
	var chosen *offer
	var newest version
	for _, o := range l.Interfaces {
		v, err := parseVersion(o.Version)
		if err != nil {
			return err
		}
		apps, err := parseRange(o.App.From, o.App.Before)
		if err != nil {
			return err
		}
		switch {
		case c.app == "":
			if err := c.archive(o); err != nil {
				return fmt.Errorf("%s: %w", o.Version, err)
			}
			until := ""
			if !apps.open {
				until = " before " + o.App.Before
			}
			fmt.Fprintf(out, "%s is good, for apps from %s%s\n", o.Version, o.App.From, until)
		// The tool's apps have no engine, as the phone's has none.
		case apps.has(app) && o.Engine <= 0 && (chosen == nil || v.compare(newest) > 0):
			chosen, newest = &o, v
		}
	}
	if c.app == "" {
		return nil
	}
	if chosen == nil || c.have != "" && newest.compare(have) <= 0 {
		fmt.Fprintf(out, "app %s takes nothing\n", c.app)
		return nil
	}
	if err := c.archive(*chosen); err != nil {
		return fmt.Errorf("%s: %w", chosen.Version, err)
	}
	fmt.Fprintf(out, "app %s takes %s, %d bytes\n", c.app, chosen.Version, chosen.Size)
	return nil
}

// list reads <platform>.list; nothing in it is read before its signature holds.
func (c checker) list() (l signedList, signer string, err error) {
	keys := map[string]ed25519.PublicKey{}
	for name, digits := range map[string]string{"first": c.key, "reserve": c.reserve} {
		if name == "reserve" && digits == "" {
			continue
		}
		key, err := hex.DecodeString(digits)
		if err != nil || len(key) != ed25519.PublicKeySize {
			return l, "", fmt.Errorf("the %s public key is not 64 hex digits", name)
		}
		keys[name] = key
	}
	if keys["first"].Equal(keys["reserve"]) {
		return l, "", errors.New("-key and -reserve are the same key")
	}
	data, err := readAtMost(filepath.Join(c.dir, c.platform+".list"), maxList)
	if err != nil {
		return l, "", err
	}
	line, data, found := bytes.Cut(data, []byte("\n"))
	signature, err := base64.StdEncoding.Strict().DecodeString(string(line))
	if !found || len(line) != 88 || err != nil || len(signature) != ed25519.SignatureSize {
		return l, "", errors.New("the list does not begin with a signature line")
	}
	for name, key := range keys {
		if ed25519.Verify(key, data, signature) {
			signer = name
		}
	}
	if signer == "" {
		return l, "", errors.New("the signature is of neither key")
	}
	// Only as list writes it: decoding alone would forgive another letter case,
	// a field given twice, and ones that are unknown or empty.
	err = json.Unmarshal(data, &l)
	again, _ := json.Marshal(l)
	if err != nil || l.Interfaces == nil || !bytes.Equal(again, data) {
		return l, "", errors.New("the signed text is not a list")
	}
	if l.Platform != c.platform {
		return l, "", fmt.Errorf("the list is for %q, not %s", l.Platform, c.platform)
	}
	if l.Serial <= c.lowest {
		return l, "", fmt.Errorf("serial %d is not above %d", l.Serial, c.lowest)
	}
	return l, signer, nil
}

func (c checker) archive(o offer) error {
	u, err := url.Parse(o.URL)
	if err != nil || !strings.HasPrefix(o.URL, "/app/ui/") || !strings.HasPrefix(u.Path, "/app/ui/") ||
		slices.Contains(strings.Split(u.Path, "/"), "..") {
		return fmt.Errorf("the address %q is not below /app/ui/", o.URL)
	}
	name, err := filepath.Localize(strings.TrimPrefix(u.Path, "/app/ui/"))
	if err != nil {
		return fmt.Errorf("the address %q names no file", o.URL)
	}
	if o.Size < 1 || o.Size > maxArchive {
		return fmt.Errorf("size %d is not 1 to %d", o.Size, maxArchive)
	}
	data, err := readAtMost(filepath.Join(c.dir, name), int(o.Size))
	if err != nil {
		return err
	}
	if int64(len(data)) != o.Size {
		return fmt.Errorf("the archive has %d bytes, the list says %d", len(data), o.Size)
	}
	if fmt.Sprintf("%x", sha256.Sum256(data)) != o.SHA256 {
		return errors.New("the archive's hash is not the list's")
	}
	text, err := readArchive(data)
	if err != nil {
		return err
	}
	if text != o.Version+"\n" {
		return fmt.Errorf("%s in the archive is not %s", versionFile, o.Version)
	}
	return nil
}

func readAtMost(file string, limit int) ([]byte, error) {
	f, err := os.Open(file)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, int64(limit)+1))
	if err == nil && len(data) > limit {
		err = fmt.Errorf("%s has more than %d bytes", file, limit)
	}
	return data, err
}

// readArchive reads a zip as the app does (its ZipArchive), which takes less
// than archive/zip: files and folders, stored or deflated, no Zip64. Names are
// held to printable ASCII, which is all a build makes, and to files that may be
// public. It returns the text of version.txt.
func readArchive(data []byte) (text string, err error) {
	bad := errors.New("the archive is malformed")
	// number reads little-endian; outside the archive part is empty and number
	// -1, which every use below refuses.
	part := func(at, n int) []byte {
		if at < 0 || n < 0 || at+n > len(data) {
			return nil
		}
		return data[at : at+n]
	}
	number := func(at, n int) int {
		b := part(at, n)
		if b == nil {
			return -1
		}
		var full [8]byte
		copy(full[:], b)
		return int(binary.LittleEndian.Uint64(full[:]))
	}

	end := len(data) - 22
	for last := max(0, end-0xffff); ; end-- {
		if end < last {
			return "", bad
		}
		if number(end, 4) == 0x06054b50 && end+22+number(end+20, 2) == len(data) {
			break
		}
	}
	count, start := number(end+10, 2), number(end+16, 4)
	if number(end+4, 4) != 0 || number(end+8, 2) != count || count >= 0xffff || start >= 0xffffffff {
		return "", errors.New("the archive is in parts or Zip64")
	}
	// Every name and every folder above one, in lower case: the same spelled
	// otherwise, or a file where a folder has to be, is refused.
	type seen struct {
		name   string
		folder bool
	}
	names := map[string]seen{}
	listed := map[string]bool{}
	files := map[string]string{}
	total, at := 0, start
	var private error // said last: a broken archive matters more
	for range count {
		if number(at, 4) != 0x02014b50 {
			return "", bad
		}
		flags, method := number(at+8, 2), number(at+10, 2)
		packedSize, size, offset := number(at+20, 4), number(at+24, 4), number(at+42, 4)
		name := string(part(at+46, number(at+28, 2)))
		if flags&1 != 0 || method != 0 && method != 8 {
			return "", errors.New("the archive is encrypted or packed in another way")
		}
		if kind := number(at+40, 2) & 0o170000; kind != 0 && kind != 0o100000 && kind != 0o040000 {
			return "", fmt.Errorf("%q is a link or not a plain file", name)
		}
		path, isFolder := strings.CutSuffix(name, "/")
		parts := strings.Split(path, "/")
		refused := len(path) > 512 || strings.ContainsFunc(path, func(r rune) bool { return r < ' ' || r > '~' || r == '\\' || r == ':' })
		for i, p := range parts {
			refused = refused || p == "" || p == "." || p == ".." || len(p) > 255
			prefix := strings.Join(parts[:i+1], "/")
			lower := strings.ToLower(prefix)
			folder := isFolder || i < len(parts)-1
			old, ok := names[lower]
			refused = refused || ok && (old.name != prefix || !old.folder || !folder)
			names[lower] = seen{prefix, folder}
		}
		if refused || listed[strings.ToLower(path)] {
			return "", fmt.Errorf("the name %q is not allowed, or is there twice", name)
		}
		listed[strings.ToLower(path)] = true

		if number(offset, 4) != 0x04034b50 || string(part(offset+30, number(offset+26, 2))) != name {
			return "", bad
		}
		begin := offset + 30 + len(name) + number(offset+28, 2)
		if begin+packedSize > start || method == 0 && packedSize != size || isFolder && size != 0 {
			return "", bad
		}
		if total += size; total > maxUnpacked {
			return "", fmt.Errorf("more than %d bytes unpacked", maxUnpacked)
		}
		if !isFolder {
			if private == nil {
				private = public(path)
			}
			content := part(begin, packedSize)
			if method == 8 {
				content, err = io.ReadAll(io.LimitReader(flate.NewReader(bytes.NewReader(content)), int64(size)+1))
				if err != nil || len(content) != size {
					return "", bad
				}
			}
			if len(parts) == 1 {
				files[path] = string(content[:min(len(content), 64)])
			}
		}
		at += 46 + len(name) + number(at+30, 2) + number(at+32, 2)
	}
	if at > end {
		return "", bad
	}
	for _, name := range []string{indexFile, versionFile, navFile} {
		if _, ok := files[name]; !ok {
			return "", fmt.Errorf("no %s at the top of the archive", name)
		}
	}
	return files[versionFile], private
}
