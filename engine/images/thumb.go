package images

import (
	"bytes"
	"image"
	"image/color"
	"image/color/palette"
	"image/png"

	"golang.org/x/image/draw"
)

const (
	// ThumbSize is the width and height of the small copy Thumbnail makes.
	ThumbSize = 64
	// ThumbMaxBytes is the most bytes the small copy takes.
	ThumbMaxBytes = 16 << 10
)

// Thumbnail makes the small copy of a normalized image that lists show: a
// ThumbSize x ThumbSize PNG of at most ThumbMaxBytes. It is a PNG of the
// pixels; when that is too big (a picture of noise) it is written again with a
// palette of 255 colours and one transparent entry, which is always small
// enough. img is what Normalize returned; ErrInvalid when its data is not a
// PNG.
func Thumbnail(img Image) ([]byte, error) {
	src, err := png.Decode(bytes.NewReader(img.Data))
	if err != nil {
		return nil, ErrInvalid
	}
	dst := image.NewNRGBA(image.Rect(0, 0, ThumbSize, ThumbSize))
	draw.CatmullRom.Scale(dst, dst.Bounds(), src, src.Bounds(), draw.Src, nil)
	if out, err := encode(dst); err == nil && len(out) <= ThumbMaxBytes {
		return out, nil
	}
	return paletted(dst)
}

// paletted writes m with the Plan 9 palette (its first 255 colours) and a
// transparent first entry: 4096 index bytes before compression, so well under
// ThumbMaxBytes.
func paletted(m *image.NRGBA) ([]byte, error) {
	pal := make(color.Palette, 0, 256)
	pal = append(pal, color.NRGBA{})
	pal = append(pal, palette.Plan9[:255]...)
	out := image.NewPaletted(m.Bounds(), pal)
	b := m.Bounds()
	for y := b.Min.Y; y < b.Max.Y; y++ {
		for x := b.Min.X; x < b.Max.X; x++ {
			c := m.NRGBAAt(x, y)
			if c.A < 128 {
				out.SetColorIndex(x, y, 0)
				continue
			}
			c.A = 0xff
			out.SetColorIndex(x, y, uint8(1+pal[1:].Index(c)))
		}
	}
	var buf bytes.Buffer
	if err := (&png.Encoder{CompressionLevel: png.BestCompression}).Encode(&buf, out); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}
