// What a list that opens at the cursor (the `[[` picker, the `/` menu) needs: its place, and the ARIA wiring of one while the editor keeps the focus (the `[[` picker, the `/`
// that keeps the editor focused: the editor says it controls a popup list and which row is chosen, as a combobox does. Without it a
// screen reader hears nothing of the list.

import { useEffect, useLayoutEffect, useState } from 'react'
import type { Editor } from '@tiptap/core'

export const rowId = (base: string, index: number) => `${base}-row-${index}`

const ATTRIBUTES = ['aria-expanded', 'aria-controls', 'aria-autocomplete', 'aria-haspopup', 'aria-activedescendant']

// Set while the list is open: `listId` is the id of its role="listbox", `activeId` the id of the chosen row
// (none when there is no row).
export function useEditorListbox(editor: Editor, listId: string, activeId: string | undefined) {
  useEffect(() => {
    const dom = editor.view.dom
    dom.setAttribute('aria-expanded', 'true')
    dom.setAttribute('aria-controls', listId)
    dom.setAttribute('aria-autocomplete', 'list')
    dom.setAttribute('aria-haspopup', 'listbox')
    return () => ATTRIBUTES.forEach((a) => dom.removeAttribute(a))
  }, [editor, listId])
  useEffect(() => {
    const dom = editor.view.dom
    if (activeId) dom.setAttribute('aria-activedescendant', activeId)
    else dom.removeAttribute('aria-activedescendant')
  }, [editor, activeId])
}

export interface ListPlace {
  left: number
  top: number
  // Above the line: `top` is where the list ends.
  transform?: string
  maxHeight: number
}

// The list is at most 18rem tall and has a line of hint below it.
const LIST_ROOM = 330
const LIST_WIDTH = 352

// Below the line the cursor is on, or above it where there is more room, and never past what is in view: an on-screen
// keyboard covers the end of the window (the visual viewport's lower edge).
function placeByCaret(c: { left: number; top: number; bottom: number }): ListPlace {
  const full = document.documentElement.clientHeight || window.innerHeight
  const vv = window.visualViewport
  const from = vv ? vv.offsetTop : 0
  const to = vv ? Math.min(full, vv.offsetTop + vv.height) : full
  const left = Math.max(8, Math.min(c.left, window.innerWidth - LIST_WIDTH - 8))
  const below = to - c.bottom - 6 - 8
  const above = c.top - from - 6 - 8
  return below >= LIST_ROOM || below >= above
    ? { left, top: c.bottom + 6, maxHeight: Math.max(0, below) }
    : // (By its top and not by `bottom`: what a fixed box's bottom is measured from grows when a browser's toolbar hides.)
      { left, top: c.top - 6, transform: 'translateY(-100%)', maxHeight: Math.max(0, above) }
}

// The place of a list at the position `to`, found again when the page scrolls or the view changes. Null before it is
// known, or where the position cannot be measured.
export function useCaretPlace(editor: Editor, to: number): ListPlace | null {
  const [pos, setPos] = useState<ListPlace | null>(null)
  useLayoutEffect(() => {
    const place = () => {
      try {
        setPos(placeByCaret(editor.view.coordsAtPos(to)))
      } catch {
        setPos(null)
      }
    }
    place()
    const vv = window.visualViewport
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    vv?.addEventListener('resize', place)
    vv?.addEventListener('scroll', place)
    return () => {
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
      vv?.removeEventListener('resize', place)
      vv?.removeEventListener('scroll', place)
    }
  }, [editor, to])
  return pos
}
