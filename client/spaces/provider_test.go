package spaces_test

import (
	"context"
	"errors"
	"testing"

	"petalbook.app/core/client/spaces"
	"petalbook.app/core/engine/space"
)

func TestFixedProviderIsOneAlwaysOpenPersonalSpace(t *testing.T) {
	sp := new(space.Space)
	p := spaces.NewFixed("default", sp, "Inbox")
	got, rel, err := p.Acquire(context.Background(), "default")
	if err != nil || got != sp {
		t.Fatalf("%v %v", got, err)
	}
	rel()
	if _, _, err := p.Acquire(context.Background(), "other"); !errors.Is(err, spaces.ErrNotFound) {
		t.Fatalf("err = %v", err)
	}
	if _, ok := p.Get("other"); ok {
		t.Fatal("found another space")
	}
	if l := p.List(); len(l) != 1 || l[0].ID != "default" || !l[0].Personal || l[0].Sync != "local" || l[0].Inbox != "Inbox" {
		t.Fatalf("list: %+v", l)
	}
}
