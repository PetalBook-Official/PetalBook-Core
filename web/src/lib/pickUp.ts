// Picking something up to put it elsewhere, by mouse, pen or finger: the one gesture behind every list that is put in order
// (components/ui/sortable) and everything that is moved by dragging (components/files/dnd, the board). It goes by what the
// pointer is, never by the platform. (docs/design/motion.md, "Picked up".)
//
// - A mouse or a pen picks up once it has moved a few pixels with the button down; without that a press stays a click.
// - A finger picks up after resting for a moment; before that it scrolls the page. On a handle it picks up at once.
// - What is let go where it was picked up by a finger opens its menu, if it has one, as holding it always did.
// - Escape, a lost window or a second finger puts it back.
//
// The system's own drag (a picture of the link with its address) and its selection never start on what has a source here.
// No pointer is captured: a finger's events go to the element it came down on for as long as it is down, in every engine,
// and a mouse is followed on the window.

export interface Held {
  // Once a frame for as long as it is held, also while the pointer rests (a list scrolls near its edge).
  frame: (x: number, y: number) => void
  drop: (x: number, y: number) => void
  cancel: () => void
}
export interface Source {
  // What is held from now on; null when there is nothing to pick up. `within`: what a source inside this one would have
  // picked up (a pinned row is put in order among its own, and moved when it is taken out of them).
  lift: (x: number, y: number, how: { finger: boolean; within: Source | null }) => Held | null
  // A handle, which is there for nothing else.
  handle?: boolean
}

// What a source has as an attribute: the stylesheet and lib/keyboardAway go by it.
export const PICK_ATTR = 'data-pick'

export const HOLD_MS = 300
// How far a mouse goes before it picks up, and how far a finger may stray while it rests.
const MOVED = 4
const STRAY = 10
// A click comes right after the button is let go.
const CLICK_MS = 80

// What is pressed for its own sake.
const CONTROL =
  'a, button, input, select, textarea, label, summary, [contenteditable]:not([contenteditable="false"]), [role="slider"], [role="separator"]'

interface Press {
  event: Event
  target: Element
  finger: boolean
  source: Source
  x0: number
  y0: number
  x: number
  y: number
  moved: boolean
  held: Held | null
  // It was put back while the button is still down.
  over: boolean
  end: () => void
  cancel: () => void
}
let press: Press | null = null

// Whether a finger rests on something that can be picked up: a menu that opens by itself on a long press waits for the
// finger to be let go (components/ui/context-menu).
export const pressing = () => press?.finger === true

const root = () => document.documentElement

function lift(p: Press, within: Source | null) {
  p.held = p.source.lift(p.x0, p.y0, { finger: p.finger, within })
  if (!p.held) return p.end()
  root().toggleAttribute('data-picking', true)
  window.getSelection()?.removeAllRanges()
  const step = () => {
    if (press !== p || !p.held) return
    p.held.frame(p.x, p.y)
    requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}

function putBack(p: Press) {
  const { held } = p
  p.held = null
  p.over = true
  root().removeAttribute('data-picking')
  held?.cancel()
}

function letGo(p: Press) {
  const { held } = p
  p.held = null
  p.end()
  if (!held) return
  if (p.finger && !p.moved) held.cancel()
  else {
    held.frame(p.x, p.y)
    held.drop(p.x, p.y)
  }
}

// The click that ends a drag opens nothing.
function noClick() {
  const stop = (e: Event) => {
    e.preventDefault()
    e.stopImmediatePropagation()
    off()
  }
  const off = () => {
    clearTimeout(timer)
    window.removeEventListener('click', stop, true)
    window.removeEventListener('pointerdown', off, true)
  }
  const timer = setTimeout(off, CLICK_MS)
  window.addEventListener('click', stop, true)
  window.addEventListener('pointerdown', off, true)
}

function begin(event: Event, target: Element, finger: boolean, x: number, y: number, source: Source) {
  // A source inside this one has begun with the same press.
  let within: Source | null = null
  if (press) {
    // (One whose end was never told is over.)
    if (press.event !== event) press.cancel()
    else {
      within = press.source
      press.end()
    }
  }
  const listeners: (() => void)[] = []
  const on = (to: EventTarget, type: string, run: (e: never) => void, passive = false) => {
    to.addEventListener(type, run as EventListener, { capture: true, passive })
    listeners.push(() => to.removeEventListener(type, run as EventListener, true))
  }
  let hold: ReturnType<typeof setTimeout> | undefined
  const p: Press = {
    ...{ event, target, finger, source, x, y, x0: x, y0: y, moved: false, held: null, over: false },
    end: () => {
      clearTimeout(hold)
      for (const off of listeners) off()
      root().removeAttribute('data-picking')
      if (press === p) press = null
    },
    cancel: () => {
      putBack(p)
      p.end()
    },
  }
  press = p
  const { cancel } = p
  const stop = (e: Event) => {
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  // It has gone on to `x`, `y`; false when it is no press for this.
  const go = (nx: number, ny: number): boolean => {
    p.x = nx
    p.y = ny
    const far = Math.hypot(nx - x, ny - y)
    if (p.held) p.moved ||= far > MOVED
    else if (finger && !source.handle) return far <= STRAY
    else if (!p.over && far > MOVED) {
      p.moved = true
      lift(p, within)
    }
    return true
  }

  if (finger) {
    if (!source.handle) hold = setTimeout(() => lift(p, within), HOLD_MS)
    on(target, 'touchmove', (e: TouchEvent) => {
      if (e.touches.length !== 1) return cancel()
      if (!go(e.touches[0]!.clientX, e.touches[0]!.clientY)) return p.end()
      // From here on the page does not scroll, and no swipe of the app's answers.
      if (p.held || source.handle) {
        if (e.cancelable) e.preventDefault()
        e.stopPropagation()
      }
    })
    on(target, 'touchend', (e: TouchEvent) => {
      const { held, moved } = p
      if (!held) return p.end()
      // No click comes of it.
      if (e.cancelable) e.preventDefault()
      letGo(p)
      if (!moved && !source.handle) openMenu(target, p.x, p.y)
    })
    on(target, 'touchcancel', cancel)
    on(window, 'touchstart', () => cancel())
  } else {
    on(window, 'pointermove', (e: PointerEvent) => void go(e.clientX, e.clientY))
    on(window, 'pointerup', () => {
      if (p.held || p.over) noClick()
      letGo(p)
    })
    on(window, 'pointercancel', cancel)
    // A pen scrolls as a finger does, where it has touches.
    on(target, 'touchmove', (e: TouchEvent) => e.cancelable && e.preventDefault())
  }
  on(window, 'keydown', (e: KeyboardEvent) => {
    if (!p.held) return
    // Nothing else answers a key meanwhile (a dialog would close).
    stop(e)
    if (e.key === 'Escape') putBack(p)
  })
  on(window, 'contextmenu', (e: Event) => {
    if (finger || p.held) stop(e)
    else p.end()
  })
  on(window, 'dragstart', stop)
  on(window, 'selectstart', (e: Event) => e.preventDefault())
  on(window, 'blur', (e: Event) => e.target === e.currentTarget && cancel())
  on(document, 'visibilitychange', cancel)
}

// The menu of what a finger was let go on, as a right click there opens it.
function openMenu(target: Element, x: number, y: number) {
  target.dispatchEvent(
    new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 2 }),
  )
}

// Makes `el` something that is picked up. Returns how to undo it, as a ref does. `source` is asked at each press.
export function pickable(el: HTMLElement, source: () => Source | null): () => void {
  const from = (e: Event): Source | null => {
    if (!(e.target instanceof Element)) return null
    const control = e.target.closest(CONTROL)
    // A link in a row stands for the row; its buttons and fields are pressed for their own sake.
    if (control && control !== el && el.contains(control) && control.tagName !== 'A') return null
    return source()
  }
  const down = (e: PointerEvent) => {
    if (e.pointerType === 'touch' || e.button !== 0 || !e.isPrimary || e.ctrlKey) return
    const s = from(e)
    if (s) begin(e, e.target as Element, false, e.clientX, e.clientY, s)
  }
  const touch = (e: TouchEvent) => {
    if (press && press.event !== e) return
    const s = e.touches.length === 1 ? from(e) : null
    if (s) begin(e, e.target as Element, true, e.touches[0]!.clientX, e.touches[0]!.clientY, s)
  }
  // Safari only lets a touch be kept from scrolling when a listener that may do so was there before the touch began.
  const may = () => {}
  el.setAttribute(PICK_ATTR, '')
  el.addEventListener('pointerdown', down)
  el.addEventListener('touchstart', touch, { passive: true })
  el.addEventListener('touchmove', may, { passive: false })
  return () => {
    el.removeAttribute(PICK_ATTR)
    el.removeEventListener('pointerdown', down)
    el.removeEventListener('touchstart', touch)
    el.removeEventListener('touchmove', may)
  }
}

// --- scrolling near an edge ------------------------------------------------------------------

// How near the edge of what scrolls it begins, and how fast it goes at the edge itself, in pixels a frame.
const EDGE = 56
const FAST = 16

const pace = (at: number, from: number, to: number): number => {
  // (In a box that is not much taller than its two edges there is a middle where nothing scrolls.)
  const edge = Math.min(EDGE, (to - from) / 4)
  if (at < from + edge) return -Math.ceil(FAST * Math.min(1, (from + edge - at) / edge))
  if (at > to - edge) return Math.ceil(FAST * Math.min(1, (at - to + edge) / edge))
  return 0
}

export function scrollers(el: Element | null): HTMLElement[] {
  const found: HTMLElement[] = []
  for (let p = el; p instanceof HTMLElement; p = p.parentElement) {
    const { overflowX, overflowY } = getComputedStyle(p)
    if (/auto|scroll/.test(`${overflowX} ${overflowY}`)) found.push(p)
  }
  const page = document.scrollingElement
  if (page instanceof HTMLElement && !found.includes(page)) found.push(page)
  return found
}

// Scrolls the innermost of `list` that has room to go where the pointer is near its edge. `may`: whether it is wanted.
export function scrollNear(
  list: readonly HTMLElement[],
  x: number,
  y: number,
  may: (dx: number, dy: number) => boolean = () => true,
) {
  for (const el of list) {
    const tall = el.scrollHeight - el.clientHeight
    const page = el === document.scrollingElement
    const wide = page || /auto|scroll/.test(getComputedStyle(el).overflowX) ? el.scrollWidth - el.clientWidth : 0
    if (tall <= 1 && wide <= 1) continue
    const box = page
      ? { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight }
      : el.getBoundingClientRect()
    // Beside it (a pointer that has left it above or below still scrolls it).
    let dy = tall > 1 && x >= box.left && x <= box.right ? pace(y, box.top, box.bottom) : 0
    let dx = wide > 1 && y >= box.top && y <= box.bottom ? pace(x, box.left, box.right) : 0
    if ((dy < 0 && el.scrollTop <= 0) || (dy > 0 && el.scrollTop >= tall - 1)) dy = 0
    if ((dx < 0 && el.scrollLeft <= 0) || (dx > 0 && el.scrollLeft >= wide - 1)) dx = 0
    if ((dx === 0 && dy === 0) || !may(dx, dy)) continue
    el.scrollTop += dy
    el.scrollLeft += dx
    return
  }
}
