package copies

import (
	"context"
	"crypto/sha1"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"maps"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"petalbook.app/core/client/diskuse"
	"petalbook.app/core/client/userstate"
	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/space"
	"petalbook.app/core/internal/osfile"
)

// The attachments of spaces that keep them outside their repository: fetched
// from the server when somebody looks at one, and kept, the least recently used
// going first when there are too many. Nothing that only this device has is
// ever here alone: an attachment made here is a file of the copy, in a commit,
// until the server is known to have it.

// cached is a file of the cache: what its content is, and when it was used.
type cached struct {
	space, path, blob string
	size              int64
	used              time.Time // by the cache's own time (useClock)
	touched           bool      // used has changed since it was written down
}

type cache struct {
	db      DB
	account string
	dir     string
	// base is the app's own limit, which holds until the person chooses another, and what
	// the cache may have however little room the device has.
	base int64
	// free is how many bytes may still be written on the device.
	free func() (int64, error)
	now  func() time.Time
	ran  func() time.Duration // since the engine began, by a clock nobody sets
	// staying are those of these spaces whose files stay and are not counted in the
	// limit. It looks at the disk, and is not called with mu.
	staying func(ctx context.Context, of map[string]bool) map[string]bool
	// waiting is how much of the limit files take that are not sent yet.
	waiting func() int64
	// remove deletes a file; one that is not there is no error.
	remove func(path string) error
	at     func(step string)

	ruling sync.Mutex // held while the person's choice changes

	mu      sync.Mutex
	limit   int64 // 0 for none
	days    int   // how long one stays that nobody opens, 0 for always
	entries map[string]*cached
	total   int64
	touched int
	clock   useClock
}

// touchBatch is how many new times of use are written down at once: reading a
// page writes nothing.
const touchBatch = 200

func assetKey(space, path string) string { return space + "\x00" + path }

func (s *Service) openCache(ctx context.Context, account string) (*cache, error) {
	c := &cache{db: s.opt.DB, account: account, dir: filepath.Join(s.accountDir(account), "cache"), base: s.opt.CacheLimit, now: s.now, ran: s.opt.Running, free: func() (int64, error) { return s.opt.FreeDisk(s.opt.Layout.Dir) }, staying: func(ctx context.Context, of map[string]bool) map[string]bool {
		return s.stayingSpaces(ctx, account, of)
	}, waiting: func() int64 { return s.filesWaiting(account) }, entries: map[string]*cached{},
		remove: func(p string) error { return s.disk.remove(p) }, at: s.at}
	chosen, err := c.readChoice(ctx)
	if err != nil {
		return nil, err
	}
	c.limit, c.days = chosen.rule(c.base)
	rows, err := s.opt.DB.Q().Query(ctx, `SELECT space, path, blob, size, used FROM copy_assets WHERE account = ?`, account)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var last time.Time
	for rows.Next() {
		var e cached
		var used int64
		if err := rows.Scan(&e.space, &e.path, &e.blob, &e.size, &used); err != nil {
			return nil, err
		}
		e.used = time.UnixMilli(used)
		if e.used.After(last) {
			last = e.used
		}
		c.entries[assetKey(e.space, e.path)] = &e
		c.total += e.size
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows.Close()
	if c.clock, err = c.readClock(ctx, last); err != nil {
		return nil, err
	}
	c.sweep()
	return c, nil
}

// sweep deletes files that no row names: a crash came between the two.
func (c *cache) sweep() {
	have := map[string]bool{}
	for _, e := range c.entries {
		have[e.blob] = true
	}
	filepath.WalkDir(c.dir, func(p string, d os.DirEntry, err error) error {
		if err == nil && !d.IsDir() && !have[d.Name()] {
			os.Remove(p)
		}
		return nil
	})
}

func (c *cache) file(blob string) string { return filepath.Join(c.dir, blob[:2], blob) }

// lookup is a file as the cache has it.
func (c *cache) lookup(space, path string) (cached, bool) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if e := c.entries[assetKey(space, path)]; e != nil {
		return *e, true
	}
	return cached{}, false
}

// open opens a file of the cache; false when it is not there.
func (c *cache) open(ctx context.Context, space, path string) (*os.File, cached, bool) {
	c.mu.Lock()
	e := c.entries[assetKey(space, path)]
	if e == nil {
		c.mu.Unlock()
		return nil, cached{}, false
	}
	e.used = c.tickLocked()
	if !e.touched {
		e.touched = true
		c.touched++
	}
	write := c.touched >= touchBatch
	out := *e
	c.mu.Unlock()
	f, err := osfile.Open(c.file(out.blob))
	if err != nil {
		return nil, cached{}, false
	}
	if write {
		c.flush(ctx)
	}
	return f, out, true
}

// flush writes the times of use down, whatever becomes of who asked for it. What could
// not be written is with the next.
func (c *cache) flush(ctx context.Context) {
	ctx = context.WithoutCancel(ctx)
	c.mu.Lock()
	c.tickLocked()
	clock := c.clock
	var out []cached
	for _, e := range c.entries {
		if e.touched {
			out = append(out, *e)
		}
	}
	c.touched = 0
	c.mu.Unlock()
	if len(out) == 0 && clock.At.Sub(clock.written) < goneNote {
		return
	}
	if c.db.Tx(ctx, "", func(q userstate.Q) error {
		for _, e := range out {
			if _, err := q.Exec(ctx, `UPDATE copy_assets SET used = ? WHERE account = ? AND space = ? AND path = ?`, e.used.UnixMilli(), c.account, e.space, e.path); err != nil {
				return err
			}
		}
		return c.writeClock(ctx, q, clock)
	}) != nil {
		return
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	c.clock.written = clock.At
	for _, was := range out {
		if e := c.entries[assetKey(was.space, was.path)]; e != nil && e.used.Equal(was.used) {
			e.touched = false
		}
	}
}

// put is add, and lets others go when that is more than there is room for.
func (c *cache) put(ctx context.Context, space, path string, size int64, r io.Reader, going func() bool) error {
	if err := c.add(ctx, space, path, size, r, going); err != nil {
		return err
	}
	return c.evict(ctx, assetKey(space, path))
}

// add keeps a file, whose content has size bytes. When going, if not nil, says
// at the end that its copy is on its way out, it is not kept: a removal notes
// that before it calls forget, so one of the two sees the other.
func (c *cache) add(ctx context.Context, space, path string, size int64, r io.Reader, going func() bool) error {
	c.mu.Lock()
	most := max(c.base, c.limit)
	none := c.limit == 0
	c.mu.Unlock()
	if size > most && !none { // (one above a lower limit is shown, and goes with the next)
		return errTooLargeToKeep
	}
	if err := os.MkdirAll(c.dir, 0o700); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(c.dir, "new-*")
	if err != nil {
		return err
	}
	defer c.remove(tmp.Name())
	h := sha1.New() // the id Git gives the content, which is the file's tag
	fmt.Fprintf(h, "blob %d\x00", size)
	n, err := io.Copy(io.MultiWriter(tmp, h), io.LimitReader(r, size+1))
	if err == nil {
		err = tmp.Sync()
	}
	if cerr := tmp.Close(); err == nil {
		err = cerr
	}
	if err == nil && n != size {
		err = io.ErrUnexpectedEOF
	}
	if err != nil {
		return err
	}
	e := cached{space: space, path: path, blob: hex.EncodeToString(h.Sum(nil)), size: size}
	to := c.file(e.blob)
	if err := os.MkdirAll(filepath.Dir(to), 0o700); err != nil {
		return err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if going != nil && going() {
		return ErrNoCopy
	}
	e.used = c.tickLocked()
	if _, serr := os.Stat(to); serr != nil {
		if err := osfile.Rename(tmp.Name(), to); err != nil {
			return err
		}
	}
	if err := c.write(ctx, c.db.Q(), e); err != nil {
		return err
	}
	k := assetKey(space, path)
	if was := c.entries[k]; was != nil {
		c.total -= was.size
		if was.blob != e.blob {
			c.unlinkLocked([]string{k})
		}
	}
	c.entries[k] = &e
	c.total += size
	return nil
}

var errTooLargeToKeep = errors.New("the file is larger than all that is kept")

// evict makes room after a file came, which is keep. One that cannot be deleted is tried
// again with the next.
func (c *cache) evict(ctx context.Context, keep string) error {
	if _, err := c.trim(ctx, keep, true); !errors.Is(err, errNotDeleted) {
		return err
	}
	return nil
}

var errNotDeleted = errors.New("a file of the cache could not be deleted")

// letGoLocked is dropLocked for files that are still right: one that cannot be deleted
// stays in the list, and the error is errNotDeleted.
func (c *cache) letGoLocked(ctx context.Context, keys []string) (freed int64, err error) {
	var back []cached
	for _, k := range keys {
		back = append(back, *c.entries[k])
	}
	freed, stuck, err := c.dropLocked(ctx, keys)
	if err != nil || len(stuck) == 0 {
		return freed, err
	}
	back = slices.DeleteFunc(back, func(e cached) bool { return stuck[e.blob] == nil })
	for _, e := range back {
		c.entries[assetKey(e.space, e.path)] = &e
		c.total += e.size
		err = stuck[e.blob]
	}
	// Without its row it is there until the next start, which tries to delete it.
	return freed, errors.Join(errNotDeleted, err, c.db.Tx(ctx, "", func(q userstate.Q) error {
		for _, e := range back {
			if err := c.write(ctx, q, e); err != nil {
				return err
			}
		}
		return nil
	}))
}

// write puts a file into the list on the disk.
func (c *cache) write(ctx context.Context, q userstate.Q, e cached) error {
	_, err := q.Exec(ctx, `INSERT INTO copy_assets(account, space, path, blob, size, used) VALUES (?, ?, ?, ?, ?, ?)
ON CONFLICT (account, space, path) DO UPDATE SET blob = excluded.blob, size = excluded.size, used = excluded.used`,
		c.account, e.space, e.path, e.blob, e.size, e.used.UnixMilli())
	return err
}

// dropLocked takes files out of the list and deletes them. It says how much room is free
// by that, and which contents could not be deleted.
func (c *cache) dropLocked(ctx context.Context, keys []string) (freed int64, stuck map[string]error, err error) {
	if len(keys) == 0 {
		return 0, nil, nil
	}
	if err := c.db.Tx(ctx, "", func(q userstate.Q) error {
		for _, k := range keys {
			sp, p, _ := strings.Cut(k, "\x00")
			if _, err := q.Exec(ctx, `DELETE FROM copy_assets WHERE account = ? AND space = ? AND path = ?`, c.account, sp, p); err != nil {
				return err
			}
		}
		return nil
	}); err != nil {
		return 0, nil, err
	}
	c.at("attachments: rows gone")
	freed, stuck = c.unlinkLocked(keys)
	for _, k := range keys {
		c.total -= c.entries[k].size
		delete(c.entries, k)
	}
	return freed, stuck, nil
}

// unlinkLocked deletes the contents of these entries that no other has. It says what
// they took, and which are still there.
func (c *cache) unlinkLocked(keys []string) (freed int64, stuck map[string]error) {
	stuck = map[string]error{}
	going := map[string]int64{}
	of := make(map[string]bool, len(keys))
	for _, k := range keys {
		of[k] = true
		going[c.entries[k].blob] = c.entries[k].size
	}
	for k, e := range c.entries {
		if !of[k] {
			delete(going, e.blob)
		}
	}
	for blob, size := range going {
		if _, err := os.Lstat(c.file(blob)); errors.Is(err, fs.ErrNotExist) {
			continue
		}
		if err := c.remove(c.file(blob)); err != nil {
			stuck[blob] = err
		} else {
			freed += diskuse.RoundUp(size)
		}
	}
	return freed, stuck
}

// paths are the files there are of a space.
func (c *cache) paths(space string) []string {
	c.mu.Lock()
	defer c.mu.Unlock()
	var out []string
	for _, e := range c.entries {
		if e.space == space {
			out = append(out, e.path)
		}
	}
	slices.Sort(out)
	return out
}

// keepOnly lets files of a space go that have another content than now says for
// their path, "" for none. Paths that now does not name are left.
func (c *cache) keepOnly(ctx context.Context, space string, now map[string]string) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	var out []string
	for rel, blob := range now {
		if e := c.entries[assetKey(space, rel)]; e != nil && e.blob != blob {
			out = append(out, assetKey(space, rel))
		}
	}
	_, _, err := c.dropLocked(ctx, out) // (one that cannot be deleted is another content, and is not to be shown)
	return err
}

// forget lets everything of a space go. The files go first: as long as one
// cannot be deleted, the entries say that there is something left.
func (c *cache) forget(ctx context.Context, space string) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	var keys []string
	others := map[string]bool{}
	for k, e := range c.entries {
		if e.space == space {
			keys = append(keys, k)
		} else {
			others[e.blob] = true
		}
	}
	for _, k := range keys {
		if blob := c.entries[k].blob; !others[blob] {
			if err := c.remove(c.file(blob)); err != nil {
				return err
			}
		}
	}
	_, _, err := c.dropLocked(ctx, keys)
	return err
}

// backend is the attachments of one copy, as its space asks for them.
type backend struct {
	s         *Service
	a         *account
	id, space string

	mu      sync.Mutex
	waiting map[string][]chan error
	running bool
	none    map[string]absent // what the server did not have
}

// absent is when a file was not on the server, and at which commit of its.
type absent struct {
	at     time.Time
	shared string
}

// absentFor is how long the server is taken at its word that it does not have a
// file: somebody may add it.
const absentFor = 5 * time.Minute

func (b *backend) Lookup(rel string) (space.AssetInfo, bool) {
	e, ok := b.a.cache.lookup(b.space, rel)
	return space.AssetInfo{ID: e.blob, Size: e.size}, ok
}

// Unknown: a file that was not fetched may well exist.
func (b *backend) Unknown(rel string) bool {
	b.mu.Lock()
	no, ok := b.none[rel]
	b.mu.Unlock()
	if !ok {
		return true
	}
	r, _ := b.s.row(b.id)
	age := b.s.now().Sub(no.at)
	return age < 0 || age >= absentFor || r.Shared != no.shared
}

// Direct: what is added here goes into the copy's own folder first.
func (b *backend) Direct() bool { return false }

func (b *backend) Put(context.Context, []space.AssetFile, gitstore.Identity, gitstore.Identity) error {
	return errors.New("a copy keeps new attachments with its pages until they are sent")
}

func (b *backend) Open(ctx context.Context, rel string) (*os.File, space.AssetInfo, error) {
	for try := 0; ; try++ {
		if f, e, ok := b.a.cache.open(ctx, b.space, rel); ok {
			return f, space.AssetInfo{ID: e.blob, Size: e.size}, nil
		}
		if try > 2 { // (all of them may just have been removed)
			return nil, space.AssetInfo{}, &space.NotCachedError{Err: errors.New("the file is gone from the cache already")}
		}
		if err := b.fetch(ctx, rel); err != nil {
			if errors.Is(err, space.ErrNotFound) {
				return nil, space.AssetInfo{}, err
			}
			return nil, space.AssetInfo{}, &space.NotCachedError{Err: err}
		}
	}
}

// fetch has the file brought from the server. Whoever asks while a request is
// on its way shares the next one, so a page of many pictures makes few.
func (b *backend) fetch(ctx context.Context, rel string) error {
	done := make(chan error, 1)
	b.mu.Lock()
	if b.waiting == nil {
		b.waiting = map[string][]chan error{}
	}
	b.waiting[rel] = append(b.waiting[rel], done)
	lead := !b.running
	b.running = true
	b.mu.Unlock()
	if lead {
		if err := b.start(); err != nil {
			b.mu.Lock()
			for _, ws := range b.waiting {
				for _, w := range ws {
					w <- err
				}
			}
			b.running, b.waiting = false, nil
			b.mu.Unlock()
		}
	}
	select {
	case err := <-done:
		return err
	case <-ctx.Done():
		return ctx.Err()
	}
}

// start has lead run beside, as work that a pause ends.
func (b *backend) start() error {
	ctx, done, err := b.s.begin(b.a.work)
	if err != nil {
		return err
	}
	if !b.s.spawnFor(b.a, func() { defer done(); b.lead(ctx) }) {
		done()
		return ErrClosed
	}
	return nil
}

func (b *backend) lead(ctx context.Context) {
	for {
		b.mu.Lock()
		batch := map[string][]chan error{}
		for rel, w := range b.waiting {
			if len(batch) == MaxFiles {
				break
			}
			batch[rel] = w
			delete(b.waiting, rel)
		}
		if len(batch) == 0 {
			b.running = false
			b.mu.Unlock()
			return
		}
		b.mu.Unlock()
		b.get(ctx, batch)
	}
}

// get fetches one batch and tells who waits for each file as it comes.
func (b *backend) get(ctx context.Context, batch map[string][]chan error) {
	tell := func(rel string, err error) {
		for _, w := range batch[rel] {
			w <- err
		}
		delete(batch, rel)
	}
	var shared string
	came := 0
	ask := func() error {
		paths := slices.Sorted(maps.Keys(batch))
		r, ok := b.s.row(b.id)
		cred := b.s.credOf(r)
		if !ok || cred == nil || cred.Ended {
			return errors.New("the account has no sign-in")
		}
		if b.s.low() {
			return ErrDiskFull
		}
		shared, came = r.Shared, 0
		taken := b.taken()
		return cred.up.Files(ctx, b.space, paths, func(rel string, size int64, r io.Reader) error {
			came++
			if b.going() {
				return ErrNoCopy // turned off meanwhile
			}
			b.s.at("attachment coming")
			err := b.a.cache.put(ctx, b.space, rel, size, r, b.going)
			if errors.Is(err, ErrNoCopy) {
				return err
			}
			b.s.at("attachment here")
			if err == nil && b.taken() != taken && !b.still(ctx, rel) {
				return nil // asked for again
			}
			tell(rel, err)
			return nil
		})
	}
	err := ask()
	for err == nil && came > 0 && len(batch) > 0 {
		// An answer holds only so many bytes: what is not in it may have had no
		// room. In one that brings nothing it is not there.
		err = ask()
	}
	for _, rel := range slices.Collect(maps.Keys(batch)) {
		if err == nil {
			// Asked for, and the whole answer came without it.
			b.mu.Lock()
			if b.none == nil {
				b.none = map[string]absent{}
			}
			b.none[rel] = absent{b.s.now(), shared}
			b.mu.Unlock()
			tell(rel, space.ErrNotFound)
			continue
		}
		tell(rel, err)
	}
}

// taken is how often something of the server's was taken into the copy.
func (b *backend) taken() int {
	b.s.mu.Lock()
	defer b.s.mu.Unlock()
	if c := b.s.copies[b.id]; c != nil {
		return c.taken
	}
	return 0
}

// still says whether a file that came is in the cache after a look at what the
// space has there now: it was asked for before something else was taken in.
func (b *backend) still(ctx context.Context, rel string) bool {
	r, _ := b.s.row(b.id)
	st, done := b.s.store(b.id)
	defer done()
	if err := b.s.dropOld(ctx, r, st); err != nil {
		b.s.log.Warn("the attachments that are kept could not be compared with the space", "space", b.id, "error", err)
	}
	_, ok := b.a.cache.lookup(b.space, rel)
	return ok
}

// going says whether the copy is gone, or on its way out.
func (b *backend) going() bool {
	r, ok := b.s.row(b.id)
	return !ok || r.Removing != ""
}

// keepSent keeps the attachments of a change that the server has taken: the
// space lets go of them with the answer, and they are wanted here still.
func (p *pass) keepSent(ctx context.Context, snd *sendRow) {
	for _, f := range snd.Files {
		rel, ok := strings.CutPrefix(f.Path, space.AssetsDir+"/")
		if !ok || f.SHA256 == "" {
			continue
		}
		rc := p.blob(ctx, f.Blob)
		if err := p.a.cache.put(ctx, p.r.Space, rel, f.Size, rc, nil); err != nil {
			p.s.log.Warn("an attachment that was sent is not kept on this device", "error", err)
		}
		rc.Close()
	}
}
