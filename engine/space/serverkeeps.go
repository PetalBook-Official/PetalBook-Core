package space

import (
	"errors"
	"strings"
)

// ErrServerKeeps refuses a change that only the server can make of a space it
// keeps (Options.ServerKeeps).
var ErrServerKeeps = errors.New("this can only be changed on the server")

// serversOwn refuses a change that writes one of these files. It is the last
// question, asked before anything is journaled: what changes the settings along
// with something else asks before it touches that (planSpaceInline).
func (s *Space) serversOwn(rels ...string) error {
	if !s.serverKeeps {
		return nil
	}
	for _, rel := range rels {
		if strings.HasPrefix(rel, ".petalbook/") {
			return ErrServerKeeps
		}
	}
	return nil
}
