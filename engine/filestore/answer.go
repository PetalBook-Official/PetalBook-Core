package filestore

import (
	"context"
	"errors"
)

// Answer is what the server said to a change that was on its way.
type Answer struct {
	// Commit is the commit that holds the change.
	Commit string
	// Old: the commit the copy is at (Coming.Tip) is Commit or has it in its
	// history, so that a set received since says more of these files than Files
	// does. It is never so while Tip is Change.Tip; else only the server can tell
	// (space.ChangesRequest.Ask).
	Old bool
	// Files are the files of the change as they are in Commit, one for each of
	// Change.Pages and in that order.
	Files []AnsweredFile
}

// AnsweredFile is a file of a change as the server has it now.
type AnsweredFile struct {
	Page string // the id, "" for what is no page
	// Path is where it is, which need not be where it was wished, and Blob its
	// content. Both are "" when it is Deleted.
	Path, Blob string
	Deleted    bool
	// Text is there when the content is not the one that was sent, and nil else.
	// Of what is no page the server sends none, and Blob alone tells.
	Text []byte
}

// errNotBuilt: writing on a device without Git is not finished, and nothing
// sends from one (client/copies, Options.Writes).
var errNotBuilt = errors.New("the answer to a change cannot be taken in yet")

// Answered takes in the answer to the change id and ends the change. What was
// sent becomes what the server had: the base of whatever was typed since, which
// stays as it is. What the server made of it waits (Waiting) for the next Place,
// so no file of the space is touched here. Of an Old answer Files are not used:
// what the server has is then what the set said that was taken in.
//
// It may be stopped anywhere: the change is on its way until all of that is on
// the disk, so it is sent again, and the same answer is taken in again. For a
// change that is not on its way any more it does nothing. An answer that is not
// about the files of the change is refused, and changes nothing.
func (s *Store) Answered(ctx context.Context, id string, a Answer) error { return errNotBuilt }
