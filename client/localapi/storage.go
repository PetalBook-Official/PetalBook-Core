package localapi

import (
	"context"
	"log/slog"
	"path/filepath"

	"petalbook.app/core/client/diskuse"
	"petalbook.app/core/client/spaces"
	"petalbook.app/core/engine/space"
)

// How much room an engine takes on the device (docs/api.md, "The room a device
// gives"). The numbers are from memory: no request waits for the disk.

// Storage is the answer to GET /api/storage.
type Storage struct {
	// Measured is when the oldest of the spaces' numbers was taken, in milliseconds
	// since 1970, 0 when there is none.
	Measured  int64 `json:"measured"`
	Measuring bool  `json:"measuring"`
	Base      int64 `json:"base"`
	// Attachments are those an account has fetched; not there in the local place.
	Attachments *StorageAttachments `json:"attachments,omitempty"`
	Spaces      []StorageSpace      `json:"spaces"`
}

// StorageAttachments are the fetched attachments of all spaces.
type StorageAttachments struct {
	Bytes     int64 `json:"bytes"`
	Removable int64 `json:"removable"`
	Limit     int64 `json:"limit"`
}

// StorageSpace is one space. What is not known is not there.
type StorageSpace struct {
	Space       string `json:"space"`
	Folder      bool   `json:"folder,omitempty"`
	Bytes       *int64 `json:"bytes,omitempty"`
	Attachments *int64 `json:"attachments,omitempty"`
	Versions    *int64 `json:"versions,omitempty"`
	OnlyHere    *int64 `json:"onlyHere,omitempty"`
}

// Add puts a space in, with the time of its measurement, 0 for none.
func (s *Storage) Add(sp StorageSpace, at int64) {
	if at != 0 && (s.Measured == 0 || at < s.Measured) {
		s.Measured = at
	}
	s.Spaces = append(s.Spaces, sp)
}

// DeviceRoom measures the spaces that are kept nowhere but here.
type DeviceRoom struct {
	*diskuse.Meter
	reg *spaces.Registry
}

// DeviceRoomOptions configure NewDeviceRoom.
type DeviceRoomOptions struct {
	Registry *spaces.Registry
	Layout   spaces.Layout
	Store    diskuse.Store
	// Base are the files directly in the data directory that belong to no space.
	Base   []string
	Busy   func() bool
	Logger *slog.Logger
}

// NewDeviceRoom has the numbers of the last run. Start begins to measure, and Close is
// called before the store and the spaces' folders are given up.
func NewDeviceRoom(ctx context.Context, o DeviceRoomOptions) *DeviceRoom {
	var base []diskuse.Folder
	for _, name := range o.Base {
		base = append(base, diskuse.Folder{Path: filepath.Join(o.Layout.Dir, name)})
	}
	s := &DeviceRoom{reg: o.Registry}
	s.Meter = diskuse.New(ctx, diskuse.Options{Store: o.Store, Base: base, Busy: o.Busy, Logger: o.Logger,
		Spaces: func() (ids []string) {
			for _, e := range o.Registry.List() {
				if measured(e) {
					ids = append(ids, e.ID)
				}
			}
			return ids
		},
		Parts: func(id string) diskuse.Parts {
			root, git := o.Layout.Root(spaces.Entry{ID: id}), filepath.Join(o.Layout.Root(spaces.Entry{ID: id}), ".git")
			return diskuse.Parts{
				Bytes:       []diskuse.Folder{{Path: root, Skip: []string{space.AssetsDir, ".git"}}, {Path: o.Layout.StateDir(id)}},
				Attachments: []diskuse.Folder{{Path: filepath.Join(root, space.AssetsDir), FilesOnly: true}},
				// One of the two: a repository, or what a device without Git keeps.
				Versions: []diskuse.Folder{{Path: git}, {Path: o.Layout.KeptDir(id)}},
			}
		}})
	return s
}

// measured says whether a space is in a folder of the engine's, and no copy of a
// server's space.
func measured(e spaces.Entry) bool { return e.Path == "" && !e.IsCopy() }

// Storage is the answer for a page, which has what may have changed measured now.
func (s *DeviceRoom) Storage() Storage {
	s.Check()
	rep := s.Look()
	out := Storage{Measuring: rep.Measuring, Base: rep.Base, Spaces: []StorageSpace{}}
	for _, e := range s.reg.List() {
		if e.IsCopy() {
			continue
		}
		sp := StorageSpace{Space: e.ID, Folder: e.Path != ""}
		size, ok := rep.Spaces[e.ID]
		if ok = ok && !sp.Folder; ok {
			sp.Bytes, sp.Attachments, sp.Versions = &size.Bytes, &size.Attachments, &size.Versions
		} else {
			size.At = 0
		}
		out.Add(sp, size.At)
	}
	return out
}

func (l *Local) storageRoutes() []localRoute {
	return []localRoute{
		{"GET", "/api/storage", localPerson, false, false, false, func(_ *Handlers, c *Call) { WriteJSON(c.W, 200, l.opt.Storage.Storage()) }},
	}
}

// leaves is called before a space goes: nothing walks through a folder that is deleted.
func (l *Local) leaves(id string) {
	if l.opt.Storage != nil {
		l.opt.Storage.Stop(id)
	}
}

// stays takes that back.
func (l *Local) stays(id string) {
	if l.opt.Storage != nil {
		l.opt.Storage.Mark(id)
	}
}
