package export

import (
	"fmt"
	"slices"
	"strings"

	"petalbook.app/core/engine/locale"
)

// Lack is one thing an export that somebody waits for in the background could
// not include (docs/api.md, "Why an export failed or lacks something"). The web
// says it in the language of the page from its code; Line is the same in English
// for whoever does not know the code, and LackList is the text for the zip, in
// English and Chinese.
type Lack struct {
	Code  string `json:"code"`
	Space string `json:"space,omitempty"` // its name, in an export of several
	Path  string `json:"path,omitempty"`  // of the attachment
	Count int    `json:"count,omitempty"` // of LackMore: how many
}

// The codes of a Lack. A line that none fits has the code "".
const (
	LackUnreadable         = "unreadable"          // a file that could not be read
	LackBucket             = "bucket"              // the bucket could not provide it
	LackRepository         = "repository"          // nor the attachment repository
	LackName               = "name"                // its name cannot be used in an archive
	LackRecycledBucket     = "recycled_bucket"     // in the bucket, of a space in the recycle bin
	LackRecycledRepository = "recycled_repository" // all those in the repository of such a space
	LackBucketList         = "bucket_list"         // the list of the bucket's files could not be read
	LackRepositoryList     = "repository_list"     // the repository could not be read in full
	LackNoFiles            = "no_files"            // the space had no files on the server when it was deleted
	LackMore               = "more"                // more lines than are kept
)

// The codes of why an export failed (errorCode).
const (
	FailedFull        = "exports_full"
	FailedNoPages     = "no_pages"
	FailedNotFound    = "not_found"
	FailedForbidden   = "export_forbidden"
	FailedDisabled    = "space_disabled"
	FailedCanceled    = "canceled"
	FailedInterrupted = "interrupted"
	FailedOther       = "failed"
)

// lackTexts are the sentences of the codes, in the order of the list in the zip.
var lackTexts = []struct{ code, en string }{
	{LackNoFiles, "The files of the space were no longer on the server when it was deleted, so there are none to export."},
	{LackRepositoryList, "The attachment repository could not be read in full, so attachments that are not listed here may be missing. Export again later."},
	{LackBucketList, "The list of files in the attachment bucket could not be read."},
	{LackRecycledRepository, "The attachments are in the attachment repository, which is not read for a space in the recycle bin. REMOTE.txt has its address."},
	{LackRecycledBucket, "The file is in the attachment bucket, which is not read for a space in the recycle bin."},
	{LackBucket, "The attachment bucket could not provide the file."},
	{LackRepository, "The attachment repository could not provide the file."},
	{LackName, "The name of the file cannot be used in an archive."},
	{LackUnreadable, "The file could not be read."},
}

// listTexts are the Chinese of the list in the zip: by the code of a lack, and
// the other headings of the list.
type listTexts struct {
	codes                       map[string]string
	other, unreadable, tooLarge string
}

// chineseOf is the Chinese that stands beside the English for a reader of lang.
func chineseOf(lang string) listTexts {
	if locale.ContentOf(lang) == locale.ZhTW {
		return listZhTW
	}
	return listZhCN
}

// Line is the lack in one English line.
func (l Lack) Line() string {
	if l.Code == LackMore {
		return fmt.Sprintf("%d more. %s in the archive lists them all.", l.Count, MissingFile)
	}
	parts := slices.DeleteFunc([]string{l.Space, l.Path}, func(s string) bool { return s == "" })
	for _, t := range lackTexts {
		if t.code == l.Code {
			parts = append(parts, t.en)
		}
	}
	return strings.Join(parts, ": ")
}

// LackList is the text of MissingFile for the folder of one space, in English and
// the Chinese of lang: the paths under each reason; "" when nothing is lacking.
func LackList(lacks []Lack, lang string) string {
	var b strings.Builder
	zh := chineseOf(lang)
	part := func(en, zh, code string) {
		found := false
		var paths []string
		for _, l := range lacks {
			if l.Code == code {
				found = true
				if l.Path != "" {
					paths = append(paths, l.Path)
				}
			}
		}
		if found {
			listPart(&b, en, zh, paths)
		}
	}
	for _, t := range lackTexts {
		part(t.en, zh.codes[t.code], t.code)
	}
	part("Not included for another reason:", zh.other, "")
	return b.String()
}

// listPart adds a reason in both languages, and what it is about, to such a list.
func listPart(b *strings.Builder, en, zh string, files []string) {
	if b.Len() > 0 {
		b.WriteString("\n")
	}
	b.WriteString(en + "\n" + zh + "\n")
	if len(files) > 0 {
		b.WriteString("\n" + strings.Join(files, "\n") + "\n")
	}
}
