package localapi

import (
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"io/fs"
)

// fileTag is the entity tag of a file of the space's own folder: from its
// size, the time it was last written and which file it is, so nothing of it is
// read. A client needs one to go on with a download that was cut: it does not
// trust the date of a file made less than a minute ago. The figures go in as a
// digest: an inode is nobody's business.
func fileTag(st fs.FileInfo) string {
	var b [24]byte
	binary.BigEndian.PutUint64(b[0:], uint64(st.Size()))
	binary.BigEndian.PutUint64(b[8:], uint64(st.ModTime().UnixNano()))
	binary.BigEndian.PutUint64(b[16:], inodeOf(st))
	sum := sha256.Sum256(b[:])
	return "f-" + hex.EncodeToString(sum[:12])
}
