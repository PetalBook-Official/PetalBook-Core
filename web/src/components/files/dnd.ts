// Moving pages and folders by dragging: a row or a card is picked up (lib/pickUp says when) and let go on a folder. What
// follows the pointer is the row itself, a copy of it that is no wider than a name needs, a little beside the pointer so
// that the folder under it can be read; for several, the copy lies on a stack with their number. A folder that would take
// it lights up (useDropTarget), one that would not does not, and let go anywhere else it goes back to where it was.
//
// Nothing of the system's drag is used: it would show the link and its address, and could not be styled.
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { carried } from '@/components/ui/carried'
import type { FileItem } from '@/lib/folders'
import { pickable, scrollers, scrollNear, type Held } from '@/lib/pickUp'

export interface Target {
  accepts: (items: FileItem[]) => boolean
  enter: () => void
  leave: () => void
  drop: (items: FileItem[]) => void
}
// The places something can be let go on, by the value of their attribute.
export const TARGET_ATTR = 'data-drop'
export const targets = new Map<string, Target>()

const ENTRY = '[data-file-key]'
const targetAt = (x: number, y: number): Target | null => {
  const el = document.elementFromPoint(x, y)?.closest(`[${TARGET_ATTR}]`)
  return (el && targets.get(el.getAttribute(TARGET_ATTR)!)) ?? null
}

// Holds `items`, shown as `row`. `done` when they have been let go or put back.
export function carry(row: HTMLElement, items: FileItem[], finger: boolean, done: () => void): Held {
  const slip = carried(row, { count: items.length, finger })
  let over: Target | null = null
  const back = () => {
    over?.leave()
    over = null
    slip.back(done)
  }
  return {
    frame: (x, y) => {
      slip.put(x, y)
      scrollNear(scrollers(document.elementFromPoint(x, y)), x, y)
      const under = targetAt(x, y)
      const next = under?.accepts(items) ? under : null
      if (next === over) return
      over?.leave()
      over = next
      next?.enter()
    },
    drop: () => {
      const into = over
      if (!into) return back()
      into.leave()
      slip.into()
      done()
      into.drop(items)
    },
    cancel: back,
  }
}

/** Makes an element something that is dragged to a folder; `dragItems` is asked when it is picked up. */
export function useDragSourceAs(write: boolean, dragItems: () => FileItem[]) {
  const [dragging, setDragging] = useState(false)
  const live = useRef(dragItems)
  useLayoutEffect(() => {
    live.current = dragItems
  })
  const ref = useCallback(
    (el: HTMLElement | null) => {
      if (!el || !write) return
      return pickable(el, () => ({
        lift: (_x, _y, { finger }) => {
          const items = live.current()
          if (items.length === 0) return null
          setDragging(true)
          // (Of a table its title: a row is as wide as the page.)
          const row = el.closest<HTMLElement>(ENTRY)
          return carry(row && row.tagName !== 'TR' ? row : el, items, finger, () => setDragging(false))
        },
      }))
    },
    [write],
  )
  return { dragging, props: { ref } }
}
