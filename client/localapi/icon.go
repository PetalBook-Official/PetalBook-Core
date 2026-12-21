package localapi

import (
	"errors"
	"mime"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"

	"petalbook.app/core/engine/images"
	"petalbook.app/core/engine/space"
)

// A space's icon (docs/api.md, "A space's icon"): kept in the space's
// repository (engine/space/icon.go); these are its routes.

// SpaceIcon is the icon of a Space: exactly one of the three fields.
type SpaceIcon struct {
	Emoji string `json:"emoji,omitempty"`
	// Icon is the name of a Lucide icon the web app ships.
	Icon string `json:"icon,omitempty"`
	// Color is one of the eight colors of an icon, for Icon only; left out for the color of the text.
	Color string `json:"color,omitempty"`
	// URL is where the image is served, with the version in it.
	URL string `json:"url,omitempty"`
}

// SpaceIconOf is the icon of the space with the id as the Space object shows
// it: nil for none.
func SpaceIconOf(id string, ic space.Icon) *SpaceIcon {
	switch {
	case ic.Emoji != "":
		return &SpaceIcon{Emoji: ic.Emoji}
	case ic.Name != "":
		return &SpaceIcon{Icon: ic.Name, Color: ic.Color}
	case ic.Image:
		return &SpaceIcon{URL: SpaceIconURL(id, ic.Version)}
	}
	return nil
}

// SpaceIconURL is where the image of a space's icon is served.
func SpaceIconURL(id, version string) string {
	return "/api/avatars/spaces/" + url.PathEscape(id) + "?v=" + url.QueryEscape(version)
}

// IconObserver is implemented by a Host that has more to do when a space's icon
// changes (the server keeps a small copy of it and writes the audit row). It is
// called after the change is made, with the icon as it is now, kind (what the
// audit says) one of "emoji", "icon", "image" and "none", and, for an image,
// small, the copy images.Thumbnail made of it.
type IconObserver interface {
	SpaceIconChanged(c *Call, kind string, icon space.Icon, small []byte)
}

// PutSpaceIcon is PUT /api/spaces/{space}/icon: {"emoji": …}, {"icon": …, "color": …} or
// an image as the body.
func (h *Handlers) PutSpaceIcon(c *Call) {
	if !c.Space.CanManage {
		WriteError(c.W, http.StatusForbidden, "forbidden", "Only those who manage the space may change its icon.")
		return
	}
	mt, _, _ := mime.ParseMediaType(c.R.Header.Get("Content-Type"))
	sp := c.Space.Space
	by := h.host.Author(c)
	switch {
	case mt == "application/json":
		var req struct {
			Emoji *string `json:"emoji"`
			Icon  *string `json:"icon"`
			Color *string `json:"color"`
		}
		if !h.readJSON(c.W, c.R, &req, false) {
			return
		}
		var err error
		var kind string
		color := ""
		if req.Color != nil {
			color = *req.Color
		}
		switch {
		case (req.Emoji == nil) == (req.Icon == nil):
			WriteError(c.W, http.StatusBadRequest, "invalid", "Give an emoji or an icon, one of them.")
			return
		case req.Emoji != nil && color != "":
			WriteError(c.W, http.StatusBadRequest, "invalid", "A color goes with an icon, not with an emoji.")
			return
		case req.Emoji != nil:
			kind, err = "emoji", sp.SetIconEmoji(by, *req.Emoji)
		default:
			kind, err = "icon", sp.SetIconName(by, *req.Icon, color)
		}
		if err != nil {
			h.fail(c.W, err)
			return
		}
		h.iconChanged(c, kind, nil)
	case strings.HasPrefix(mt, "image/"):
		if n := c.R.ContentLength; n > space.MaxIconImageBytes {
			h.fail(c.W, images.ErrTooLarge{Limit: space.MaxIconImageBytes})
			return
		}
		rc := http.NewResponseController(c.W)
		_ = rc.SetReadDeadline(time.Now().Add(uploadTimeout))
		img, _, err := sp.SetIconImage(by, c.R.Body)
		if err != nil {
			h.fail(c.W, err)
			return
		}
		h.iconChanged(c, "image", &img)
	default:
		WriteError(c.W, http.StatusUnsupportedMediaType, "invalid", "Send the icon as application/json, or the image with the Content-Type of the image.")
		return
	}
	WriteJSON(c.W, http.StatusOK, struct {
		Icon *SpaceIcon `json:"icon"`
	}{SpaceIconOf(c.Space.ID, sp.Icon())})
}

// DeleteSpaceIcon is DELETE /api/spaces/{space}/icon: back to the default.
func (h *Handlers) DeleteSpaceIcon(c *Call) {
	if !c.Space.CanManage {
		WriteError(c.W, http.StatusForbidden, "forbidden", "Only those who manage the space may change its icon.")
		return
	}
	if err := c.Space.Space.ClearIcon(h.host.Author(c)); err != nil {
		h.fail(c.W, err)
		return
	}
	h.iconChanged(c, "none", nil)
	c.W.WriteHeader(http.StatusNoContent)
}

func (h *Handlers) iconChanged(c *Call, kind string, img *images.Image) {
	o, ok := h.host.(IconObserver)
	if !ok {
		return
	}
	var small []byte
	if img != nil {
		small, _ = images.Thumbnail(*img)
	}
	o.SpaceIconChanged(c, kind, c.Space.Space.Icon(), small)
}

// GetSpaceAvatar is GET /api/avatars/spaces/{id}?v=…: the image of a space's
// icon, as it is re-encoded now. The space is the caller's to read (the host
// opened it), so one they cannot open is a 404 like a space with no image.
func (h *Handlers) GetSpaceAvatar(c *Call) {
	img, version, err := c.Space.Space.IconImage()
	if err != nil {
		if errors.Is(err, space.ErrNotFound) {
			WriteError(c.W, http.StatusNotFound, "not_found", "No such image.")
			return
		}
		h.fail(c.W, err)
		return
	}
	hdr := c.W.Header()
	hdr.Set("Content-Type", img.Type)
	hdr.Set("Content-Security-Policy", "default-src 'none'")
	hdr.Set("ETag", `"`+version+`"`)
	if v := c.R.URL.Query().Get("v"); v == version {
		// private: the space may be, and a shared cache must not keep its icon.
		hdr.Set("Cache-Control", "private, max-age=31536000, immutable")
	} else {
		// The address is of an image the space had; what is sent is the one it
		// has, which must not be kept under the old address.
		hdr.Set("Cache-Control", "private, no-cache")
	}
	if NoneMatch(c.R.Header.Get("If-None-Match"), version) {
		c.W.WriteHeader(http.StatusNotModified)
		return
	}
	c.W.Header().Set("Content-Length", strconv.Itoa(len(img.Data)))
	c.W.WriteHeader(http.StatusOK)
	_, _ = c.W.Write(img.Data)
}
