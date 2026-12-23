// Command icons draws the PNG icons of the installable web app from the
// shapes of web/public/favicon.svg, using only the standard library (there is
// no image tool in the build environment). Run it from the repository root:
//
//	go run ./scripts/icons
//
// It writes web/public/icon-192.png, icon-512.png, icon-maskable-512.png and
// apple-touch-icon.png. The favicon is the mark for small sizes, in flat
// colors; these icons are seen large, on a home screen, so the same shapes get
// gradients and soft shadows. If the shapes change, update the coordinates
// below and run this again.
package main

import (
	"flag"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"math"
	"os"
	"path/filepath"
)

// The favicon's coordinate system is 32 x 32.
const (
	viewBox   = 32.0
	cornerR   = 8.0 // rx of the background square
	markCX    = 16.0
	markCY    = 15.0 // vertical center of the petals (y 6 to 24)
	markReach = 9.0  // farthest point of the mark from (markCX, markCY)
)

type rgb struct{ r, g, b float64 }

// gradient runs from top at y0 to bottom at y1.
type gradient struct {
	top, bottom rgb
	y0, y1      float64
}

func (g gradient) at(y float64) rgb {
	t := math.Min(math.Max((y-g.y0)/(g.y1-g.y0), 0), 1)
	return rgb{
		g.top.r + (g.bottom.r-g.top.r)*t,
		g.top.g + (g.bottom.g-g.top.g)*t,
		g.top.b + (g.bottom.b-g.top.b)*t,
	}
}

var (
	background = gradient{rgb{0xe2, 0x3a, 0x86}, rgb{0xa3, 0x0f, 0x4e}, 0, viewBox}
	// The center petal is folded like a page: its left half in the light, its right in the shade.
	petalLight = gradient{rgb{0xff, 0xff, 0xff}, rgb{0xfd, 0xea, 0xf4}, 6, 20}
	petalShade = gradient{rgb{0xfb, 0xdf, 0xed}, rgb{0xf3, 0xb0, 0xd2}, 6, 20}
	sidePetals = gradient{rgb{0xfb, 0xd3, 0xe7}, rgb{0xee, 0x8f, 0xc1}, 17, 24}
	shadow     = rgb{0x5a, 0x05, 0x29}
)

// The shadow under each layer, in favicon units.
const (
	shadowDrop    = 0.45
	shadowSigma   = 0.55
	shadowOpacity = 0.42
)

type pt struct{ x, y float64 }

// cubic is one cubic Bezier segment p0 p1 p2 p3.
type cubic [4]pt

// The three paths of favicon.svg with their relative and smooth commands
// resolved to absolute cubic segments.
var (
	centerPetal = []cubic{
		{{16, 6}, {19.5, 9}, {21, 12}, {21, 15}},
		{{21, 15}, {21, 18}, {19, 20}, {16, 20}},
		{{16, 20}, {13, 20}, {11, 18}, {11, 15}},
		{{11, 15}, {11, 12}, {12.5, 9}, {16, 6}},
	}
	leftPetal = []cubic{
		{{8, 17}, {12, 17}, {15, 19}, {16, 24}},
		{{16, 24}, {11, 24}, {8, 22}, {8, 17}},
	}
	rightPetal = []cubic{
		{{24, 17}, {20, 17}, {17, 19}, {16, 24}},
		{{16, 24}, {21, 24}, {24, 22}, {24, 17}},
	}
)

// flatten turns the segments into a polygon.
func flatten(segs []cubic) []pt {
	const steps = 48
	var out []pt
	for _, s := range segs {
		for i := 0; i < steps; i++ {
			t := float64(i) / steps
			u := 1 - t
			out = append(out, pt{
				u*u*u*s[0].x + 3*u*u*t*s[1].x + 3*u*t*t*s[2].x + t*t*t*s[3].x,
				u*u*u*s[0].y + 3*u*u*t*s[1].y + 3*u*t*t*s[2].y + t*t*t*s[3].y,
			})
		}
	}
	return out
}

// inside is the even-odd point-in-polygon test.
func inside(poly []pt, x, y float64) bool {
	in := false
	for i, j := 0, len(poly)-1; i < len(poly); j, i = i, i+1 {
		a, b := poly[i], poly[j]
		if (a.y > y) != (b.y > y) && x < (b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x {
			in = !in
		}
	}
	return in
}

// inRoundRect tests a square of side viewBox with corner radius r.
func inRoundRect(x, y, r float64) bool {
	if x < 0 || y < 0 || x > viewBox || y > viewBox {
		return false
	}
	cx := math.Min(math.Max(x, r), viewBox-r)
	cy := math.Min(math.Max(y, r), viewBox-r)
	return (x-cx)*(x-cx)+(y-cy)*(y-cy) <= r*r
}

type variant struct {
	file string
	size int
	// radius of the background's corners in viewBox units: 0 is full-bleed.
	radius float64
	// reach is how far the mark extends from the center, as a fraction of the
	// icon's size.
	reach float64
}

// coverage is how much of each pixel the test holds for, 0 to 1, row by row.
func coverage(n int, in func(px, py float64) bool) []float64 {
	const ss = 8 // 8 x 8 samples per pixel
	out := make([]float64, n*n)
	for i := range out {
		hits := 0
		for s := 0; s < ss*ss; s++ {
			if in(float64(i%n)+(float64(s%ss)+0.5)/ss, float64(i/n)+(float64(s/ss)+0.5)/ss) {
				hits++
			}
		}
		out[i] = float64(hits) / (ss * ss)
	}
	return out
}

// blur is a Gaussian blur of an n x n coverage, moved down by drop pixels.
func blur(src []float64, n int, sigma, drop float64) []float64 {
	pass := func(src []float64, step int, shift float64) []float64 {
		reach := int(math.Ceil(3*sigma + shift))
		out := make([]float64, len(src))
		for i := range out {
			at := i % n
			if step == n {
				at = i / n
			}
			var sum, weights float64
			for d := -reach; d <= reach; d++ {
				w := math.Exp(-(float64(d) + shift) * (float64(d) + shift) / (2 * sigma * sigma))
				weights += w
				if at+d >= 0 && at+d < n {
					sum += w * src[i+d*step]
				}
			}
			out[i] = sum / weights
		}
		return out
	}
	return pass(pass(src, 1, 0), n, drop)
}

func render(v variant) *image.NRGBA {
	n := v.size
	perPx := viewBox / float64(n)               // background units per pixel
	scale := markReach / (v.reach * float64(n)) // mark units per pixel; the mark is centered
	markY := func(py float64) float64 { return markCY + (py-float64(n)/2)*scale }
	petal := func(segs ...[]cubic) []float64 {
		var polys [][]pt
		for _, s := range segs {
			polys = append(polys, flatten(s))
		}
		return coverage(n, func(px, py float64) bool {
			x, y := markCX+(px-float64(n)/2)*scale, markY(py)
			for _, p := range polys {
				if inside(p, x, y) {
					return true
				}
			}
			return false
		})
	}

	pixels := make([]rgb, n*n)
	for i := range pixels {
		pixels[i] = background.at((float64(i/n) + 0.5) * perPx)
	}
	paint := func(cover []float64, opacity float64, color func(i int) rgb) {
		for i, c := range cover {
			a, to, p := c*opacity, color(i), &pixels[i]
			p.r, p.g, p.b = p.r+(to.r-p.r)*a, p.g+(to.g-p.g)*a, p.b+(to.b-p.b)*a
		}
	}
	center, sides := petal(centerPetal), petal(leftPetal, rightPetal)
	cast := func(cover []float64) {
		paint(blur(cover, n, shadowSigma/scale, shadowDrop/scale), shadowOpacity, func(int) rgb { return shadow })
	}
	cast(center)
	paint(center, 1, func(i int) rgb {
		y := markY(float64(i/n) + 0.5)
		if i%n >= n/2 { // the fold is the icon's vertical center
			return petalShade.at(y)
		}
		return petalLight.at(y)
	})
	cast(sides)
	paint(sides, 1, func(i int) rgb { return sidePetals.at(markY(float64(i/n) + 0.5)) })

	shape := coverage(n, func(px, py float64) bool { return inRoundRect(px*perPx, py*perPx, v.radius) })
	img := image.NewNRGBA(image.Rect(0, 0, n, n))
	for i, p := range pixels {
		if shape[i] == 0 {
			continue
		}
		img.SetNRGBA(i%n, i/n, color.NRGBA{
			R: uint8(math.Round(p.r)), G: uint8(math.Round(p.g)), B: uint8(math.Round(p.b)),
			A: uint8(math.Round(255 * shape[i])),
		})
	}
	return img
}

func main() {
	out := flag.String("out", "web/public", "directory to write the icons to")
	flag.Parse()
	for _, v := range []variant{
		{"icon-192.png", 192, cornerR, 0.35},
		{"icon-512.png", 512, cornerR, 0.35},
		// Full bleed, mark inside the central 80% circle (radius 40% of the size).
		{"icon-maskable-512.png", 512, 0, 0.36},
		// iOS rounds the corners itself and paints transparency black.
		{"apple-touch-icon.png", 180, 0, 0.34},
	} {
		img := render(v)
		f, err := os.Create(filepath.Join(*out, v.file))
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		err = png.Encode(f, img)
		if cerr := f.Close(); err == nil {
			err = cerr
		}
		if err != nil {
			fmt.Fprintln(os.Stderr, err)
			os.Exit(1)
		}
		fmt.Println("wrote", f.Name())
	}
}
