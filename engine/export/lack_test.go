package export

import (
	"os"
	"strings"
	"testing"
)

func TestLacksAreSaidInBothLanguages(t *testing.T) {
	lacks := []Lack{
		{Code: LackBucket, Path: "assets/a.png"}, {Code: LackName, Path: "assets/b"}, {Code: LackBucket, Path: "assets/c.png"},
		{Code: LackRepositoryList}, {Path: "assets/d"},
	}
	want := `The attachment repository could not be read in full, so attachments that are not listed here may be missing. Export again later.
附件仓库未能完整读取，可能还有未在此列出的附件缺失。请稍后重新导出。

The attachment bucket could not provide the file.
附件存储桶未能提供该文件。

assets/a.png
assets/c.png

The name of the file cannot be used in an archive.
该文件的名称无法用于压缩包。

assets/b

Not included for another reason:
因其他原因未包含：

assets/d
`
	if got := LackList(lacks, ""); got != want {
		t.Errorf("got\n%s", got)
	}
	for _, lang := range []string{"zh-TW", "zh-HK"} {
		if got := LackList(lacks, lang); !strings.Contains(got, "該檔案的名稱無法用於壓縮檔。") || strings.Contains(got, "该") {
			t.Errorf("%s: got\n%s", lang, got)
		}
	}
	if got := LackList(nil, ""); got != "" {
		t.Errorf("nothing lacking: %q", got)
	}
	for want, l := range map[string]Lack{
		"Team: assets/a.png: The attachment bucket could not provide the file.": {Code: LackBucket, Space: "Team", Path: "assets/a.png"},
		"12 more. NOT-INCLUDED.txt in the archive lists them all.":              {Code: LackMore, Count: 12},
		"a.md: assets/a.png": {Path: "a.md: assets/a.png"},
	} {
		if got := l.Line(); got != want {
			t.Errorf("%q, want %q", got, want)
		}
	}
}

// The web has the same codes and the same sentences.
func TestTheWebHasATextForEachCode(t *testing.T) {
	for _, lang := range []string{"en-US", "zh-CN", "zh-TW"} {
		b, err := os.ReadFile("../../web/src/i18n/myExports/" + lang + ".ts")
		if err != nil {
			t.Fatal(err)
		}
		words := string(b)
		for _, l := range lackTexts {
			text := l.en
			if lang != "en-US" {
				text = chineseOf(lang).codes[l.code]
			}
			if !strings.Contains(words, "    "+l.code+":") || !strings.Contains(words, "'"+text+"'") {
				t.Errorf("%s: %s differs or is missing", lang, l.code)
			}
		}
		for _, code := range []string{FailedFull, FailedNoPages, FailedNotFound, FailedForbidden, FailedDisabled, FailedCanceled, FailedInterrupted, FailedOther} {
			if !strings.Contains(words, "    "+code+": '") {
				t.Errorf("%s has no text for %s", lang, code)
			}
		}
	}
}
