package diskuse

import "golang.org/x/sys/windows"

// Device is the size of the disk that dir is on, and how many bytes this account may
// still write there.
func Device(dir string) (total, free int64, err error) {
	p, err := windows.UTF16PtrFromString(dir)
	if err != nil {
		return 0, 0, err
	}
	var mayWrite, all, left uint64
	if err := windows.GetDiskFreeSpaceEx(p, &mayWrite, &all, &left); err != nil {
		return 0, 0, err
	}
	return int64(min(all, 1<<62)), int64(min(mayWrite, 1<<62)), nil
}
