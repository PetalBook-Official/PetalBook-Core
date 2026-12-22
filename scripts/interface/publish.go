package main

import (
	"archive/zip"
	"bytes"
	"crypto/ed25519"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"
)

// signedList is what follows the signature in <platform>.list.
type signedList struct {
	Platform   string  `json:"platform"`
	Serial     int64   `json:"serial"`
	Interfaces []offer `json:"interfaces"`
}

type offer struct {
	Version string `json:"version"`
	App     struct {
		From   string `json:"from"`
		Before string `json:"before,omitempty"`
	} `json:"app"`
	Engine int    `json:"engine,omitempty"`
	URL    string `json:"url"`
	Size   int64  `json:"size"`
	SHA256 string `json:"sha256"`
}

// record is everything ever published, so that no version and no serial is
// used twice. It holds no secret and is not in the public folder.
type record struct {
	Platforms map[string]*published `json:"platforms"`
}

type published struct {
	Serial   int64    `json:"serial"`
	Versions []packed `json:"versions"`
}

type packed struct {
	Version string `json:"version"`
	SHA256  string `json:"sha256"`
}

type publication struct {
	platform, dir, record string
	newRecord             bool
	newPlatform           bool
}

var platforms = []string{"ios", "android", "desktop"}

func checkPlatform(name string) error {
	if !slices.Contains(platforms, name) {
		return fmt.Errorf("no platform %q: ios, android or desktop", name)
	}
	return nil
}

// within reports whether file is in dir or below it, links followed.
func within(dir, file string) bool {
	real := func(p string) string {
		p, _ = filepath.Abs(p)
		rest := ""
		for {
			if r, err := filepath.EvalSymlinks(p); err == nil {
				return filepath.Join(r, rest)
			}
			if filepath.Dir(p) == p {
				return filepath.Join(p, rest)
			}
			p, rest = filepath.Dir(p), filepath.Join(filepath.Base(p), rest)
		}
	}
	rel, err := filepath.Rel(real(dir), real(file))
	return err == nil && filepath.IsLocal(rel)
}

// lock keeps a second run away from the record. It returns what gives it up.
func (p publication) lock() (func(), error) {
	if err := checkPlatform(p.platform); err != nil {
		return nil, err
	}
	if within(p.dir, p.record) {
		return nil, errors.New("the record must not be in the public folder")
	}
	file := p.record + ".lock"
	f, err := os.OpenFile(file, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o644)
	if errors.Is(err, fs.ErrExist) {
		return nil, fmt.Errorf("another pack or list is running; if one crashed, delete %s", file)
	}
	if err != nil {
		return nil, err
	}
	return func() { os.Remove(file) }, f.Close()
}

// load reads the record. A record that is missing or broken is an error, never
// an empty one.
func (p publication) load() (record, *published, error) {
	var r record
	if p.newRecord {
		if _, err := os.Lstat(p.record); !errors.Is(err, fs.ErrNotExist) {
			return r, nil, fmt.Errorf("-new-record, but %s is there already", p.record)
		}
		// What is there was published with a record, and this one would forget it.
		for _, name := range platforms {
			list := filepath.Join(p.dir, name+".list")
			archives, _ := filepath.Glob(filepath.Join(p.dir, name, "*.zip"))
			if _, err := os.Lstat(list); !errors.Is(err, fs.ErrNotExist) || archives != nil {
				return r, nil, fmt.Errorf("-new-record, but %s holds a list or an archive of %s", p.dir, name)
			}
		}
		r.Platforms = map[string]*published{}
	} else {
		// save renames over it, which would replace a link and leave its target.
		if info, err := os.Lstat(p.record); err == nil && !info.Mode().IsRegular() {
			return r, nil, fmt.Errorf("the record %s is not a plain file", p.record)
		}
		data, err := os.ReadFile(p.record)
		if err != nil {
			return r, nil, fmt.Errorf("the record: %w (the very first use takes -new-record)", err)
		}
		if err := json.Unmarshal(data, &r); err != nil || r.Platforms == nil {
			return r, nil, fmt.Errorf("%s is not a record; restore it from a copy", p.record)
		}
	}
	for name, of := range r.Platforms {
		if !slices.Contains(platforms, name) {
			return r, nil, fmt.Errorf("%s names a platform %q that is not known", p.record, name)
		}
		if of == nil || of.Serial < 0 {
			return r, nil, fmt.Errorf("%s is not a record; restore it from a copy", p.record)
		}
	}
	there := r.Platforms[p.platform] != nil
	switch {
	case there && p.newPlatform:
		return r, nil, fmt.Errorf("-new-platform, but %s is there already in the record", p.platform)
	case !there && !p.newPlatform && !p.newRecord:
		return r, nil, fmt.Errorf("the record has no %s; if this is its first use, give -new-platform", p.platform)
	case !there:
		r.Platforms[p.platform] = &published{}
	}
	return r, r.Platforms[p.platform], nil
}

func (p publication) save(r record) error {
	data, err := json.MarshalIndent(r, "", "  ")
	if err != nil {
		return err
	}
	return replace(p.record, append(data, '\n'))
}

// makeDir makes a folder that all can read; one that is there stays as it is.
func makeDir(dir string) error {
	if _, err := os.Stat(dir); !errors.Is(err, fs.ErrNotExist) {
		return err
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	return os.Chmod(dir, 0o755)
}

// replace writes a file in one step, readable for all.
func replace(file string, data []byte) error {
	dir := filepath.Dir(file)
	tmp, err := os.CreateTemp(dir, ".tmp-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	_, err = tmp.Write(data)
	if err := errors.Join(err, tmp.Chmod(0o644), tmp.Sync(), tmp.Close()); err != nil {
		return err
	}
	if err := os.Rename(tmp.Name(), file); err != nil {
		return err
	}
	// So that the rename outlasts a power cut; not every system can.
	if d, err := os.Open(dir); err == nil {
		_ = d.Sync()
		d.Close()
	}
	return nil
}

func (p publication) pack(folder string, out io.Writer) error {
	unlock, err := p.lock()
	if err != nil {
		return err
	}
	defer unlock()
	r, of, err := p.load()
	if err != nil {
		return err
	}
	archive, err := zipFolder(folder)
	if err != nil {
		return err
	}
	// The same reading as check's, so nothing is packed that an app refuses.
	stamped, err := readArchive(archive)
	if err != nil {
		return err
	}
	text := strings.TrimSuffix(stamped, "\n")
	moment, err := time.Parse(stampForm, text)
	if err != nil || text+"\n" != stamped {
		return fmt.Errorf("%s is not what stamp writes", versionFile)
	}
	// No version after it would be higher, until that day.
	if moment.After(now().Add(5 * time.Minute)) {
		return fmt.Errorf("version %s is later than now: check the clock and stamp again", text)
	}
	version, err := parseVersion(text)
	if err != nil {
		return err
	}
	for _, old := range of.Versions {
		v, err := parseVersion(old.Version)
		if err != nil {
			return fmt.Errorf("the record: %w", err)
		}
		if version.compare(v) <= 0 {
			return fmt.Errorf("version %s is not higher than %s, which is in the record: check the clock and stamp again", text, old.Version)
		}
	}
	dir := filepath.Join(p.dir, p.platform)
	if err := makeDir(p.dir); err != nil {
		return err
	}
	if err := makeDir(dir); err != nil {
		return err
	}
	file := filepath.Join(dir, text+".zip")
	if _, err := os.Lstat(file); !errors.Is(err, fs.ErrNotExist) {
		return fmt.Errorf("%s is there already; an archive is never overwritten", file)
	}
	sum := fmt.Sprintf("%x", sha256.Sum256(archive))
	// The record first: a version that may have been seen is used up.
	of.Versions = append(of.Versions, packed{text, sum})
	if err := p.save(r); err != nil {
		return err
	}
	if err := replace(file, archive); err != nil {
		return err
	}
	fmt.Fprintf(out, "%s\n%d bytes, sha256 %s\n", file, len(archive), sum)
	return nil
}

// zipFolder packs a built interface: plain files only.
func zipFolder(folder string) ([]byte, error) {
	var buf bytes.Buffer
	w := zip.NewWriter(&buf)
	total := int64(0)
	err := filepath.WalkDir(folder, func(file string, d fs.DirEntry, err error) error {
		// A folder is in the archive by the names of its files.
		if err != nil || d.IsDir() {
			return err
		}
		name, err := filepath.Rel(folder, file)
		if err != nil {
			return err
		}
		if !d.Type().IsRegular() {
			return fmt.Errorf("%q is a link or not a plain file", name)
		}
		info, err := d.Info()
		if err != nil {
			return err
		}
		if total += info.Size(); total > maxUnpacked {
			return fmt.Errorf("more than %d bytes unpacked", maxUnpacked)
		}
		data, err := os.ReadFile(file)
		if err != nil {
			return err
		}
		header := &zip.FileHeader{Name: filepath.ToSlash(name), Method: zip.Deflate}
		header.SetMode(0o644)
		entry, err := w.CreateHeader(header)
		if err != nil {
			return err
		}
		_, err = entry.Write(data)
		return err
	})
	if err != nil {
		return nil, err
	}
	if err := w.Close(); err != nil {
		return nil, err
	}
	if buf.Len() > maxArchive {
		return nil, fmt.Errorf("the archive has more than %d bytes", maxArchive)
	}
	return buf.Bytes(), nil
}

// list signs a new list with exactly these offers.
func (p publication) list(keyFile string, specs []string, serial *int64, out io.Writer) error {
	if within(p.dir, keyFile) {
		return errors.New("the private key must not be in the public folder")
	}
	if err := outsideGit(keyFile); err != nil {
		return err
	}
	key, err := readKey(keyFile)
	if err != nil {
		return err
	}
	unlock, err := p.lock()
	if err != nil {
		return err
	}
	defer unlock()
	r, of, err := p.load()
	if err != nil {
		return err
	}
	next := of.Serial + 1
	if serial != nil {
		next = *serial
	}
	if next <= of.Serial {
		return fmt.Errorf("serial %d is not higher than %d", next, of.Serial)
	}
	file := filepath.Join(p.dir, p.platform+".list")
	there, err := serialOf(file)
	if err != nil {
		return err
	}
	if next <= there {
		return fmt.Errorf("%s has serial %d, so the record is behind: give -serial above it", file, there)
	}
	// A serial far ahead of all others is a slip, and there is no way back.
	if known := max(of.Serial, there); next-known > 1000 {
		return fmt.Errorf("serial %d is more than 1000 above %d, the highest known", next, known)
	}
	l := signedList{Platform: p.platform, Serial: next, Interfaces: []offer{}}
	var ranges []appRange
	for _, spec := range specs {
		parts := strings.Split(spec, ":")
		if len(parts) != 2 && len(parts) != 3 || len(parts) == 3 && parts[2] == "" {
			return fmt.Errorf("-offer %q is not <version>:<from>[:<before>]", spec)
		}
		var o offer
		o.App.From = parts[1]
		if len(parts) == 3 {
			o.App.Before = parts[2]
		}
		version, err := parseVersion(parts[0])
		if err != nil {
			return err
		}
		apps, err := parseRange(o.App.From, o.App.Before)
		if err != nil {
			return err
		}
		for _, other := range ranges {
			if apps.overlaps(other) {
				return fmt.Errorf("-offer %q is for app versions that another offer is for", spec)
			}
		}
		ranges = append(ranges, apps)
		i := slices.IndexFunc(of.Versions, func(k packed) bool {
			v, err := parseVersion(k.Version)
			return err == nil && v == version
		})
		if i < 0 {
			return fmt.Errorf("version %s was never packed for %s", parts[0], p.platform)
		}
		o.Version, o.SHA256 = of.Versions[i].Version, of.Versions[i].SHA256
		o.URL = "/app/ui/" + p.platform + "/" + o.Version + ".zip"
		data, err := readAtMost(filepath.Join(p.dir, p.platform, o.Version+".zip"), maxArchive)
		if err != nil {
			return err
		}
		if fmt.Sprintf("%x", sha256.Sum256(data)) != o.SHA256 {
			return fmt.Errorf("the archive of %s is not the one that was packed", o.Version)
		}
		o.Size = int64(len(data))
		l.Interfaces = append(l.Interfaces, o)
	}
	data, err := json.Marshal(l)
	if err != nil {
		return err
	}
	signed := append([]byte(base64.StdEncoding.EncodeToString(ed25519.Sign(key, data))+"\n"), data...)
	if len(signed) > maxList {
		return fmt.Errorf("the list has more than %d bytes", maxList)
	}
	if err := makeDir(p.dir); err != nil {
		return err
	}
	// The record first: after a crash here the serial is skipped, never reused.
	of.Serial = next
	if err := p.save(r); err != nil {
		return err
	}
	if err := replace(file, signed); err != nil {
		return err
	}
	fmt.Fprintf(out, "%s\nserial %d, %d offer(s), public key %x\n", file, next, len(l.Interfaces), key.Public())
	return nil
}

// serialOf is the serial of a list that is there already, and 0 without one.
// Its signature is not looked at: either key may have signed it.
func serialOf(file string) (int64, error) {
	data, err := readAtMost(file, maxList)
	if errors.Is(err, fs.ErrNotExist) {
		return 0, nil
	}
	var l signedList
	if err == nil {
		_, text, _ := bytes.Cut(data, []byte("\n"))
		err = json.Unmarshal(text, &l)
	}
	if err != nil || l.Serial < 1 {
		return 0, fmt.Errorf("%s is there but cannot be read as a list", file)
	}
	return l.Serial, nil
}
