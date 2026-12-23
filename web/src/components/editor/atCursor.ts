import { useLayoutEffect, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { useEdgePadding } from '@/lib/windowEdges'

// Where a list that opens at the cursor stands (`/`, `[[`): below the line, or above it where there is no room below,
// no taller than what is in view, and clear of what a shell reserves at the window's edges.

const WIDTH = 352
// The list is at most 18rem tall and has a line of hint below it.
const NEED = 330
// What it keeps from an edge where nothing is said to be reserved.
const GAP = 8

// `top` is where the list starts, or with `transform`, above the line, where it ends.
export type AtCursor = { left: number; maxWidth: number; maxHeight: number; top: number; transform?: string }

export function useAtCursor(editor: Editor, to: number): AtCursor | null {
  const edges = useEdgePadding()
  const [pos, setPos] = useState<AtCursor | null>(null)
  useLayoutEffect(() => {
    const place = () => {
      try {
        const c = editor.view.coordsAtPos(to)
        const pad = edges ?? { top: GAP, right: GAP, bottom: GAP, left: GAP }
        const width = Math.min(WIDTH, window.innerWidth - pad.left - pad.right)
        const left = Math.max(pad.left, Math.min(c.left, window.innerWidth - pad.right - width))
        // What is in view: a keyboard takes the end of it, and the editor's bar above the keyboard some more. (A zoom
        // with two fingers is not a keyboard.)
        const vv = window.visualViewport && window.visualViewport.scale <= 1.01 ? window.visualViewport : null
        const bar = document.querySelector('[data-editor-bar]')?.getBoundingClientRect()
        const first = Math.max(pad.top, (vv?.offsetTop ?? 0) + GAP)
        // The height of the page: iOS shrinks `innerHeight` with the keyboard.
        const height = document.documentElement.clientHeight
        const last = Math.min(
          height - pad.bottom,
          vv ? vv.offsetTop + vv.height - GAP : Infinity,
          bar && bar.height > 0 ? bar.top - 6 : Infinity,
        )
        const under = last - c.bottom - 6
        const over = c.top - 6 - first
        const at = { left, maxWidth: width }
        setPos(
          under >= NEED || under >= over
            ? { ...at, top: Math.max(c.bottom + 6, first), maxHeight: Math.max(0, under) }
            : {
                ...at,
                // Said from the top and not by `bottom`: what a fixed box's bottom is measured from grows when a
                // browser's toolbar hides.
                top: Math.min(c.top - 6, last),
                transform: 'translateY(-100%)',
                maxHeight: Math.max(0, Math.min(over, last - first)),
              },
        )
      } catch {
        setPos(null)
      }
    }
    // The bar above the keyboard, and the page's layout inside it, come a moment after the view changes.
    let frame = 0
    const again = () => {
      place()
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(place)
    }
    again()
    const vv = window.visualViewport
    window.addEventListener('scroll', again, true)
    window.addEventListener('resize', again)
    vv?.addEventListener('resize', again)
    vv?.addEventListener('scroll', again)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', again, true)
      window.removeEventListener('resize', again)
      vv?.removeEventListener('resize', again)
      vv?.removeEventListener('scroll', again)
    }
  }, [editor, to, edges])
  return pos
}
