package localapi

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"petalbook.app/core/engine/filetypes"
	"petalbook.app/core/engine/page"
	"petalbook.app/core/engine/space"
)

// unread fails the test when the body of a refused upload is read.
type unread struct{ t *testing.T }

func (u unread) Read([]byte) (int, error) {
	u.t.Error("the body was read")
	return 0, http.ErrBodyReadAfterClose
}

func TestARefusedTypeIsNotRead(t *testing.T) {
	t.Parallel()
	var asked []string
	l := local(t, LocalOptions{MaxUpload: 8, AttachmentTypes: func(_ context.Context, id, name string) []string {
		asked = append(asked, id+" "+name)
		return []string{filetypes.AtShown}
	}})
	sp := l.opt.Space
	p, err := sp.Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: "Doc"}}, Body: "x\n"})
	if err != nil {
		t.Fatal(err)
	}
	// Also a file that is too large: the type is judged first.
	w := upload(t, l, p.ID, "report.DOCX", unread{t}, 100)
	var body ErrorBody
	if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if w.Code != 415 || body.Error != "file_type_not_allowed" || body.Name != "report.DOCX" || body.Type == nil || *body.Type != "docx" || len(body.Allowed) != 18 {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	if w := upload(t, l, p.ID, "Makefile", unread{t}, 4); w.Code != 415 || !strings.Contains(w.Body.String(), `"type":""`) {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	nothingStored(t, sp)
	if w := upload(t, l, p.ID, "a.png", strings.NewReader("png"), 3); w.Code != 201 {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	if len(asked) != 3 || asked[0] != "default report.DOCX" {
		t.Errorf("asked %q", asked)
	}
}

// The engine alone has no rule: there is nobody else whose order it would be.
func TestTheEngineHasNoRule(t *testing.T) {
	t.Parallel()
	l := local(t, LocalOptions{})
	p, err := l.opt.Space.Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: "Doc"}}, Body: "x\n"})
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"a.exe", "Makefile", "a.docx"} {
		if w := upload(t, l, p.ID, name, strings.NewReader("x"), 1); w.Code != 201 {
			t.Errorf("%s: %d %s", name, w.Code, w.Body)
		}
	}
	if _, body, _ := get(t, l, "/api/spaces"); strings.Contains(body, "attachmentTypes") {
		t.Errorf("%s", body)
	}
}

func TestAnImportLeavesTypesOut(t *testing.T) {
	t.Parallel()
	l := local(t, LocalOptions{AttachmentTypes: func(context.Context, string, string) []string { return []string{filetypes.AtShown} }})
	data := zipFile(t, "a.md", "[r](report.docx) ![p](p.png)\n", "report.docx", "doc", "p.png", "png")
	w := httptest.NewRecorder()
	l.ServeHTTP(w, writeReq("POST", zipTo, "a", fileType, data))
	var got struct {
		Pages, Files int
		Skipped      []struct{ Path, Code string }
		RefusedTypes map[string]int
	}
	if err := json.Unmarshal(w.Body.Bytes(), &got); err != nil || w.Code != 200 {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	if got.Pages != 1 || got.Files != 1 || len(got.Skipped) != 1 || got.Skipped[0].Code != "file_type_not_allowed" || got.RefusedTypes["docx"] != 1 {
		t.Errorf("%+v", got)
	}
}

// Every type a page can show is sent to be shown, and no other.
func TestShownTypesAreSentInline(t *testing.T) {
	for _, ext := range filetypes.Expand([]string{filetypes.AtShown}) {
		if !fileInline("assets/a/x." + strings.ToUpper(ext)) {
			t.Errorf("%s is downloaded", ext)
		}
	}
	for _, ext := range []string{"docx", "md", "csv", "aac", "flac", "opus", "m4v", "heic", "html", ""} {
		if fileInline("assets/a/x." + ext) {
			t.Errorf("%q is shown", ext)
		}
	}
}

func zipFile(t *testing.T, files ...string) string {
	t.Helper()
	var buf bytes.Buffer
	zw := zip.NewWriter(&buf)
	for i := 0; i+1 < len(files); i += 2 {
		w, err := zw.Create(files[i])
		if err != nil {
			t.Fatal(err)
		}
		w.Write([]byte(files[i+1]))
	}
	if err := zw.Close(); err != nil {
		t.Fatal(err)
	}
	return buf.String()
}

// A file whose content is certainly not what its extension says is refused where types are named.
func TestContentOfAnotherTypeIsRefused(t *testing.T) {
	t.Parallel()
	rule := []string{filetypes.AtShown}
	l := local(t, LocalOptions{AttachmentTypes: func(context.Context, string, string) []string { return rule }})
	sp := l.opt.Space
	p, err := sp.Create(space.Author{}, space.CreateInput{Meta: page.Meta{{Key: "title", Value: "Doc"}}, Body: "x\n"})
	if err != nil {
		t.Fatal(err)
	}
	const archive = "PK\x03\x04 the rest"
	w := upload(t, l, p.ID, "photo.png", strings.NewReader(archive), int64(len(archive)))
	var body ErrorBody
	if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
		t.Fatal(err)
	}
	if w.Code != 415 || body.Error != "file_content_mismatch" || body.Name != "photo.png" || body.Type == nil || *body.Type != "png" || body.Allowed != nil {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	nothingStored(t, sp)
	// An import leaves it out and says so.
	in := httptest.NewRecorder()
	l.ServeHTTP(in, writeReq("POST", zipTo, "a", fileType, zipFile(t, "a.md", "![p](p.png) ![q](q.png)\n", "p.png", archive, "q.png", "png")))
	if s := in.Body.String(); in.Code != 200 || !strings.Contains(s, `"files":1`) || !strings.Contains(s, `"file_content_mismatch"`) || strings.Contains(s, "refusedTypes") {
		t.Errorf("%d %s", in.Code, s)
	}
	rule = []string{filetypes.All}
	if w := upload(t, l, p.ID, "photo.png", strings.NewReader(archive), int64(len(archive))); w.Code != 201 {
		t.Errorf("%d %s", w.Code, w.Body)
	}
}
