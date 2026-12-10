package ghpages

import (
	"context"
	"errors"
)

// PagesInfo is the state of a repository's Pages setting.
type PagesInfo struct {
	// State is "on" (Pages is on), "off" (it is not, and this credential could
	// not turn it on), or "unknown" (the credential may not read the setting).
	State string
	// URL is the address GitHub says the site is at ("" when not said).
	URL string
	// Branch is the branch GitHub serves ("" when not said).
	Branch string
	// Enabled: this call turned Pages on.
	Enabled bool
}

// The values of PagesInfo.State.
const (
	PagesOn      = "on"
	PagesOff     = "off"
	PagesUnknown = "unknown"
)

type pagesJSON struct {
	HTMLURL string `json:"html_url"`
	Source  struct {
		Branch string `json:"branch"`
		Path   string `json:"path"`
	} `json:"source"`
}

// EnsurePages reads the Pages setting of the target's repository and, when it
// is off, turns it on for the branch (the credential needs "Pages: write", or
// to be an administrator of the repository). It never changes a setting that
// is on already, even for another branch: Branch says which one GitHub serves.
// A credential that may not read or change the setting gives PagesUnknown or
// PagesOff, not an error.
func EnsurePages(ctx context.Context, c *Client, t Target) (PagesInfo, error) {
	var p pagesJSON
	_, err := c.do(ctx, "GET", repoPath(t.Owner, t.Repo)+"/pages", nil, &p)
	switch {
	case err == nil:
		return PagesInfo{State: PagesOn, URL: p.HTMLURL, Branch: p.Source.Branch}, nil
	case IsStatus(err, 404):
		// Not on, or not visible: try to turn it on.
	case IsStatus(err, 401, 403):
		return PagesInfo{State: PagesUnknown}, nil
	default:
		return PagesInfo{}, err
	}
	_, err = c.do(ctx, "POST", repoPath(t.Owner, t.Repo)+"/pages", map[string]any{"source": map[string]string{"branch": t.Branch, "path": "/"}}, &p)
	switch {
	case err == nil:
		return PagesInfo{State: PagesOn, URL: p.HTMLURL, Branch: t.Branch, Enabled: true}, nil
	case IsStatus(err, 409):
		// It was turned on in between.
		if _, err := c.do(ctx, "GET", repoPath(t.Owner, t.Repo)+"/pages", nil, &p); err == nil {
			return PagesInfo{State: PagesOn, URL: p.HTMLURL, Branch: p.Source.Branch}, nil
		}
		return PagesInfo{State: PagesUnknown}, nil
	case IsStatus(err, 401, 403, 404, 422):
		return PagesInfo{State: PagesOff}, nil
	}
	var ae *APIError
	if errors.As(err, &ae) {
		return PagesInfo{}, err
	}
	return PagesInfo{}, err
}
