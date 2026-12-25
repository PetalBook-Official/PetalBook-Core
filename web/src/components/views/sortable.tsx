import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react'
import { placeBefore, shift } from '@/lib/manualOrder'
import { t } from '@/i18n'

// Putting the items of a list in order by hand: with the pointer (a mouse at once, a finger after a long press on the
// handle, so that a swipe on the list still scrolls it), and from the keyboard (a "move up" and a "move down" button on
// each item, and the arrow keys on its handle). What is moved is said to a screen reader. The list says which items it
// shows (`ids`, in order); a move gives it the new order of them all (`onChange`). Items are found by an attribute
// (`itemProps`), not by a ref each, so any markup can be one: a row, a card.

const ATTR = 'data-sort-id'
const GROUP = 'data-sort-group'
// How long a finger rests on a handle before it picks the item up, and how far it may stray meanwhile.
const HOLD_MS = 300
const SLOP = 10
// How near the edge of the scrolling part (in pixels) a drag starts to scroll it, and how fast.
const EDGE = 64
const STEP = 14

interface Options {
  // The items shown, in order.
  ids: readonly string[]
  enabled: boolean
  nameOf: (id: string) => string
  // The items are now in this order.
  onChange: (seq: string[]) => void
  // Items of one group are moved among themselves (the columns of a board are one each).
  group?: string
}

export interface Sorting {
  enabled: boolean
  // What is said to a screen reader after a move (render it in a `<SortLive>`).
  said: string
  // The item being carried, and where it would land.
  dragging: string | null
  over: { id: string; after: boolean } | null
  itemProps: (id: string) => Record<string, string | undefined>
  handleProps: (id: string) => {
    onPointerDown: (e: PointerEvent<HTMLElement>) => void
    onPointerMove: (e: PointerEvent<HTMLElement>) => void
    onPointerUp: (e: PointerEvent<HTMLElement>) => void
    onPointerCancel: (e: PointerEvent<HTMLElement>) => void
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => void
    onContextMenu: (e: { preventDefault: () => void; stopPropagation: () => void }) => void
    onTouchStart: (e: { stopPropagation: () => void }) => void
  }
  move: (id: string, by: -1 | 1) => void
  index: (id: string) => number
  count: number
}

function scrollParent(el: HTMLElement | null): HTMLElement | null {
  for (let p = el?.parentElement ?? null; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY
    if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight) return p
  }
  return null
}

export function useSortable({ ids, enabled, nameOf, onChange, group = '' }: Options): Sorting {
  const [drag, setDrag] = useState<{ id: string; over: { id: string; after: boolean } | null } | null>(null)
  const [said, setSaid] = useState('')
  const live = useRef({ ids, nameOf, onChange })
  useLayoutEffect(() => {
    live.current = { ids, nameOf, onChange }
  })
  // The pointer in use: who, where it came down, whether the item has been picked up, and the timers.
  const gesture = useRef<{
    id: string
    pointer: number
    x: number
    y: number
    el: HTMLElement
    picked: boolean
    hold: ReturnType<typeof setTimeout> | null
    scroll: ReturnType<typeof setInterval> | null
    lastY: number
    over: { id: string; after: boolean } | null
  } | null>(null)
  const refocus = useRef<{ id: string; action: string } | null>(null)

  const end = useCallback(() => {
    const g = gesture.current
    if (g?.hold) clearTimeout(g.hold)
    if (g?.scroll) clearInterval(g.scroll)
    gesture.current = null
    setDrag(null)
  }, [])
  useEffect(() => () => end(), [end])

  const said_ = (id: string, seq: string[]) => {
    const name = live.current.nameOf(id)
    setSaid(t.list.manual.moved(name, seq.indexOf(id) + 1, seq.length))
  }
  // Puts `id` before `before` (last when null).
  const place = (id: string, before: string | null) => {
    const seq = placeBefore(live.current.ids, id, before)
    if (seq.join('\n') === live.current.ids.join('\n')) return
    live.current.onChange(seq)
    said_(id, seq)
  }

  // Which item the pointer is over, and on which half of it (a list is vertical, so the upper half is "before").
  const overAt = (g: NonNullable<typeof gesture.current>, x: number, y: number) => {
    const under = typeof document.elementFromPoint === 'function' ? document.elementFromPoint(x, y) : null
    const item = under?.closest<HTMLElement>(`[${ATTR}]`)
    if (!item || item.getAttribute(GROUP) !== group || item.getAttribute(ATTR) === g.id) return null
    const r = item.getBoundingClientRect()
    return { id: item.getAttribute(ATTR)!, after: y > r.top + r.height / 2 }
  }

  const pick = (g: NonNullable<typeof gesture.current>) => {
    g.picked = true
    g.hold = null
    g.el.setPointerCapture?.(g.pointer)
    setDrag({ id: g.id, over: null })
    setSaid(t.list.manual.grabbed(live.current.nameOf(g.id)))
    const parent = scrollParent(g.el)
    g.scroll = setInterval(() => {
      const box = parent ? parent.getBoundingClientRect() : { top: 0, bottom: window.innerHeight }
      const dy = g.lastY < box.top + EDGE ? -STEP : g.lastY > box.bottom - EDGE ? STEP : 0
      if (dy === 0) return
      if (parent) parent.scrollTop += dy
      else window.scrollBy(0, dy)
    }, 16)
  }

  const handleProps = (id: string): ReturnType<Sorting['handleProps']> => ({
    onPointerDown: (e) => {
      if (!enabled || (e.pointerType === 'mouse' && e.button !== 0)) return
      end()
      const g = {
        id,
        pointer: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        el: e.currentTarget,
        picked: false,
        hold: null as ReturnType<typeof setTimeout> | null,
        scroll: null as ReturnType<typeof setInterval> | null,
        lastY: e.clientY,
        over: null as { id: string; after: boolean } | null,
      }
      gesture.current = g
      // The pointer is kept to the handle from the start, so that nothing else answers it while it is down.
      e.currentTarget.setPointerCapture?.(e.pointerId)
      if (e.pointerType === 'mouse') pick(g)
      else g.hold = setTimeout(() => pick(g), HOLD_MS)
    },
    onPointerMove: (e) => {
      const g = gesture.current
      if (!g || g.pointer !== e.pointerId) return
      g.lastY = e.clientY
      if (!g.picked) {
        if (Math.hypot(e.clientX - g.x, e.clientY - g.y) > SLOP) end()
        return
      }
      e.preventDefault()
      const over = overAt(g, e.clientX, e.clientY)
      g.over = over ?? g.over
      setDrag((d) => d && (over ? { ...d, over } : d))
    },
    onPointerUp: (e) => {
      const g = gesture.current
      if (!g || g.pointer !== e.pointerId) return
      const over = g.picked ? (overAt(g, e.clientX, e.clientY) ?? g.over) : null
      const id0 = g.id
      end()
      if (!over) return
      const rest = live.current.ids.filter((x) => x !== id0)
      const at = rest.indexOf(over.id)
      if (at < 0) return
      place(id0, over.after ? (rest[at + 1] ?? null) : over.id)
    },
    onPointerCancel: (e) => {
      if (gesture.current?.pointer === e.pointerId) {
        if (gesture.current.picked) setSaid(t.list.manual.canceled)
        end()
      }
    },
    onKeyDown: (e) => {
      if (!enabled || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
      if (e.key === 'Escape' && gesture.current?.picked) {
        e.preventDefault()
        setSaid(t.list.manual.canceled)
        end()
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault()
        move(id, e.key === 'ArrowUp' ? -1 : 1, 'handle')
      }
    },
    // A finger held here takes the item up. The menu of the list around it opens on a long press too, by a time of its
    // own that begins with the touch, or, on Android, by the event the system sends.
    onTouchStart: (e) => e.stopPropagation(),
    onContextMenu: (e) => {
      e.preventDefault()
      if (gesture.current) e.stopPropagation()
    },
  })

  // One place up or down. The button (or handle) that asked keeps the focus, though the item is moved in the page.
  const move = (id: string, by: -1 | 1, action = by < 0 ? 'up' : 'down') => {
    const seq = shift(live.current.ids, id, by)
    if (seq.join('\n') === live.current.ids.join('\n')) return
    refocus.current = { id, action }
    live.current.onChange(seq)
    said_(id, seq)
  }
  useEffect(() => {
    const r = refocus.current
    if (!r) return
    refocus.current = null
    const el = [...document.querySelectorAll<HTMLElement>(`[${ATTR}="${CSS.escape(r.id)}"]`)]
      .find((x) => x.getAttribute(GROUP) === group)
      ?.querySelector<HTMLElement>(`[data-sort-action="${r.action}"]`)
    el?.focus()
  }, [ids, group])

  return {
    enabled,
    said,
    dragging: drag?.id ?? null,
    over: drag?.over ?? null,
    itemProps: (id) => ({
      [ATTR]: id,
      [GROUP]: group,
      'data-sort-state':
        drag?.id === id ? 'dragging' : drag?.over?.id === id ? (drag.over.after ? 'after' : 'before') : undefined,
    }),
    handleProps,
    move: (id, by) => move(id, by),
    index: (id) => ids.indexOf(id),
    count: ids.length,
  }
}

// The classes that show where a carried item would land: a line above or below the item it is over, and the carried
// one dimmed.
export const sortStateClass =
  'data-[sort-state=dragging]:opacity-50 data-[sort-state=before]:shadow-[inset_0_2px_0_0_var(--color-primary)] data-[sort-state=after]:shadow-[inset_0_-2px_0_0_var(--color-primary)]'

const button =
  'flex shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 aria-disabled:opacity-40 aria-disabled:hover:bg-transparent size-8 touch-hit'

// The handle of an item: the pointer takes it up here (a finger after a long press), and the arrow keys move it.
export function SortHandle({ sorting, id, name }: { sorting: Sorting; id: string; name: string }) {
  if (!sorting.enabled) return null
  return (
    <button
      type="button"
      data-sort-action="handle"
      aria-label={t.list.manual.handle(name)}
      title={t.list.manual.handle(name)}
      {...sorting.handleProps(id)}
      className={`${button} cursor-grab touch-none select-none active:cursor-grabbing [-webkit-touch-callout:none]`}
    >
      <GripVertical className="size-4" aria-hidden="true" />
    </button>
  )
}

// The "move up" and "move down" of an item, for the keyboard and a screen reader (and a touch screen, where they are
// 44px): they show while the item has the focus or the pointer, and on a touch screen always. The item holding them is
// a `group/sort`.
export function SortMoves({ sorting, id, name }: { sorting: Sorting; id: string; name: string }) {
  if (!sorting.enabled) return null
  const at = sorting.index(id)
  return (
    <span
      className="flex shrink-0 items-center opacity-0 transition-opacity group-focus-within/sort:opacity-100 group-hover/sort:opacity-100 pointer-coarse:opacity-100"
      data-slot="sort-buttons"
    >
      <button
        type="button"
        data-sort-action="up"
        aria-label={t.list.manual.up(name)}
        title={t.list.manual.up(name)}
        aria-disabled={at <= 0}
        onClick={() => at > 0 && sorting.move(id, -1)}
        className={button}
      >
        <ArrowUp className="size-4" aria-hidden="true" />
      </button>
      <button
        type="button"
        data-sort-action="down"
        aria-label={t.list.manual.down(name)}
        title={t.list.manual.down(name)}
        aria-disabled={at < 0 || at >= sorting.count - 1}
        onClick={() => at < sorting.count - 1 && sorting.move(id, 1)}
        className={button}
      >
        <ArrowDown className="size-4" aria-hidden="true" />
      </button>
    </span>
  )
}

// What a move said, for a screen reader. Held in a box of its own that is positioned, so that its hidden text never
// widens the page (a hidden text is out of the flow, and counts toward the width of whatever scrolls it).
export function SortLive({ text }: { text: string }) {
  return (
    <div className="relative">
      <p role="status" aria-live="polite" className="sr-only" data-slot="sort-live">
        {text}
      </p>
    </div>
  )
}
