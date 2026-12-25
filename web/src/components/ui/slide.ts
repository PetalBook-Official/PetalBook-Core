import { useSyncExternalStore } from 'react'
import { COPY_LIMIT } from '@/components/ui/cover'
import { makeGhost } from '@/components/ui/exitGhost'
import { EASE, flow, motionOk, MS, typing } from '@/lib/motion'
import { underPicture } from '@/lib/pageBack'

// From page to page on a phone (docs/design/motion.md, "From page to page"): the whole page goes the width of the screen,
// as in the system's own swipe, with everything on it. What is opened comes in from the right over the page before, which
// gives way by a third; Back is the same the other way round.
//
// The page that comes is the live one from the first frame, and moves as one box: what arrives in it meanwhile moves with
// it, and it takes every press. The page that goes is a copy of what was on the screen, for the eye alone. (The browser's
// view transitions hold back every press until they have ended.)

// How far the page below stands aside, and how dark it is there.
const SHARE = 1 / 3
const DARK = 0.1
// Under what lies over a page (a dialog, a notice); the bar at the bottom goes with its page.
const LAYER = { below: '38', shade: '39', page: '40', bar: '41', above: '45' } as const

export const PHONE = '(max-width: 767px)'

// (`began`: when its motion started, by `Date.now()`, the clock a shell has too; null while it waits to be drawn.)
interface Coming {
  back: boolean
  began: number | null
}
interface Slide extends Coming {
  main: HTMLElement
  copy: HTMLElement
  // (`keeps`: its copy stays, for the page that comes in its place.)
  end: (keeps?: boolean) => void
}
let running: Slide | null = null
// The copy is made and the page that comes is being put in place.
let ready: { start: (main: HTMLElement) => void } | null = null
// The copies in the page, the last one and those still on their way out as another step back began. Each goes with its
// motion, and by the clock where that does not end (a tab that is hidden).
const leaving = new Map<HTMLElement, ReturnType<typeof setTimeout>>()
const MOST_MS = 2 * MS.page
// The four numbers of its curve.
const CURVE = EASE.page.match(/[\d.]+/g)!.map(Number)

// How a slide starts. A page that is opened stands beside the window, and what is there the browser draws last: its motion
// would run by the clock while nothing of it can be shown yet, and the page would jump. So all that moves is first held
// at the motion's first frame, where the edge of the page is just in the window: what has a part in it is drawn before
// the frame is shown. From there all of them run, on one clock. (Going back, both pages are in the window from the start,
// and could do without. But only what is held can be told when to start, and an app hears of that in time: a start that
// the browser chooses is known some frames later.)
//
// Drawn, that is the third frame. In the first the page is handed over. Chrome asks for the second while it still draws
// that, but takes the second only once it is on the screen, and asks for the third after that; so the second has to have
// something new in it (the motion goes on by a hair). WebKit has drawn each before it asks for the next.
const EDGE_MS = 16
// The longest it is held from when the page was handed over to be drawn: about as long as a wait goes unnoticed. (What
// the page takes before that, to be laid out, holds up any motion.)
const WAIT_MS = 100

/** Lets `all` go together, once they are drawn where they start. `begun` is told when (`Date.now()`). Returns what ends the wait. */
function setOff(all: Animation[], begun: (at: number) => void): () => void {
  let over = false
  let limit: ReturnType<typeof setTimeout> | undefined
  const stop = () => {
    over = true
    clearTimeout(limit)
  }
  const go = () => {
    if (over) return
    stop()
    // Their start is set here and not left to the browser, which says it only when the page has time again: an app would
    // hear of it late. It is now, and not the time of the frame, which may be long ago on a slow phone; until the next
    // frame they are where they begin (`held`). (The clock of the page's motions is that of `performance`.)
    const at = performance.now()
    for (const m of all) m.startTime = at
    begun(Date.now())
  }
  for (const m of all) {
    m.pause()
    m.currentTime = EDGE_MS
  }
  requestAnimationFrame(() => {
    if (over) return
    requestAnimationFrame(() => {
      if (over) return
      for (const m of all) m.currentTime = EDGE_MS + 1
      requestAnimationFrame(go)
    })
    // (A task of its own, which comes after this frame.)
    limit = setTimeout(() => (limit = setTimeout(go, WAIT_MS)))
  })
  return stop
}

// What comes and goes alike and is no page of these (the settings, components/settings/pageWay), until it has begun.
let alike: (Coming & { moves: Animation[]; end: () => void }) | null = null
/** `moves`: what moves; none where it is still to be drawn. */
export function slidesAlike(back: boolean, moves: Animation[] = []) {
  if (moves.length === 0 && alike) return
  const before = alike
  const me = { back, began: null as number | null, moves, end: () => {} }
  let stop = () => {}
  const late = setTimeout(() => me.end(), MOST_MS)
  me.end = () => {
    stop()
    clearTimeout(late)
    if (alike !== me) return
    alike = null
    tellSoon()
  }
  alike = me
  if (before) {
    before.end()
    before.moves.forEach((m) => m.cancel())
  }
  if (moves.length > 0)
    stop = setOff(moves, (at) => {
      me.began = at
      tellHeld()
      me.end()
    })
}

/** Which way the page on the screen is coming, and since when; null where none is in motion. */
export const slideNow = (): { how: 'open' | 'back'; began: number; ms: number; curve: number[] } | null => {
  for (const now of [alike, running])
    if (now && now.began !== null)
      return { how: now.back ? 'back' : 'open', began: now.began, ms: MS.page, curve: CURVE }
  return null
}

// What an app is told of a page that comes, once the motion has begun: which page it is, its own bar, and that a back has
// arrived, in this order. Of each only the last: a page that was left before it moved was never on the screen.
const TOLD = ['page', 'bar', 'back'] as const
const held = new Map<(typeof TOLD)[number], () => void>()
const waits = () => [alike, running].some((now) => now !== null && now.began === null)
/** Tells it at once, or, where a page waits to move, when it does (or is to move no more). */
export function whenBegun(what: (typeof TOLD)[number], tell: () => void) {
  held.set(what, tell)
  tellHeld(what)
}
// (Up to `last`: what comes after it may still be of the page before, and is about to be said anew.)
function tellHeld(last: (typeof TOLD)[number] = 'back') {
  if (waits()) return
  for (const what of TOLD.slice(0, TOLD.indexOf(last) + 1)) {
    const tell = held.get(what)
    held.delete(what)
    tell?.()
  }
}
// (After the commit that ended the wait and its effects: another page may be about to move in it, and says so itself.)
const tellSoon = () => void setTimeout(() => tellHeld())

/** Whether a page is on its way, or about to be: nothing else is to move it, or to bring it in. */
export const sliding = () => ready !== null || running !== null

// Told once the page stands: after the frame that shows it so, or work that waited for it would hold that frame up.
const REST_MS = 32
const waiting = new Set<() => void>()
let rest: ReturnType<typeof setTimeout> | undefined
function stands() {
  clearTimeout(rest)
  rest = setTimeout(() => !sliding() && [...waiting].forEach((f) => f()), REST_MS)
}
const onStands = (f: () => void) => {
  waiting.add(f)
  return () => void waiting.delete(f)
}
/** `sliding`, for a component that has heavy work to do: it is drawn again when the page stands. */
export const useSliding = () => useSyncExternalStore(onStands, sliding)

// What is laid over the page here is put in a box that is always there. (A new child of the body makes WebKit look at the
// style of everything again, for the rules that ask what is in it: some 80 ms on a long page.)
let layer: HTMLElement | null = null
function ground(): HTMLElement {
  if (layer?.isConnected) return layer
  layer = document.createElement('div')
  layer.dataset.slideLayer = ''
  layer.style.display = 'contents'
  return document.body.appendChild(layer)
}
/** Before the first page slides. */
export const readySlide = () => void (window.matchMedia(PHONE).matches && ground())

/** How far to the side it stands. */
export const placeOf = (el: Element) => {
  const { transform } = getComputedStyle(el)
  return transform && transform !== 'none' ? new DOMMatrixReadOnly(transform).m41 : 0
}

/** Before the page that is left goes: `main` is the live page's. False where it is not to slide. */
export function prepareSlide(main: HTMLElement | null, back: boolean): boolean {
  ready = null
  const root = main?.parentElement
  if (!main || !root || !motionOk() || typing() || underPicture() || !window.matchMedia(PHONE).matches) {
    running?.end()
    return false
  }
  const width = window.innerWidth
  const before = running
  const was = before ? { live: placeOf(main), copy: placeOf(before.copy) } : null
  // One that was opened and never moved was not on the screen: the page before it still is, as its copy.
  const unseen = before !== null && before.began === null && !before.back && !back
  const copy = unseen ? { el: before.copy, settle: () => {} } : copyOfScreen(root)
  // Another way, or twice the same: the copy that lies under the page goes, and one that is on its way out goes on.
  if (before) before.end(unseen)
  if (!copy || (!back && !unseen)) dropLeaving()
  if (!copy) return false
  // Turned round halfway, each goes on from where it is.
  const turned = was !== null && before!.back !== back ? was.copy : null
  const [start, end] = back ? [turned ?? -width * SHARE, 0] : [turned ?? width, 0]
  const next = {
    start: (main: HTMLElement) => {
      // Only now: in the page before, it would be laid out for every question that is asked of the page meanwhile. The
      // oldest is on top.
      if (!unseen) ground().insertBefore(copy.el, [...leaving.keys()].at(-1) ?? null)
      copy.settle()
      begin(main, copy.el, back, {
        live: [start, end],
        copy: [(unseen ? was?.copy : was?.live) ?? 0, back ? width : -width * SHARE],
      })
    },
  }
  ready = next
  // (A page that never comes keeps nothing waiting.)
  setTimeout(() => ready === next && stopSlide(), MOST_MS)
  return true
}

/** The page changes in a way of its own. */
export function stopSlide() {
  ready = null
  running?.end()
  stands()
  dropLeaving()
}

/** The page that comes is in place, and nothing of it is painted yet. */
export function startSlide(main: HTMLElement | null) {
  const go = ready
  ready = null
  if (main?.isConnected) go?.start(main)
  else if (go) stopSlide()
}

function timed(copy: HTMLElement) {
  clearTimeout(leaving.get(copy))
  const late = () => {
    if (running?.copy === copy) running.end()
    drop(copy)
  }
  leaving.set(copy, setTimeout(late, MOST_MS))
}
function drop(copy: HTMLElement) {
  clearTimeout(leaving.get(copy))
  leaving.delete(copy)
  copy.remove()
}
const dropLeaving = () => [...leaving.keys()].forEach(drop)

// Where the last press was: what shows it stays marked on the copy.
let pressed: Element | null = null

// A copy is of the window as it was, and is not for later.
if (typeof window !== 'undefined') {
  let width = window.innerWidth
  window.addEventListener('resize', () => {
    // (A phone's own bars and its keyboard change the height alone.)
    if (window.innerWidth !== width && (ready || running || leaving.size > 0)) stopSlide()
    width = window.innerWidth
  })
  const leave = () => {
    stopSlide()
    const now = alike
    now?.end()
    now?.moves.forEach((m) => m.cancel())
  }
  window.addEventListener('pagehide', leave)
  document.addEventListener('visibilitychange', () => document.hidden && leave())
  window.addEventListener('pointerdown', (e) => void (pressed = e.target as Element), { capture: true, passive: true })
}

const along = ([from, to]: number[]) => [{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }]

function begin(main: HTMLElement, copy: HTMLElement, back: boolean, way: { live: number[]; copy: number[] }) {
  const root = main.parentElement!
  const bar = root.querySelector<HTMLElement>(':scope > [data-slot="bottom-bar"]')
  const motion = { ms: MS.page, ease: EASE.page, held: true }
  const shade = document.createElement('div')
  shade.dataset.motionGhost = ''
  shade.setAttribute('aria-hidden', 'true')
  Object.assign(shade.style, {
    position: 'fixed',
    inset: '0',
    background: '#000',
    opacity: '0',
    pointerEvents: 'none',
    zIndex: LAYER.shade,
  })
  timed(copy)
  copy.style.zIndex = back ? LAYER.above : LAYER.below
  if (back) shade.style.zIndex = String(Number(LAYER.above) - 1)
  else {
    main.style.zIndex = LAYER.page
    if (bar) bar.style.zIndex = LAYER.bar
  }
  ground().insertBefore(shade, copy)
  // What is beside the screen does not make the page scroll sideways.
  root.style.overflowX = 'clip'
  // The bar's own way in and out is for a page that stays.
  if (bar) {
    void getComputedStyle(bar).translate
    for (const m of bar.getAnimations?.() ?? []) m.finish()
  }
  const live = [main, ...(bar ? [bar] : [])].map((el) => flow(el, along(way.live), motion))
  const dark = [{ opacity: back ? DARK : 0 }, { opacity: back ? 0 : DARK }]
  live.push(flow(shade, dark, motion))
  const out = flow(copy, along(way.copy), { ...motion, keep: true })
  // Nothing fades in on a page that slides (motion.css).
  root.dataset.sliding = ''
  let over = false
  const slide: Slide = {
    back,
    began: null,
    main,
    copy,
    end: (keeps) => {
      if (over) return
      over = true
      if (running === slide) running = null
      stopWait()
      if (slide.began === null) tellSoon()
      live.forEach((m) => m.cancel())
      shade.remove()
      root.style.overflowX = ''
      main.style.zIndex = ''
      if (bar) bar.style.zIndex = ''
      delete root.dataset.sliding
      // What stood at once does not begin to fade now.
      for (const m of document.getAnimations?.() ?? []) {
        const el = (m as CSSAnimation).animationName === 'pb-fade' && (m.effect as KeyframeEffect).target
        if (el && root.contains(el) && Number(m.currentTime) >= (m.effect!.getTiming().delay ?? 0)) m.finish()
      }
      if (keeps) out.cancel()
      else if (!back) gone()
      // What was still to go out goes by itself.
      else if (slide.began === null) out.startTime = performance.now()
      stands()
    },
  }
  const gone = () => drop(copy)
  out.onfinish = gone
  live[0]!.onfinish = () => slide.end()
  running = slide
  const stopWait = setOff([...live, out], (at) => {
    slide.began = at
    tellHeld()
  })
}

// --- the copy ---------------------------------------------------------------------

// A little more than the window is in the copy.
const ROUND = 24
// Fewer than these stand as they are, seen or not.
const FEW = 6
// As many elements are copied together.
const SMALL = 48
const STACKED = /^(?:block|flow-root|list-item|table-row-group)$/

const stacked = (el: Element) => {
  const s = getComputedStyle(el)
  return (
    STACKED.test(s.display) ||
    (s.display.endsWith('flex') && s.flexDirection === 'column') ||
    (s.display === 'grid' && !s.gridTemplateColumns.includes(' '))
  )
}
const inFlow = (el: Element) => /^(?:static|relative|)$/.test(getComputedStyle(el).position)

// What the app finds an element by, and no stylesheet goes by.
const HOOKS = [
  'autocapitalize',
  'contenteditable',
  'data-editor-bar',
  'data-keyboard-list',
  'data-place',
  'data-setting-id',
  'data-sort-id',
  'data-testid',
  'spellcheck',
]

// What would load or play again is a box of its size, with the picture a video was at.
const LOADS = /^(?:IFRAME|VIDEO|AUDIO|OBJECT|EMBED)$/
const LOADING = 'iframe, video, audio, object, embed'
function still(el: Element): Element {
  const { width, height } = el.getBoundingClientRect()
  const box = document.createElement(el.tagName === 'VIDEO' ? 'canvas' : 'div')
  box.className = el.getAttribute('class') ?? ''
  box.style.cssText = (el as HTMLElement).style.cssText
  Object.assign(box.style, { width: `${width}px`, height: `${height}px`, flexShrink: '0' })
  if (el instanceof HTMLVideoElement && box instanceof HTMLCanvasElement) {
    box.width = el.videoWidth
    box.height = el.videoHeight
    if (el.videoWidth > 0) box.getContext('2d')?.drawImage(el, 0, 0)
  }
  return box
}

// The parts of a drawing name each other (a gradient, the head of an arrow, the rules of a diagram): the names go, so
// these are names of the copy's own.
let drawings = 0
function nameDrawings(made: Map<Element, Element>) {
  for (const [c] of made) {
    if (c.tagName !== 'svg' || c.parentElement?.closest('svg')) continue
    const parts = [c, ...c.querySelectorAll('*')]
    const names = parts.filter((p) => p.id !== '').map((p) => p.id)
    if (names.length === 0) continue
    const own = `pb-copy-${++drawings}-`
    const known = new Set(names)
    const renamed = (text: string) =>
      text.replace(/#([\w-]+)/g, (all, name: string) => (known.has(name) ? `#${own}${name}` : all))
    for (const p of parts) {
      for (const { name, value } of [...p.attributes]) if (value.includes('#')) p.setAttribute(name, renamed(value))
      if (p.tagName === 'style') p.textContent = renamed(p.textContent)
      if (p.id === '') continue
      p.setAttribute('data-drawing', `${own}${p.id}`)
    }
  }
}

// The page as it is on the screen, for the eye alone. Of what stands one under the other only
// what is in the window is copied, so a long document costs what a short one does. Nothing where there is still too much.
function copyOfScreen(root: HTMLElement): { el: HTMLElement; settle: () => void } | null {
  const height = window.innerHeight
  const made = new Map<Element, Element>()
  // What stands in for what is above the window, before the first element that is in it.
  const stands: { spacer: HTMLElement; first: Element; top: number }[] = []
  const seen = (r: DOMRect) => r.bottom > -ROUND && r.top < height + ROUND

  const add = (c: Element, el: Element) => {
    if (c instanceof HTMLImageElement) Object.assign(c, { loading: 'eager', decoding: 'sync' })
    made.set(c, el)
  }
  const copy = (el: Element): Element => {
    if (LOADS.test(el.tagName)) return still(el)
    // A row, a button, a drawing: the browser copies it as a whole, and nothing in it is measured.
    const inside = el.getElementsByTagName('*')
    if (inside.length <= SMALL && !el.querySelector(LOADING)) {
      const c = el.cloneNode(true) as Element
      add(c, el)
      const own = c.getElementsByTagName('*')
      for (let i = 0; i < own.length; i++) add(own[i]!, inside[i]!)
      return c
    }
    const c = el.cloneNode(false) as Element
    add(c, el)
    if (made.size > COPY_LIMIT) return c
    const box = el.getBoundingClientRect()
    if (box.width === 0 && box.height === 0 && getComputedStyle(el).display === 'none') return c
    const skipped = new Set<Node>()
    if (el.children.length > FEW && stacked(el)) {
      let first: { el: Element; top: number } | null = null
      let above = false
      for (const k of el.children) {
        const r = k.getBoundingClientRect()
        // (What has no height, or a place of its own, stands in nobody's way.)
        if (r.height === 0 || !inFlow(k)) continue
        if (seen(r)) first ??= { el: k, top: r.top }
        else {
          skipped.add(k)
          above ||= first === null
        }
      }
      if (first && above) {
        const spacer = document.createElement(el.tagName === 'TBODY' ? 'tr' : 'div')
        spacer.style.height = `${first.top - box.top}px`
        spacer.style.flexShrink = '0'
        c.append(spacer)
        stands.push({ spacer, first: first.el, top: first.top })
      }
    }
    for (const k of el.childNodes) {
      if (skipped.has(k)) continue
      c.append(k instanceof Element ? copy(k) : k.cloneNode())
    }
    return c
  }
  const page = copy(root) as HTMLElement
  if (made.size > COPY_LIMIT) return null

  const at = root.getBoundingClientRect()
  const scrolled: [Element, number, number][] = []
  const sticky: [HTMLElement, DOMRect][] = []
  const copies = new Map<Element, Element>()
  for (const [c, el] of made) {
    copies.set(el, c)
    if (el.scrollTop || el.scrollLeft) scrolled.push([c, el.scrollTop, el.scrollLeft])
    if (getComputedStyle(el).position === 'sticky') sticky.push([c as HTMLElement, el.getBoundingClientRect()])
    if (el instanceof HTMLCanvasElement && el.width > 0 && el.height > 0)
      (c as HTMLCanvasElement).getContext('2d')?.drawImage(el, 0, 0)
  }
  const marked: [HTMLElement, string][] = []
  for (let el = pressed; el && el !== root; el = el.parentElement) {
    const c = copies.get(el)
    if (c instanceof HTMLElement) marked.push([c, getComputedStyle(el).backgroundColor])
  }
  nameDrawings(made)
  makeGhost(root, { made, seen: true })
  for (const c of made.keys()) for (const hook of HOOKS) c.removeAttribute(hook)
  for (const c of made.keys()) {
    const name = c.getAttribute('data-drawing')
    if (!name) continue
    c.id = name
    c.removeAttribute('data-drawing')
  }
  // It is taken where it stands in the page, and moved as a whole.
  const main = made.get(page)!.querySelector(':scope > main')
  for (const el of [main, ...(main?.parentElement?.querySelectorAll(':scope > [data-slot="bottom-bar"]') ?? [])]) {
    const c = el && (copies.get(el) as HTMLElement | undefined)
    if (c) c.style.zIndex = ''
  }
  page.style.overflowX = ''
  Object.assign(page.style, {
    position: 'absolute',
    left: `${at.left}px`,
    top: `${at.top}px`,
    width: `${at.width}px`,
    height: `${at.height}px`,
  })
  const el = document.createElement('div')
  el.className = 'bg-background'
  el.dataset.motionGhost = ''
  el.dataset.pageCopy = ''
  el.setAttribute('inert', '')
  el.setAttribute('aria-hidden', 'true')
  // A box of its own (`contain`), so that what is fixed in the page is placed in the copy as it was on the screen.
  Object.assign(el.style, {
    position: 'fixed',
    left: '0',
    top: '0',
    width: '100%',
    height: '100%',
    overflow: 'clip',
    contain: 'paint',
    pointerEvents: 'none',
  })
  el.append(page)
  return {
    el,
    // In the page now: what was measured is put right.
    settle: () => {
      for (const { spacer, first, top } of stands) {
        const off = top - copies.get(first)!.getBoundingClientRect().top
        if (Math.abs(off) > 0.1 && spacer.tagName === 'DIV') spacer.style.marginBottom = `${off}px`
      }
      for (const [c, top, left] of scrolled) Object.assign(c, { scrollTop: top, scrollLeft: left })
      for (const [c, was] of marked)
        if (getComputedStyle(c).backgroundColor !== was)
          Object.assign(c.style, { transition: 'none', backgroundColor: was })
      // Nothing scrolls in the copy, so what stuck is put where it was seen.
      for (const [c] of sticky) Object.assign(c.style, { position: 'relative', top: '0px', bottom: 'auto' })
      for (const [c, was] of sticky) c.style.top = `${was.top - c.getBoundingClientRect().top}px`
    },
  }
}
