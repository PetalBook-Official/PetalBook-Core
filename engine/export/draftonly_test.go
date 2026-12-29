package export

import (
	"strings"
	"testing"
)

// An attachment no saved page refers to (it was added to a draft that is not
// saved, say) is in no export, and one a saved page refers to is in all of them.
func TestAnAttachmentOnlyADraftHasIsInNoExport(t *testing.T) {
	sp := openSpace(t)
	p := newPage(t, sp, "Docs", "Plan", "x")
	saved := asset(t, sp, p, "saved.png", append([]byte{}, append(png, "SAVED"...)...))
	unsaved := asset(t, sp, p, "secret.png", append([]byte{}, append(png, "DRAFT"...)...))
	p = withBody(t, sp, p, "![a](/"+saved+")\n")
	if err := sp.Flush(); err != nil {
		t.Fatal(err)
	}
	for name, req := range map[string]Request{
		"page md":     {Page: p.ID, Format: Markdown},
		"page html":   {Page: p.ID, Format: HTML},
		"folder md":   {Folder: "Docs", Format: Markdown},
		"folder site": {Folder: "Docs", Format: Site},
		"space md":    {Format: Markdown},
		"space site":  {Format: Site},
	} {
		t.Run(name, func(t *testing.T) {
			ex, data := run(t, sp, req, Limits{})
			if ex.Type == "text/html" {
				if strings.Count(string(data), "data:image/png") != 1 {
					t.Fatal("the page should hold the saved picture alone")
				}
				return
			}
			files, names, _ := unzip(t, data)
			var all strings.Builder
			for _, c := range files {
				all.WriteString(c)
			}
			if !strings.Contains(all.String(), "SAVED") {
				t.Errorf("the saved attachment is missing: %v", names)
			}
			if strings.Contains(all.String(), "DRAFT") || strings.Contains(strings.Join(names, "\n"), "secret") || strings.Contains(all.String(), unsaved) {
				t.Errorf("the attachment of a draft is in it: %v", names)
			}
		})
	}
}
