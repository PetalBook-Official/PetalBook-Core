package copies

import (
	"testing"

	"petalbook.app/core/client/spaces"
	"petalbook.app/core/engine/gitstore"
	"petalbook.app/core/engine/space"
)

// The store that keeps a copy is made for its space; whatever else the service
// asks a copy is asked of one that only looks, since the space may be open.
func TestOnlyTheSpaceHasAStoreThatWrites(t *testing.T) {
	t.Parallel()
	var looks []bool
	s := &Service{opt: Options{Layout: spaces.Layout{Dir: t.TempDir()}, Stores: func(_, _, _ string, look bool) gitstore.Store {
		looks = append(looks, look)
		return nil
	}}}
	_, done := s.store("one")
	done()
	var o space.Options
	s.OpenOptions(spaces.Entry{ID: "one", Account: "ann"}, &o)
	if len(looks) != 2 || !looks[0] || looks[1] {
		t.Fatalf("looks: %v", looks)
	}
}
