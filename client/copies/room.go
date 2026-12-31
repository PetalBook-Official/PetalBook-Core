package copies

import (
	"context"
	"errors"

	"petalbook.app/core/client/diskuse"
)

// How much room the attachments take that were fetched, and the removal of all of them
// by hand. They are on the server too, so what goes is fetched again when somebody opens
// it. Those that the limit does not touch stay here as well (stayingSpaces).

// FreeDisk is how many bytes this account may still write where dir is.
func FreeDisk(dir string) (int64, error) {
	_, free, err := diskuse.Device(dir)
	return free, err
}

// Watcher is told which space has something else on the disk. It is called with locks
// held, so it only takes note.
type Watcher struct {
	// Changed: something was written in a copy, or taken in, or it is new. Going: its
	// folder is about to be deleted. Gone: it is.
	Changed, Going, Gone func(id string)
}

func tellOf(f func(string), id string) {
	if f != nil {
		f(id)
	}
}

// AttachmentRoom is what the fetched attachments of an account take on the disk, by
// their lengths.
type AttachmentRoom struct {
	// Bytes counts a content once that several files have. Removable is how much of it
	// RemoveAttachments would free, as far as is known without a look at the disk.
	Bytes, Removable int64
	// Limit is what the least recently used go above, 0 for none, and KeepDays after how
	// many days one goes that nobody opens, 0 for never.
	Limit    int64
	KeepDays int
	// Spaces is what those of each space take, by its id on the server.
	Spaces map[string]int64
}

// Attachments says what the fetched attachments of an account take. It is from memory
// and waits for nothing. False when there is no such account.
func (s *Service) Attachments(account string) (AttachmentRoom, bool) {
	s.mu.Lock()
	a := s.accounts[account]
	stay := map[string]bool{}
	for _, c := range s.copies {
		if c.Account == account && (c.Gone.held() || c.Unsent > 0 || c.sending || c.uncounted || c.Aside.New > 0 || len(c.Aside.Days) > 0) {
			stay[c.Space] = true
		}
	}
	s.mu.Unlock()
	if a == nil {
		return AttachmentRoom{}, false
	}
	return a.cache.room(stay), true
}

func (c *cache) room(stay map[string]bool) AttachmentRoom {
	c.mu.Lock()
	defer c.mu.Unlock()
	out := AttachmentRoom{Limit: c.limit, KeepDays: c.days, Spaces: map[string]int64{}}
	stays := make(map[string]bool, len(c.entries)) // by content
	for _, e := range c.entries {
		n := diskuse.RoundUp(e.size)
		out.Spaces[e.space] += n
		was, seen := stays[e.blob]
		if !seen {
			out.Bytes += n
			out.Removable += n
		}
		if stay[e.space] && !was {
			out.Removable -= n
		}
		stays[e.blob] = was || stay[e.space]
	}
	return out
}

// RemoveAttachments lets go of all fetched attachments of an account but those of a
// copy with something that is not sent, or that the server may have no more. What was
// fetched or read since it began stays too: somebody looks at it. It says how much is
// free now and how much is left, needs no network, and stops with a pause. Cut off, it
// has removed a part, and the next one goes on. It is an error when a file could not be
// deleted; the others are gone then.
func (s *Service) RemoveAttachments(ctx context.Context, account string) (freed, kept int64, err error) {
	ctx, done, err := s.begin(ctx)
	if err != nil {
		return 0, 0, err
	}
	defer done()
	s.mu.Lock()
	a := s.accounts[account]
	if a == nil || a.gone {
		s.mu.Unlock()
		return 0, 0, ErrNoAccount
	}
	a.busy.Add(1)
	s.mu.Unlock()
	defer a.busy.Done()
	freed, err = a.cache.clear(ctx)
	return freed, a.cache.room(nil).Bytes, stopped(ctx, err)
}

// clearBatch is how many files go at once: whoever wants to read one waits as long.
const clearBatch = 200

// clear lets all go that may.
func (c *cache) clear(ctx context.Context) (freed int64, err error) {
	var stuck error
	c.mu.Lock()
	began := c.tickLocked()
	of := map[string][]string{}
	for k, e := range c.entries {
		of[e.space] = append(of[e.space], k)
	}
	c.mu.Unlock()
	for space, keys := range of {
		for len(keys) > 0 {
			if err := ctx.Err(); err != nil {
				return freed, err
			}
			// Asked right before each part goes: something may be written in the space.
			if c.staying(ctx, map[string]bool{space: true})[space] {
				break
			}
			c.at("attachments: asked")
			some := keys[:min(len(keys), clearBatch)]
			keys = keys[len(some):]
			n, err := c.clearSome(ctx, some, func(e *cached) bool { return !e.used.After(began) })
			freed += n
			if errors.Is(err, errNotDeleted) {
				stuck = err
			} else if err != nil {
				return freed, err
			}
		}
	}
	return freed, stuck
}

func (c *cache) clearSome(ctx context.Context, keys []string, may func(*cached) bool) (freed int64, err error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	var out []string
	for _, k := range keys {
		if e := c.entries[k]; e != nil && may(e) {
			out = append(out, k)
		}
	}
	return c.makeRoomLocked(ctx, out)
}

// makeRoomLocked is letGoLocked, on a full disk too.
func (c *cache) makeRoomLocked(ctx context.Context, out []string) (freed int64, err error) {
	freed, err = c.letGoLocked(ctx, out)
	if err == nil || errors.Is(err, errNotDeleted) || ctx.Err() != nil {
		return freed, err
	}
	// On a full disk no row can be deleted. The files first, then, which makes room: a
	// row without its file is only one that is fetched again.
	freed, _ = c.unlinkLocked(out)
	more, err := c.letGoLocked(ctx, out)
	return freed + more, err
}

// Making says whether a first copy is being made at this moment. One that waits for
// its turn or for a network is not.
func (s *Service) Making() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, a := range s.accounts {
		if len(a.first) > 0 {
			return true
		}
	}
	return false
}
