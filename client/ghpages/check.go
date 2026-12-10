package ghpages

import (
	"context"
	"errors"
	"fmt"
)

// Target is where a site is pushed.
type Target struct {
	Owner, Repo, Branch string
}

func (t Target) String() string { return t.Owner + "/" + t.Repo + "@" + t.Branch }

// The reasons a target cannot be pushed to (CheckError.Reason).
const (
	ReasonNotFound     = "not_found"    // no such repository, or the credential cannot see it
	ReasonNoPush       = "no_push"      // the credential cannot write there
	ReasonEmpty        = "empty"        // the repository has no commit yet (GitHub's Git Data API needs one)
	ReasonUnauthorized = "unauthorized" // GitHub does not accept the credential
	ReasonUnavailable  = "unavailable"  // GitHub could not be asked
)

// CheckError says why a target cannot be pushed to.
type CheckError struct {
	Reason string
	Msg    string
	Err    error
}

func (e *CheckError) Error() string { return e.Msg }
func (e *CheckError) Unwrap() error { return e.Err }

// Check says whether the credential can push to the target: nil, or a
// *CheckError. The branch need not exist (a push makes it).
func Check(ctx context.Context, c *Client, t Target) error {
	r, err := c.Repo(ctx, t.Owner, t.Repo)
	if err != nil {
		return classify(err, t)
	}
	if !r.Permissions.Push && !r.Permissions.Admin {
		return &CheckError{Reason: ReasonNoPush, Msg: fmt.Sprintf("the credential cannot write to %s/%s", t.Owner, t.Repo)}
	}
	_, err = c.getRef(ctx, t)
	switch {
	case err == nil, IsStatus(err, 404) && !isEmpty(err):
		return nil
	case isEmpty(err):
		return &CheckError{Reason: ReasonEmpty, Msg: fmt.Sprintf("%s/%s has no commit yet: make a first commit (a README) before publishing to it", t.Owner, t.Repo), Err: err}
	}
	return classify(err, t)
}

func isEmpty(err error) bool {
	var ae *APIError
	return errors.As(err, &ae) && ae.Status == 409
}

func classify(err error, t Target) error {
	var ae *APIError
	if errors.As(err, &ae) {
		switch ae.Status {
		case 404:
			return &CheckError{Reason: ReasonNotFound, Msg: fmt.Sprintf("%s/%s does not exist, or the credential cannot see it", t.Owner, t.Repo), Err: err}
		case 401:
			return &CheckError{Reason: ReasonUnauthorized, Msg: "GitHub does not accept the credential", Err: err}
		case 403:
			if ae.RetryAfter > 0 {
				return &CheckError{Reason: ReasonUnavailable, Msg: "GitHub is limiting requests for a moment", Err: err}
			}
			return &CheckError{Reason: ReasonNoPush, Msg: fmt.Sprintf("the credential may not use %s/%s", t.Owner, t.Repo), Err: err}
		}
	}
	return &CheckError{Reason: ReasonUnavailable, Msg: "could not reach GitHub", Err: err}
}
