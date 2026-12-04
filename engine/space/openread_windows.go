package space

import (
	"os"
	"path/filepath"
)

// openRead opens the file at name for reading so that others may rename over
// it and remove it while it is open, as they may elsewhere. os.Open does not
// allow that on Windows (it does not share delete access), so a save or a
// removal of a file being served would fail; a file opened through os.Root
// shares it.
func openRead(name string) (*os.File, error) {
	return os.OpenInRoot(filepath.Dir(name), filepath.Base(name))
}
