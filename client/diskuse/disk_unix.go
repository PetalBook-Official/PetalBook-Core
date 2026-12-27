//go:build linux || darwin

package diskuse

import "golang.org/x/sys/unix"

// Device is the size of the disk that dir is on, and how many bytes this account may
// still write there.
func Device(dir string) (total, free int64, err error) {
	var st unix.Statfs_t
	if err := unix.Statfs(dir, &st); err != nil {
		return 0, 0, err
	}
	return int64(st.Blocks) * int64(st.Bsize), int64(st.Bavail) * int64(st.Bsize), nil
}
