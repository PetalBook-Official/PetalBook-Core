package images

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"math/rand"
	"testing"
)

func thumbOf(t *testing.T, m image.Image) []byte {
	t.Helper()
	img := normalize(t, pngOf(t, m))
	out, err := Thumbnail(img)
	if err != nil {
		t.Fatal(err)
	}
	return out
}

func TestThumbnailIs64SquareAndKeepsTheColours(t *testing.T) {
	t.Parallel()
	out := thumbOf(t, fill(300, 200, red, blue))
	m, err := png.Decode(bytes.NewReader(out))
	if err != nil {
		t.Fatal(err)
	}
	if b := m.Bounds(); b.Dx() != ThumbSize || b.Dy() != ThumbSize {
		t.Fatalf("size %v", b)
	}
	if len(out) > ThumbMaxBytes {
		t.Fatalf("%d bytes", len(out))
	}
	r, _, bl, _ := m.At(5, 32).RGBA()
	if r>>8 < 200 || bl>>8 > 60 {
		t.Fatalf("left is not red: %d %d", r>>8, bl>>8)
	}
	_, _, bl, _ = m.At(60, 32).RGBA()
	if bl>>8 < 200 {
		t.Fatal("right is not blue")
	}
}

// A picture of noise does not shrink as a PNG; the small copy still fits.
func TestThumbnailOfNoiseStaysUnderTheLimit(t *testing.T) {
	t.Parallel()
	rnd := rand.New(rand.NewSource(7))
	for _, alpha := range []bool{false, true} {
		m := image.NewNRGBA(image.Rect(0, 0, 256, 256))
		for i := range m.Pix {
			m.Pix[i] = uint8(rnd.Intn(256))
		}
		if !alpha {
			for i := 3; i < len(m.Pix); i += 4 {
				m.Pix[i] = 255
			}
		}
		out := thumbOf(t, m)
		if len(out) > ThumbMaxBytes {
			t.Fatalf("alpha=%v: %d bytes", alpha, len(out))
		}
		dec, err := png.Decode(bytes.NewReader(out))
		if err != nil || dec.Bounds().Dx() != ThumbSize {
			t.Fatalf("alpha=%v: %v %v", alpha, err, dec)
		}
	}
}

func TestThumbnailRefusesWhatIsNotAPNG(t *testing.T) {
	t.Parallel()
	if _, err := Thumbnail(Image{Data: []byte("nope")}); err != ErrInvalid {
		t.Fatalf("err = %v", err)
	}
}

// The palette form is the one that is always small: noise at the small size,
// with a transparent corner.
func TestPalettedFallbackFitsAndKeepsTransparency(t *testing.T) {
	t.Parallel()
	rnd := rand.New(rand.NewSource(3))
	m := image.NewNRGBA(image.Rect(0, 0, ThumbSize, ThumbSize))
	for i := range m.Pix {
		m.Pix[i] = uint8(rnd.Intn(256))
	}
	for y := 0; y < 8; y++ {
		for x := 0; x < 8; x++ {
			m.SetNRGBA(x, y, color.NRGBA{})
		}
	}
	for i := 3; i < len(m.Pix); i += 4 {
		if m.Pix[i] != 0 {
			m.Pix[i] = 255
		}
	}
	out, err := paletted(m)
	if err != nil || len(out) > ThumbMaxBytes {
		t.Fatalf("%d bytes, %v", len(out), err)
	}
	dec, err := png.Decode(bytes.NewReader(out))
	if err != nil {
		t.Fatal(err)
	}
	if _, _, _, a := dec.At(2, 2).RGBA(); a != 0 {
		t.Fatalf("the corner is not transparent: %d", a)
	}
	if _, _, _, a := dec.At(40, 40).RGBA(); a == 0 {
		t.Fatal("the middle is transparent")
	}
}
