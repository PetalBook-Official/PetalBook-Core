import type { Editor } from '@tiptap/core'

// This editor's own toolbar (another editor on the page, or the bar above a phone's keyboard, is not it): the
// nearest one around the editor's text. On its own, so that what the app loads first (keyboardShell, through
// navPlaces) does not bring the editor with it.
export function toolbarOf(editor: Editor): HTMLElement | null {
  for (let p = editor.view.dom.parentElement; p; p = p.parentElement) {
    const found = p.querySelector<HTMLElement>('[data-editor-toolbar]')
    if (found) return found
  }
  return null
}
