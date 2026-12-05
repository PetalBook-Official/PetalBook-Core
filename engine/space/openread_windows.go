package space

import (
	"os"

	"petalbook.app/core/internal/osfile"
)

// openRead opens the file at name for reading so that others may rename over
// it and remove it while it is open, as they may elsewhere: os.Open does not
// share delete access on Windows, so a save or a removal of a file being
// served would fail. A link at name is opened itself, not followed, so it is
// no regular file and the caller refuses it.
func openRead(name string) (*os.File, error) { return osfile.OpenNoFollow(name) }
