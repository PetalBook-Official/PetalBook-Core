// Where a list stands that a field opens (the suggestions of the tags and the sources, ui/search-combobox): whole in the
// room between the bars at the top and the keyboard. The field is brought higher for it, the list opens upwards where
// there is more room, and it scrolls inside (docs/design/editor-and-frontend.md, 8.6).
import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { scrollerOf, viewOf, viewTop } from './keepPlace'
import { KEYBOARD_REST_MS, keyboardMove, keyboardTold, onKeyboardMove } from './keyboardMove'
import { motionOk } from './motion'

// Between the field and its list, and between the list and what ends the room.
export const LIST_GAP = 4
// Three rows of the height a finger has them. Where even that does not fit the rows are lower (`data-tight`, index.css).
const LEAST = 3 * 44 + 8

// On a field: how high its list is when all of it is there, so that who brings the field into view makes room for both.
export const listRoomOf = (field: Element | null): number =>
  field instanceof HTMLElement ? Number(field.dataset.listRoom) || 0 : 0

// ---- what is on its way ----

// How far below its place in the layout an element is drawn (the text goes with the keyboard by a transform).
const shiftOf = (el: Element): number => {
  let by = 0
  for (let at: Element | null = el; at; at = at.parentElement)
    by += parseFloat(getComputedStyle(at).translate?.split(' ')[1] ?? '') || 0
  return by
}

const goals = new WeakMap<Element, { top: number; until: number }>()
const pageBox = () => document.scrollingElement ?? document.documentElement
// Scrolls a box, with motion where there may be any. Until it is there, `restingAt` says where things will be.
export function glide(box: Element, by: number) {
  const top = Math.max(0, Math.min(box.scrollTop + by, Math.max(box.scrollHeight - box.clientHeight, box.scrollTop)))
  if (!motionOk()) return void (box.scrollTop += by)
  goals.set(box, { top, until: performance.now() + 700 })
  box.scrollTo({ top: box.scrollTop + by, behavior: 'smooth' })
}
// Somebody else scrolls it there, until then.
export const goesTo = (box: Element, top: number, until: number) => void goals.set(box, { top, until: until + 100 })
function toGo(box: Element): number {
  const goal = goals.get(box)
  if (!goal) return 0
  const left = goal.top - box.scrollTop
  if (Math.abs(left) < 1 || performance.now() > goal.until) {
    goals.delete(box)
    return 0
  }
  return left
}
// Where an element is once nothing moves any more.
function restingAt(el: Element, box: Element) {
  const r = el.getBoundingClientRect()
  const by = shiftOf(el) + toGo(box)
  return { top: r.top - by, bottom: r.bottom - by }
}

// ---- who brings a field into view ----

// The page that is laid out for the keyboard scrolls its fields itself (editor/keyboardShell).
const revealers = new WeakMap<Element, () => void>()
export function revealsFields(scroller: Element, reveal: () => void): () => void {
  revealers.set(scroller, reveal)
  return () => void revealers.delete(scroller)
}
const revealerOf = (field: Element) => {
  for (let at = field.parentElement; at; at = at.parentElement) {
    const reveal = revealers.get(at)
    if (reveal) return reveal
  }
  return undefined
}

// A field of the page itself (lib/fieldInView). Answers whether it is one that it brings into view.
let pageField: ((field: Element) => boolean) | null = null
export function onPageField(shows: (field: Element) => boolean): () => void {
  pageField = shows
  return () => void (pageField = null)
}

// What is in view around a field, whatever the keyboard is still going to do.
function roomFor(field: Element) {
  const view = viewOf(scrollerOf(field))
  const told = keyboardTold()
  const vv = window.visualViewport
  return {
    top: Math.max(view.top, vv && vv.scale < 1.01 ? viewTop() : 0),
    bottom: told === null ? view.bottom : Math.min(view.bottom, document.documentElement.clientHeight - told),
  }
}

// So little is in view that the bar at the top of a page goes for the list (`data-list-low`, index.css; the editor's page has
// its own rule for that, components/editor/keyboardShell).
const LOW = 300
export const LIST_LOW_ATTR = 'data-list-low'

const covers = () => document.documentElement.hasAttribute('data-keyboard')

// Places the list while it is open: `data-side` (top or bottom), `data-tight` and its greatest height are set on it, and
// follow the keyboard, the scrolling and the size of the window. `most`: as high as it gets.
export function useListRoom(
  field: RefObject<HTMLElement | null>,
  list: RefObject<HTMLElement | null>,
  open: boolean,
  most: number,
) {
  const again = useRef<() => void>(() => {})
  useLayoutEffect(() => {
    if (!open) return
    const root = document.documentElement
    const lowly = () => {
      const vv = window.visualViewport
      const left = root.clientHeight - (keyboardTold() ?? (vv && vv.scale < 1.01 ? root.clientHeight - vv.height : 0))
      root.toggleAttribute(LIST_LOW_ATTR, covers() && left < LOW)
    }
    const place = () => {
      const [at, el] = [field.current, list.current]
      const around = el?.offsetParent
      if (!at || !el || !around) return
      const box = scrollerOf(at) ?? pageBox()
      const { top, bottom } = roomFor(at)
      const from = restingAt(around, box)
      const under = bottom - from.bottom - 2 * LIST_GAP
      const over = from.top - top - 2 * LIST_GAP
      const need = Math.min(most, el.scrollHeight + el.offsetHeight - el.clientHeight, LEAST)
      // (It stays on its side for as long as it can.)
      const fits = (room: number) => room >= need
      const up = el.dataset.side === 'top' ? fits(over) || over > under : !fits(under) && over > under
      const room = Math.max(0, Math.floor(Math.min(most, up ? over : under)))
      el.dataset.side = up ? 'top' : 'bottom'
      el.toggleAttribute('data-tight', room < LEAST)
      el.style.maxHeight = `${room}px`
    }
    // Where nobody else does it: the field is scrolled up as far as its list needs.
    const reveal = () => {
      const at = field.current
      if (!at || document.activeElement !== at) return
      const own = revealerOf(at)
      if (own) return own()
      lowly()
      if (pageField?.(at) || !covers()) return
      const box = scrollerOf(at) ?? pageBox()
      const { top, bottom } = roomFor(at)
      const from = restingAt(at, box)
      const by = Math.min(from.bottom + listRoomOf(at) + LIST_GAP - bottom, from.top - top - LIST_GAP)
      if (by > 0) glide(box, by)
    }
    let frame = 0
    const follow = () => {
      place()
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(place)
    }
    // With the keyboard: who lays the page out for it hears the same news, sooner or later than this.
    let rest: ReturnType<typeof setTimeout> | undefined
    const news = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (!field.current || !revealerOf(field.current)) reveal()
        place()
      })
      clearTimeout(rest)
      const { at, ms } = keyboardMove()
      rest = setTimeout(place, Math.max(0, at + ms + KEYBOARD_REST_MS + 20 - performance.now()))
    }
    const onScroll = (e: Event) => {
      if (e.target !== list.current) follow()
    }
    again.current = place
    reveal()
    follow()
    const unhear = onKeyboardMove(news)
    const vv = window.visualViewport
    vv?.addEventListener('resize', news)
    vv?.addEventListener('scroll', follow)
    window.addEventListener('resize', news)
    window.addEventListener('scroll', onScroll, { capture: true, passive: true })
    return () => {
      again.current = () => {}
      root.removeAttribute(LIST_LOW_ATTR)
      cancelAnimationFrame(frame)
      clearTimeout(rest)
      unhear()
      vv?.removeEventListener('resize', news)
      vv?.removeEventListener('scroll', follow)
      window.removeEventListener('resize', news)
      window.removeEventListener('scroll', onScroll, true)
    }
  }, [field, list, open, most])
  // What is in the list changes as one types.
  const placeAgain = useCallback(() => again.current(), [])
  useEffect(placeAgain)
}

// The look of such a list: beside its field on the side that was found, over what comes after it. (ui/list-room keeps a
// page scrollable that ends right after the field.)
export const listPlace =
  'absolute left-0 z-40 top-full mt-1 data-[side=top]:top-auto data-[side=top]:bottom-full data-[side=top]:mt-0 data-[side=top]:mb-1 overscroll-contain'
