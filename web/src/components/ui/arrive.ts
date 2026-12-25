import { createContext, useCallback, useContext, useRef } from 'react'
import { covered, meetCover, onUncover, uncovering, useHoldCover } from '@/components/ui/cover'
import { sliding } from '@/components/ui/slide'
import { EASE, flow, motionOk, MS, ROOM, ROOM_MAX, typing } from '@/lib/motion'

// From the placeholder to what was waited for (docs/design/motion.md, "What was waited for"). A placeholder says that it
// is one (`usePlaceholder`; every shape of components/skeletons, every bar of ui/skeleton and `<Arrive>` do), and when it
// leaves the page, what stands in its place fades in. The content is not wrapped, not told and not made anew: it is
// found where the placeholder was, once React has put it there. So a page that has its answer from the start, and one
// that reads it again, play nothing, and it does not matter which component drew the one and which the other.

// How long a placeholder waits before it shows (motion.css, --pb-late): a quick answer never shows it.
export const LATE_MS = 150
// More than fits a screen: what is further down is simply there.
const MOST = 80

// Inside a placeholder nothing is one of its own.
export const Waiting = createContext(false)

// When the wait began that each placeholder in the page stands for.
const since = new WeakMap<Element, number>()

// A wait whose placeholder has gone with nothing in its place yet (a redirect, a page that asks something before it draws),
// and when it went: a placeholder that comes this soon after goes on with it.
let gap = { began: 0, at: -Infinity }
const GAP_MS = 200
const lateOf = (began: number) => `${Math.round(began + LATE_MS - performance.now())}ms`

// A copy of the page that was left goes off the page (ui/cover) and something under it still waits: it shows at once, so
// that the copy fades to it and not to bare ground.
onUncover(() => {
  const began = performance.now() - LATE_MS
  for (const el of document.querySelectorAll<HTMLElement>('[data-placeholder]')) {
    if (!since.has(el)) continue
    since.set(el, Math.min(since.get(el)!, began))
    el.style.setProperty('--pb-late', '0ms')
  }
})

// Told when a placeholder has left and what follows it is in the page (lib/navPlaces).
const landed = new Set<() => void>()
export function onLanded(f: () => void): () => void {
  landed.add(f)
  return () => void landed.delete(f)
}

// The placeholders that left in this commit, each with its way up to the page, and what stood in every element on
// those ways before.
let left: Element[][] = []
let stood = new Map<Element, Set<Element>>()

// Where what is below an element was, before something in the page changes: the next thing in the same place, or else the
// next one below that place, seen from the top of the place.
export interface Spot {
  place: HTMLElement
  height: number
  next?: { el: HTMLElement; top: number; inside: boolean }
}
const TABLE = /^(?:TABLE|THEAD|TBODY|TFOOT|TR)$/
const boxed = (el: Element): el is HTMLElement =>
  el instanceof HTMLElement && !el.hasAttribute('data-motion-ghost') && el.getBoundingClientRect().height > 0

export function spotOf(el: Element): Spot | null {
  const place = el.parentElement
  // The parts of a table have no margins to move.
  if (!place || TABLE.test(place.tagName)) return null
  const { top, bottom, height } = place.getBoundingClientRect()
  const own = el.getBoundingClientRect()
  for (let up: Element = el; up !== document.body && up.parentElement; up = up.parentElement)
    for (let next = up.nextElementSibling; next; next = next.nextElementSibling) {
      if (!boxed(next)) continue
      const at = next.getBoundingClientRect().top
      const inside = up === el
      // What stands beside the place, or beside what changes in it, is not below it.
      if (at >= (inside ? own.top + own.height / 2 : bottom - 1))
        return { place, height, next: { el: next, top: at - top, inside } }
    }
  return { place, height }
}

// What moves the room of each element at the moment.
const gliding = new WeakMap<Element, Animation>()

// What is below goes from where it was to where it is now, by a margin that starts `more` pixels too large (or too
// small). `where` says where it is: margins that fall together, or that move nothing, are found out by looking.
function glide(el: HTMLElement, side: 'marginTop' | 'marginBottom', more: number, where: () => number) {
  if (Math.abs(more) <= 0.5 || Math.abs(more) > ROOM_MAX) return null
  const end = parseFloat(getComputedStyle(el)[side]) || 0
  const [own, now] = [el.style[side], where()]
  el.style[side] = `${end + more}px`
  const got = where() - now
  el.style[side] = own
  if (Math.abs(got) <= 0.5) return null
  const m = flow(el, [{ [side]: `${end + more + (more - got)}px` }, { [side]: `${end}px` }], { ease: EASE.move })
  m.id = ROOM
  gliding.set(el, m)
  return m
}

// Something in the page has changed, and is taller or lower than what was there: what is below it moves there.
export function follow({ place, height, next }: Spot): Animation | null {
  if (!place.isConnected) return null
  const last = [...place.children].filter(boxed).at(-1) as HTMLElement | undefined
  for (const el of [next?.el, last]) if (el) gliding.get(el)?.cancel()
  const box = () => place.getBoundingClientRect()
  if (next && next.el.isConnected && boxed(next.el)) {
    const at = () => next.el.getBoundingClientRect().top - box().top
    const more = next.top - at()
    if (Math.abs(more) > 0.5)
      // The end of the place moves with it, where it can.
      return (!next.inside && last && glide(last, 'marginBottom', more, at)) || glide(next.el, 'marginTop', more, at)
  }
  return last ? glide(last, 'marginBottom', height - box().height, () => box().height) : null
}

// Where each placeholder in the page is, with its ways up, before the commit that takes one of them away: measured once.
let spots = new Map<Element, Spot | null>()
const MEASURED = 40
function measure() {
  if (typing() || !motionOk() || covered() || sliding()) return
  for (const el of [...document.querySelectorAll('[data-placeholder]')].slice(0, MEASURED))
    for (let at: Element | null = el; at && !spots.has(at); at = at.parentElement) spots.set(at, spotOf(at))
}

// What Suspense keeps in the page for later is not there yet, and what is `hidden` (the mark of code that has not
// arrived, lib/chunk) is not drawn at all.
const drawn = (el: Element) => (el as HTMLElement).style?.display !== 'none' && !el.hasAttribute('hidden')

function leave(gone: Element) {
  if (left.length === 0) {
    queueMicrotask(land)
    measure()
  }
  const way = [gone]
  for (let el = gone.parentElement; el; el = el.parentElement) {
    if (!stood.has(el)) stood.set(el, new Set([...el.children].filter(drawn)))
    way.push(el)
  }
  left.push(way)
}

// The commit is done, and nothing is painted yet.
function land() {
  const [ways, before, was] = [left, stood, spots]
  left = []
  stood = new Map()
  spots = new Map()
  const places = new Map<Element, number>()
  const gone = new Map<Element, Element>()
  for (const way of ways) {
    // The first that is still in the page is where it was. (The placeholder itself: it was only looked at again.)
    const at = way.findIndex((el) => el.isConnected)
    if (at < 1) continue
    places.set(way[at], Math.min(places.get(way[at]) ?? Infinity, since.get(way[0]) ?? Infinity))
    if (!gone.has(way[at])) gone.set(way[at], way[at - 1])
  }
  for (const [place, began] of places) {
    const come = [...place.children].filter((el) => drawn(el) && !before.get(place)!.has(el))
    if (come.length === 0) gap = { began, at: performance.now() }
    arrive(come, began, !typing())
  }
  // One place in another: the inner one first, and the outer one has what is left.
  const depth = (el: Element) => {
    let n = 0
    for (let up = el.parentElement; up; up = up.parentElement) n++
    return n
  }
  for (const [, el] of [...gone].sort(([a], [b]) => depth(b) - depth(a))) {
    const spot = was.get(el)
    if (spot) follow(spot)
  }
  landed.forEach((f) => f())
}

// The name of a page in the bar that has just left (layout/TopBar), and how far it had come in: the bar that takes its
// place with the same name goes on with it.
let named = { text: '', opacity: 1 }
export function leaveName(el: HTMLElement) {
  if (!motionOk()) return
  named = { text: el.textContent ?? '', opacity: Number(getComputedStyle(el).opacity) }
  setTimeout(() => (named = { text: '', opacity: 1 }))
}

// What a placeholder shows already of the page that comes (its title, its cover: `data-stands="same"`, told by its
// `data-same`), and how far it had come in as it left.
const same = new Map<string, number>()
export function leaveSame(el: HTMLElement) {
  if (!motionOk()) return
  const key = el.dataset.same!
  const around = el.closest('[data-placeholder]')
  same.set(key, around ? Number(getComputedStyle(around).opacity) : 1)
  setTimeout(() => same.delete(key))
}

// What fades in. One surface fades once: where a part of the page and what is in it were both told to before anything of
// it was seen, the part does. (By the time of the motion, not the clock's: a slow frame shows nothing either.)
const UNSEEN_MS = 20
interface Begun {
  el: Element
  motion: Animation
}
let begun: Begun[] = []
function begin(el: Element, at = 0) {
  const motion = flow(el, { opacity: 0 }, { ms: MS.base, ease: 'ease-out' })
  if (at > 0) motion.currentTime = at
  begun.push({ el, motion })
}

function fade(el: Element) {
  begun = begun.filter((b) => b.el.isConnected && b.motion.playState === 'running')
  const around = begun.find((b) => b.el.contains(el))
  if (around && Number(around.motion.currentTime ?? 0) < UNSEEN_MS) return
  if (around && around.el !== el) part(around, el)
  for (const b of begun) if (el.contains(b.el)) b.motion.cancel()
  begin(el)
}

// What comes into a part that is itself still fading in would fade twice over. The rest of the part goes on by itself
// from where it is, and what comes has a fade of its own. Not where the part has a ground or a line, which would be there
// at once.
function part(around: Begun, el: Element) {
  const way: Element[] = []
  for (let up = el.parentElement; up && around.el.contains(up); up = up.parentElement) way.push(up)
  const inked = (e: Element) => {
    const s = getComputedStyle(e)
    const clear = s.backgroundColor === '' || s.backgroundColor === 'transparent' || /, 0\)$/.test(s.backgroundColor)
    return !clear || parseFloat(s.borderTopWidth) > 0 || parseFloat(s.borderBottomWidth) > 0
  }
  if (way.some(inked)) return
  const at = Number(around.motion.currentTime ?? 0)
  around.motion.cancel()
  for (const place of way)
    for (const c of place.children) if (!c.contains(el) && !c.hasAttribute('data-motion-ghost')) begin(c, at)
}

// The fades of the stylesheet (`pb-fade`) that begin in what comes to light in another way are at their end at once.
export function settleFades(within: Element[]) {
  for (const a of document.getAnimations?.() ?? []) {
    const el = (a.effect as KeyframeEffect | null)?.target
    if ((a as CSSAnimation).animationName !== 'pb-fade' || !el?.classList.contains('pb-fade')) continue
    if (Number(a.currentTime ?? 0) < UNSEEN_MS && within.some((w) => w.contains(el))) a.finish()
  }
}

// Fades in what has just been put in the page. What stands from one page to the next does not take part
// (`data-stands`: "all" of it, the "frame" alone and not what is in it, a "name" for as long as it is the same, or the
// "same" as the placeholder showed), and another placeholder does not start
// over: it goes on with the wait that began at `began`. Under a copy of the page that was left (ui/cover) nothing plays: the
// copy that fades off it is the motion, and a second one would show the ground between the two. Nor on a page that slides
// (ui/slide): what is there, or comes meanwhile, stands at once.
export function arrive(els: Element[], began?: number, moving = true) {
  const moves = moving && motionOk() && !covered() && !sliding()
  const parts: Element[] = []
  const look = (el: Element) => {
    if (!drawn(el)) return
    if (since.has(el)) {
      if (began === undefined || began >= since.get(el)!) return
      since.set(el, began)
      ;(el as HTMLElement).style.setProperty('--pb-late', lateOf(began))
      return
    }
    const stands = el.getAttribute('data-stands')
    if (el.hasAttribute('data-motion-ghost')) return
    if (stands === 'all') return
    if (stands === 'same') {
      const opacity = same.get((el as HTMLElement).dataset.same!)
      // (A group without a box of its own has nothing to fade: what is in it does.)
      if (opacity === undefined)
        if (moves && getComputedStyle(el).display === 'contents') for (const c of el.children) look(c)
        else parts.push(el)
      else if (moves && opacity < 1) flow(el, { opacity }, { ms: MS.base, ease: 'ease-out' })
      return
    }
    if (stands === 'name' && named.text !== '' && el.textContent.startsWith(named.text)) {
      if (moves && named.opacity < 1) flow(el, { opacity: named.opacity }, { ms: MS.base, ease: 'ease-out' })
      // What is new beside it (a count) comes in by itself.
      let rest = named.text
      // (What the bar wraps the page's own parts in does not count as one: TopBar.)
      const own = [...el.children].flatMap((c) => (c.getAttribute('data-slot') === 'bar-name' ? [...c.children] : [c]))
      for (const c of own)
        if (rest.startsWith(c.textContent)) rest = rest.slice(c.textContent.length)
        else parts.push(c)
      return
    }
    if (stands === 'frame' || el.querySelector('[data-placeholder], [data-stands]'))
      for (const c of el.children) look(c)
    else if (moves && getComputedStyle(el).display === 'contents') for (const c of el.children) look(c)
    else parts.push(el)
  }
  els.forEach(look)
  if (moves && parts.length > 0) {
    parts.slice(0, MOST).forEach((el) => fade(el))
    // What was waited for comes while the copy is still going.
    if (began !== undefined) meetCover()
  }
  if (motionOk() && moving) settleFades(moves ? parts : els)
}

// For the outermost element of a placeholder: spread on it, it shows late and hands over to what comes. `own`: what comes
// has a motion of its own (the steps of the sign-in card), and only the wait goes on.
export function usePlaceholder(own = false): { ref?: (node: HTMLElement | null) => void; 'data-placeholder'?: '' } {
  const inside = useContext(Waiting)
  // A copy of the page that was left stays over it, within its longest time: a quick answer goes straight to the finished page.
  useHoldCover(!inside)
  const held = useRef<HTMLElement | null>(null)
  const ref = useCallback(
    (node: HTMLElement | null) => {
      if (node) {
        held.current = node
        if (since.has(node)) return
        const now = performance.now()
        const goesOn = now - gap.at <= GAP_MS
        // A page on its way shows from its first frame what it waits for.
        // One that is to show at once (skeletons, SOON) keeps to it, whatever wait it goes on with.
        const soon = parseFloat(node.style.getPropertyValue('--pb-late')) === 0
        const shown = sliding() ? 2 * LATE_MS : soon || uncovering() ? LATE_MS : 0
        const began = Math.min(goesOn ? gap.began : now, now - shown)
        since.set(node, began)
        if (began < now) node.style.setProperty('--pb-late', lateOf(began))
        return
      }
      const gone = held.current
      held.current = null
      if (gone && own) gap = { began: since.get(gone)!, at: performance.now() }
      else if (gone) leave(gone)
    },
    [own],
  )
  return inside ? {} : { ref, 'data-placeholder': '' }
}
