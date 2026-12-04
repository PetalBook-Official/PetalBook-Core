package gitstore

import "runtime"

// hasExecBit says whether files here have an executable bit. Windows has
// none: every file reads as not executable there, so a file keeps the mode
// Git has for it, as git itself does there (core.fileMode is false).
const hasExecBit = runtime.GOOS != "windows"

// seenMode is the mode to record for a file whose permission bits give the
// mode seen (modeFile or modeExec, or modeLink for a link), which Git has with
// the mode had ("" for none), where files have an executable bit (execBit) or
// not. Without one, a file Git has as executable stays so.
func seenMode(seen, had string, execBit bool) string {
	if !execBit && seen == modeFile && had == modeExec {
		return modeExec
	}
	return seen
}
