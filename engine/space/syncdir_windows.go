package space

// syncDir does nothing on Windows. A folder cannot be synced there: Sync on a
// handle to one fails with "Access is denied", and Windows has no call that
// flushes a folder's entries alone. NTFS journals its metadata itself, and
// SQLite, Go's own tools and other storage engines skip the folder sync on
// Windows for the same reason.
func syncDir(string) error { return nil }
