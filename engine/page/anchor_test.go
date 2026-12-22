package page

import "testing"

// A field whose value (or key) others stand for with an alias can be taken out
// or changed: the others keep what they were.
func TestSetMetaWithoutTheFieldOfAnAnchor(t *testing.T) {
	t.Parallel()
	for _, c := range []struct{ header, field string }{
		{"a: &x 1\nb: *x\nc: *x\n", "a"},
		{"&k a: 1\nb: *k\n", "a"},
		{"a:\n  in: &x [1, 2]\nb: *x\nc: [*x]\n", "a"},
		{"a: &x {p: &y 1, q: 2}\nb: {<<: *x, r: 3}\nc: *y\n", "a"},
		{"a: &x 1\nb: *x\nd: &x 2\nc: *x\n", "a"},
		{"a: &x 1\nb: *x\nc: &y [*x]\nd: *y\n", "c"},
	} {
		for _, change := range []bool{false, true} {
			d := Parse([]byte("---\nid: AAAAAAAAA1\n" + c.header + "---\nbody\n"))
			if p := d.Problems(); len(p) != 0 {
				t.Fatalf("%q: %v", c.header, p)
			}
			var want Meta
			for _, f := range d.Meta() {
				if f.Key == c.field {
					if !change {
						continue
					}
					f.Value = "changed"
				}
				want = append(want, f)
			}
			if err := d.SetMeta(want); err != nil {
				t.Fatal(err)
			}
			got := Parse(d.Bytes())
			if len(got.Problems()) != 0 || !MetaEqual(got.Meta(), want) {
				t.Errorf("%q without %s is %q: %v", c.header, c.field, d.Bytes(), got.Problems())
			}
		}
	}
}
