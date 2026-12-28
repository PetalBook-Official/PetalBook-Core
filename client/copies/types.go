package copies

import (
	"context"
	"path"
	"slices"
	"time"

	"petalbook.app/core/engine/filetypes"
)

// What a space takes as attachments (docs/api.md, "Which types may be
// attached"). The copy keeps the rule the server said last, and refuses by it
// without a connection; the server is the judge of what is sent. An attachment
// that is refused is held like one that is too large.

// SaysType is the server's refusal of a file's type.
const SaysType = "file_type_not_allowed"

// SaysContent is its refusal of a file whose content is not what its name says.
const SaysContent = "file_content_mismatch"

// contentStays says whether a file that was refused for its content would be
// refused again: only a space that takes every type does not look at it.
func contentStays(h Held, types []string) bool {
	return h.Reason == HeldContent && !filetypes.Allows(types, filetypes.All)
}

// takes says whether a rule takes the file at a path. What keeps a folder is no
// attachment.
func takes(types []string, p string) bool {
	return path.Base(p) == ".gitkeep" || filetypes.Allows(types, filetypes.Ext(p))
}

// KnownTypes is the rule of the server's space that id is a copy of, as it was
// said last; nil for no rule, and for a space that is no copy.
func (s *Service) KnownTypes(id string) []string {
	r, _ := s.row(id)
	return slices.Clone(r.Types)
}

// TypesFor is KnownTypes for a file that is being added, name, or for many ("").
// Before it says no, the server is asked again when it can be, so that a rule
// that was lifted counts at once.
func (s *Service) TypesFor(ctx context.Context, id, name string) []string {
	r, ok := s.row(id)
	if !ok {
		return nil
	}
	if !filetypes.Allows(r.Types, filetypes.All) && (name == "" || !takes(r.Types, name)) {
		r = s.rulesNow(ctx, r)
	}
	return slices.Clone(r.Types)
}

// sameRules says whether the server says of a space what the row has.
func sameRules(r row, in Info) bool {
	return r.MaxFile == in.MaxFile && slices.Equal(r.Types, in.AttachmentTypes)
}

// rulesNow asks the server for its rules on a file, which may be others since it
// said them. Without a network the ones that are known hold.
func (s *Service) rulesNow(ctx context.Context, r row) row {
	cred := s.credOf(r)
	if cred == nil {
		return r
	}
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	in, err := cred.up.Info(ctx, r.Space)
	if err != nil || sameRules(r, in) {
		return r
	}
	r.MaxFile, r.Types = in.MaxFile, in.AttachmentTypes
	if err := s.update(ctx, r.ID, func(r *row) { r.MaxFile, r.Types = in.MaxFile, in.AttachmentTypes }, nil); err != nil {
		s.log.Warn("the server's rules on a file could not be noted", "error", err)
	}
	return r
}

// heardRules reads the rules of a space again when heads says they are others,
// and has what was held and may go now be sent.
func (s *Service) heardRules(ctx context.Context, cred *credential, r row, h Head) (row, error) {
	if h.State != HeadOK || h.Rules == "" || h.Rules == r.Rules {
		return r, nil
	}
	asked, cancel := context.WithTimeout(ctx, answerTimeout)
	defer cancel()
	in, err := cred.up.Info(asked, r.Space)
	if err != nil {
		return r, nil // the next heads says it again
	}
	if err := s.update(ctx, r.ID, func(r *row) { r.MaxFile, r.Types, r.Rules = in.MaxFile, in.AttachmentTypes, h.Rules }, nil); err != nil {
		return r, err
	}
	now, ok := s.row(r.ID)
	if !ok {
		return r, nil
	}
	if slices.ContainsFunc(now.Held, func(h Held) bool {
		return h.Reason == HeldType && takes(now.Types, h.Path) ||
			h.Reason == HeldContent && !contentStays(h, now.Types) ||
			h.Reason == HeldTooLarge && h.Limit > 0 && h.Limit != maxPartText && h.Limit < now.MaxFile
	}) {
		s.mu.Lock()
		if c := s.copies[r.ID]; c != nil {
			c.dirty = true
		}
		s.mu.Unlock()
	}
	return now, nil
}

// refusedType takes what a refusal of a type says the space takes, and has the
// rest of its rules read again.
func (s *Service) refusedType(ctx context.Context, r *row, allowed []string) {
	if len(allowed) == 0 {
		return
	}
	r.Types = allowed
	if err := s.update(ctx, r.ID, func(r *row) { r.Types, r.Rules = allowed, "" }, nil); err != nil {
		s.log.Warn("the types a space takes could not be noted", "error", err)
	}
}
