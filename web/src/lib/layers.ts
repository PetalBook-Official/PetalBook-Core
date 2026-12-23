import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { flushSync } from 'react-dom'

// On a narrow screen, and on a wide one that is touched, every open layer (a dialog, a sheet, a menu, a popover, the
// search, the version history) is a step of the browser's history, so that the system's back closes the topmost one and
// leaves the page only when none is open. With a mouse on a wide screen nothing is added, and back is the page's alone.
//
// A step has the address and the state of its page, and `layer`: how many layers are open on it. What is open and how
// many steps there are is brought in line after each change (`settle`): a menu that closes as a dialog opens hands its
// step on, and a layer that is closed by its own button takes its step back. The router never hears of these steps
// (createOrgHistory, lib/orgAddress, sends its changes through here): it would ask about unsaved text when a menu closes.
//
// Chrome, and Android's WebView with it, jumps over steps that were made on a page nobody touched since it was come to.
// A layer that opens by itself may be jumped over, and so may one that refused to close and is put back.

const BY_TOUCH = '(max-width: 767px), (pointer: coarse)'

interface Layer {
  close: () => void
  // How many steps it has: none with a mouse on a wide screen, or where the browser took none; one; or two where closing
  // may ask first. With two, the step that is left when it stays open is one the person did touch the page on, and back,
  // pressed again before anything else is touched, comes to it and not to the page before (see above).
  steps: number
  // The entry of the history it was opened on: known once nothing is on its way (`settle`), since a page that is being
  // left may be come back to. A layer that is still open on another page has no step there.
  page: string | null
  // Told to close, and not yet gone: out of the count at once, so that back again is for the next one.
  closing: boolean
}

interface State {
  key?: string
  idx?: number
  layer?: number
  // Under a step: the keys the page's own entry still has, when the page changed its address meanwhile (`owed`).
  under?: string[]
}

let win: Window | null = null
let layers: Layer[] = []
// Registered and not yet released.
const open = new Set<Layer>()
// How many steps of layers the browser stands on, above the page's own entry.
let steps = 0
let pageKey = 'default'
// A `go` was asked for and has not arrived.
let moving = false
let gaveUp: ReturnType<typeof setTimeout> | undefined
let asked = false
let waiting: (() => void)[] = []
// Entries under an open layer whose page changed its own address meanwhile (a filter in a popover): written when come to.
const owed = new Map<string, { state: State; url: string }>()
// Another document is being loaded (another host, a sign-in): a step back now would call that off, one more does not.
let leaving = false
let stayed: ReturnType<typeof setTimeout> | undefined
let failed: ReturnType<typeof setTimeout> | undefined
// A finger is on the page. The swipe that goes back begins as a touch at the edge, which closes a menu as any press
// beside it does; the back that follows is then for the step of that menu, and not for what is under it.
let touched = false
const down = new Set<number>()
let lifted: ReturnType<typeof setTimeout> | undefined

const stateNow = () => (win?.history.state ?? {}) as State
const keyOf = (s: State) => s.key ?? 'default'
const byTouch = () => typeof win?.matchMedia === 'function' && win.matchMedia(BY_TOUCH).matches
const count = (of: Layer[]) => of.reduce((n, l) => n + (l.page === pageKey && !l.closing ? l.steps : 0), 0)

// Between the steps of a page. The entries are there, so it arrives; should the browser drop it all the same, what waits
// is let go after a while, and it is not asked for again (it would count twice if it was only slow).
function step(by: number) {
  moving = true
  clearTimeout(gaveUp)
  gaveUp = setTimeout(() => {
    moving = false
    release()
  }, 5000)
  win?.history.go(by)
}

const whenStill = (act: () => void) => (moving || waiting.length > 0 ? void waiting.push(act) : act())

function release() {
  while (!moving && waiting.length > 0) waiting.shift()!()
}

// A page that is being left takes no step back. When it is still there after a while (a download, a load that failed),
// it does.
function isLeft() {
  leaving = true
  clearTimeout(failed)
  clearTimeout(stayed)
  stayed = setTimeout(isStill, 10_000)
}
function isStill() {
  if (!leaving) return
  leaving = false
  clearTimeout(failed)
  clearTimeout(stayed)
  settle()
}
// The person chose to stay, or it failed. (Or an entry was made here while it loads, which is told right after, and
// it goes on.)
function onFailed() {
  clearTimeout(failed)
  failed = setTimeout(isStill)
}
// Come back to as it was left.
function onShow(e: Event) {
  if ((e as PageTransitionEvent).persisted) isStill()
}

function goneBy() {
  clearTimeout(lifted)
  lifted = undefined
  touched = false
}
function onTouch(e: Event) {
  const { type, pointerType, pointerId, isPrimary } = e as PointerEvent
  if (pointerType === 'mouse') return
  if (type === 'pointerdown') {
    // The first of its kind: none before it is still down.
    if (isPrimary) down.clear()
    down.add(pointerId)
  } else if (type === 'pointerup' || type === 'pointercancel') down.delete(pointerId)
  // One finger of several, or what is left of a touch the system took over.
  if (type === 'pointerup' && (down.size > 0 || lifted)) return
  goneBy()
  if (type === 'pointerup' || (type === 'touchend' && !(e as TouchEvent).touches?.length)) {
    down.clear()
    return settle()
  }
  touched = true
  // Taken over by the system: back comes when the finger is lifted, or never. (Or it scrolls, and is lifted later.)
  if (type === 'touchcancel' || type === 'pointercancel')
    lifted = setTimeout(() => {
      goneBy()
      down.clear()
      settle()
    }, 3000)
}
// A menu closes on `pointerdown`, which comes before `touchstart`. A pen may have no touches at all, and what is
// taken off the page under the finger has no `touchend`.
const TOUCH = ['pointerdown', 'touchstart', 'pointerup', 'touchend', 'pointercancel', 'touchcancel']

/** Goes to another document, once what closes with the same press has taken its steps back: they would call it off. */
export function leaveBy(go: () => void) {
  const act = () => {
    if (win) isLeft()
    go()
  }
  if (steps === 0 && !moving) act()
  else setTimeout(() => whenStill(act))
}

function flush() {
  release()
  settle()
}

function settle() {
  asked = false
  if (!win || moving || waiting.length > 0) return
  for (const l of layers) l.page ??= pageKey
  const want = count(layers)
  if (steps > want) {
    if (!leaving && !touched) step(want - steps)
    return
  }
  // An entry the router did not make (a link to a place in the page) is marked, to be known when it is come back to.
  if (steps === 0 && want > 0 && stateNow().idx === undefined) win.history.replaceState({ ...stateNow(), layer: 0 }, '')
  while (steps < want) {
    try {
      // `idx` stays the page's: the router counts pages by it, and never hears of the steps.
      win.history.pushState({ ...stateNow(), layer: steps + 1 }, '')
    } catch {
      // Safari takes only so many in a while. The layer is open all the same, without a step.
      for (const l of layers.filter((l) => l.page === pageKey).reverse())
        l.steps -= Math.min(l.steps, Math.max(0, count(layers) - steps))
      return
    }
    steps++
  }
}

function changed() {
  if (asked || !win) return
  asked = true
  queueMicrotask(settle)
}

// The page has another entry of the history, or another key: what is open on it goes with it.
function pageIs(key: string) {
  for (const l of layers) if (l.page === pageKey) l.page = key
  pageKey = key
}

// The address was changed on a step: the page's own entry is under it, and is written when it is come back to.
function owe(keys: string[]) {
  const { layer, under, ...state } = stateNow()
  const all = [...new Set([...(under ?? []), ...keys])]
  for (const key of all) owed.set(key, { state: { ...state, under: all }, url: win!.location.href })
  win!.history.replaceState({ ...state, layer, under: all }, '')
}

function onPop(e: Event) {
  const debt = owed.get(keyOf(stateNow()))
  if (debt) {
    const at = stateNow()
    // A step still has the page's own entry below it, which owes the same.
    const { under, ...state } = debt.state
    win?.history.replaceState({ ...state, idx: at.idx, ...(at.layer ? { layer: at.layer, under } : {}) }, '', debt.url)
    if (!at.layer) owed.delete(keyOf(at))
  }
  const s = stateNow()
  const depth = s.layer ?? 0
  // (Without `idx`, and without the mark `settle` gives, it is a link to a place in the page that was just followed.)
  const samePage = keyOf(s) === pageKey && (s.idx !== undefined || s.layer !== undefined) && (steps > 0 || depth > 0)
  steps = depth
  moving = false
  if (lifted) goneBy()
  clearTimeout(gaveUp)
  if (!samePage) {
    pageKey = keyOf(s)
    // After the router has heard of it: it may refuse, and go back to where it was.
    setTimeout(flush)
    return
  }
  // Between steps of one page: not the router's.
  e.stopImmediatePropagation()
  // From the top down to the one whose step was left, with any above it that has none. Not what opens because of it
  // (a question whether to close).
  const were = [...layers]
  for (const top of [...were].reverse()) {
    if (count(were) <= depth) break
    if (top.page !== pageKey) continue
    top.closing = true
    flushSync(top.close)
    // It stayed: it gets its steps again.
    if (open.has(top)) {
      top.closing = false
      break
    }
  }
  flush()
}

/** Says that a layer is open; what it returns says that it is closed. */
export function openLayer(close: () => void, asks = false): () => void {
  const layer: Layer = { close, steps: byTouch() ? (asks ? 2 : 1) : 0, page: null, closing: false }
  layers = [...layers, layer]
  open.add(layer)
  changed()
  return () => {
    open.delete(layer)
    layers = layers.filter((l) => l !== layer)
    changed()
  }
}

/** Says that the address of the entry was written by hand, in place. */
export function addressRewritten() {
  if (steps > 0) owe([pageKey])
}

// (Not in TypeScript's own description of the browser for every version the app runs in.)
const navigationOf = (w: Window | null) => (w as { navigation?: EventTarget } | null)?.navigation
const onNavigate = (e: Event) => {
  const { destination, downloadRequest, navigationType } = e as Event & {
    navigationType?: string
    destination: { sameDocument: boolean; url: string }
    downloadRequest?: string | null
  }
  // (A link that saves a file, or opens the mail, leaves nothing.)
  // (Back does call it off.)
  if (destination.sameDocument) {
    if (navigationType !== 'traverse') clearTimeout(failed)
  } else if (downloadRequest == null && /^https?:/.test(destination.url)) isLeft()
}

// The history of the browser as the router is to use it. `push`, `replace` and `go` are the browser's own.
export function throughLayers(w: Window) {
  win?.removeEventListener('popstate', onPop, true)
  win?.removeEventListener('beforeunload', isLeft)
  win?.removeEventListener('pageshow', onShow)
  for (const type of TOUCH) win?.removeEventListener(type, onTouch, true)
  navigationOf(win)?.removeEventListener('navigate', onNavigate)
  navigationOf(win)?.removeEventListener('navigateerror', onFailed)
  win = w
  layers = []
  open.clear()
  waiting = []
  owed.clear()
  moving = asked = leaving = false
  goneBy()
  down.clear()
  clearTimeout(failed)
  clearTimeout(stayed)
  clearTimeout(gaveUp)
  const s = stateNow()
  steps = s.layer ?? 0
  pageKey = keyOf(s)
  if (steps > 0 && s.under) owe([])
  // Before the router's own, which is not to hear of every step.
  w.addEventListener('popstate', onPop, true)
  for (const type of TOUCH) w.addEventListener(type, onTouch, { capture: true, passive: true })
  const navigation = navigationOf(w)
  if (navigation) {
    navigation.addEventListener('navigate', onNavigate)
    navigation.addEventListener('navigateerror', onFailed)
  } else w.addEventListener('beforeunload', isLeft)
  w.addEventListener('pageshow', onShow)
  // Loaded again on a layer's step: the layer is gone.
  changed()

  return {
    // A page gone to from a layer takes the layer's step: back from it is the page the layer was on.
    push: (push: () => void, replace: () => void) =>
      whenStill(() => {
        const act = () => {
          if (steps > 0) {
            // It is the next page, and no step of this one.
            w.history.replaceState({ idx: (stateNow().idx ?? 0) + 1 }, '')
            replace()
          } else push()
          steps = 0
          pageIs(keyOf(stateNow()))
          changed()
        }
        // More steps than one would stay ahead of the new page, and an address the page's own entry still owes would be
        // lost when the tab is loaded again: then from that entry.
        if (steps < 2 && !stateNow().under) return act()
        waiting.unshift(act)
        // What is open here goes with the page: it is not to be closed for this, nor to ask about it.
        for (const l of layers) if (l.page === pageKey) l.page = null
        step(-steps)
      }),
    replace: (replace: () => void) =>
      whenStill(() => {
        const { layer, under } = stateNow()
        const was = pageKey
        replace()
        pageIs(keyOf(stateNow()))
        if (steps === 0) return
        w.history.replaceState({ ...stateNow(), layer, under }, '')
        owe([was])
      }),
    go: (by: number) =>
      whenStill(() => {
        // Nothing arrives when there is no such entry: then it is not waited for. (With a mouse on a wide screen there
        // is nothing to wait for.)
        if (steps > 0 || byTouch()) {
          moving = true
          clearTimeout(gaveUp)
          gaveUp = setTimeout(() => {
            moving = false
            release()
            // What opened meanwhile gets its step; none is taken back while this one may only be slow.
            if (count(layers) >= steps) settle()
          }, 1000)
        }
        w.history.go(by < 0 ? by - steps : by)
      }),
  }
}

/** For what is a layer without being one of components/ui: the version history, the search. */
export function useLayer(on: boolean, close: () => void, asks = false) {
  const latest = useRef({ close, asks })
  useLayoutEffect(() => {
    latest.current = { close, asks }
  })
  useLayoutEffect(() => (on ? openLayer(() => latest.current.close(), latest.current.asks) : undefined), [on])
}

export interface Asks {
  /** Closing it may ask first, and leave it open (unsaved input). */
  asks?: boolean
}

interface Root {
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean, details: any) => void
  actionsRef?: RefObject<{ close: () => void; unmount: () => void } | null>
}

// The root of a part of components/ui, as a layer: what it is given, with what is needed to know when it is open and to
// close it the way its own buttons do.
export function useLayerRoot<P extends Root>({ asks, ...props }: P & Asks): Omit<P, 'asks'> {
  const own = useRef<{ close: () => void; unmount: () => void } | null>(null)
  const actionsRef = props.actionsRef ?? own
  const [shown, setShown] = useState(props.defaultOpen ?? false)
  useLayer(props.open ?? shown, () => actionsRef.current?.close(), asks)
  return {
    ...(props as unknown as P),
    actionsRef,
    onOpenChange: (next: boolean, details: { isCanceled: boolean }) => {
      props.onOpenChange?.(next, details)
      if (!details.isCanceled) setShown(next)
    },
  }
}
