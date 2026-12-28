// When the window gets wider or narrower (a phone turned, a foldable opened, a split screen dragged) the text runs over
// again and the same scroll shows another part of the page. The place is kept instead: the line of the caret stays where
// it was if it was in view, else the first block that was in view (or a line of it, where a block fills the view).
//
// The place is noted while the page is at rest, for by the time the window says it was resized the old layout is gone.
// It is put back at each frame until the new layout has settled, and is kept as it was noted until the person scrolls or
// moves the caret, so a drag of many widths and a turn there and back end where they began.
//
// A change of the height alone (the keyboard, a browser's bar) is nothing here: see editor/keyboardShell.ts.

import { isSettingsPath } from '@/components/settings/useSettings'

// How long after the first scroll or move the place is noted.
const NOTE_MS = 100
// The layout has settled when nothing moved for so long and so many frames. What changes the page's height after that (a
// list whose other form is read first) is still part of it until the person moves, up to a number of frames in all: a
// slow phone is busy for seconds in which it draws none.
const SETTLE_MS = 600
const SETTLE_FRAMES = 20
const LIMIT_FRAMES = 200
// The room kept between the caret's line and what covers the ends of the view.
const ROOM = 8
// As much of a block as is to be in view: about its first line. (A long paragraph may be higher than the view.)
const LINE = 32

const BLOCKS =
  'p, h1, h2, h3, h4, h5, h6, li, tr, pre, blockquote, figure, img, textarea, .cm-line, [role="row"], a[href]'

// A character of the text, which is found again however the lines are broken.
interface Spot {
  node: Text
  at: number
}

interface Block {
  el: Element
  scroller: HTMLElement | null
  spot: Spot | null
  // What finds the same row in a list that was drawn anew.
  href: string | null
  y: number
}

interface Place {
  path: string
  caret: number | null
  // One for each box that scrolls there (two panes side by side): the first that is still there is kept.
  blocks: Block[]
}

const root = () => document.documentElement
const mainOf = () => document.querySelector('main') ?? document.body
const shown = (r: DOMRect | undefined): r is DOMRect => !!r && (r.width > 0 || r.height > 0)

// What scrolls this element; null is the window.
export function scrollerOf(el: Element): HTMLElement | null {
  for (let p = el.parentElement; p && p !== document.body && p !== root(); p = p.parentElement)
    if (p.scrollHeight > p.clientHeight && /auto|scroll/.test(getComputedStyle(p).overflowY)) return p
  return null
}

/**
 * Where the visual viewport begins, in the coordinates of getBoundingClientRect. With the keyboard up on iOS `scrollY` and
 * those coordinates have in them already how far the view went inside the page, and `offsetTop` says it once more; elsewhere
 * they have not. Their sum is the same everywhere, and so is `pageTop`.
 */
export function viewTop(): number {
  const vv = window.visualViewport
  if (!vv) return 0
  return vv.pageTop === undefined ? vv.offsetTop : Math.max(0, vv.pageTop - window.scrollY)
}

// The part of a scroller that nothing covers: below the bars that stand at its top, above the phone's bar and the
// keyboard.
export function viewOf(scroller: HTMLElement | null): { top: number; bottom: number } {
  const box = scroller?.getBoundingClientRect()
  const height = root().clientHeight
  const vv = window.visualViewport
  let top = Math.max(0, box?.top ?? 0)
  let bottom = Math.min(height - (parseFloat(getComputedStyle(root()).scrollPaddingBottom) || 0), box?.bottom ?? height)
  if (vv && vv.scale < 1.01) bottom = Math.min(bottom, viewTop() + vv.height)
  const sheet = document.querySelector('[data-keyboard-list]:not(.hidden)')?.getBoundingClientRect()
  if (sheet && sheet.height > 0) bottom = Math.min(bottom, sheet.top)
  const start = top
  for (const bar of mainOf().querySelectorAll('.bar-strip, .sticky')) {
    const r = bar.getBoundingClientRect()
    // (A panel that stands beside the page is no bar.)
    if (r.height === 0 || r.height > height / 3 || r.top > height / 3 || r.bottom <= top) continue
    if (scroller && !scroller.contains(bar)) continue
    // (On its way out for a list: lib/listRoom.)
    if (root().hasAttribute('data-list-low') && bar.matches('.bar-strip') && !bar.closest('[data-editor-shell]'))
      continue
    const style = getComputedStyle(bar)
    // It stands where it sticks. (A column of a table sticks to a side, and has no `top`.)
    if (style.position !== 'sticky' || style.visibility === 'hidden' || bar.hasAttribute('data-away')) continue
    if (Math.abs(r.top - start - parseFloat(style.top)) <= 1) top = r.bottom
  }
  return { top, bottom }
}

function rectOfSpot({ node, at }: Spot): DOMRect | undefined {
  if (!node.isConnected || node.length === 0) return undefined
  const range = document.createRange()
  const from = Math.min(at, node.length - 1)
  range.setStart(node, from)
  range.setEnd(node, from + 1)
  return range.getClientRects()[0]
}

// The line with the caret, while the text of the page is being written in.
function caretNow(): { el: Element; rect: DOMRect } | null {
  const on = document.activeElement
  if (!(on instanceof HTMLElement) || !mainOf().contains(on)) return null
  if (on instanceof HTMLTextAreaElement) return { el: on, rect: on.getBoundingClientRect() }
  const { focusNode: node, focusOffset: at } = document.getSelection() ?? {}
  if (!on.isContentEditable || !node || at === undefined || !on.contains(node)) return null
  const el = node instanceof Element ? node : node.parentElement!
  const text = node instanceof Text ? rectOfSpot({ node, at }) : undefined
  if (shown(text)) return { el, rect: text }
  // An empty paragraph, or a caret beside a picture.
  const beside = node.childNodes[at] ?? node.childNodes[at - 1]
  const rect = (beside instanceof Element ? beside : el).getBoundingClientRect()
  return shown(rect) ? { el, rect } : null
}

function spotAt(x: number, y: number): Spot | null {
  const pos = document.caretPositionFromPoint?.(x, y)
  const range = pos ? null : document.caretRangeFromPoint?.(x, y)
  const node = pos?.offsetNode ?? range?.startContainer
  return node instanceof Text ? { node, at: pos?.offset ?? range!.startOffset } : null
}

// The first block that begins in the upper part of the view, looked for from the top down at `x`.
function firstBlock(main: Element, x: number): Block | null {
  const { top, bottom } = viewOf(null)
  const end = top + (bottom - top) * 0.6
  let cut: Element | null = null
  for (let y = top + 2; y < end; y += 8) {
    const at = document.elementFromPoint(x, y)
    const hit = at && !at.closest('.bar-strip, .sticky, thead') ? at.closest(BLOCKS) : null
    if (!hit || !main.contains(hit)) continue
    const scroller = scrollerOf(hit)
    // At its top a page stays at its top.
    if ((scroller ? scroller.scrollTop : window.scrollY) <= 0) return null
    const r = hit.getBoundingClientRect()
    if (r.top >= viewOf(scroller).top - 1) return blockAt(hit, scroller, null, r.top)
    cut ??= hit
    y = Math.max(y, r.bottom - 7)
  }
  if (!cut) return null
  const r = cut.getBoundingClientRect()
  const scroller = scrollerOf(cut)
  const spot = spotAt(r.left + ROOM, viewOf(scroller).top + 12)
  const line = spot && cut.contains(spot.node) ? rectOfSpot(spot) : undefined
  return line ? blockAt(cut, scroller, spot, line.top) : blockAt(cut, scroller, null, r.top)
}

function blockAt(el: Element, scroller: HTMLElement | null, spot: Spot | null, y: number): Block {
  const link = el.closest('a[href]') ?? el.querySelector('a[href]')
  return { el, scroller, spot, href: link?.getAttribute('href') ?? null, y }
}

function firstBlocks(): Block[] {
  const main = mainOf()
  const across = main.getBoundingClientRect()
  const found: Block[] = []
  // (The middle may also be the gap between two columns.)
  for (const part of [0.5, 0.25, 0.75]) {
    const block = firstBlock(main, across.left + across.width * part)
    if (block && !found.some((b) => b.scroller === block.scroller)) found.push(block)
  }
  return found
}

// Whether something lies over the page (a menu on a phone, the search): what is seen then is not the page.
function covered(): boolean {
  const main = mainOf()
  const across = main.getBoundingClientRect()
  const { top, bottom } = viewOf(null)
  if (bottom <= top) return false
  const at = document.elementFromPoint(across.left + across.width / 2, (top + bottom) / 2)
  return !!at && !main.contains(at) && !at.contains(main)
}

function note(): Place {
  const caret = caretNow()
  const view = caret && viewOf(scrollerOf(caret.el))
  const seen = caret && view && caret.rect.top >= view.top - 1 && caret.rect.bottom <= view.bottom + 1
  return { path: window.location.pathname, caret: seen ? caret.rect.top : null, blocks: firstBlocks() }
}

interface Found {
  el: Element
  rect: DOMRect
  y: number
  room: number
}

function findBlock({ el, spot, href, y }: Block): Found | null {
  const own = spot ? rectOfSpot(spot) : el.getBoundingClientRect()
  if (el.isConnected && shown(own)) return { el, rect: own, y, room: 0 }
  if (!href) return null
  for (const link of mainOf().querySelectorAll('a[href]')) {
    if (link.getAttribute('href') !== href) continue
    const rect = link.getBoundingClientRect()
    if (shown(rect)) return { el: link, rect, y, room: 0 }
  }
  return null
}

function find(place: Place): Found | null {
  const caret = place.caret === null ? null : caretNow()
  if (caret) return { ...caret, y: place.caret!, room: ROOM }
  for (const block of place.blocks) {
    const found = findBlock(block)
    if (found) return found
  }
  return null
}

// Says whether it was there already.
function putBack(place: Place): boolean {
  const found = find(place)
  if (!found) return false
  const { el, rect, y, room } = found
  const scroller = scrollerOf(el)
  const view = viewOf(scroller)
  // Where it was, or as near to it as is in view: the window may be lower now, or have a bar more.
  const high = room ? rect.height : Math.min(rect.height, LINE)
  const to = Math.max(view.top + room, Math.min(y, view.bottom - room - high))
  const by = rect.top - to
  if (Math.abs(by) < 1) return true
  if (scroller) scroller.scrollTop += by
  else window.scrollBy({ top: by, behavior: 'instant' })
  return false
}

// Once for the whole app. Returns what stops it.
export function installKeepPlace(): () => void {
  let place: Place | null = null
  let width = root().clientWidth
  let timer: ReturnType<typeof setTimeout> | undefined
  let frame = 0
  // How many there were since the last width.
  let frames = LIMIT_FRAMES
  let moved = 0
  let still = 0
  // The settings lie over the page they were opened from, which stays as it was.
  const elsewhere = () => place?.path !== window.location.pathname && !isSettingsPath(window.location.pathname)

  const noteSoon = () => {
    if (frame || timer) return
    timer = setTimeout(() => {
      timer = undefined
      // The new width is there and not told yet; and a page under the settings is not looked at.
      if (root().clientWidth !== width || isSettingsPath(window.location.pathname)) return
      if (place?.path === window.location.pathname && covered()) return
      place = note()
      frames = LIMIT_FRAMES
    }, NOTE_MS)
  }
  const end = () => {
    cancelAnimationFrame(frame)
    frame = 0
    root().style.removeProperty('overflow-anchor')
  }
  const step = () => {
    if (!place || elsewhere()) return end()
    const now = performance.now()
    frames++
    if (putBack(place)) still++
    else {
      still = 0
      moved = now
    }
    if (frames >= LIMIT_FRAMES || (still > SETTLE_FRAMES && now > moved + SETTLE_MS)) end()
    else frame = requestAnimationFrame(step)
  }
  const start = () => {
    moved = performance.now()
    still = 0
    if (frame) return
    clearTimeout(timer)
    timer = undefined
    // The browser's own keeping of the place would be added to this one.
    root().style.setProperty('overflow-anchor', 'none')
    frame = requestAnimationFrame(step)
  }
  const onResize = () => {
    if (root().clientWidth === width) return
    width = root().clientWidth
    if (!place || elsewhere()) return noteSoon()
    frames = 0
    start()
  }
  // What is read later moves what is below it. (And Safari may say the window was resized before the page has the width.)
  const onSized = () => {
    if (root().clientWidth !== width) onResize()
    else if (frames < LIMIT_FRAMES && place && !elsewhere()) start()
    else noteSoon()
  }
  // What the person does ends it, and is the place from then on.
  const onHand = () => {
    frames = LIMIT_FRAMES
    if (!frame) return
    end()
    noteSoon()
  }

  const hands = ['touchstart', 'touchmove', 'wheel', 'keydown', 'pointerdown'] as const
  hands.forEach((e) => window.addEventListener(e, onHand, { capture: true, passive: true }))
  // (Captured: a page may scroll in a box of its own.)
  window.addEventListener('scroll', noteSoon, { capture: true, passive: true })
  window.addEventListener('resize', onResize)
  const moves = ['selectionchange', 'focusin', 'focusout'] as const
  moves.forEach((e) => document.addEventListener(e, noteSoon))
  const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onSized)
  sized?.observe(document.body)
  return () => {
    end()
    clearTimeout(timer)
    hands.forEach((e) => window.removeEventListener(e, onHand, true))
    window.removeEventListener('scroll', noteSoon, true)
    window.removeEventListener('resize', onResize)
    moves.forEach((e) => document.removeEventListener(e, noteSoon))
    sized?.disconnect()
  }
}
