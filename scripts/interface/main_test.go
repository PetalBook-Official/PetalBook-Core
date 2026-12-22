//go:build !windows

// The tool is for a maintainer's machine: its key files need Unix permission
// bits, and the build test a shell script for npm.

package main

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/ed25519"
	"crypto/sha256"
	"crypto/x509"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"syscall"
	"testing"
	"time"
)

// tool runs one mode and returns everything it said.
func tool(args ...string) (string, error) {
	var out, errOut bytes.Buffer
	err := run(context.Background(), args, &out, &errOut)
	said := out.String() + errOut.String()
	if err != nil {
		said += err.Error()
	}
	return said, err
}

func ok(t *testing.T, args ...string) string {
	t.Helper()
	said, err := tool(args...)
	if err != nil {
		t.Fatalf("%v: %v", args, err)
	}
	return said
}

func refused(t *testing.T, why string, args ...string) string {
	t.Helper()
	said, err := tool(args...)
	if err == nil {
		t.Fatalf("%v: not refused:\n%s", args, said)
	}
	if !strings.Contains(said, why) {
		t.Fatalf("%v: %v, want %q", args, err, why)
	}
	return said
}

func write(t *testing.T, file, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(file, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func read(t *testing.T, file string) []byte {
	t.Helper()
	data, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	return data
}

// built makes an interface folder as stamp leaves it.
func built(t *testing.T, version string) string {
	t.Helper()
	dir := t.TempDir()
	write(t, filepath.Join(dir, indexFile), "<div id=root></div>")
	write(t, filepath.Join(dir, "assets", "app.js"), strings.Repeat("let a = 1\n", 100))
	write(t, filepath.Join(dir, navFile), "[]")
	write(t, filepath.Join(dir, versionFile), version+"\n")
	return dir
}

// site is one public folder, record and key.
type site struct{ dir, record, key, public string }

func newSite(t *testing.T) site {
	t.Helper()
	d := t.TempDir()
	if err := outsideGit(filepath.Join(d, "key.pem")); err != nil {
		t.Skip("the temporary folder is in a git work tree, where no key may be: ", err)
	}
	s := site{dir: filepath.Join(d, "public"), record: filepath.Join(d, "record.json"), key: filepath.Join(d, "key.pem")}
	s.public = strings.TrimSpace(ok(t, "key", "-out", s.key))
	return s
}

func (s site) packArgs(folder string, more ...string) []string {
	return append(append([]string{"pack", "-platform", "ios", "-dir", s.dir, "-record", s.record}, more...), folder)
}

func (s site) listArgs(more ...string) []string {
	return append([]string{"list", "-platform", "ios", "-dir", s.dir, "-record", s.record, "-key", s.key}, more...)
}

func (s site) checkArgs(more ...string) []string {
	return append(append([]string{"check", "-platform", "ios", "-key", s.public}, more...), s.dir)
}

const v1, v2, v3 = "20260101.120000", "20260201.120000", "20260301.120000"

// publishedSite is a site with two versions, one for each of two lines of apps.
func publishedSite(t *testing.T) site {
	t.Helper()
	s := newSite(t)
	ok(t, s.packArgs(built(t, v1), "-new-record")...)
	ok(t, s.packArgs(built(t, v2))...)
	ok(t, s.listArgs("-offer", v1+":1.9:1.10", "-offer", v2+":1.10")...)
	return s
}

func TestPublishAndCheck(t *testing.T) {
	s := publishedSite(t)
	if said := ok(t, s.checkArgs()...); !strings.Contains(said, v1+" is good") || !strings.Contains(said, v2+" is good") {
		t.Fatal(said)
	}
	// Text would put 1.9 after 1.10.
	for app, want := range map[string]string{"1.9.5": v1, "1.10": v2, "1.10.0.0": v2, "2": v2, "1.8": "nothing"} {
		if said := ok(t, s.checkArgs("-app", app)...); !strings.Contains(said, "takes "+want) {
			t.Errorf("app %s: %s", app, said)
		}
	}
	if said := ok(t, s.checkArgs("-app", "2", "-have", v2)...); !strings.Contains(said, "takes nothing") {
		t.Error(said)
	}
	for _, file := range []string{s.record, filepath.Join(s.dir, "ios.list"), filepath.Join(s.dir, "ios", v1+".zip")} {
		if info, err := os.Stat(file); err != nil || info.Mode() != 0o644 {
			t.Error(file, info, err)
		}
	}
	// An empty list withdraws everything.
	ok(t, s.listArgs()...)
	if said := ok(t, s.checkArgs("-app", "2", "-lowest", "1")...); !strings.Contains(said, "serial 2,") || !strings.Contains(said, "takes nothing") {
		t.Error(said)
	}
}

func TestVersions(t *testing.T) {
	compare := func(a, b string) int {
		v, err := parseVersion(a)
		w, err2 := parseVersion(b)
		if err != nil || err2 != nil {
			t.Fatal(err, err2)
		}
		return v.compare(w)
	}
	if compare("1.10", "1.9") != 1 || compare("10", "9") != 1 || compare("1.2", "1.2.0.0") != 0 {
		t.Error("not compared as numbers")
	}
	for _, bad := range []string{"", "1.", ".1", "1.2.3.4.5", "1234567890", "-1", "+1", "1a", "1 "} {
		if _, err := parseVersion(bad); err == nil {
			t.Errorf("%q taken", bad)
		}
	}
}

func TestListRefusals(t *testing.T) {
	s := publishedSite(t)
	refused(t, "another offer", s.listArgs("-offer", v1+":1.9", "-offer", v2+":1.10")...)
	refused(t, "another offer", s.listArgs("-offer", v1+":1.0:2.0", "-offer", v2+":1.5:1.6")...)
	refused(t, "no app version", s.listArgs("-offer", v1+":1.10:1.9")...)
	refused(t, "no app version", s.listArgs("-offer", v1+":1.0:1")...)
	refused(t, "is not a version", s.listArgs("-offer", v1+":x")...)
	refused(t, "is not a version", s.listArgs("-offer", "x:1.0")...)
	refused(t, "is not <version>", s.listArgs("-offer", v1)...)
	refused(t, "is not <version>", s.listArgs("-offer", v1+":1:")...)
	refused(t, "never packed", s.listArgs("-offer", v3+":1.0")...)
	refused(t, "not higher", s.listArgs("-serial", "1")...)
	refused(t, "not higher", s.listArgs("-serial", "0")...)
	refused(t, "no platform", "list", "-platform", "web", "-dir", s.dir, "-record", s.record, "-key", s.key)
	refused(t, "needs -key", "list", "-platform", "ios", "-dir", s.dir, "-record", s.record)
	write(t, filepath.Join(s.dir, "ios", v1+".zip"), "other")
	refused(t, "not the one that was packed", s.listArgs("-offer", v1+":1.0")...)
	ok(t, s.listArgs("-serial", "40")...)
	if said := ok(t, s.listArgs()...); !strings.Contains(said, "serial 41,") {
		t.Error(said)
	}
}

func TestRecordIsNeverTakenAsEmpty(t *testing.T) {
	s := newSite(t)
	folder := built(t, v1)
	refused(t, "-new-record", s.packArgs(folder)...)
	refused(t, "-new-record", s.listArgs()...)
	for _, broken := range []string{"", "{", "{}", "null", "[]"} {
		write(t, s.record, broken)
		refused(t, "is not a record", s.packArgs(folder)...)
		refused(t, "is not a record", s.listArgs()...)
		refused(t, "there already", s.packArgs(folder, "-new-record")...)
	}
	if err := os.Remove(s.record); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(s.record, 0o755); err != nil {
		t.Fatal(err)
	}
	refused(t, "the record", s.packArgs(folder)...)
	s.record = filepath.Join(s.dir, "record.json")
	refused(t, "must not be in the public folder", s.packArgs(folder, "-new-record")...)
}

func TestPackVersions(t *testing.T) {
	s := newSite(t)
	ok(t, s.packArgs(built(t, v2), "-new-record")...)
	first := read(t, filepath.Join(s.dir, "ios", v2+".zip"))
	// The same second, and a clock that is behind.
	refused(t, "check the clock", s.packArgs(built(t, v2))...)
	refused(t, "check the clock", s.packArgs(built(t, v1))...)
	if !bytes.Equal(first, read(t, filepath.Join(s.dir, "ios", v2+".zip"))) {
		t.Error("overwritten")
	}
	// Another platform counts for itself.
	ok(t, "pack", "-platform", "android", "-new-platform", "-dir", s.dir, "-record", s.record, built(t, v1))
	// An archive that the record does not know stays.
	write(t, filepath.Join(s.dir, "ios", v3+".zip"), "kept")
	refused(t, "never overwritten", s.packArgs(built(t, v3))...)
	for _, bad := range []string{"1.2", "20261399.000000", v3 + "\n"} {
		refused(t, "not what stamp writes", s.packArgs(built(t, bad))...)
	}
}

func TestPackRefusals(t *testing.T) {
	s := newSite(t)
	for why, spoil := range map[string]func(dir string) error{
		"no index.html":       func(d string) error { return os.Remove(filepath.Join(d, indexFile)) },
		"no version.txt":      func(d string) error { return os.Remove(filepath.Join(d, versionFile)) },
		"no navEntries.json":  func(d string) error { return os.Remove(filepath.Join(d, navFile)) },
		"a link":              func(d string) error { return os.Symlink(indexFile, filepath.Join(d, "link")) },
		"not a plain file":    func(d string) error { return syscall.Mkfifo(filepath.Join(d, "pipe"), 0o644) },
		`"a:b" is not`:        func(d string) error { return os.WriteFile(filepath.Join(d, "a:b"), nil, 0o644) },
		`"a\\b" is not`:       func(d string) error { return os.WriteFile(filepath.Join(d, `a\b`), nil, 0o644) },
		"é\" is not allowed":  func(d string) error { return os.WriteFile(filepath.Join(d, "é"), nil, 0o644) },
		"bytes unpacked":      func(d string) error { return sparse(filepath.Join(d, "big"), maxUnpacked) },
		"the archive has mor": func(d string) error { return noise(filepath.Join(d, "noise"), maxArchive) },
	} {
		folder := built(t, v1)
		if err := spoil(folder); err != nil {
			t.Fatal(why, err)
		}
		refused(t, why, s.packArgs(folder, "-new-record")...)
	}
	if _, err := os.Stat(s.record); err == nil {
		t.Error("a refused pack wrote the record")
	}
}

func sparse(file string, size int64) error {
	if err := os.WriteFile(file, nil, 0o644); err != nil {
		return err
	}
	return os.Truncate(file, size)
}

// noise does not deflate.
func noise(file string, size int) error {
	data := make([]byte, 0, size+sha256.Size)
	for sum := [32]byte{}; len(data) < size; sum = sha256.Sum256(sum[:]) {
		data = append(data, sum[:]...)
	}
	return os.WriteFile(file, data[:size], 0o644)
}

// zipped makes an archive with the three files of an interface and more.
func zipped(t *testing.T, more ...*zip.FileHeader) []byte {
	t.Helper()
	var buf bytes.Buffer
	w := zip.NewWriter(&buf)
	for _, name := range []string{indexFile, versionFile, navFile} {
		more = append(more, &zip.FileHeader{Name: name})
	}
	for _, h := range more {
		f, err := w.CreateHeader(h)
		if err != nil {
			t.Fatal(err)
		}
		switch {
		case h.Name == versionFile:
			fmt.Fprintln(f, v1)
		case !strings.HasSuffix(h.Name, "/"):
			f.Write([]byte(strings.Repeat("x", 100)))
		}
	}
	if err := w.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

// What no folder on this disk can hold, but an archive can.
func TestArchiveRefusals(t *testing.T) {
	good := func() []byte {
		return zipped(t, &zip.FileHeader{Name: "assets/a/"}, &zip.FileHeader{Name: "assets/a/b"},
			&zip.FileHeader{Name: "assets/s"}, &zip.FileHeader{Name: "assets/d", Method: zip.Deflate})
	}
	if _, err := readArchive(good()); err != nil {
		t.Fatal(err)
	}
	named := func(names ...string) []byte {
		var h []*zip.FileHeader
		for _, n := range names {
			h = append(h, &zip.FileHeader{Name: n})
		}
		return zipped(t, h...)
	}
	// entry is where an entry's line in the list of files begins.
	entry := func(data []byte, name string) int {
		for at := 0; ; at++ {
			at += bytes.Index(data[at:], []byte("PK\x01\x02"))
			if string(data[at+46:at+46+int(binary.LittleEndian.Uint16(data[at+28:]))]) == name {
				return at
			}
		}
	}
	// changed is the good archive with a number added to one of its fields.
	changed := func(where func([]byte) int, add ...int) []byte {
		data := good()
		at := where(data)
		for i := 0; i < len(add); i += 3 {
			field := data[at+add[i]:]
			switch add[i+1] {
			case 2:
				binary.LittleEndian.PutUint16(field, binary.LittleEndian.Uint16(field)+uint16(add[i+2]))
			case 4:
				binary.LittleEndian.PutUint32(field, binary.LittleEndian.Uint32(field)+uint32(add[i+2]))
			}
		}
		return data
	}
	of := func(name string) func([]byte) int { return func(d []byte) int { return entry(d, name) } }
	local := func(name string) func([]byte) int {
		return func(d []byte) int { return int(binary.LittleEndian.Uint32(d[entry(d, name)+42:])) }
	}
	end := func(d []byte) int { return len(d) - 22 }
	// past is what makes d's packed bytes end one into the list of files.
	past := func() int {
		d := good()
		at, start := entry(d, "assets/d"), binary.LittleEndian.Uint32(d[len(d)-6:])
		offset, packed := binary.LittleEndian.Uint32(d[at+42:]), binary.LittleEndian.Uint32(d[at+20:])
		return int(start) + 1 - int(offset) - 31 - int(packed)
	}
	link := &zip.FileHeader{Name: "l"}
	link.SetMode(fs.ModeSymlink | 0o777)
	const (
		bad   = "the archive is malformed"
		name  = "is not allowed, or is there twice"
		way   = "encrypted or packed in another way"
		parts = "in parts or Zip64"
	)
	long := strings.Repeat("a", 200)
	cases := map[string]struct {
		why  string
		data []byte
	}{
		"link":             {"is a link or not a plain file", zipped(t, link)},
		"method":           {way, changed(of("assets/s"), 10, 2, 12)},
		"encrypted":        {way, zipped(t, &zip.FileHeader{Name: "e", Flags: 1})},
		"case":             {name, named("a", "A")},
		"case of folders":  {name, named("d/a", "D/b")},
		"twice":            {name, named("a", "a")},
		"folder twice":     {name, named("a/", "a/")},
		"file and folder":  {name, named("a", "a/b")},
		"folder and file":  {name, named("a/b", "a")},
		"up":               {name, named("..")},
		"inside up":        {name, named("a/../b")},
		"dot":              {name, named("./a")},
		"empty part":       {name, named("a//b")},
		"from the top":     {name, named("/a")},
		"nul":              {name, named("a\x00")},
		"backslash":        {name, named(`a\b`)},
		"colon":            {name, named("a:b")},
		"not ASCII":        {name, named("é")},
		"long part":        {name, named(strings.Repeat("a", 256))},
		"long path":        {name, named(long + "/" + long + "/" + long)},
		"no record at end": {bad, []byte("PK")},
		"trailing":         {bad, append(good(), 'x')},
		"disk number":      {parts, changed(end, 4, 2, 1)},
		"entries here":     {parts, changed(end, 8, 2, 1)},
		"Zip64 count":      {parts, changed(end, 8, 2, 0xffff-7, 10, 2, 0xffff-7)},
		"Zip64 start":      {parts, changed(end, 16, 4, -1-int(binary.LittleEndian.Uint32(good()[len(good())-6:])))},
		"list signature":   {bad, changed(of("assets/s"), 0, 4, 1)},
		"local signature":  {bad, changed(local("assets/s"), 0, 4, 1)},
		"other local name": {bad, changed(local("assets/s"), 30, 2, 1)},
		"beyond the files": {bad, changed(of("assets/d"), 20, 4, past())},
		"stored size":      {bad, changed(of("assets/s"), 24, 4, 1)},
		"folder with size": {bad, changed(of("assets/a/"), 20, 4, 1, 24, 4, 1)},
		"deflated shorter": {bad, changed(of("assets/d"), 24, 4, -1)},
		"deflate cut off":  {bad, changed(of("assets/d"), 20, 4, -1)},
		"list too long":    {bad, changed(of(navFile), 32, 2, 1)},
		"unpacked":         {"bytes unpacked", changed(of("assets/d"), 24, 4, maxUnpacked)},
	}
	for label, c := range cases {
		if _, err := readArchive(c.data); err == nil || !strings.Contains(err.Error(), c.why) {
			t.Errorf("%s: %v, want %q", label, err, c.why)
		}
	}
	for _, missing := range []string{indexFile, versionFile, navFile} {
		data := bytes.ReplaceAll(good(), []byte(missing), []byte("x"+missing[1:]))
		if _, err := readArchive(data); err == nil || !strings.Contains(err.Error(), "no "+missing) {
			t.Errorf("without %s: %v", missing, err)
		}
	}
}

func TestEveryByteCounts(t *testing.T) {
	s := publishedSite(t)
	for _, file := range []string{filepath.Join(s.dir, "ios.list"), filepath.Join(s.dir, "ios", v2+".zip")} {
		good := read(t, file)
		for i := range good {
			// A small change, and one into a character that decoders skip.
			for _, b := range []byte{good[i] ^ 1, '\r'} {
				if b == good[i] {
					continue
				}
				bad := bytes.Clone(good)
				bad[i] = b
				write(t, file, string(bad))
				if said, err := tool(s.checkArgs()...); err == nil {
					t.Fatalf("%s byte %d as %q: not refused:\n%s", filepath.Base(file), i, b, said)
				}
			}
		}
		for _, bad := range [][]byte{good[:len(good)-1], append(bytes.Clone(good), '\n')} {
			write(t, file, string(bad))
			refused(t, "", s.checkArgs()...)
		}
		write(t, file, string(good))
	}
	ok(t, s.checkArgs()...)
}

// sign writes a list as someone with the key could, whatever is in it.
func sign(t *testing.T, s site, text string) {
	t.Helper()
	key, err := readKey(s.key)
	if err != nil {
		t.Fatal(err)
	}
	write(t, filepath.Join(s.dir, "ios.list"), base64.StdEncoding.EncodeToString(ed25519.Sign(key, []byte(text)))+"\n"+text)
}

func TestCheckRefusals(t *testing.T) {
	s := publishedSite(t)
	var l signedList
	_, text, _ := bytes.Cut(read(t, filepath.Join(s.dir, "ios.list")), []byte("\n"))
	if err := json.Unmarshal(text, &l); err != nil {
		t.Fatal(err)
	}
	signed := func(change func(*signedList, *offer)) {
		c := l
		c.Interfaces = []offer{l.Interfaces[1]}
		change(&c, &c.Interfaces[0])
		data, err := json.Marshal(c)
		if err != nil {
			t.Fatal(err)
		}
		sign(t, s, string(data))
	}
	for why, change := range map[string]func(*signedList, *offer){
		"not ios":            func(l *signedList, _ *offer) { l.Platform = "android" },
		"not above":          func(l *signedList, _ *offer) { l.Serial = 0 },
		"not a list":         func(l *signedList, _ *offer) { l.Interfaces = nil },
		"is not a version":   func(_ *signedList, o *offer) { o.Version = "../x" },
		"no app version":     func(_ *signedList, o *offer) { o.App.Before = "1" },
		"not below /app/ui/": func(_ *signedList, o *offer) { o.URL = "https://example.com/app/ui/ios/a.zip" },
		"below /app/ui/":     func(_ *signedList, o *offer) { o.URL = "/app/ui/%2e%2e/a.zip" },
		"size 0":             func(_ *signedList, o *offer) { o.Size = 0 },
		"size 100000001":     func(_ *signedList, o *offer) { o.Size = maxArchive + 1 },
		"the list says":      func(_ *signedList, o *offer) { o.Size++ },
		"has more than":      func(_ *signedList, o *offer) { o.Size-- },
		"hash":               func(_ *signedList, o *offer) { o.SHA256 = strings.Repeat("0", 64) },
		"is not " + v3:       func(_ *signedList, o *offer) { o.Version = v3 },
		"no such file":       func(_ *signedList, o *offer) { o.URL = "/app/ui/ios/none.zip" },
	} {
		signed(change)
		refused(t, why, s.checkArgs()...)
	}
	// An app leaves alone what needs an engine; 10 is higher than 9.
	signed(func(_ *signedList, o *offer) { o.Engine = 1 })
	if said := ok(t, s.checkArgs("-app", "2")...); !strings.Contains(said, "takes nothing") {
		t.Error(said)
	}
	signed(func(l *signedList, o *offer) {
		nine, ten := *o, *o
		nine.Version, ten.Version = "9", "10"
		l.Interfaces = []offer{ten, nine}
	})
	refused(t, "10: ", s.checkArgs("-app", "2")...)
	sign(t, s, strings.Repeat(" ", maxList))
	refused(t, "has more than", s.checkArgs()...)

	signed(func(*signedList, *offer) {})
	ok(t, s.checkArgs()...)
	refused(t, "neither key", "check", "-platform", "ios", "-key", newSite(t).public, s.dir)
	refused(t, "64 hex digits", "check", "-platform", "ios", "-key", "abc", s.dir)
	refused(t, "64 hex digits", s.checkArgs("-reserve", "abc")...)
}

func TestReserveKeyCountsItsOwnSerial(t *testing.T) {
	s := publishedSite(t)
	reserve := newSite(t)
	// A thief signs a serial that nothing can follow, with a record of their own.
	sign(t, s, `{"platform":"ios","serial":9223372036854775807,"interfaces":[]}`)
	ok(t, s.checkArgs("-reserve", reserve.public)...)
	if err := os.Remove(filepath.Join(s.dir, "ios.list")); err != nil {
		t.Fatal(err)
	}
	ok(t, "list", "-platform", "ios", "-dir", s.dir, "-record", s.record, "-key", reserve.key, "-offer", v2+":1.0")
	said := ok(t, s.checkArgs("-reserve", reserve.public, "-app", "2")...)
	if !strings.Contains(said, "serial 2, signed with the reserve key") || !strings.Contains(said, "takes "+v2) {
		t.Error(said)
	}
}

func TestCrashBetweenRecordAndList(t *testing.T) {
	if os.Geteuid() == 0 {
		t.Skip("root writes into a read-only folder")
	}
	s := publishedSite(t)
	list := filepath.Join(s.dir, "ios.list")
	old := read(t, list)
	// The list cannot be put in place.
	if err := os.Chmod(s.dir, 0o555); err != nil {
		t.Fatal(err)
	}
	refused(t, "permission denied", s.listArgs("-offer", v1+":1.0")...)
	if err := os.Chmod(s.dir, 0o755); err != nil {
		t.Fatal(err)
	}
	// The list from before is still good, and the next one does not reuse the serial.
	if !bytes.Equal(old, read(t, list)) {
		t.Error("the list changed")
	}
	ok(t, s.checkArgs()...)
	if said := ok(t, s.listArgs("-offer", v1+":1.0")...); !strings.Contains(said, "serial 3,") {
		t.Error(said)
	}
	ok(t, s.checkArgs()...)
	if left, _ := filepath.Glob(filepath.Join(s.dir, ".tmp-*")); left != nil {
		t.Error(left)
	}
}

func TestPrivateKey(t *testing.T) {
	s := publishedSite(t)
	data := read(t, s.key)
	block, _ := pem.Decode(data)
	parsed, err := x509.ParsePKCS8PrivateKey(block.Bytes)
	if err != nil {
		t.Fatal(err)
	}
	seed := parsed.(ed25519.PrivateKey).Seed()
	body := strings.Split(string(data), "\n")[1]
	secrets := []string{body, body[len(body)-20:], fmt.Sprintf("%x", seed), base64.StdEncoding.EncodeToString(seed), string(seed)}
	silent := func(said string) {
		t.Helper()
		for _, secret := range secrets {
			if strings.Contains(said, secret) {
				t.Fatal("the private key was said")
			}
		}
	}
	if info, err := os.Stat(s.key); err != nil || info.Mode() != 0o600 {
		t.Fatal(info, err)
	}
	silent(s.public)
	silent(ok(t, s.listArgs()...))
	silent(refused(t, "file exists", "key", "-out", s.key))
	silent(refused(t, "never packed", s.listArgs("-offer", v3+":1")...))
	if !bytes.Equal(read(t, s.key), data) {
		t.Error("the key was overwritten")
	}
	for _, mode := range []os.FileMode{0o644, 0o640, 0o400, 0o700, 0o600 | os.ModeSetuid} {
		if err := os.Chmod(s.key, mode); err != nil {
			t.Fatal(err)
		}
		silent(refused(t, "mode 0600", s.listArgs()...))
	}
	if err := os.Chmod(s.key, 0o600); err != nil {
		t.Fatal(err)
	}
	with := func(file string) []string { at := s; at.key = file; return at.listArgs() }
	dir := t.TempDir()
	link, pipe, bad := filepath.Join(dir, "link"), filepath.Join(dir, "pipe"), filepath.Join(dir, "bad")
	if err := os.Symlink(s.key, link); err != nil {
		t.Fatal(err)
	}
	if err := syscall.Mkfifo(pipe, 0o600); err != nil {
		t.Fatal(err)
	}
	for _, file := range []string{link, pipe, dir, filepath.Join(dir, "none")} {
		silent(refused(t, "plain file", with(file)...))
	}
	for _, content := range []string{body, string(data) + string(data), strings.Replace(string(data), body, body[4:], 1),
		strings.Replace(string(data), "PRIVATE", "OTHER", 2)} {
		if err := os.WriteFile(bad, []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
		silent(refused(t, "the private key file", with(bad)...))
	}
	inside := filepath.Join(s.dir, "key.pem")
	if err := os.WriteFile(inside, data, 0o600); err != nil {
		t.Fatal(err)
	}
	silent(refused(t, "public folder", with(inside)...))
}

// repo makes a small repository with a web app, and a fake npm on PATH whose
// build copies a source file into web/dist.
func repo(t *testing.T) (dir string, commit func(source string) string) {
	t.Helper()
	bin := t.TempDir()
	npm := "#!/bin/sh\n[ -d ../.git ] || exit 1\ngrep -q wait source && touch started && exec sleep 30\n[ \"$1\" = ci ] && exit 0\ngrep -q broken source && exit 1\nmkdir -p dist && cp source dist/index.html\n"
	if err := os.WriteFile(filepath.Join(bin, "npm"), []byte(npm), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", bin+string(os.PathListSeparator)+os.Getenv("PATH"))
	for name, value := range map[string]string{"GIT_CONFIG_GLOBAL": os.DevNull, "GIT_CONFIG_NOSYSTEM": "1",
		"GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t"} {
		t.Setenv(name, value)
	}
	dir = t.TempDir()
	runGit := func(args ...string) string {
		out, err := exec.Command("git", append([]string{"-C", dir}, args...)...).CombinedOutput()
		if err != nil {
			t.Fatalf("git %v: %v: %s", args, err, out)
		}
		return strings.TrimSpace(string(out))
	}
	runGit("init", "-q")
	write(t, filepath.Join(dir, ".gitignore"), "/web/dist/\n")
	write(t, filepath.Join(dir, "web", "src", "lib", navFile), "[1]")
	return dir, func(source string) string {
		write(t, filepath.Join(dir, "web", "source"), source)
		runGit("add", "-A")
		runGit("commit", "-qm", source)
		return runGit("rev-parse", "HEAD")
	}
}

func clock(t *testing.T, at string) {
	t.Helper()
	moment, err := time.Parse(stampForm, at)
	if err != nil {
		t.Fatal(err)
	}
	// Not in UTC, as a maintainer's clock is not.
	now = func() time.Time { return moment.In(time.FixedZone("", -8*3600)) }
	t.Cleanup(func() { now = time.Now })
}

func TestStamp(t *testing.T) {
	dir, commit := repo(t)
	commit("one")
	dist := filepath.Join(dir, "web", "dist")
	refused(t, "not a built web app", "stamp", dist)
	write(t, filepath.Join(dist, indexFile), "x")
	clock(t, v1)
	if said := ok(t, "stamp", dist); said != v1+"\n" {
		t.Fatal(said)
	}
	if got := string(read(t, filepath.Join(dist, versionFile))) + string(read(t, filepath.Join(dist, navFile))); got != v1+"\n[1]" {
		t.Error(got)
	}
	write(t, filepath.Join(dir, "web", "source"), "changed")
	refused(t, "uncommitted", "stamp", dist)
	commit("changed")
	write(t, filepath.Join(dir, "new"), "")
	refused(t, "uncommitted", "stamp", dist)
}

func TestBuild(t *testing.T) {
	dir, commit := repo(t)
	old := commit("old")
	newer := commit("newer")
	broken := commit("broken")
	for _, args := range [][]string{{"checkout", "-qb", "fix", old}, {"commit", "-qm", "f", "--allow-empty"}, {"checkout", "-q", "-"}} {
		if _, err := git(context.Background(), dir, args...); err != nil {
			t.Fatal(err)
		}
	}
	write(t, filepath.Join(dir, "web", "source"), "not committed")
	t.Chdir(dir)
	trees := func() string {
		out, err := git(context.Background(), dir, "worktree", "list")
		if err != nil {
			t.Fatal(err)
		}
		return out
	}
	before := trees()
	s := newSite(t)
	for i, step := range []struct{ rev, at, source string }{{newer, v1, "newer"}, {"fix", v2, "old"}} {
		out := filepath.Join(t.TempDir(), "out")
		clock(t, step.at)
		if said := ok(t, "build", "-commit", step.rev, "-out", out); !strings.HasSuffix(said, step.at+"\n") {
			t.Fatal(said)
		}
		if got := string(read(t, filepath.Join(out, indexFile))); got != step.source {
			t.Errorf("built %q, not %q", got, step.source)
		}
		// The correction, from the older commit, is higher than what was packed.
		ok(t, s.packArgs(out, map[bool][]string{true: {"-new-record"}}[i == 0]...)...)
		refused(t, "not empty", "build", "-commit", step.rev, "-out", out)
	}
	refused(t, "npm run build", "build", "-commit", broken, "-out", t.TempDir())
	refused(t, "rev-parse", "build", "-commit", "nothing", "-out", t.TempDir())
	if after := trees(); after != before {
		t.Errorf("worktrees left:\n%s", after)
	}
	if got := string(read(t, filepath.Join(dir, "web", "source"))); got != "not committed" {
		t.Error("the working tree was touched:", got)
	}
	if _, err := os.Stat(filepath.Join(dir, "web", "dist")); err == nil {
		t.Error("built in the working tree")
	}
}

func TestOneRunAtATime(t *testing.T) {
	s := publishedSite(t)
	lock := s.record + ".lock"
	write(t, lock, "")
	refused(t, "delete "+lock, s.listArgs()...)
	refused(t, "delete "+lock, s.packArgs(built(t, v3))...)
	if err := os.Remove(lock); err != nil {
		t.Fatal(err)
	}
	ok(t, s.packArgs(built(t, v3))...)
	refused(t, "never packed", s.listArgs("-offer", "1:1")...)
	if _, err := os.Lstat(lock); err == nil {
		t.Error("the lock stayed")
	}
}

func TestRecordBehindThePublicFolder(t *testing.T) {
	s := publishedSite(t)
	old := read(t, s.record)
	ok(t, s.listArgs()...)
	write(t, s.record, string(old))
	refused(t, "behind", s.listArgs()...)
	refused(t, "behind", s.listArgs("-serial", "2")...)
	ok(t, s.listArgs("-serial", "3")...)
	list := filepath.Join(s.dir, "ios.list")
	for _, broken := range []string{"", "x", "x\ny", "x\n{}"} {
		write(t, list, broken)
		refused(t, "cannot be read", s.listArgs()...)
	}
	if err := os.Remove(list); err != nil {
		t.Fatal(err)
	}
	if err := os.Mkdir(list, 0o755); err != nil {
		t.Fatal(err)
	}
	refused(t, "cannot be read", s.listArgs()...)
}

func TestNewRecordNeedsAnEmptyPublicFolder(t *testing.T) {
	for _, file := range []string{"ios.list", "desktop.list", "android/1.zip"} {
		s := newSite(t)
		write(t, filepath.Join(s.dir, file), "x")
		refused(t, "-new-record, but", s.packArgs(built(t, v1), "-new-record")...)
		refused(t, "-new-record, but", s.listArgs("-new-record")...)
	}
}

func TestRecordForm(t *testing.T) {
	s := publishedSite(t)
	for why, content := range map[string]string{
		"is not a record":  `{"platforms":{"ios":null}}`,
		"is not a record ": `{"platforms":{"desktop":null}}`,
		"is not a record;": `{"platforms":{"ios":{"serial":-1,"versions":[]}}}`,
	} {
		write(t, s.record, content)
		refused(t, strings.TrimRight(why, " ;"), s.listArgs("-serial", "9")...)
	}
	link := s.record + ".link"
	if err := os.Symlink(s.record, link); err != nil {
		t.Fatal(err)
	}
	s.record = link
	refused(t, "not a plain file", s.listArgs("-serial", "9")...)
}

func TestPackFromTheFuture(t *testing.T) {
	s := newSite(t)
	clock(t, v1)
	refused(t, "later than now", s.packArgs(built(t, "20260101.120501"), "-new-record")...)
	ok(t, s.packArgs(built(t, "20260101.120500"), "-new-record")...)
}

func TestKeyOutsideGit(t *testing.T) {
	s := publishedSite(t)
	for _, isFolder := range []bool{true, false} {
		tree := t.TempDir()
		if isFolder {
			write(t, filepath.Join(tree, ".git", "HEAD"), "")
		} else {
			write(t, filepath.Join(tree, ".git"), "gitdir: x")
		}
		inside := filepath.Join(tree, "deep", "key.pem")
		write(t, inside+".other", "")
		refused(t, "git work tree", "key", "-out", inside)
		if _, err := os.Lstat(inside); err == nil {
			t.Fatal("made a key")
		}
		if err := os.WriteFile(inside, read(t, s.key), 0o600); err != nil {
			t.Fatal(err)
		}
		// Also by way of a linked folder outside it.
		link := filepath.Join(t.TempDir(), "link")
		if err := os.Symlink(filepath.Dir(inside), link); err != nil {
			t.Fatal(err)
		}
		for _, file := range []string{inside, filepath.Join(link, "key.pem")} {
			at := s
			at.key = file
			refused(t, "git work tree", at.listArgs()...)
		}
	}
}

func TestPublicFolderIsReadableByAll(t *testing.T) {
	old := syscall.Umask(0o077)
	t.Cleanup(func() { syscall.Umask(old) })
	packed, listed := newSite(t), newSite(t)
	ok(t, packed.packArgs(built(t, v1), "-new-record")...)
	ok(t, listed.listArgs("-new-record")...)
	for _, dir := range []string{packed.dir, listed.dir} {
		if info, err := os.Stat(dir); err != nil || info.Mode().Perm() != 0o755 {
			t.Error(info.Mode(), err)
		}
	}
}

// The list as the contract writes it: a changed field name fails here.
func TestListAsTheContractHasIt(t *testing.T) {
	s := publishedSite(t)
	ok(t, s.listArgs("-serial", "42", "-offer", v1+":1.3.0:1.4.0")...)
	archive := read(t, filepath.Join(s.dir, "ios", v1+".zip"))
	want := fmt.Sprintf(`{"platform":"ios","serial":42,"interfaces":[{"version":"%s","app":{"from":"1.3.0","before":"1.4.0"},"url":"/app/ui/ios/%s.zip","size":%d,"sha256":"%x"}]}`,
		v1, v1, len(archive), sha256.Sum256(archive))
	_, got, _ := bytes.Cut(read(t, filepath.Join(s.dir, "ios.list")), []byte("\n"))
	if string(got) != want {
		t.Errorf("%s\nwant %s", got, want)
	}
	sign(t, s, strings.Replace(want, `"url"`, `"engine":1,"url"`, 1))
	if said := ok(t, s.checkArgs("-app", "1.3.0")...); !strings.Contains(said, "takes nothing") {
		t.Error(said)
	}
	for _, change := range [][2]string{
		{`"platform"`, `"Platform"`},
		{`"serial":42`, `"serial":1,"serial":42`},
		{`,"before":"1.4.0"`, `,"before":""`},
		{`"url"`, `"engine":0,"url"`},
		{`"url"`, `"more":1,"url"`},
		{`{"platform"`, `{ "platform"`},
	} {
		sign(t, s, strings.Replace(want, change[0], change[1], 1))
		refused(t, "not a list", s.checkArgs()...)
	}
}

func TestSignatureLineAndKeys(t *testing.T) {
	s := publishedSite(t)
	refused(t, "the same key", s.checkArgs("-reserve", strings.ToUpper(s.public))...)
	list := filepath.Join(s.dir, "ios.list")
	line, text, _ := bytes.Cut(read(t, list), []byte("\n"))
	// The last character before "==" holds four bits that no byte uses.
	const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
	other := bytes.Clone(line)
	other[85] = alphabet[strings.IndexByte(alphabet, line[85])^1]
	for _, bad := range [][]byte{other, append(bytes.Clone(line), '\r')} {
		write(t, list, string(bad)+"\n"+string(text))
		refused(t, "signature line", s.checkArgs()...)
	}
}

// TestMain lets a test run the tool as a program of its own, to signal it.
func TestMain(m *testing.M) {
	if os.Getenv("INTERFACE_AS_PROGRAM") != "" {
		main()
		os.Exit(0)
	}
	os.Exit(m.Run())
}

func TestClosedOutputLeavesNoLock(t *testing.T) {
	s := publishedSite(t)
	r, w, err := os.Pipe()
	if err != nil {
		t.Fatal(err)
	}
	r.Close()
	tool := exec.Command(os.Args[0], s.listArgs()...)
	tool.Env, tool.Stdout = append(os.Environ(), "INTERFACE_AS_PROGRAM=1"), w
	_ = tool.Run()
	w.Close()
	if _, err := os.Lstat(s.record + ".lock"); !os.IsNotExist(err) {
		t.Fatal("the lock is still there: ", err)
	}
}

func TestStoppedBuildLeavesNothing(t *testing.T) {
	for _, sig := range []syscall.Signal{syscall.SIGTERM, syscall.SIGHUP, syscall.SIGINT} {
		dir, commit := repo(t)
		head := commit("wait")
		tmp, out := t.TempDir(), t.TempDir()
		tool := exec.Command(os.Args[0], "build", "-commit", head, "-out", out)
		tool.Dir = dir
		tool.Env = append(os.Environ(), "INTERFACE_AS_PROGRAM=1", "TMPDIR="+tmp)
		if err := tool.Start(); err != nil {
			t.Fatal(err)
		}
		// The fake npm says when it has begun.
		started := func() bool {
			found, _ := filepath.Glob(filepath.Join(tmp, "*", "tree", "web", "started"))
			return found != nil
		}
		for deadline := time.Now().Add(20 * time.Second); !started(); time.Sleep(10 * time.Millisecond) {
			if time.Now().After(deadline) {
				tool.Process.Kill()
				t.Fatal("npm did not start")
			}
		}
		if err := tool.Process.Signal(sig); err != nil {
			t.Fatal(err)
		}
		tool.Wait()
		if left, _ := os.ReadDir(tmp); len(left) != 0 {
			t.Errorf("%v: %d folders left", sig, len(left))
		}
	}
}

func TestOnlyPublicFiles(t *testing.T) {
	s := newSite(t)
	for name, why := range map[string]string{
		".env": "begins with a dot", ".DS_Store": "begins with a dot", ".git/config": "begins with a dot",
		"assets/.hidden": "begins with a dot", "assets/app.js.map": "source map", "assets/app.CSS.Map": "source map",
		"record.json": "not part of a build", "key.pem": "not part of a build", "other/app.js": "not part of a build",
	} {
		folder := built(t, v1)
		write(t, filepath.Join(folder, name), "x")
		said := refused(t, why, s.packArgs(folder, "-new-record")...)
		if !strings.Contains(said, fmt.Sprintf("%q", name)) {
			t.Errorf("%s is not named: %s", name, said)
		}
	}
	// check holds an archive to the same, however it was made.
	for name, why := range map[string]string{
		".env": "begins with a dot", "assets/a.map": "source map", "key.pem": "not part of a build",
		"assets": "not part of a build", "favicon.svg/x": "not part of a build",
	} {
		data := zipped(t, &zip.FileHeader{Name: name})
		write(t, filepath.Join(s.dir, "ios", v1+".zip"), string(data))
		sign(t, s, fmt.Sprintf(`{"platform":"ios","serial":1,"interfaces":[{"version":"%s","app":{"from":"1"},"url":"/app/ui/ios/%s.zip","size":%d,"sha256":"%x"}]}`,
			v1, v1, len(data), sha256.Sum256(data)))
		refused(t, why, s.checkArgs()...)
	}
}

// A new file in web/public has to be named in publicTop, or pack refuses the
// next release's build.
func TestPublicFolderOfTheWebApp(t *testing.T) {
	entries, err := os.ReadDir(filepath.Join("..", "..", "web", "public"))
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range entries {
		name := e.Name()
		if e.IsDir() {
			name += "/"
		}
		if !strings.HasPrefix(name, ".") && !slices.Contains(publicTop, name) {
			t.Errorf("web/public/%s: add it to publicTop in check.go", name)
		}
	}
}

func TestSerialNotFarAhead(t *testing.T) {
	s := publishedSite(t)
	refused(t, "more than 1000 above 1", s.listArgs("-serial", "1002")...)
	ok(t, s.listArgs("-serial", "1001")...)
	// The published list counts when it is ahead of the record.
	sign(t, s, `{"platform":"ios","serial":5000,"interfaces":[]}`)
	refused(t, "more than 1000 above 5000", s.listArgs("-serial", "6001")...)
	ok(t, s.listArgs("-serial", "6000")...)
}

func TestNewPlatform(t *testing.T) {
	s := publishedSite(t)
	android := func(mode string, more ...string) []string {
		return append([]string{mode, "-platform", "android", "-dir", s.dir, "-record", s.record}, more...)
	}
	refused(t, "give -new-platform", android("pack", built(t, v3))...)
	refused(t, "give -new-platform", android("list", "-key", s.key)...)
	refused(t, "there already", s.packArgs(built(t, v3), "-new-platform")...)
	refused(t, "there already", s.listArgs("-new-platform")...)
	ok(t, android("list", "-key", s.key, "-new-platform")...)
	ok(t, android("pack", built(t, v3))...)
	write(t, s.record, `{"platforms":{"ios":{"serial":1,"versions":[]},"iOS":{"serial":1,"versions":[]}}}`)
	refused(t, `"iOS"`, s.listArgs()...)
}
