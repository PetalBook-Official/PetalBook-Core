package localapi

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"strings"
	"testing"

	"petalbook.app/core/engine/index"
)

// A zip of pages as PetalBook exports them is imported through the route: the
// pages get new ids, and the links between them, in the real form, follow.
func TestImportZipKeepsLinksBetweenPagesWorking(t *testing.T) {
	t.Parallel()
	w := newAttachmentsWorld(t, map[string]string{"seed.txt": "x"})
	const idA, idB, idC = "01JD3K8Q7Z", "01JD3K8Q80", "01JD3K8Q81"
	files := []struct{ name, data string }{
		{"写作基础.md", "---\nid: " + idA + "\ntitle: 写作基础\n---\nTo [Beta](Notes/Beta.md#top \"" + idB + "\"), [out](Gone.md \"" + idC + "\") and [web](https://x.test/a.md \"" + idB + "\").\n"},
		{"Notes/Beta.md", "---\nid: " + idB + "\ntitle: Beta\n---\nBack to [写作基础](../写作基础.md \"" + idA + "\").\n"},
	}
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for _, f := range files {
		fw, _ := zw.Create(f.name)
		fw.Write([]byte(f.data))
	}
	zw.Close()
	rec := send(t, w.l, "POST", w.base+"/import?folder=In", "application/octet-stream", buf.Bytes())
	if rec.Code != 200 {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	res, err := w.sp.List(index.Query{Recursive: true, Limit: 50})
	if err != nil || len(res.Items) != 2 {
		t.Fatalf("%+v %v", res, err)
	}
	byTitle := map[string]string{}
	for _, it := range res.Items {
		byTitle[it.Title] = it.ID
		if it.ID == idA || it.ID == idB {
			t.Fatalf("an old id was kept: %s", it.ID)
		}
	}
	a, _ := w.sp.Get(byTitle["写作基础"])
	b, _ := w.sp.Get(byTitle["Beta"])
	if !strings.Contains(a.Body, "(Notes/Beta.md#top \""+b.ID+"\")") || !strings.Contains(b.Body, "(../写作基础.md \""+a.ID+"\")") {
		t.Fatalf("%q %q", a.Body, b.Body)
	}
	if !strings.Contains(a.Body, "(Gone.md \""+idC+"\")") || !strings.Contains(a.Body, "(https://x.test/a.md \""+idB+"\")") {
		t.Fatalf("other links changed: %q", a.Body)
	}
	_, items, _, err := w.sp.Checks("broken_link", "")
	if err != nil || len(items) != 1 {
		t.Fatalf("only the link out of the import is broken: %+v %v", items, err)
	}
	var out map[string]any
	json.Unmarshal(rec.Body.Bytes(), &out)
	if bl, _, _, err := w.sp.Backlinks(b.ID, ""); err != nil || len(bl) != 1 {
		t.Fatalf("%+v %v", bl, err)
	}
}
