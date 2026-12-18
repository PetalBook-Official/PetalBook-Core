package space

import (
	"strings"

	"go.yaml.in/yaml/v4"
)

// A space's inbox, the folder quick notes go to, is kept in the space's own
// repository so that it travels with an export, a sync and a move: it is
// `inbox` in space.yml, a folder path. The default is not written.

const (
	// DefaultInbox is the inbox of a space whose space.yml does not say.
	DefaultInbox = "Inbox"

	inboxKey = "inbox"
)

// Inbox is the folder quick notes go to as space.yml says it; ok is false when
// the file does not say (the inbox is then DefaultInbox, or what the caller
// keeps). A value that cannot be a folder is read as none. An evicted space has
// none here.
func (s *Space) Inbox() (folder string, ok bool) {
	if s.evicted {
		return "", false
	}
	if c := s.config(); c.inbox != "" {
		return c.inbox, true
	}
	return "", false
}

// SetInbox makes folder the inbox of the space, in one commit by by. The
// default is the absence of the key: setting it takes the key away.
func (s *Space) SetInbox(by Author, folder string) error {
	if err := s.Writable(); err != nil {
		return err
	}
	if err := ValidInbox(folder); err != nil {
		return invalidf("The inbox is a folder path: %v", err)
	}
	_, err := mutate(s, by, func(tx *txn) (struct{}, error) {
		return struct{}{}, s.editSpaceFile(tx, func(top *yaml.Node) (bool, error) {
			cur, at := mapValue(top, inboxKey)
			if folder == DefaultInbox {
				if at < 0 && cur == nil {
					return false, nil
				}
				removeKey(top, inboxKey)
				return true, nil
			}
			if at >= 0 && cur != nil && cur.Kind == yaml.ScalarNode && cur.Value == folder {
				return false, nil
			}
			setKey(top, inboxKey, textNode(folder))
			return true, nil
		})
	})
	return err
}

// inboxOf reads the top-level inbox of a settings document: a folder path;
// anything else is none, as the other settings are read.
func inboxOf(doc *yaml.Node) string {
	if doc == nil || len(doc.Content) == 0 {
		return ""
	}
	n, _ := mapValue(doc.Content[0], inboxKey)
	if n == nil || n.Kind != yaml.ScalarNode || n.Tag != "!!str" {
		return ""
	}
	v := n.Value
	if v != strings.TrimSpace(v) || ValidInbox(v) != nil {
		return ""
	}
	return v
}
