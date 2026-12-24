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

const PHONE = '(max-width: 767px)'

interface Slide {
  back: boolean
  main: HTMLElement
  copy: HTMLElement
  end: () => void
}
let running: Slide | null = null
// The copy is made and the page that comes is being put in place.
let ready: { start: (main: HTMLElement) => void } | null = null
// The copies in the page, the last one and those still on their way out as another step back began. Each goes with its
// motion, and by the clock where that does not end (a tab that is hidden), or never began (a page that throws).
const leaving = new Map<HTMLElement, ReturnType<typeof setTimeout>>()
const MOST_MS = 2 * MS.page

/** Whether a page is on its way, or about to be: nothing else is to move it, or to bring it in. */
export const sliding = () => ready !== null || running !== null

const placeOf = (el: Element) => {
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
  const copy = copyOfScreen(root)
  // Another way, or twice the same: the copy that lies under the page goes, and one that is on its way out goes on.
  if (before) before.end()
  if (!back || !copy) dropLeaving()
  if (!copy) return false
  // The oldest is on top.
  document.body.insertBefore(copy.el, [...leaving.keys()].at(-1) ?? null)
  copy.settle()
  timed(copy.el)
  // Turned round halfway, each goes on from where it is.
  const turned = was !== null && before!.back !== back ? was.copy : null
  const [start, end] = back ? [turned ?? -width * SHARE, 0] : [turned ?? width, 0]
  ready = {
    start: (next) =>
      begin(next, copy.el, back, { live: [start, end], copy: [was?.live ?? 0, back ? width : -width * SHARE] }),
  }
  return true
}

/** The page changes in a way of its own. */
export function stopSlide() {
  ready = null
  running?.end()
  dropLeaving()
}

/** The page that comes is in place, and nothing of it is painted yet. */
export function startSlide(main: HTMLElement | null) {
  const go = ready
  ready = null
  if (main?.isConnected) go?.start(main)
  else if (go) dropLeaving()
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

// A copy is of the window as it was, and is not for later.
if (typeof window !== 'undefined') {
  let width = window.innerWidth
  window.addEventListener('resize', () => {
    // (A phone's own bars and its keyboard change the height alone.)
    if (window.innerWidth !== width && (ready || running || leaving.size > 0)) stopSlide()
    width = window.innerWidth
  })
  window.addEventListener('pagehide', stopSlide)
  document.addEventListener('visibilitychange', () => document.hidden && stopSlide())
}

const along = ([from, to]: number[]) => [{ transform: `translateX(${from}px)` }, { transform: `translateX(${to}px)` }]

function begin(main: HTMLElement, copy: HTMLElement, back: boolean, way: { live: number[]; copy: number[] }) {
  const root = main.parentElement!
  const bar = root.querySelector<HTMLElement>(':scope > [data-slot="bottom-bar"]')
  const motion = { ms: MS.page, ease: EASE.move }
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
  // (Its time runs from here: putting the page in place may take long.)
  timed(copy)
  copy.style.zIndex = back ? LAYER.above : LAYER.below
  if (back) shade.style.zIndex = String(Number(LAYER.above) - 1)
  else {
    main.style.zIndex = LAYER.page
    if (bar) bar.style.zIndex = LAYER.bar
  }
  document.body.insertBefore(shade, copy)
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
  let over = false
  const slide: Slide = {
    back,
    main,
    copy,
    end: () => {
      if (over) return
      over = true
      if (running === slide) running = null
      live.forEach((m) => m.cancel())
      shade.remove()
      root.style.overflowX = ''
      main.style.zIndex = ''
      if (bar) bar.style.zIndex = ''
      if (!back) gone()
    },
  }
  const gone = () => drop(copy)
  out.onfinish = gone
  live[0]!.onfinish = slide.end
  running = slide
}

// --- the copy ---------------------------------------------------------------------

// A little more than the window is in the copy.
const ROUND = 24
// Fewer than these stand as they are, seen or not.
const FEW = 6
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
  const stands: { spacer: HTMLElement; first: Element }[] = []
  const seen = (r: DOMRect) => r.bottom > -ROUND && r.top < height + ROUND

  const copy = (el: Element): Element => {
    if (LOADS.test(el.tagName)) return still(el)
    const c = el.cloneNode(false) as Element
    if (c instanceof HTMLImageElement) Object.assign(c, { loading: 'eager', decoding: 'sync' })
    made.set(c, el)
    if (made.size > COPY_LIMIT) return c
    const box = el.getBoundingClientRect()
    if (box.width === 0 && box.height === 0 && getComputedStyle(el).display === 'none') return c
    let skipped = new Set<Node>()
    if (el.children.length > FEW && stacked(el)) {
      const off = [...el.children].filter((k) => {
        const r = k.getBoundingClientRect()
        return r.height > 0 && !seen(r) && inFlow(k)
      })
      skipped = new Set(off)
      const first = [...el.children].find((k) => !skipped.has(k) && k.getBoundingClientRect().height > 0 && inFlow(k))
      if (first && off.length > 0 && off[0]!.getBoundingClientRect().top < first.getBoundingClientRect().top) {
        const spacer = document.createElement(el.tagName === 'TBODY' ? 'tr' : 'div')
        spacer.style.height = `${first.getBoundingClientRect().top - box.top}px`
        spacer.style.flexShrink = '0'
        c.append(spacer)
        stands.push({ spacer, first })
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
  const firsts = stands.map(({ spacer, first }) => ({ spacer, first, top: first.getBoundingClientRect().top }))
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
      for (const { spacer, first, top } of firsts) {
        const off = top - copies.get(first)!.getBoundingClientRect().top
        if (Math.abs(off) > 0.1 && spacer.tagName === 'DIV') spacer.style.marginBottom = `${off}px`
      }
      for (const [c, top, left] of scrolled) Object.assign(c, { scrollTop: top, scrollLeft: left })
      // Nothing scrolls in the copy, so what stuck is put where it was seen.
      for (const [c] of sticky) Object.assign(c.style, { position: 'relative', top: '0px', bottom: 'auto' })
      for (const [c, was] of sticky) c.style.top = `${was.top - c.getBoundingClientRect().top}px`
    },
  }
}
