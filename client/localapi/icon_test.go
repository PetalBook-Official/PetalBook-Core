package localapi

import (
	"bytes"
	"encoding/json"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"petalbook.app/core/engine/space"
)

func iconImage(t *testing.T, c color.NRGBA) []byte {
	t.Helper()
	m := image.NewNRGBA(image.Rect(0, 0, 50, 40))
	for i := 0; i < len(m.Pix); i += 4 {
		m.Pix[i], m.Pix[i+1], m.Pix[i+2], m.Pix[i+3] = c.R, c.G, c.B, c.A
	}
	var b bytes.Buffer
	if err := png.Encode(&b, m); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

func send(t *testing.T, h http.Handler, method, path, contentType string, body []byte) *httptest.ResponseRecorder {
	t.Helper()
	r := httptest.NewRequest(method, path, bytes.NewReader(body))
	r.Host = "127.0.0.1:8080"
	if contentType != "" {
		r.Header.Set("Content-Type", contentType)
	}
	w := httptest.NewRecorder()
	h.ServeHTTP(w, r)
	return w
}

func spaceIcon(t *testing.T, l *Local) *SpaceIcon {
	t.Helper()
	w := send(t, l, "GET", "/api/spaces", "", nil)
	var out struct {
		Spaces []Space `json:"spaces"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &out); err != nil || len(out.Spaces) != 1 {
		t.Fatalf("%v: %s", err, w.Body)
	}
	return out.Spaces[0].Icon
}

func TestSpaceIconRoutes(t *testing.T) {
	t.Parallel()
	l := local(t, LocalOptions{})
	base := "/api/spaces/" + LocalSpaceID
	if ic := spaceIcon(t, l); ic != nil {
		t.Fatalf("a new space has the icon %+v", ic)
	}
	if w := send(t, l, "GET", "/api/spaces", "", nil); !strings.Contains(w.Body.String(), `"icon":null`) {
		t.Fatalf("the icon is not null: %s", w.Body)
	}

	// An emoji, then an icon name.
	if w := send(t, l, "PUT", base+"/icon", "application/json", []byte(`{"emoji":"🌸"}`)); w.Code != 200 || strings.TrimSpace(w.Body.String()) != `{"icon":{"emoji":"🌸"}}` {
		t.Fatalf("emoji: %d %s", w.Code, w.Body)
	}
	if ic := spaceIcon(t, l); ic == nil || ic.Emoji != "🌸" {
		t.Fatalf("icon %+v", ic)
	}
	if w := send(t, l, "PUT", base+"/icon", "application/json", []byte(`{"icon":"book-open"}`)); w.Code != 200 {
		t.Fatalf("icon: %d %s", w.Code, w.Body)
	}
	if ic := spaceIcon(t, l); ic == nil || ic.Icon != "book-open" || ic.Emoji != "" {
		t.Fatalf("icon %+v", ic)
	}

	// Refusals: both, neither, not an icon, not an emoji.
	for _, body := range []string{`{}`, `{"emoji":"🌸","icon":"book"}`, `{"emoji":"flower"}`, `{"icon":"🌸"}`, `{"icon":"nope-nope"}`, `{"emoji":""}`} {
		if w := send(t, l, "PUT", base+"/icon", "application/json", []byte(body)); w.Code != 400 {
			t.Errorf("%s: %d %s", body, w.Code, w.Body)
		}
	}

	// An image.
	data := iconImage(t, color.NRGBA{200, 40, 40, 255})
	w := send(t, l, "PUT", base+"/icon", "image/png", data)
	if w.Code != 200 {
		t.Fatalf("image: %d %s", w.Code, w.Body)
	}
	ic := spaceIcon(t, l)
	if ic == nil || !strings.HasPrefix(ic.URL, "/api/avatars/spaces/"+LocalSpaceID+"?v=") || ic.Emoji != "" || ic.Icon != "" {
		t.Fatalf("icon %+v", ic)
	}
	got := send(t, l, "GET", ic.URL, "", nil)
	if got.Code != 200 || got.Header().Get("Content-Type") != "image/png" ||
		got.Header().Get("Cache-Control") != "private, max-age=31536000, immutable" ||
		got.Header().Get("X-Content-Type-Options") != "nosniff" ||
		got.Header().Get("Content-Security-Policy") != "default-src 'none'" {
		t.Fatalf("image: %d %v", got.Code, got.Header())
	}
	if m, err := png.Decode(got.Body); err != nil || m.Bounds().Dx() != 256 {
		t.Fatalf("served image: %v", err)
	}
	// Again with the version it has: not modified. With another: not cached.
	r := httptest.NewRequest("GET", ic.URL, nil)
	r.Host = "127.0.0.1:8080"
	r.Header.Set("If-None-Match", got.Header().Get("ETag"))
	if rec := httptest.NewRecorder(); func() int { l.ServeHTTP(rec, r); return rec.Code }() != 304 {
		t.Fatal("not 304")
	}
	if old := send(t, l, "GET", "/api/avatars/spaces/"+LocalSpaceID+"?v=old", "", nil); old.Code != 200 || old.Header().Get("Cache-Control") != "private, no-cache" {
		t.Fatalf("old version: %d %v", old.Code, old.Header())
	}

	// What is not an image: by its bytes, whatever it is called.
	cases := []struct {
		name, ct string
		body     []byte
		status   int
		code     string
	}{
		{"svg", "image/svg+xml", []byte(`<svg xmlns="http://www.w3.org/2000/svg"/>`), 415, "image_type"},
		{"png named text", "image/png", []byte("hello"), 415, "image_type"},
		{"cut", "image/png", data[:50], 422, "image_invalid"},
		{"too large", "image/png", make([]byte, space.MaxIconImageBytes+1), 413, "image_too_large"},
		{"form", "application/x-www-form-urlencoded", data, 415, "invalid"},
		{"text", "text/plain", data, 415, "invalid"},
	}
	for _, c := range cases {
		w := send(t, l, "PUT", base+"/icon", c.ct, c.body)
		var b struct{ Error string }
		_ = json.Unmarshal(w.Body.Bytes(), &b)
		if w.Code != c.status || b.Error != c.code {
			t.Errorf("%s: %d %s", c.name, w.Code, w.Body)
		}
	}
	if ic2 := spaceIcon(t, l); ic2 == nil || ic2.URL != ic.URL {
		t.Fatalf("a refused image changed the icon: %+v", ic2)
	}

	// Remove.
	if w := send(t, l, "DELETE", base+"/icon", "application/json", nil); w.Code != 204 {
		t.Fatalf("delete: %d %s", w.Code, w.Body)
	}
	if ic := spaceIcon(t, l); ic != nil {
		t.Fatalf("icon %+v", ic)
	}
	if w := send(t, l, "GET", "/api/avatars/spaces/"+LocalSpaceID, "", nil); w.Code != 404 {
		t.Fatalf("image after delete: %d", w.Code)
	}
	if w := send(t, l, "GET", "/api/avatars/spaces/other", "", nil); w.Code != 404 {
		t.Fatalf("other space: %d", w.Code)
	}
}

// The icon route takes an image as a body without a JSON type, so another
// site must not be able to send it: a request from one is refused.
func TestSpaceIconImageFromAnotherSiteIsRefused(t *testing.T) {
	t.Parallel()
	l := local(t, LocalOptions{})
	r := httptest.NewRequest("PUT", "/api/spaces/"+LocalSpaceID+"/icon", bytes.NewReader(iconImage(t, color.NRGBA{1, 2, 3, 255})))
	r.Host = "127.0.0.1:8080"
	r.Header.Set("Content-Type", "image/png")
	r.Header.Set("Origin", "https://evil.example")
	r.Header.Set("Sec-Fetch-Site", "cross-site")
	w := httptest.NewRecorder()
	l.ServeHTTP(w, r)
	if w.Code != 403 {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	if ic := spaceIcon(t, l); ic != nil {
		t.Fatalf("icon %+v", ic)
	}
}

type observerHost struct {
	localHost
	kinds []string
	small [][]byte
}

func (o *observerHost) SpaceIconChanged(_ *Call, kind string, _ space.Icon, small []byte) {
	o.kinds = append(o.kinds, kind)
	o.small = append(o.small, small)
}

func TestSpaceIconObserverIsToldWhatChanged(t *testing.T) {
	t.Parallel()
	l := local(t, LocalOptions{})
	o := &observerHost{localHost: localHost{l}}
	l.h.host = o
	base := "/api/spaces/" + LocalSpaceID + "/icon"
	send(t, l, "PUT", base, "application/json", []byte(`{"emoji":"🌸"}`))
	send(t, l, "PUT", base, "application/json", []byte(`{"icon":"book"}`))
	send(t, l, "PUT", base, "image/png", iconImage(t, color.NRGBA{9, 9, 200, 255}))
	send(t, l, "DELETE", base, "application/json", nil)
	if strings.Join(o.kinds, ",") != "emoji,icon,image,none" {
		t.Fatalf("kinds %v", o.kinds)
	}
	if len(o.small[2]) == 0 || len(o.small[2]) > 16<<10 || o.small[0] != nil {
		t.Fatalf("small copies: %d bytes for the image, %v for the emoji", len(o.small[2]), o.small[0])
	}
	if m, err := png.Decode(bytes.NewReader(o.small[2])); err != nil || m.Bounds().Dx() != 64 {
		t.Fatalf("small copy: %v", err)
	}
}

// The color of an icon is a field of the same body: kept with the icon, answered by every route that shows it, and
// refused (nothing changes) when it is none of the eight or goes with an emoji.
func TestSpaceIconColor(t *testing.T) {
	t.Parallel()
	l := local(t, LocalOptions{})
	base := "/api/spaces/" + LocalSpaceID
	if w := send(t, l, "PUT", base+"/icon", "application/json", []byte(`{"icon":"heart","color":"red"}`)); w.Code != 200 || strings.TrimSpace(w.Body.String()) != `{"icon":{"icon":"heart","color":"red"}}` {
		t.Fatalf("color: %d %s", w.Code, w.Body)
	}
	if ic := spaceIcon(t, l); ic == nil || ic.Icon != "heart" || ic.Color != "red" {
		t.Fatalf("icon %+v", ic)
	}
	for _, body := range []string{`{"icon":"heart","color":"chartreuse"}`, `{"icon":"heart","color":"#f00"}`, `{"emoji":"🌸","color":"red"}`} {
		w := send(t, l, "PUT", base+"/icon", "application/json", []byte(body))
		if w.Code != 400 || !strings.Contains(w.Body.String(), `"invalid"`) {
			t.Fatalf("%s: %d %s", body, w.Code, w.Body)
		}
	}
	if ic := spaceIcon(t, l); ic == nil || ic.Icon != "heart" || ic.Color != "red" {
		t.Fatalf("a refused color changed the icon: %+v", ic)
	}
	// No color given: the color of the text.
	if w := send(t, l, "PUT", base+"/icon", "application/json", []byte(`{"icon":"heart"}`)); w.Code != 200 || strings.TrimSpace(w.Body.String()) != `{"icon":{"icon":"heart"}}` {
		t.Fatalf("no color: %d %s", w.Code, w.Body)
	}
	if w := send(t, l, "PUT", base+"/icon", "application/json", []byte(`{"icon":"heart","color":"blue"}`)); w.Code != 200 {
		t.Fatal(w.Body)
	}
	if w := send(t, l, "DELETE", base+"/icon", "application/json", nil); w.Code != 204 {
		t.Fatal(w.Body)
	}
	if ic := spaceIcon(t, l); ic != nil {
		t.Fatalf("icon %+v", ic)
	}
}
