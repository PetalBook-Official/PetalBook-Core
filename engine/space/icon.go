package space

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"io"
	"io/fs"
	"sync"

	"go.yaml.in/yaml/v4"

	"petalbook.app/core/engine/images"
	"petalbook.app/core/internal/icons"
)

// A space's icon (docs/api.md, "A space's icon") is kept in the space's own
// repository, so it travels with an export, a sync and a move: an image is
// .petalbook/icon.png (or icon.webp, when someone pushed one), an emoji or the
// name of a Lucide icon is `icon` in space.yml. A space has one kind at a time:
// setting one takes the others away in the same commit.

const (
	// IconPNGFile and IconWebPFile are where an icon that is an image is kept.
	IconPNGFile  = ".petalbook/icon.png"
	IconWebPFile = ".petalbook/icon.webp"
	// MaxIconImageBytes is the most an image given as an icon may be.
	MaxIconImageBytes = 1 << 20
	// IconInvalidKind is the kind of the problem the check page lists for an
	// image in the repository that cannot be shown.
	IconInvalidKind = "icon_invalid"

	iconKey = "icon"
	// iconColorKey is where the color of an icon that is a Lucide name is kept, next to `icon` in space.yml.
	iconColorKey = "icon_color"
)

var iconImageFiles = []string{IconPNGFile, IconWebPFile}

// Icon is a space's icon: exactly one of Emoji, Name and Image, or none of them
// (the zero value). Version is set for an image and changes with it. Color is
// one of IconColors, and only for a Name ("" is the color of the text).
type Icon struct {
	Emoji   string // one emoji (one grapheme cluster)
	Name    string // a Lucide icon the web app ships
	Color   string // one of IconColors, for a Name
	Image   bool
	Version string
}

// None reports whether the space has no icon.
func (i Icon) None() bool { return i.Emoji == "" && i.Name == "" && !i.Image }

// CheckIconEmoji refuses what is not one emoji.
func CheckIconEmoji(emoji string) error {
	if emoji == "" || icons.IsName(emoji) || !icons.Valid(emoji) || icons.IsNameLike(emoji) {
		return invalidf("An emoji is one emoji of at most %d bytes.", MaxIconBytes)
	}
	return nil
}

// CheckIconName refuses what is not the name of a Lucide icon the web app ships.
func CheckIconName(name string) error {
	if !icons.IsName(name) {
		return invalidf("An icon is the name of a Lucide icon the web app ships.")
	}
	return nil
}

// iconState is what is known of an image file: judged once for as long as the
// file looks the same.
type iconState struct {
	rel     string // "" when there is no image file
	size    int64
	mtimeNs int64
	bad     bool   // the file is there and cannot be used
	version string // of the re-encoded image, when it can be
}

// judged remembers iconState by space root, so that a list of spaces does not
// decode every image again: the file is read again only when it looks
// different. It is cleared when it holds many spaces' worth (a space that was
// removed leaves a small entry).
var judged = struct {
	sync.Mutex
	m map[string]iconState
}{m: map[string]iconState{}}

const maxJudged = 4096

func forgetJudged(root string) {
	judged.Lock()
	delete(judged.m, root)
	judged.Unlock()
}

// Icon is the icon of the space. An evicted space has none here (the server
// keeps a small copy of it).
func (s *Space) Icon() Icon {
	if s.evicted {
		return Icon{}
	}
	if c := s.config(); c.icon != "" {
		return textIcon(c.icon, c.iconColor)
	}
	return imageIcon(iconImageAt(s.root))
}

// textIcon is the icon an emoji or a name is; the color is kept for a name only.
func textIcon(v, color string) Icon {
	if icons.IsName(v) {
		return Icon{Name: v, Color: icons.ColorOf(color)}
	}
	return Icon{Emoji: v}
}

func imageIcon(st iconState) Icon {
	if st.rel != "" && !st.bad {
		return Icon{Image: true, Version: st.version}
	}
	return Icon{}
}

// IconAt is the icon of the space kept at root, read from its files without
// opening it: what a list of spaces shows. It reads what Icon does, except
// that a settings file that cannot be read gives no emoji or name.
func IconAt(root string) Icon {
	if data, _, blocked, err := readIn(root, spaceFile, maxSpaceFile); err == nil && blocked == "" && data != nil {
		var doc struct {
			Icon  string `yaml:"icon"`
			Color any    `yaml:"icon_color"` // any: a color that is not text is none, not an unreadable file
		}
		if yaml.Unmarshal(data, &doc) == nil {
			if v := icons.Of(doc.Icon); v != "" {
				color, _ := doc.Color.(string)
				return textIcon(v, color)
			}
		}
	}
	return imageIcon(iconImageAt(root))
}

// iconImageAt looks at the image files of the space at root and judges the
// one there is.
func iconImageAt(root string) iconState {
	rel, fi := "", fs.FileInfo(nil)
	for _, r := range iconImageFiles {
		if f, blocked, err := lstatIn(root, r); err == nil && blocked == "" && f.Mode().IsRegular() {
			rel, fi = r, f
			break
		}
	}
	judged.Lock()
	defer judged.Unlock()
	if rel == "" {
		delete(judged.m, root)
		return iconState{}
	}
	if st, ok := judged.m[root]; ok && st.rel == rel && st.size == fi.Size() && st.mtimeNs == fi.ModTime().UnixNano() {
		return st
	}
	st := iconState{rel: rel, size: fi.Size(), mtimeNs: fi.ModTime().UnixNano()}
	img, err := readIconImage(root, rel)
	st.bad = err != nil
	if err == nil {
		st.version = versionOf(img.Data)
	}
	if len(judged.m) >= maxJudged {
		clear(judged.m)
	}
	judged.m[root] = st
	return st
}

func versionOf(data []byte) string {
	sum := sha256.Sum256(data)
	return hex.EncodeToString(sum[:6])
}

// readIconImage reads the image file rel and re-encodes it as an image people
// gave is: what is in the repository may have been put there by anyone.
func readIconImage(root, rel string) (images.Image, error) {
	data, _, blocked, err := readIn(root, rel, MaxIconImageBytes)
	if err != nil {
		return images.Image{}, err
	}
	if data == nil || blocked != "" {
		return images.Image{}, images.ErrInvalid
	}
	return images.Normalize(bytes.NewReader(data), MaxIconImageBytes)
}

// IconImage is the image that is the space's icon, as Normalize makes it
// (checked again, as it is served), with its version. ErrNotFound when the
// space's icon is not an image or the image cannot be used.
func (s *Space) IconImage() (images.Image, string, error) {
	if s.evicted || s.config().icon != "" {
		return images.Image{}, "", ErrNotFound
	}
	st := iconImageAt(s.root)
	if st.rel == "" || st.bad {
		return images.Image{}, "", ErrNotFound
	}
	img, err := readIconImage(s.root, st.rel)
	if err != nil {
		return images.Image{}, "", ErrNotFound
	}
	return img, versionOf(img.Data), nil
}

// iconProblem is the image in the repository that cannot be used, if there is
// one: its path.
func (s *Space) iconProblem() (rel string, bad bool) {
	if s.evicted {
		return "", false
	}
	st := iconImageAt(s.root)
	return st.rel, st.rel != "" && st.bad
}

// SetIconEmoji makes one emoji the icon of the space, in one commit by by.
func (s *Space) SetIconEmoji(by Author, emoji string) error {
	if err := CheckIconEmoji(emoji); err != nil {
		return err
	}
	return s.setIcon(by, emoji, "", nil)
}

// SetIconName makes a Lucide icon the icon of the space, in the color ("" for
// the color of the text), in one commit by by.
func (s *Space) SetIconName(by Author, name, color string) error {
	if err := CheckIconName(name); err != nil {
		return err
	}
	if err := CheckIconColor(color); err != nil {
		return err
	}
	return s.setIcon(by, name, color, nil)
}

// SetIconImage reads an image from r (at most MaxIconImageBytes; the errors of
// images.Normalize otherwise, untouched), re-encodes it and makes it the icon
// of the space, in one commit by by. It returns the image kept and its version.
func (s *Space) SetIconImage(by Author, r io.Reader) (images.Image, string, error) {
	img, err := images.Normalize(r, MaxIconImageBytes)
	if err != nil {
		return images.Image{}, "", err
	}
	if err := s.setIcon(by, "", "", img.Data); err != nil {
		return images.Image{}, "", err
	}
	return img, versionOf(img.Data), nil
}

// ClearIcon takes the icon of the space away, of whatever kind: back to the
// default. A space with no icon is left as it is.
func (s *Space) ClearIcon(by Author) error { return s.setIcon(by, "", "", nil) }

// setIcon makes the icon either text (an emoji or a name, written to
// space.yml, a name with its color if it has one), or the image data, or, with
// neither, none. One change: what the
// other kinds left goes in the same commit.
func (s *Space) setIcon(by Author, text, color string, data []byte) error {
	if err := s.Writable(); err != nil {
		return err
	}
	// What was judged of the file is forgotten: a new image may look the same
	// (size and time) as the one before.
	defer forgetJudged(s.root)
	_, err := mutate(s, by, func(tx *txn) (struct{}, error) {
		err := s.editSpaceFile(tx, func(top *yaml.Node) (bool, error) {
			cur, at := mapValue(top, iconKey)
			col, colAt := mapValue(top, iconColorKey)
			if text == "" {
				if at < 0 && cur == nil && colAt < 0 && col == nil {
					return false, nil
				}
				removeKey(top, iconKey)
				removeKey(top, iconColorKey)
				return true, nil
			}
			sameIcon := at >= 0 && cur != nil && cur.Kind == yaml.ScalarNode && cur.Value == text
			sameColor := color == "" && colAt < 0 && col == nil ||
				color != "" && colAt >= 0 && col != nil && col.Kind == yaml.ScalarNode && col.Value == color
			if sameIcon && sameColor {
				return false, nil
			}
			setKey(top, iconKey, textNode(text))
			if color == "" {
				removeKey(top, iconColorKey)
			} else {
				setKey(top, iconColorKey, textNode(color))
			}
			return true, nil
		})
		if err != nil {
			return struct{}{}, err
		}
		for _, rel := range iconImageFiles {
			keep := data != nil && rel == IconPNGFile
			if keep {
				if old, _, _, err := readIn(s.root, rel, MaxIconImageBytes+1); err == nil && old != nil && bytes.Equal(old, data) {
					continue
				}
				if _, err := s.clearWayIn(tx, rel, rel); err != nil {
					return struct{}{}, err
				}
				if err := s.writeFileIn(tx, rel, data); err != nil {
					return struct{}{}, err
				}
				continue
			}
			if _, _, err := lstatIn(s.root, rel); errors.Is(err, fs.ErrNotExist) {
				continue
			}
			if err := s.removeFileIn(tx, rel); err != nil {
				return struct{}{}, err
			}
		}
		return struct{}{}, nil
	})
	return err
}

// iconColorOf reads the top-level icon_color of a settings document: one of
// IconColors; anything else is none, as the other settings are read. It is
// meant for an icon that is a name: the caller ignores it for an emoji.
func iconColorOf(doc *yaml.Node) string {
	if doc == nil || len(doc.Content) == 0 {
		return ""
	}
	n, _ := mapValue(doc.Content[0], iconColorKey)
	if n == nil || n.Kind != yaml.ScalarNode || n.Tag == "!!null" {
		return ""
	}
	return icons.ColorOf(n.Value)
}

// iconOf reads the top-level icon of a settings document: an emoji or a Lucide
// name; anything else is no icon, as the other settings are read.
func iconOf(doc *yaml.Node) string {
	if doc == nil || len(doc.Content) == 0 {
		return ""
	}
	n, _ := mapValue(doc.Content[0], iconKey)
	if n == nil || n.Kind != yaml.ScalarNode || n.Tag == "!!null" {
		return ""
	}
	return icons.Of(n.Value)
}
