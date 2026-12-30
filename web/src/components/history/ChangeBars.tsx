import { useEffect, useState, type RefObject } from 'react'
import { cn } from '@/lib/utils'
import { barsOf, type Bar } from './barsOf'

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
        <span
          key={i}
          data-bar={b.kind}
          data-tip={b.tip}
          className={cn('pb-diff-bar', b.by)}
          style={{ top: b.top, height: b.height }}
        />
      ))}
    </div>
  )
}
