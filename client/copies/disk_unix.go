//go:build linux || darwin

package copies

import "golang.org/x/sys/unix"

// freeDisk is how many bytes this account may still write where dir is.
func freeDisk(dir string) (int64, error) {
	var st unix.Statfs_t
	if err := unix.Statfs(dir, &st); err != nil {
		return 0, err
	}
	return int64(st.Bavail) * int64(st.Bsize), nil
}
