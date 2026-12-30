package index

import (
	"fmt"
	"testing"

	"petalbook.app/core/internal/convert/converttest"
)

// The index is made of the pages, so one of another version is deleted and built anew.
// That needs another number for another schema: with the same one, an index on a device
// would have the tables from before.
func TestTheSchemaHasItsVersion(t *testing.T) {
	x := openIndex(t)
	converttest.Definition(t, x.wdb, fmt.Sprintf("testdata/index-v%d.sql", schemaVersion))
}
