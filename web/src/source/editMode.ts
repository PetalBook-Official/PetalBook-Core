// Which way the person edits, as this browser remembers it. Apart from the source view, which brings the editor's code
// with it: a page that has no editor yet asks for it too.

export type EditMode = 'rich' | 'source' | 'split'
const MODE_KEY = 'pb.editor.mode'

export function loadMode(): EditMode {
  try {
    const m = window.localStorage.getItem(MODE_KEY)
    return m === 'source' || m === 'split' ? m : 'rich'
  } catch {
    return 'rich'
  }
}
export function saveMode(mode: EditMode) {
  try {
    window.localStorage.setItem(MODE_KEY, mode)
  } catch {
    // Not remembered, then.
  }
}
