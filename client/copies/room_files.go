package copies

import (
	"context"
	"errors"
	"io/fs"
	"path/filepath"
	"time"

	"petalbook.app/core/engine/space"
)

// An attachment that is added to a copy without Git is a file of its folder until
// the server has it, and no other attachment is there: those of the server are in
// the cache. So the folders say how much waits, also after a start.

// ErrFilesFull: the attachments that are not sent yet take all the room that
// attachments may have on this device.
var ErrFilesFull = errors.New("the attachments that wait to be sent take all the room for attachments on this device")

// filesWaiting is how many bytes of attachments wait in the copies of an account.
func (s *Service) filesWaiting(account string) (n int64) {
	if s.opt.Stores == nil {
		return 0
	}
	var ids []string
	s.mu.Lock()
	for id, c := range s.copies {
		if c.Account == account {
			ids = append(ids, id)
		}
	}
	s.mu.Unlock()
	for _, id := range ids {
		filepath.WalkDir(filepath.Join(s.root(id), space.AssetsDir), func(_ string, d fs.DirEntry, err error) error {
			if err != nil || !d.Type().IsRegular() {
				return nil
			}
			if fi, err := d.Info(); err == nil {
				n += fi.Size()
			}
			return nil
		})
	}
	return n
}

// MayAdd says whether an attachment of size bytes may be added to a copy: nil, a
// *ReadOnlyError, a *space.FileTooLargeError with the limit the server gave,
// ErrDiskFull or ErrFilesFull. toWrite is how much is still to be written for it.
func (s *Service) MayAdd(ctx context.Context, id, name string, size, toWrite int64) error {
	if err := s.MayWrite(id); err != nil {
		return err
	}
	r, ok := s.row(id)
	if !ok {
		return ErrNoCopy
	}
	if r.MaxFile > 0 && size > r.MaxFile {
		r.MaxFile = s.limitNow(ctx, r)
	}
	if r.MaxFile > 0 && size > r.MaxFile {
		return &space.FileTooLargeError{Limit: r.MaxFile, Name: name}
	}
	if free, err := s.opt.FreeDisk(s.opt.Layout.Dir); err == nil && free-toWrite < lowDisk {
		return ErrDiskFull
	}
	if s.filesWaiting(r.Account)+size > s.opt.CacheLimit {
		return ErrFilesFull
	}
	return nil
}

// limitNow asks the server for its limit on a file, which may be another since it
// said it. Without a network the one that is known holds.
func (s *Service) limitNow(ctx context.Context, r row) int64 {
	cred := s.credOf(r)
	if cred == nil {
		return r.MaxFile
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	in, err := cred.up.Info(ctx, r.Space)
	if err != nil || in.MaxFile == r.MaxFile {
		return r.MaxFile
	}
	if err := s.update(ctx, r.ID, func(r *row) { r.MaxFile = in.MaxFile }, nil); err != nil {
		s.log.Warn("the server's limit on a file could not be noted", "error", err)
	}
	return in.MaxFile
}
