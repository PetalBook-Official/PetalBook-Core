package space

import (
	"bytes"
	"errors"
	"image"
	"image/color"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"petalbook.app/core/engine/images"
)

func iconPNG(t *testing.T, c color.NRGBA) []byte {
	t.Helper()
	m := image.NewNRGBA(image.Rect(0, 0, 40, 30))
	for i := 0; i < len(m.Pix); i += 4 {
		m.Pix[i], m.Pix[i+1], m.Pix[i+2], m.Pix[i+3] = c.R, c.G, c.B, c.A
	}
	var b bytes.Buffer
	if err := png.Encode(&b, m); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

func iconYML(t *testing.T, s *Space) string {
	t.Helper()
	data, err := os.ReadFile(filepath.Join(s.Root(), ".petalbook", "space.yml"))
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}

func inHead(t *testing.T, s *Space) string {
	t.Helper()
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	return git(t, s.Root(), "ls-tree", "-r", "--name-only", "HEAD")
}

func TestIconEmojiAndNameAreKeptInSpaceYML(t *testing.T) {
	t.Parallel()
	s := open(t)
	if err := s.SetName(Author{}, "Garden notes"); err != nil {
		t.Fatal(err)
	}
	if !s.Icon().None() {
		t.Fatalf("a new space has the icon %+v", s.Icon())
	}
	if err := s.SetIconEmoji(Author{}, "🌸"); err != nil {
		t.Fatal(err)
	}
	if got := s.Icon(); got != (Icon{Emoji: "🌸"}) {
		t.Fatalf("icon = %+v", got)
	}
	if y := iconYML(t, s); !strings.Contains(y, "icon:") || !strings.Contains(y, "name: Garden notes") {
		t.Fatalf("space.yml:\n%s", y)
	}
	if err := s.SetIconName(Author{}, "book-open", ""); err != nil {
		t.Fatal(err)
	}
	if got := s.Icon(); got != (Icon{Name: "book-open"}) {
		t.Fatalf("icon = %+v", got)
	}
	if y := iconYML(t, s); strings.Count(y, "icon:") != 1 || strings.Contains(y, "1F338") || strings.Contains(y, "🌸") {
		t.Fatalf("space.yml:\n%s", y)
	}
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	if show := git(t, s.Root(), "show", "HEAD:.petalbook/space.yml"); !strings.Contains(show, "icon: book-open") {
		t.Fatalf("committed:\n%s", show)
	}
	if err := s.ClearIcon(Author{}); err != nil {
		t.Fatal(err)
	}
	if y := iconYML(t, s); strings.Contains(y, "icon:") || !s.Icon().None() {
		t.Fatalf("not cleared:\n%s", y)
	}
	// Clearing what is not there changes nothing.
	if err := s.ClearIcon(Author{}); err != nil {
		t.Fatal(err)
	}
}

func TestIconRefusesWhatIsNotOne(t *testing.T) {
	t.Parallel()
	s := open(t)
	var inv *InvalidError
	for _, e := range []string{"", "abc", "🌸🌺", "<b>", "a b", "🌸 "} {
		if err := s.SetIconEmoji(Author{}, e); !errors.As(err, &inv) {
			t.Errorf("emoji %q: err = %v", e, err)
		}
	}
	for _, n := range []string{"", "🌸", "not-a-lucide-icon", "Book"} {
		if err := s.SetIconName(Author{}, n, ""); !errors.As(err, &inv) {
			t.Errorf("name %q: err = %v", n, err)
		}
	}
	for _, ok := range []string{"🌸", "👩‍💻", "🇯🇵", "👍🏽"} {
		if err := s.SetIconEmoji(Author{}, ok); err != nil {
			t.Errorf("emoji %q: %v", ok, err)
		}
	}
}

func TestIconImageIsStoredReencodedAndSwitchesKinds(t *testing.T) {
	t.Parallel()
	s := open(t)
	if err := s.SetIconEmoji(Author{}, "🌸"); err != nil {
		t.Fatal(err)
	}
	img, v, err := s.SetIconImage(Author{}, bytes.NewReader(iconPNG(t, color.NRGBA{200, 30, 30, 255})))
	if err != nil {
		t.Fatal(err)
	}
	if img.Width != images.Size || v == "" {
		t.Fatalf("image %dx%d, version %q", img.Width, img.Height, v)
	}
	if got := s.Icon(); got != (Icon{Image: true, Version: v}) {
		t.Fatalf("icon = %+v", got)
	}
	if strings.Contains(iconYML(t, s), "icon:") {
		t.Fatalf("the emoji stayed:\n%s", iconYML(t, s))
	}
	kept, kv, err := s.IconImage()
	if err != nil || kv != v || !bytes.Equal(kept.Data, img.Data) {
		t.Fatalf("IconImage: %v %q", err, kv)
	}
	if files := inHead(t, s); !strings.Contains(files, ".petalbook/icon.png") {
		t.Fatalf("committed files:\n%s", files)
	}
	// Another image changes the version.
	_, v2, err := s.SetIconImage(Author{}, bytes.NewReader(iconPNG(t, color.NRGBA{10, 10, 200, 255})))
	if err != nil || v2 == v || s.Icon().Version != v2 {
		t.Fatalf("v2 = %q (was %q), err %v, icon %+v", v2, v, err, s.Icon())
	}
	// The same image again is no change.
	_, v3, err := s.SetIconImage(Author{}, bytes.NewReader(iconPNG(t, color.NRGBA{10, 10, 200, 255})))
	if err != nil || v3 != v2 {
		t.Fatalf("v3 = %q, err %v", v3, err)
	}
	// An emoji takes the image away, in the same commit as the yaml.
	if err := s.SetIconEmoji(Author{}, "📚"); err != nil {
		t.Fatal(err)
	}
	if files := inHead(t, s); strings.Contains(files, "icon.png") {
		t.Fatalf("the image stayed:\n%s", files)
	}
	if got := s.Icon(); got != (Icon{Emoji: "📚"}) {
		t.Fatalf("icon = %+v", got)
	}
	if _, _, err := s.IconImage(); !errors.Is(err, ErrNotFound) {
		t.Fatalf("IconImage of an emoji: %v", err)
	}
}

func TestIconImageReplacesAWebPOfTheRepository(t *testing.T) {
	t.Parallel()
	s := open(t)
	web := filepath.Join(s.Root(), ".petalbook", "icon.webp")
	// Someone's push: the bytes of a PNG decide, whatever the name says.
	if err := os.WriteFile(web, iconPNG(t, color.NRGBA{0, 200, 0, 255}), 0o644); err != nil {
		t.Fatal(err)
	}
	if !s.Icon().Image {
		t.Fatalf("the image in the repository is not the icon: %+v", s.Icon())
	}
	if _, _, err := s.SetIconImage(Author{}, bytes.NewReader(iconPNG(t, color.NRGBA{200, 0, 0, 255}))); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(web); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("icon.webp stayed: %v", err)
	}
	if err := s.ClearIcon(Author{}); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(s.Root(), ".petalbook", "icon.png")); !errors.Is(err, os.ErrNotExist) {
		t.Fatalf("icon.png stayed: %v", err)
	}
	if !s.Icon().None() {
		t.Fatalf("icon = %+v", s.Icon())
	}
}

func TestIconImageIsJudgedLikeAnUpload(t *testing.T) {
	t.Parallel()
	s := open(t)
	for name, c := range map[string]struct {
		data []byte
		want error
	}{
		"text":  {[]byte("<svg xmlns='http://www.w3.org/2000/svg'/>"), images.ErrType},
		"empty": {nil, images.ErrType},
		"cut":   {iconPNG(t, color.NRGBA{1, 2, 3, 255})[:60], images.ErrInvalid},
	} {
		_, _, err := s.SetIconImage(Author{}, bytes.NewReader(c.data))
		if !errors.Is(err, c.want) {
			t.Errorf("%s: err = %v", name, err)
		}
	}
	var big images.ErrTooLarge
	if _, _, err := s.SetIconImage(Author{}, bytes.NewReader(make([]byte, MaxIconImageBytes+1))); !errors.As(err, &big) {
		t.Errorf("large: err = %v", err)
	}
	if !s.Icon().None() {
		t.Fatalf("a refused image became the icon: %+v", s.Icon())
	}
}

// What is pushed to the repository is judged before it is shown, and a bad
// image is on the check page, after the problems of the index.
func TestIconImageThatFailsIsNoIconAndIsAProblem(t *testing.T) {
	t.Parallel()
	s := open(t)
	if _, err := s.Create(Author{}, CreateInput{Body: "A page"}); err != nil {
		t.Fatal(err)
	}
	counts, items, next, err := s.Checks("", "")
	if err != nil || counts[IconInvalidKind] != 0 || next != "" {
		t.Fatalf("counts %v next %q err %v", counts, next, err)
	}
	file := filepath.Join(s.Root(), ".petalbook", "icon.png")
	if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(file, []byte("\x89PNG\r\n\x1a\nnot really"), 0o644); err != nil {
		t.Fatal(err)
	}
	if !s.Icon().None() {
		t.Fatalf("icon = %+v", s.Icon())
	}
	if _, _, err := s.IconImage(); !errors.Is(err, ErrNotFound) {
		t.Fatalf("IconImage: %v", err)
	}
	counts, items, next, err = s.Checks("", "")
	if err != nil || counts[IconInvalidKind] != 1 || next != "" {
		t.Fatalf("counts %v next %q err %v", counts, next, err)
	}
	last := items[len(items)-1]
	if last.Kind != IconInvalidKind || last.Path != IconPNGFile || last.Fix != "" || last.Message == "" {
		t.Fatalf("last item %+v", last)
	}
	_, only, _, err := s.Checks(IconInvalidKind, "")
	if err != nil || len(only) != 1 || only[0].Path != IconPNGFile {
		t.Fatalf("by kind: %+v %v", only, err)
	}
	if c, err := s.CheckCounts(); err != nil || c[IconInvalidKind] != 1 {
		t.Fatalf("CheckCounts %v %v", c, err)
	}
	// Giving a good one puts it right.
	if _, _, err := s.SetIconImage(Author{}, bytes.NewReader(iconPNG(t, color.NRGBA{9, 9, 9, 255}))); err != nil {
		t.Fatal(err)
	}
	if counts, _, _, err := s.Checks("", ""); err != nil || counts[IconInvalidKind] != 0 {
		t.Fatalf("counts %v err %v", counts, err)
	}
}

func TestIconProblemOnTheLastPageGoesToTheNextWhenTheLastIsFull(t *testing.T) {
	t.Parallel()
	s := open(t)
	file := filepath.Join(s.Root(), ".petalbook", "icon.png")
	if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(file, []byte("junk"), 0o644); err != nil {
		t.Fatal(err)
	}
	// 50 pages without an id: a full page of problems.
	for i := 0; i < 50; i++ {
		p := filepath.Join(s.Root(), "p"+string(rune('a'+i/26))+string(rune('a'+i%26))+".md")
		if err := os.WriteFile(p, []byte("no header"), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := s.Reindex(); err != nil {
		t.Fatal(err)
	}
	_, items, next, err := s.Checks("", "")
	if err != nil || len(items) != 50 || next == "" {
		t.Fatalf("%d items, next %q, %v", len(items), next, err)
	}
	_, rest, next2, err := s.Checks("", next)
	if err != nil || len(rest) != 1 || rest[0].Kind != IconInvalidKind || next2 != "" {
		t.Fatalf("rest %+v next %q err %v", rest, next2, err)
	}
}

// A space that follows a remote pushes its icon like any other change, and the
// other kind goes in the same push.
func TestIconOfARemoteSpaceIsPushedAndSwitched(t *testing.T) {
	t.Parallel()
	f := newRemoteSpace(t)
	if _, _, err := f.s.SetIconImage(Author{}, bytes.NewReader(iconPNG(t, color.NRGBA{20, 120, 20, 255}))); err != nil {
		t.Fatal(err)
	}
	if files := git(t, f.remote, "ls-tree", "-r", "--name-only", "main"); !strings.Contains(files, ".petalbook/icon.png") {
		t.Fatalf("the image was not pushed:\n%s", files)
	}
	if err := f.s.SetIconName(Author{}, "flower", ""); err != nil {
		t.Fatal(err)
	}
	if files := git(t, f.remote, "ls-tree", "-r", "--name-only", "main"); strings.Contains(files, "icon.png") {
		t.Fatalf("the image was not taken away:\n%s", files)
	}
	if y := git(t, f.remote, "show", "main:.petalbook/space.yml"); !strings.Contains(y, "icon: flower") {
		t.Fatalf("space.yml:\n%s", y)
	}
	if got := f.s.Icon(); got != (Icon{Name: "flower"}) {
		t.Fatalf("icon = %+v", got)
	}
}

// A list of spaces reads each one's icon from its files, without opening it.
func TestIconAtReadsWhatIconDoes(t *testing.T) {
	t.Parallel()
	s := open(t)
	root := s.Root()
	if !IconAt(root).None() {
		t.Fatalf("IconAt of a new space: %+v", IconAt(root))
	}
	if err := s.SetIconEmoji(Author{}, "🌸"); err != nil {
		t.Fatal(err)
	}
	if got := IconAt(root); got != (Icon{Emoji: "🌸"}) {
		t.Fatalf("IconAt = %+v", got)
	}
	if err := s.SetIconName(Author{}, "book-open", ""); err != nil {
		t.Fatal(err)
	}
	if got := IconAt(root); got != (Icon{Name: "book-open"}) {
		t.Fatalf("IconAt = %+v", got)
	}
	_, v, err := s.SetIconImage(Author{}, bytes.NewReader(iconPNG(t, color.NRGBA{1, 90, 200, 255})))
	if err != nil {
		t.Fatal(err)
	}
	if got := IconAt(root); got != (Icon{Image: true, Version: v}) || got != s.Icon() {
		t.Fatalf("IconAt = %+v, Icon = %+v", got, s.Icon())
	}
	if err := s.ClearIcon(Author{}); err != nil {
		t.Fatal(err)
	}
	if !IconAt(root).None() {
		t.Fatalf("IconAt after clearing: %+v", IconAt(root))
	}
}

// The color of an icon that is a name is `icon_color` next to `icon`, one of the eight names; it is read by Icon and
// IconAt alike, and changing or clearing the icon takes it along.
func TestIconColorIsKeptNextToTheName(t *testing.T) {
	t.Parallel()
	s := open(t)
	if err := s.SetIconName(Author{}, "heart", "red"); err != nil {
		t.Fatal(err)
	}
	want := Icon{Name: "heart", Color: "red"}
	if got := s.Icon(); got != want {
		t.Fatalf("icon = %+v", got)
	}
	if got := IconAt(s.Root()); got != want {
		t.Fatalf("IconAt = %+v", got)
	}
	if y := iconYML(t, s); !strings.Contains(y, "icon: heart") || !strings.Contains(y, "icon_color: red") {
		t.Fatalf("space.yml:\n%s", y)
	}
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	if show := git(t, s.Root(), "show", "HEAD:.petalbook/space.yml"); !strings.Contains(show, "icon_color: red") {
		t.Fatalf("not committed:\n%s", show)
	}
	// Only the color changes: one more commit, and the same call again changes nothing.
	if err := s.SetIconName(Author{}, "heart", "blue"); err != nil {
		t.Fatal(err)
	}
	if got := s.Icon(); got != (Icon{Name: "heart", Color: "blue"}) {
		t.Fatalf("icon = %+v", got)
	}
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	before := git(t, s.Root(), "rev-parse", "HEAD")
	if err := s.SetIconName(Author{}, "heart", "blue"); err != nil {
		t.Fatal(err)
	}
	if err := s.Flush(); err != nil {
		t.Fatal(err)
	}
	if after := git(t, s.Root(), "rev-parse", "HEAD"); after != before {
		t.Fatal("the same icon and color made a commit")
	}
	// No color: back to the color of the text, and the key goes.
	if err := s.SetIconName(Author{}, "heart", ""); err != nil {
		t.Fatal(err)
	}
	if y := iconYML(t, s); strings.Contains(y, "icon_color") || s.Icon() != (Icon{Name: "heart"}) {
		t.Fatalf("icon = %+v\n%s", s.Icon(), y)
	}
	// An emoji has no color, and neither has no icon.
	if err := s.SetIconName(Author{}, "heart", "teal"); err != nil {
		t.Fatal(err)
	}
	if err := s.SetIconEmoji(Author{}, "🌸"); err != nil {
		t.Fatal(err)
	}
	if y := iconYML(t, s); strings.Contains(y, "icon_color") || s.Icon() != (Icon{Emoji: "🌸"}) {
		t.Fatalf("icon = %+v\n%s", s.Icon(), y)
	}
	if err := s.SetIconName(Author{}, "heart", "teal"); err != nil {
		t.Fatal(err)
	}
	if err := s.ClearIcon(Author{}); err != nil {
		t.Fatal(err)
	}
	if y := iconYML(t, s); strings.Contains(y, "icon") || !s.Icon().None() {
		t.Fatalf("icon = %+v\n%s", s.Icon(), y)
	}
}

// A color that is none of the eight is refused, and nothing changes.
func TestIconColorUnknownIsRefusedOnWrite(t *testing.T) {
	t.Parallel()
	s := open(t)
	if err := s.SetIconName(Author{}, "heart", "green"); err != nil {
		t.Fatal(err)
	}
	for _, c := range []string{"#ff0000", "Red", "crimson", "red ", "gray"} {
		var inv *InvalidError
		if err := s.SetIconName(Author{}, "book", c); !errors.As(err, &inv) {
			t.Fatalf("color %q: err = %v", c, err)
		}
	}
	if got := s.Icon(); got != (Icon{Name: "heart", Color: "green"}) {
		t.Fatalf("icon = %+v", got)
	}
}

// A hand-written file never breaks the page: an unknown color is read as none, and a color with an emoji or with no
// icon is ignored.
func TestIconColorUnknownIsIgnoredOnRead(t *testing.T) {
	t.Parallel()
	for name, tc := range map[string]struct {
		yml  string
		want Icon
	}{
		"unknown":   {"icon: heart\nicon_color: chartreuse\n", Icon{Name: "heart"}},
		"not text":  {"icon: heart\nicon_color: [red]\n", Icon{Name: "heart"}},
		"null":      {"icon: heart\nicon_color:\n", Icon{Name: "heart"}},
		"known":     {"icon: heart\nicon_color: pink\n", Icon{Name: "heart", Color: "pink"}},
		"for emoji": {"icon: 🌸\nicon_color: red\n", Icon{Emoji: "🌸"}},
		"without":   {"icon_color: red\n", Icon{}},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			s := open(t)
			if err := os.WriteFile(filepath.Join(s.Root(), ".petalbook", "space.yml"), []byte(tc.yml), 0o644); err != nil {
				t.Fatal(err)
			}
			if got := s.Icon(); got != tc.want {
				t.Fatalf("Icon = %+v, want %+v", got, tc.want)
			}
			if got := IconAt(s.Root()); got != tc.want {
				t.Fatalf("IconAt = %+v, want %+v", got, tc.want)
			}
		})
	}
}
