import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react'
import { t } from '@/i18n'
import { SPLIT_DEFAULT, SPLIT_STEP, SPLIT_STEP_BIG, clampSplit, setSplitRatio, splitBounds } from '@/lib/editPrefs'

// The one height of the bars above the two panes of the split view (the source side's header toggle, the editor side's
// formatting toolbar): 36 px (--editor-bar-h, index.css), the border added around it; on a touch screen the strip it is in
// adds 4 px above and below (editorStrip). Both sides use this, so they end on one line.
export const editorBar = 'box-content min-h-(--editor-bar-h)'

// The grid of the split view (`pb-split-grid`, index.css): the source column takes `--split` of the width, held between
// the minimum width of a pane and what is left of it for the other; the editor takes the rest. The CSS clamp keeps it
// right while the window changes, without a script; the divider stands at the same place (`--split-at`).
export const SPLIT_GRID = 'pb-split-grid relative data-[resizing]:select-none'

const pct = (r: number) => Math.round(r * 100)

// The handle between the two panes. During a drag it only sets the grid's `--split` (no render per move) and writes the
// preference once at the end; the arrow keys, Home, End, Enter and a double click go through the same two steps.
export function SplitDivider({
  gridRef,
  ratio,
  onCommit,
}: {
  gridRef: RefObject<HTMLElement | null>
  ratio: number
  onCommit: (ratio: number) => void
}) {
  const [width, setWidth] = useState(0)
  const drag = useRef<{ id: number; left: number; width: number; last: number } | null>(null)
  const self = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = gridRef.current
    if (!el) return
    setWidth(el.getBoundingClientRect().width)
    const ro = new ResizeObserver(() => setWidth(el.getBoundingClientRect().width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [gridRef])

  const apply = useCallback(
    (r: number) => {
      gridRef.current?.style.setProperty('--split', String(r))
    },
    [gridRef],
  )

  // A divider that goes away mid-drag (the window got too narrow for two panes) leaves nothing marked.
  useEffect(() => {
    const el = gridRef.current
    return () => {
      drag.current = null
      if (el) delete el.dataset.resizing
    }
  }, [gridRef])

  const bounds = splitBounds(width)
  const shown = clampSplit(ratio, width)

  // Only a change is kept: a click without a move, or a key at the limit, leaves what was stored (maybe chosen on a
  // wider window) alone.
  const commit = (r: number) => {
    if (Math.abs(r - shown) < 1e-6) return
    apply(r)
    setSplitRatio(r)
    onCommit(r)
  }

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return
    const grid = gridRef.current
    if (!grid) return
    // No text selection starts, and the handle takes the focus by hand (preventDefault stops the browser doing it).
    e.preventDefault()
    self.current?.focus()
    const rect = grid.getBoundingClientRect()
    drag.current = { id: e.pointerId, left: rect.left, width: rect.width, last: shown }
    e.currentTarget.setPointerCapture(e.pointerId)
    grid.dataset.resizing = ''
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    d.last = clampSplit((e.clientX - d.left) / d.width, d.width)
    apply(d.last)
    self.current?.setAttribute('aria-valuenow', String(pct(d.last)))
  }
  const end = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    drag.current = null
    delete gridRef.current?.dataset.resizing
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    commit(d.last)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? SPLIT_STEP_BIG : SPLIT_STEP
    let next: number | null = null
    if (e.key === 'ArrowLeft') next = shown - step
    else if (e.key === 'ArrowRight') next = shown + step
    else if (e.key === 'Home') next = 0
    else if (e.key === 'End') next = 1
    else if (e.key === 'Enter') next = SPLIT_DEFAULT
    if (next === null) return
    e.preventDefault()
    commit(clampSplit(next, width))
  }

  return (
    <div
      ref={self}
      role="separator"
      aria-orientation="vertical"
      aria-label={t.modes.splitDivider}
      aria-valuenow={pct(shown)}
      aria-valuemin={pct(bounds.min)}
      aria-valuemax={pct(bounds.max)}
      tabIndex={0}
      data-slot="split-divider"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onKeyDown={onKeyDown}
      onDoubleClick={() => commit(SPLIT_DEFAULT)}
      style={{ left: 'var(--split-at)', touchAction: 'none' }}
      className="group/divider absolute inset-y-0 z-30 flex w-2 -translate-x-1/2 cursor-col-resize items-stretch justify-center outline-none pointer-coarse:w-4"
    >
      {/* The line itself: the pane border is 1 px; this one grows to 3 on hover, while dragged and with the focus. */}
      <span
        aria-hidden
        className="w-px bg-transparent transition-[width,background-color] duration-fast ease-move group-hover/divider:w-[3px] group-hover/divider:bg-primary/60 group-focus-visible/divider:w-[3px] group-focus-visible/divider:bg-primary group-active/divider:w-[3px] group-active/divider:bg-primary"
      />
    </div>
  )
}
