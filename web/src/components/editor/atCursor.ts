import { useLayoutEffect, useState } from 'react'
import type { Editor } from '@tiptap/core'
import { scrollerOf, viewOf, viewTop } from '@/lib/keepPlace'
import { useEdgePadding } from '@/lib/windowEdges'

// Where a list that opens at the cursor stands (`/`, `[[`): below the line, or above it where there is no room below,
// no taller than what is in view, and clear of what a shell reserves at the window's edges.

const WIDTH = 352
// The list is at most 18rem tall and has a line of hint below it.
const NEED = 330
// Three rows of it, as high as a finger has them. Where that does not fit beside the line, the line is scrolled to the top of
// what is in view, and the list lies over the bar above the keyboard, as that bar's own sheets do.
const LEAST = 3 * 48 + 8
// Less than this covered is no keyboard.
const KEYBOARD_MIN = 120
// What it keeps from an edge where nothing is said to be reserved.
const GAP = 8

// `top` is where the list starts, or with `transform`, above the line, where it ends.
// `tight`: too low for three rows as they are (index.css).
export type AtCursor = { tight: boolean; style: AtStyle }
type AtStyle = { left: number; maxWidth: number; maxHeight: number; top: number; transform?: string }

export function useAtCursor(editor: Editor, to: number): AtCursor | null {
  const edges = useEdgePadding()
  const [pos, setPos] = useState<AtCursor | null>(null)
  useLayoutEffect(() => {
    let raised = false
    const place = (): void => {
      try {
        const c = editor.view.coordsAtPos(to)
        const pad = edges ?? { top: GAP, right: GAP, bottom: GAP, left: GAP }
        const width = Math.min(WIDTH, window.innerWidth - pad.left - pad.right)
        const left = Math.max(pad.left, Math.min(c.left, window.innerWidth - pad.right - width))
        // What is in view: a keyboard takes the end of it, and the editor's bar above the keyboard some more. (A zoom
        // with two fingers is not a keyboard.)
        const vv = window.visualViewport && window.visualViewport.scale <= 1.01 ? window.visualViewport : null
        // (Not the bar that is made ahead of the keyboard, which is not seen.)
        const bar = document.querySelector(':not([data-ahead]) > [data-editor-bar]')?.getBoundingClientRect()
        // The height of the page: iOS shrinks `innerHeight` with the keyboard.
        const height = document.documentElement.clientHeight
        const scroller = scrollerOf(editor.view.dom)
        // Over a keyboard it lies on none of the bars at the top either.
        const keyboard = !!vv && vv.height < height - KEYBOARD_MIN
        const first = Math.max(pad.top, (vv ? viewTop() : 0) + GAP, keyboard ? viewOf(scroller).top + GAP : 0)
        const end = Math.min(height - pad.bottom, vv ? viewTop() + vv.height - GAP : Infinity)
        let last = Math.min(end, bar && bar.height > 0 ? bar.top - 6 : Infinity)
        let under = last - c.bottom - 6
        const over = c.top - 6 - first
        if (keyboard && Math.max(under, over) < LEAST) {
          last = end
          under = last - c.bottom - 6
          const by = c.top - first
          // (Once: whoever scrolls after that is a person.)
          if (scroller && !raised && under < LEAST && by > 0) {
            raised = true
            const was = scroller.scrollTop
            scroller.scrollTop += by
            if (scroller.scrollTop !== was) return place()
          }
        }
        const at = { left, maxWidth: width }
        const stand = (style: AtStyle) => setPos({ tight: style.maxHeight < LEAST, style })
        stand(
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
    const resized = () => {
      raised = false
      again()
    }
    window.addEventListener('scroll', again, true)
    window.addEventListener('resize', resized)
    vv?.addEventListener('resize', resized)
    vv?.addEventListener('scroll', again)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', again, true)
      window.removeEventListener('resize', resized)
      vv?.removeEventListener('resize', resized)
      vv?.removeEventListener('scroll', again)
    }
  }, [editor, to, edges])
  return pos
}
