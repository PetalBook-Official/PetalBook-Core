//go:build !linux

package space

// renameNoReplace renames from to to, and fails with fs.ErrExist if to
// exists (see renameNoReplaceChecked).
func renameNoReplace(from, to string) error { return renameNoReplaceChecked(from, to) }
