// Putting a list in order by hand: the one way for every list of the app (docs/design/motion.md, "Picked up").
//
//   const sorting = useSortable({ ids, nameOf, onChange })
//   <Rows still={sorting.still}>
//     {sorting.ids.map((id) => <li key={id} {...sorting.itemProps(id)}>… <SortKeys sorting={sorting} id={id} /></li>)}
//   </Rows>
//   <SortLive sorting={sorting} />
//
// The item itself is picked up (lib/pickUp says when) and follows the pointer along the list, the others make way, and
// let go it settles in its place. Alt and an arrow move the focused one by a place. "Move up" and "Move down" are in the
// menu of an item that has one (`movesOf`); one without has them as SortKeys, seen only by the keyboard and a screen reader.
// An item that is full of fields is picked up by its SortHandle alone (`handle`).
//
// `onChange` is given the new order. It returns the promise of saving it: until that settles the list stands as it was
// put, and if it was not saved goes back; nothing, when the order is the caller's own state; false, when it cannot be now.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { flushSync } from 'react-dom'
import { GripVertical } from 'lucide-react'
import { shift } from '@/lib/manualOrder'
import { EASE, flow, motionOk, MS } from '@/lib/motion'
import { pickable, scrollers, scrollNear, type Held, type Source } from '@/lib/pickUp'
import { SortLine } from '@/lib/sortLine'
import { t } from '@/i18n'

const ITEM = 'data-sort-id'
// Set on the item that is held, and until it has settled (motion.css).
const LIFTED = 'data-lifted'
// How far beyond the ends of the list it goes along.
const BEYOND = 6
// How far out of the list something that can also be moved elsewhere is taken before it is.
const OUT = 24

interface Options {
  // The items shown, in order.
  ids: readonly string[]
  enabled?: boolean
  nameOf: (id: string) => string
  // The new order, and the item that was moved.
  onChange: (seq: string[], id: string) => Promise<unknown> | void | false
  handle?: boolean
}

export interface Sorting {
  enabled: boolean
  // The order to draw the items in.
  ids: readonly string[]
  // For `Rows`: the list moves its items by itself just now.
  still: boolean
  // What is said to a screen reader.
  said: string
  nameOf: (id: string) => string
  itemProps: (id: string) => {
    'data-sort-id': string
    ref?: (el: HTMLElement | null) => (() => void) | undefined
    onKeyDown?: (e: KeyboardEvent) => void
  }
  attachHandle: (el: HTMLElement | null) => (() => void) | undefined
  move: (id: string, by: -1 | 1) => void
}

// The ways an item can be moved, for the menu of an element in it.
export interface Moves {
  up: (() => void) | null
  down: (() => void) | null
}
const movers = new WeakMap<Element, () => Moves | null>()
// Which list an item is of: one page can be in two that are both on the screen.
const owner = new WeakMap<Element, unknown>()
export const movesOf = (el: Element | null): Moves | null => {
  const item = el?.closest(`[${ITEM}]`)
  return (item && movers.get(item)?.()) ?? null
}

const idOf = (el: Element) => el.getAttribute(ITEM)!
const itemsOf = (list: Element) =>
  [...list.children].filter((x): x is HTMLElement => x instanceof HTMLElement && x.hasAttribute(ITEM))

// `ids` in the order `seq` names them; what it does not name stays behind.
const arrange = (ids: readonly string[], seq: readonly string[] | null): readonly string[] => {
  if (!seq) return ids
  const here = new Set(ids)
  const named = new Set(seq)
  return [...seq.filter((x) => here.has(x)), ...ids.filter((x) => !named.has(x))]
}

// The color under an element that has none of its own, so that nothing shows through it while it lies over the others.
export function raise(el: HTMLElement) {
  const own = getComputedStyle(el)
  // The colors that lie on each other under it, down to the first that lets nothing through.
  const over: string[] = []
  let ground = ''
  for (let p: Element | null = el; p && !ground; p = p.parentElement) {
    const c = (p === el ? own : getComputedStyle(p)).backgroundColor
    const alpha = /(?:\/\s*|rgba\([^)]*,\s*)([\d.]+%?)\s*\)$/.exec(c)?.[1]
    if (!c || c === 'transparent' || (alpha !== undefined && parseFloat(alpha) === 0)) continue
    if (alpha === undefined || alpha === '1' || alpha === '100%') ground = c
    else over.push(`linear-gradient(${c}, ${c})`)
  }
  el.style.setProperty('--lifted-ground', ground || 'var(--background)')
  el.style.setProperty('--lifted-own', over.join(', ') || 'none')
  if (!parseFloat(own.borderTopLeftRadius)) el.style.borderRadius = 'var(--radius-md)'
  el.setAttribute(LIFTED, '')
}
export function lower(el: HTMLElement) {
  el.removeAttribute(LIFTED)
  el.style.borderRadius = ''
  el.style.removeProperty('--lifted-ground')
  el.style.removeProperty('--lifted-own')
}

// Changes the page and lets every item of the lists go from where it is seen to where it then is.
export function glide(lists: readonly HTMLElement[], change: () => void): Animation[] {
  const items = () => lists.flatMap(itemsOf)
  const from = new Map(items().map((el) => [el, el.getBoundingClientRect()]))
  const focus = document.activeElement
  flushSync(change)
  // An item that is put elsewhere in the page loses the focus.
  if (focus instanceof HTMLElement && focus !== document.activeElement && lists.some((l) => l.contains(focus)))
    focus.focus({ preventScroll: true })
  if (!motionOk()) return []
  // (All are measured before the first of them moves.)
  const moves = items().flatMap((el) => {
    const [a, b] = [from.get(el), el.getBoundingClientRect()]
    if (!a) return []
    const [x, y] = [a.left - b.left, a.top - b.top]
    return Math.abs(x) < 0.5 && Math.abs(y) < 0.5 ? [] : [[el, `translate(${x}px, ${y}px)`] as const]
  })
  return moves.map(([el, transform]) => flow(el, { transform }, { ease: EASE.move }))
}

export function useSortable({ ids: given, enabled = true, nameOf, onChange, handle = false }: Options): Sorting {
  // What was put in another order and is not saved yet.
  const [pending, setPending] = useState<string[] | null>(null)
  const [still, setStill] = useState(false)
  const [said, setSaid] = useState('')
  const key = given.join('\n')
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the ids, not the array that holds them
  const ids = useMemo(() => arrange(given, pending), [key, pending])
  const live = useRef({ ids, enabled, nameOf, onChange })
  useLayoutEffect(() => {
    live.current = { ids, enabled, nameOf, onChange }
  })
  // Lets go at once, with everything as the page has it.
  const abort = useRef<(() => void) | null>(null)
  const settling = useRef<Animation[]>([])
  // The item that is held.
  const holding = useRef<HTMLElement | null>(null)
  // The list became another one under the hand: nothing is held any more.
  const drawn = ids.join('\n')
  useLayoutEffect(() => () => abort.current?.(), [drawn, enabled])

  // `held`: the one that was carried.
  const settle = useCallback((list: HTMLElement, change: () => void, held?: HTMLElement) => {
    const was = settling.current
    settling.current = glide([list], () => {
      for (const a of was) a.cancel()
      setStill(true)
      change()
    })
    void Promise.allSettled(settling.current.map((a) => a.finished)).then(
      () => held && holding.current !== held && lower(held),
    )
    setStill(false)
  }, [])

  const commit = useCallback((id: string, seq: string[]): boolean => {
    const { onChange, nameOf } = live.current
    const saved = onChange(seq, id)
    if (saved === false) return false
    if (saved) {
      setPending(seq)
      const over = () => setPending((p) => (p === seq ? null : p))
      saved.then(over, over)
    }
    setSaid(t.sort.moved(nameOf(id), seq.indexOf(id) + 1, seq.length))
    return true
  }, [])

  const move = useCallback(
    (id: string, by: -1 | 1) => {
      const { ids, enabled } = live.current
      const seq = shift(ids, id, by)
      if (!enabled || seq.join('\n') === ids.join('\n')) return
      const item = [...document.querySelectorAll<HTMLElement>(`[${ITEM}="${CSS.escape(id)}"]`)].find(
        (el) => owner.get(el) === live,
      )
      if (!item?.parentElement) return void commit(id, seq)
      settle(item.parentElement, () => commit(id, seq))
      item.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    },
    [commit, settle],
  )

  const lift = useCallback(
    (el: HTMLElement, x0: number, y0: number, within: Source | null, finger: boolean): Held | null => {
      const list = el.parentElement
      if (!list) return null
      // What still moves is where it goes to, so that the places are measured right.
      for (const item of itemsOf(list)) for (const a of item.getAnimations?.() ?? []) a.finish()
      const { ids, nameOf } = live.current
      const items = itemsOf(list)
      const from = items.indexOf(el)
      const id = idOf(el)
      const line = new SortLine(list, items, from)
      const box = line.boxes[from]!
      const o0 = line.origin()
      const start = line.boxes[0]!
      const around = scrollers(list)
      let to = from
      let away: Held | null = null
      const clamp = (v: number, low: number, high: number) => Math.min(Math.max(v, low), Math.max(low, high))
      const { style } = el
      style.willChange = 'transform'
      raise(el)
      setStill(true)
      setSaid(t.sort.grabbed(nameOf(id)))
      holding.current = el
      const rest = () => {
        holding.current = null
        line.clear()
        style.willChange = ''
        abort.current = null
      }
      abort.current = () => {
        rest()
        lower(el)
        away?.cancel()
        setStill(false)
      }
      const outside = (x: number, y: number) => {
        const r = list.getBoundingClientRect()
        return x < r.left - OUT || x > r.right + OUT || y < r.top - OUT || y > r.bottom + OUT
      }
      const held: Held = {
        frame: (x, y) => {
          if (!abort.current) return
          if (within && outside(x, y) !== (away !== null)) {
            if (away) {
              away.cancel()
              away = null
              raise(el)
              style.transition = ''
            } else {
              // Out of the list: it goes back to its place there, and what is carried is moved.
              line.show(from)
              to = from
              style.transition = motionOk() ? `transform ${MS.base}ms ${EASE.move}` : ''
              style.transform = ''
              lower(el)
              away = within.lift(x, y, { finger, within: null })
            }
          }
          if (away) return away.frame(x, y)
          const o = line.origin()
          // Only as far as the list has more to show.
          scrollNear(around, x, y, (dx, dy) =>
            line.axis === 'x' ? dx !== 0 && canGo(dx, 'x') : dy !== 0 && canGo(dy, 'y'),
          )
          const at = { x: box.x + x - x0 - (o.x - o0.x), y: box.y + y - y0 - (o.y - o0.y) }
          if (line.axis === 'x') at.y = box.y
          else at.y = clamp(at.y, start.y - BEYOND, line.end.y - box.h + BEYOND)
          if (line.axis === 'y') at.x = box.x
          else if (line.axis === 'x') at.x = clamp(at.x, start.x - BEYOND, line.end.x - box.w + BEYOND)
          style.transform = `translate3d(${at.x - box.x}px, ${at.y - box.y}px, 0)`
          const next = line.near(at)
          if (next !== to) line.show((to = next))
        },
        drop: (x, y) => {
          if (away) {
            const gone = away
            away = null
            rest()
            setStill(false)
            return gone.drop(x, y)
          }
          if (!abort.current) return
          const seq = shift(ids, id, to - from)
          settle(
            list,
            () => {
              rest()
              if (to !== from) commit(id, seq)
            },
            el,
          )
        },
        cancel: () => {
          if (!abort.current) return
          away?.cancel()
          away = null
          settle(list, rest, el)
          setSaid(t.sort.canceled)
        },
      }
      const canGo = (d: number, k: 'x' | 'y') => {
        const r =
          around[0] && around.find((s) => (k === 'x' ? s.scrollWidth > s.clientWidth : s.scrollHeight > s.clientHeight))
        if (!r) return false
        const b = r === document.scrollingElement ? null : r.getBoundingClientRect()
        const l = line.origin()
        const [low, high] = k === 'x' ? [b?.left ?? 0, b?.right ?? innerWidth] : [b?.top ?? 0, b?.bottom ?? innerHeight]
        return d < 0 ? l[k] + start[k] < low : l[k] + line.end[k] > high
      }
      return held
    },
    [commit, settle],
  )

  // One function for all the items: which one it is, is asked of the element.
  const itemRef = useCallback(
    (el: HTMLElement | null) => {
      if (!el) return
      owner.set(el, live)
      movers.set(el, () => {
        const { ids, enabled } = live.current
        const at = ids.indexOf(idOf(el))
        if (!enabled || at < 0) return null
        return {
          up: at > 0 ? () => move(idOf(el), -1) : null,
          down: at < ids.length - 1 ? () => move(idOf(el), 1) : null,
        }
      })
      if (handle) return
      return pickable(el, () =>
        live.current.enabled ? { lift: (x, y, how) => lift(el, x, y, how.within, how.finger) } : null,
      )
    },
    [handle, lift, move],
  )
  const attachHandle = useCallback(
    (el: HTMLElement | null) => {
      if (!el) return
      return pickable(el, () => {
        const item = el.closest<HTMLElement>(`[${ITEM}]`)
        if (!item || !live.current.enabled) return null
        return { handle: true, lift: (x, y, how) => lift(item, x, y, null, how.finger) }
      })
    },
    [lift],
  )
  const onKeyDown = useCallback(
    (e: KeyboardEvent) => {
      const el = e.target as Element
      const on = el.closest('[data-sort-handle]')
      // Alt and an arrow; on the handle the arrow alone will do. (In a field they are the field's.)
      if (e.metaKey || e.ctrlKey || e.shiftKey || (!e.altKey && !on)) return
      if (!on && el.matches('input, textarea, select, [contenteditable="true"]')) return
      const by = { ArrowUp: -1, ArrowDown: 1, ArrowLeft: -1, ArrowRight: 1 }[e.key] as -1 | 1 | undefined
      if (!by) return
      const item = e.currentTarget
      const across = /Left|Right/.test(e.key)
      const [a, b] = itemsOf(item.parentElement!).map((x) => x.getBoundingClientRect())
      // Left and Right are for what stands side by side.
      if (across && (!a || !b || a.top !== b.top || a.left === b.left)) return
      e.preventDefault()
      e.stopPropagation()
      move(idOf(item), by)
    },
    [move],
  )
  useEffect(
    () => () => {
      for (const a of settling.current) a.cancel()
    },
    [],
  )

  return {
    enabled,
    ids,
    still,
    said,
    nameOf,
    itemProps: (id) =>
      ({ [ITEM]: id, ...(enabled ? { ref: itemRef, onKeyDown } : {}) }) as ReturnType<Sorting['itemProps']>,
    attachHandle,
    move,
  }
}

// The handle of an item that is full of fields: it is picked up here, by a finger at once, and the arrow keys move it.
export function SortHandle({ sorting, id }: { sorting: Sorting; id: string }) {
  const { enabled, nameOf, attachHandle } = sorting
  if (!enabled) return null
  const label = t.sort.handle(nameOf(id))
  return (
    <button
      type="button"
      ref={attachHandle}
      data-sort-handle=""
      aria-label={label}
      title={label}
      className="flex size-8 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted-foreground outline-none touch-hit transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      <GripVertical className="size-4" aria-hidden="true" />
    </button>
  )
}

// "Move up" and "Move down" of an item that has no menu to hold them: for a screen reader, and seen while the keyboard is
// on them, over the end of the item. `across`: the items stand side by side.
export function SortKeys({ sorting, id, across = false }: { sorting: Sorting; id: string; across?: boolean }) {
  if (!sorting.enabled) return null
  const at = sorting.ids.indexOf(id)
  const name = sorting.nameOf(id)
  const ways = [
    { by: -1, off: at <= 0, word: across ? t.sort.left : t.sort.up },
    { by: 1, off: at < 0 || at >= sorting.ids.length - 1, word: across ? t.sort.right : t.sort.down },
  ] as const
  return (
    <span
      data-slot="sort-keys"
      className="pointer-events-none absolute top-1/2 right-1 z-10 flex -translate-y-1/2 items-center gap-0.5 rounded-md bg-popover p-0.5 opacity-0 shadow-sm ring-1 ring-foreground/10 focus-within:pointer-events-auto focus-within:opacity-100"
    >
      {ways.map(({ by, off, word }) => (
        <button
          key={by}
          type="button"
          data-sort-move={by}
          aria-label={t.sort.of(word, name)}
          aria-disabled={off || undefined}
          // The tap area of a touch screen would lie over the item: a finger has the item itself.
          data-touch-free=""
          onClick={() => !off && sorting.move(id, by)}
          className="h-6 rounded-sm px-1.5 text-xs whitespace-nowrap text-popover-foreground outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-disabled:text-muted-foreground"
        >
          {word}
        </button>
      ))}
    </span>
  )
}

// What a move said, for a screen reader. Held in a box of its own that is out of the flow and has no size, so that it takes
// no gap of the list around it and its hidden text never widens what scrolls.
export function SortLive({ sorting }: { sorting: Sorting }) {
  return (
    <div className="absolute size-0 overflow-hidden">
      <p role="status" aria-live="polite" className="sr-only" data-slot="sort-live">
        {sorting.said}
      </p>
    </div>
  )
}
