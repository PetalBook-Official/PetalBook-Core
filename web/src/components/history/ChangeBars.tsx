import { useEffect, useState, type RefObject } from 'react'
import { cn } from '@/lib/utils'

interface Bar {
  top: number
  height: number
  kind: string
  // The classes of the color of who made it.
  by: string
}

// (A cell has its own outline, and a rule is a line itself.)
const BLOCKS = '[data-diff]:not(ins, del, span, td, th, hr)'
const kindOf = (el: HTMLElement) => (el.hasAttribute('data-diff-move') ? 'move' : el.dataset.diff!)

// From the layout and not from the screen, where a window that is opening is still smaller.
function topIn(root: HTMLElement, el: HTMLElement): number {
  let top = 0
  for (let at: HTMLElement | null = el; at && at !== root; at = at.offsetParent as HTMLElement | null)
    top += at.offsetTop
  return top
}

function barsOf(root: HTMLElement, only: number | null): Bar[] {
  const bars: Bar[] = []
  for (const el of root.querySelectorAll<HTMLElement>(BLOCKS)) {
    const kind = kindOf(el)
    const around = el.parentElement?.closest<HTMLElement>(BLOCKS)
    const dimmed = only !== null && el.dataset.editor !== undefined && el.dataset.editor !== String(only)
    if (dimmed || (around && root.contains(around) && kindOf(around) === kind)) continue
    const by = [...el.classList].filter((c) => /^pb-ed-\d+$/.test(c)).join(' ')
    bars.push({ top: topIn(root, el), height: el.offsetHeight, kind, by })
  }
  return bars
}

// The lines beside the blocks that changed as a whole: all of them straight and at one place, however deep the block
// stands and whatever its shape. `root` is positioned and holds the comparison.
export function ChangeBars({
  root,
  doc,
  only,
}: {
  root: RefObject<HTMLElement | null>
  // Read again when these change.
  doc: unknown
  only: number | null
}) {
  const [bars, setBars] = useState<Bar[]>([])
  useEffect(() => {
    const el = root.current
    if (!el) return
    const read = () => {
      const next = barsOf(el, only)
      setBars((was) => (JSON.stringify(was) === JSON.stringify(next) ? was : next))
    }
    // It tells once at the start, and whenever a passage is opened, a picture arrives or the window changes.
    const watch = new ResizeObserver(read)
    watch.observe(el)
    const later = requestAnimationFrame(read)
    return () => {
      cancelAnimationFrame(later)
      watch.disconnect()
    }
  }, [root, doc, only])
  return (
    <div aria-hidden="true">
      {bars.map((b, i) => (
        <span key={i} data-bar={b.kind} className={cn('pb-diff-bar', b.by)} style={{ top: b.top, height: b.height }} />
      ))}
    </div>
  )
}
