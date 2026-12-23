package main

import (
	"bytes"
	"testing"

	"petalbook.app/core/internal/thirdparty"
)

func TestLicensesPrintsTheTextsOfWhatIsBuiltIn(t *testing.T) {
	root := newRoot()
	var out bytes.Buffer
	root.SetOut(&out)
	root.SetArgs([]string{"licenses"})
	if err := root.Execute(); err != nil {
		t.Fatal(err)
	}
	if out.String() != thirdparty.Text || len(thirdparty.Text) == 0 {
		t.Errorf("printed %d bytes of %d", out.Len(), len(thirdparty.Text))
	}
}
