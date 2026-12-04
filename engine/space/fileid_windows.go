package space

import (
	"io/fs"
	"syscall"
)

// fileID is the volume serial number and file index of the file at path,
// which stay with it through a rename, as a device and inode do elsewhere;
// ok is false when they cannot be read. The Lstat that gave fi does not carry
// them on Windows, so the file is opened for them: with backup semantics,
// without which a folder cannot be opened at all, and without following a
// link, as Lstat does not. No access to the content is asked for, and others
// may read, write, rename or delete the file meanwhile.
func fileID(path string, _ fs.FileInfo) (dev, ino uint64, ok bool) {
	p, err := syscall.UTF16PtrFromString(path)
	if err != nil {
		return 0, 0, false
	}
	h, err := syscall.CreateFile(p, 0,
		syscall.FILE_SHARE_READ|syscall.FILE_SHARE_WRITE|syscall.FILE_SHARE_DELETE,
		nil, syscall.OPEN_EXISTING,
		syscall.FILE_FLAG_BACKUP_SEMANTICS|syscall.FILE_FLAG_OPEN_REPARSE_POINT, 0)
	if err != nil {
		return 0, 0, false
	}
	defer syscall.CloseHandle(h)
	var d syscall.ByHandleFileInformation
	if err := syscall.GetFileInformationByHandle(h, &d); err != nil {
		return 0, 0, false
	}
	ino = uint64(d.FileIndexHigh)<<32 | uint64(d.FileIndexLow)
	if ino == 0 {
		return 0, 0, false
	}
	return uint64(d.VolumeSerialNumber), ino, true
}
