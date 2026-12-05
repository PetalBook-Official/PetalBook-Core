// Package osfile reads and replaces files so that, on every platform, a file
// being read can be renamed over and removed meanwhile, as it can on Unix.
//
// On Windows that takes two things the os package does not do by itself: a
// file opened for reading must share delete access (os.Open shares only read
// and write, so a rename over the file or a removal of it fails while it is
// open), and a rename over a file must use POSIX semantics (os.Rename uses
// MoveFileEx, which fails with "Access is denied" while the file it replaces
// is open, even by a handle that shares delete). Elsewhere these are the os
// functions themselves.
package osfile
