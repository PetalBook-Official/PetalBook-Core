// Package ghpages pushes a static site (engine/publish.BuildSite) to a branch of
// a GitHub repository through the Git Data API, and reads and turns on the
// repository's Pages setting (docs/api.md, "Public pages", "GitHub Pages"). It
// runs no git process: a push is blobs, trees, one commit and one ref update,
// never forced, and it only ever replaces or removes the paths its own manifest
// (.petalbook-pages.json, in the branch) lists, so a file somebody else put
// there stays. The server and the local engine share it; each brings its own
// credential.
package ghpages

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// DefaultAPI is GitHub's API address.
const DefaultAPI = "https://api.github.com"

// MaxSiteBytes is the size of a Pages site GitHub allows.
const MaxSiteBytes int64 = 1 << 30

// maxBlob is the largest file GitHub's blob API takes.
const maxBlob = 100 << 20

// Client talks to GitHub's API with one credential.
type Client struct {
	// API is the base address of the API (DefaultAPI when empty).
	API string
	// Token is the credential (an installation's or a person's token).
	Token string
	// HTTP is the client to use (a default with a timeout when nil).
	HTTP *http.Client
	// UserAgent is sent with every request ("petalbook" when empty).
	UserAgent string
}

var defaultHTTP = &http.Client{Timeout: 5 * time.Minute}

// APIError is an answer of GitHub that is not a success.
type APIError struct {
	Status  int
	Message string
	// RetryAfter is how long GitHub asks to wait before asking again (0: not said).
	RetryAfter time.Duration
	Method     string
	Path       string
}

func (e *APIError) Error() string {
	return fmt.Sprintf("GitHub answered %d to %s %s: %s", e.Status, e.Method, e.Path, e.Message)
}

// IsStatus reports whether err is an APIError with one of the statuses.
func IsStatus(err error, codes ...int) bool {
	var ae *APIError
	if !errors.As(err, &ae) {
		return false
	}
	for _, c := range codes {
		if ae.Status == c {
			return true
		}
	}
	return false
}

func (c *Client) base() string {
	if c.API == "" {
		return DefaultAPI
	}
	return strings.TrimRight(c.API, "/")
}

func (c *Client) do(ctx context.Context, method, path string, body, out any) (http.Header, error) {
	var rd io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return nil, err
		}
		rd = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(ctx, method, c.base()+path, rd)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+c.Token)
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("X-GitHub-Api-Version", "2022-11-28")
	ua := c.UserAgent
	if ua == "" {
		ua = "petalbook"
	}
	req.Header.Set("User-Agent", ua)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	h := c.HTTP
	if h == nil {
		h = defaultHTTP
	}
	resp, err := h.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 64<<20))
	if resp.StatusCode/100 != 2 {
		ae := &APIError{Status: resp.StatusCode, Method: method, Path: path}
		var m struct {
			Message string `json:"message"`
		}
		_ = json.Unmarshal(data, &m)
		ae.Message = m.Message
		if ae.Message == "" {
			ae.Message = strings.TrimSpace(string(data))
			if len(ae.Message) > 200 {
				ae.Message = ae.Message[:200]
			}
		}
		ae.RetryAfter = retryAfter(resp.Header)
		return resp.Header, ae
	}
	if out != nil && len(data) > 0 {
		if err := json.Unmarshal(data, out); err != nil {
			return resp.Header, fmt.Errorf("GitHub's answer to %s %s is not JSON: %w", method, path, err)
		}
	}
	return resp.Header, nil
}

// retryAfter reads how long GitHub asks to wait: Retry-After, or the reset of a
// rate limit that has no requests left.
func retryAfter(h http.Header) time.Duration {
	if v := h.Get("Retry-After"); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n >= 0 {
			return time.Duration(n) * time.Second
		}
	}
	if h.Get("X-RateLimit-Remaining") == "0" {
		if n, err := strconv.ParseInt(h.Get("X-RateLimit-Reset"), 10, 64); err == nil {
			if d := time.Until(time.Unix(n, 0)); d > 0 {
				return d
			}
		}
	}
	return 0
}

func repoPath(owner, repo string) string {
	return "/repos/" + url.PathEscape(owner) + "/" + url.PathEscape(repo)
}

// RepoInfo is what GitHub says of a repository.
type RepoInfo struct {
	ID            int64  `json:"id"`
	FullName      string `json:"full_name"`
	Private       bool   `json:"private"`
	DefaultBranch string `json:"default_branch"`
	HTMLURL       string `json:"html_url"`
	Permissions   struct {
		Push  bool `json:"push"`
		Admin bool `json:"admin"`
	} `json:"permissions"`
}

// Repo reads a repository.
func (c *Client) Repo(ctx context.Context, owner, repo string) (*RepoInfo, error) {
	var r RepoInfo
	if _, err := c.do(ctx, "GET", repoPath(owner, repo), nil, &r); err != nil {
		return nil, err
	}
	return &r, nil
}
