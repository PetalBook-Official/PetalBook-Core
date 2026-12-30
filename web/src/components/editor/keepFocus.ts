import type { MouseEvent, PointerEvent } from 'react'
import type { Editor } from '@tiptap/core'

// What a button of the bar above a phone's keyboard, or of the list above it, needs so that pressing it leaves the
// focus in the text: the keyboard stays up, and the bar and the list with it. The press does not take the focus
// (pointer and mouse), and where the browser focuses the button all the same (the focus a tap gives on its click),
// the focus goes straight back to the text.
//
// Only a press sends the focus back. Focus that comes by the keyboard or from assistive technology stays on the
// button, or these could never be reached by them.
let pressedAt = 0
const PRESS_MS = 700

export function keepFocus(editor: Editor) {
  return {
    onPointerDown: (e: PointerEvent) => {
      pressedAt = Date.now()
      e.preventDefault()
    },
    onMouseDown: (e: MouseEvent) => {
      pressedAt = Date.now()
      e.preventDefault()
    },
    onFocus: () => {
      if (Date.now() - pressedAt < PRESS_MS && !editor.isDestroyed) editor.view.focus()
    },
  }
}

// The same for what is behind the buttons: a disabled one lets the press through to it, and a press between two lands
// there. Not for a field in it, which takes the focus, nor for what React has as its child and the page elsewhere (a menu).
export function keepTextFocus(e: MouseEvent) {
  const at = e.target as Element
  if (e.currentTarget.contains(at) && !at.closest('input, textarea, select, [contenteditable="true"]'))
    e.preventDefault()
}

// What a menu of the bar is given while the keyboard is on the screen (`held`): it takes no focus, neither as it
// opens nor at a press, so the keyboard stays up and the text keeps the cursor. With a mouse or keys a menu takes the
// focus as ever. (`initialFocus` is read by Base UI's menu but is not in its types.)
export function menuProps(editor: Editor, held: boolean): { root: object; content: object } {
  if (!held) return { root: {}, content: {} }
  return {
    root: { modal: false, highlightItemOnHover: false },
    content: { ...keepFocus(editor), initialFocus: false, finalFocus: false, 'data-editor-bar': '' },
  }
}
