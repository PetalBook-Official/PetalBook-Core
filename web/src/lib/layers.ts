import { createElement, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import {
  aimedAt,
  closeBy,
  followBacking,
  layerGone,
  layerOpened,
  layerParts,
  LayerPartsContext,
  letGo as letGoOfLayer,
  type LayerParts,
} from './backing'
import { withPicture } from './ownPicture'
import { backAsked, backAsks, backDone, backLeft, backTaken, forgetBack, pictureGone } from './pageBack'
import {
  onNavBack,
  onNavBackGone,
  setNavBackState,
  setNavLayers,
  shellGoesBack,
  shellGoesBackPages,
  type NavBackState,
} from './shell'
import { ownStep } from './swiped'
import { settingsPlace } from '@/components/settings/sections'

// On a narrow screen, and on a wide one that is touched, every open layer (a dialog, a sheet, a menu, a popover, the
// search, the version history) is a step of the browser's history, so that the system's back closes the topmost one and
// leaves the page only when none is open. With a mouse on a wide screen nothing is added, and back is the page's alone.
//
// A step has the address and the state of its page, and `layer`: how many layers are open on it. What is open and how
// many steps there are is brought in line after each change (`settle`): a menu that closes as a dialog opens hands its
// step on, and a layer that is closed by its own button takes its step back. The router never hears of these steps
// (createOrgHistory, lib/orgAddress, sends its changes through here): it would ask about unsaved text when a menu closes.
//
// Two rules hold however the system's back arrives, by a button, a swipe or a key:
//
// 1. Back with a step on the page is for that step, however far the browser went. Browsers jump over entries a script
//    made with no recent touch on the page: Chrome over those alone, WebKit's swipe over the entry before them too. A
//    layer that opens by itself is such an entry, and so is one opened from a bar the app draws (iOS takes the touch
//    that `callAsyncJavaScript` lends back before the step is made). When a page before is come to, the way there is
//    undone, the topmost layer closes, and the router hears of neither (`returning`).
// 2. One touch goes back once. A press at the edge closes a menu and may be the start of the swipe that goes back.
//    WKWebView tells the page that it was lifted when the system takes it over, and goes back when the finger really
//    is lifted: any time later. So the step such a touch leaves over is not taken back until something shows that the
//    touch is over (`held`): a back takes it, a click says that it was a tap, or the person touches or types again.
//
// An app's shell may go back itself (`nav.layers` and `nav.back`, docs/design/apps.md §7.6). There a layer
// has no step: WebKit's swipe skips an entry made without a touch, and shows the page it goes to while the finger
// moves. The shell is told whether such a layer is open (`tell`), turns WebKit's gesture off while one is, and sends
// `nav.back` for its own (`shellBack`). With no entry, neither rule above comes into it. Instead of rule 2: a gesture
// that began before a layer closed has had its effect, and closes no other. While the finger moves the layer goes with it
// (lib/backing, which asks here for the topmost one).
//
// A shell that takes `nav.back.state` goes back with its own gesture from page to page too: it is told what back would do
// (`backState`), and `nav.back` with no layer open is one step back in the history.

const BY_TOUCH = '(max-width: 767px), (pointer: coarse)'

interface Layer {
  close: () => void
  // How many steps it has: none with a mouse on a wide screen, or where the browser took none; one; or two where closing
  // may ask first. With two, the step that is left when it stays open is one the person did touch the page on, and back,
  // pressed again before anything else is touched, comes to it, and the browser does not go to the page before.
  steps: number
  // It has no step, and the shell closes it. Said when it opens, and kept when the window becomes wide.
  told: boolean
  // The entry of the history it was opened on: known once nothing is on its way (`settle`), since a page that is being
  // left may be come back to. A layer that is still open on another page has no step there.
  page: string | null
  // Told to close, and not yet gone: out of the count at once, so that back again is for the next one.
  closing: boolean
  // What of it moves with the finger, and whether it would stay open if it were told to close now.
  parts: LayerParts
  stays: () => boolean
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
// The page's place among the pages, as the router counts them: how far back a jump went.
let pageIdx: number | undefined
// On the way back to the page from one before it: the steps that are to be left on it.
let returning: number | undefined
// The page the app itself asked to go to from a layer (its `idx`), however long that takes to arrive.
let askedFor: number | undefined
// A `go` was asked for and has not arrived.
let moving = false
let gaveUp: ReturnType<typeof setTimeout> | undefined
let asked = false
// What the shell was last told (`nav.layers`), and when a layer last closed that the system's back could have closed.
let said: boolean | undefined
let wentAt = -Infinity
let offBack: (() => void) | null = null
let offGone: (() => void) | null = null
let saidBack: NavBackState | undefined
let offBacking: (() => void) | null = null
// What is drawn as a part of the page and is an entry of the history all the same (`useStepInPage`), and the parts of the
// page that ask before it is left (`useAsksToLeave`).
const inPage = new Set<{ keeps: boolean }>()
const askers = new Set<object>()
// Where the system's back leads from the pages that places begin at (`backFromRoots`), whatever the history has before them.
let fromRoot: ((pathname: string) => (() => void) | null | undefined) | null = null
let waiting: (() => void)[] = []
// A page was just come to, in a shell that goes back from page to page: how far the router goes, at once, where it does
// not take that (a page that asks before it is left). And how often it did.
let undoing: number | undefined
let undone = 0
// The question that comes of it, from when it is due. `at`: since when it has been painted.
let question: { layer?: Layer; at?: number } | undefined
let noQuestion: ReturnType<typeof setTimeout> | undefined
// For so long nobody has seen a question that has just opened: a back made before that is no answer to it.
const SEEN_MS = 400
// The page asks at once, where it asks by a layer at all.
const DUE_MS = 100
// The entries that were on the screen, by their keys: their place in the history.
const places = new Map<string, number>()
// Entries under an open layer whose page changed its own address meanwhile (a filter in a popover): written when come to.
const owed = new Map<string, { state: State; url: string }>()
// What back would have done when the finger came down: whether a `nav.back` with that finger was for a page.
let aimedAtPage = false
// Another document is being loaded (another host, a sign-in): a step back now would call that off, one more does not.
let leaving = false
let stayed: ReturnType<typeof setTimeout> | undefined
let failed: ReturnType<typeof setTimeout> | undefined
// A finger is on the page. The swipe that goes back begins as a touch at the edge, which closes a menu as any press
// beside it does; the back that follows is then for the step of that menu, and not for what is under it.
let touched = false
// When it came down; `Infinity` once back has had its effect, whatever is still told of that touch.
let touchedAt = -Infinity
const down = new Set<number>()
let lifted: ReturnType<typeof setTimeout> | undefined
// A touch that began at the edge has ended, for all the page is told: since when. `tap`: no other touch came after it.
let edge = false
let held: { since: number; tap: boolean } | undefined
// From either side, as Android goes back from both. More than the systems take (iOS about 30, Android up to 40): too
// much costs one back that only takes the step, too little costs the page.
const EDGE = 48
// The next touch shows that the swipe is over, unless it comes so soon that a slow back may still be on its way: then
// the one after it does.
const SOON = 1000

// For a development build on a phone: `VITE_TRACE_LAYERS=1 npm run build` writes what happens to the console. In any
// other build this is nothing.
const trace = import.meta.env.VITE_TRACE_LAYERS
  ? (what: string, more: object = {}) => {
      const { idx, layer } = stateNow()
      const active = win?.navigator.userActivation?.isActive
      const at = { idx, layer, pageIdx, steps, want: count(layers), moving, returning, touched, held: !!held, active }
      console.info(`[layers] ${Math.round(performance.now())} ${what} ${JSON.stringify({ ...more, ...at })}`)
    }
  : undefined

const stateNow = () => (win?.history.state ?? {}) as State
const keyOf = (s: State) => s.key ?? 'default'
const matches = (query: string) => typeof win?.matchMedia === 'function' && win.matchMedia(query).matches
const byTouch = () => matches(BY_TOUCH)
const count = (of: Layer[]) => of.reduce((n, l) => n + (l.page === pageKey && !l.closing ? l.steps : 0), 0)

// Between the steps of a page. The entries are there, so it arrives; should the browser drop it all the same, what waits
// is let go after a while, and it is not asked for again (it would count twice if it was only slow).
function step(by: number) {
  moving = true
  clearTimeout(gaveUp)
  gaveUp = setTimeout(() => {
    moving = false
    // The way back to the page was not taken: it was left after all, and the router is to know.
    if (returning !== undefined) {
      returning = undefined
      steps = 0
      win?.dispatchEvent(new PopStateEvent('popstate', { state: win.history.state }))
    }
    release()
  }, 5000)
  trace?.('go', { by })
  win?.history.go(by)
}

// Between pages.
function goBy(by: number) {
  // Nothing arrives when there is no such entry: then it is not waited for. (With a mouse on a wide screen there is
  // nothing to wait for, but where the shell's back is a step too.)
  if (steps > 0 || byTouch() || shellGoesBackPages()) {
    moving = true
    clearTimeout(gaveUp)
    gaveUp = setTimeout(() => {
      moving = false
      release()
      // What opened meanwhile gets its step; none is taken back while this one may only be slow.
      if (count(layers) >= steps) settle()
    }, 1000)
  }
  if (steps > 0) askedFor = (pageIdx ?? NaN) + by
  ownStep()
  win?.history.go(by < 0 ? by - steps : by)
}

const whenStill = (act: () => void) => (moving || waiting.length > 0 ? void waiting.push(act) : act())

// (The page, whatever is open on it: a layer's step has the place and the key of its page.)
function notePlace() {
  const s = stateNow()
  if (s.idx !== undefined) places.set(keyOf(s), s.idx)
}
/** The place in the history of an entry that was on the screen since the document was loaded, from 0. */
export const placeOf = (key: string): number | undefined => places.get(key)

/** Whether a step in the history was asked for and has not arrived. */
export const onItsWay = () => moving || waiting.length > 0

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
// Come back to as it was left. A shell takes it for a new document, which has told it nothing.
function onShow(e: Event) {
  if (!(e as PageTransitionEvent).persisted) return
  isStill()
  said = saidBack = undefined
  changed()
}

function goneBy() {
  clearTimeout(lifted)
  lifted = undefined
  touched = false
}
// Whether it is at the edge of what is seen, also when that is a part of the page (zoomed in).
function atEdge(clientX: number) {
  const seen = win?.visualViewport
  const scale = seen?.scale ?? 1
  const x = (clientX - (seen?.offsetLeft ?? 0)) * scale
  return x < EDGE || x > (seen ? seen.width * scale : win!.innerWidth) - EDGE
}

// The touch at the edge is over.
function letGo() {
  held = undefined
  settle()
}
function onSign(e: Event) {
  if (!held) return
  const soon = performance.now() - held.since < SOON
  // (A click that a script makes has no `detail`.)
  if (e.type === 'click' ? (e as MouseEvent).detail > 0 && (held.tap || !soon) : !soon) letGo()
  else if (e.type === 'pointerdown') held.tap = false
}
function onTouch(e: Event) {
  const { type, pointerType, pointerId, isPrimary, clientX } = e as PointerEvent
  trace?.(type, { pointerType, clientX })
  if (pointerType === 'mouse') return
  if (type === 'pointerdown') {
    // The first of its kind: none before it is still down.
    if (isPrimary) {
      down.clear()
      edge = false
      touchedAt = Date.now()
    }
    down.add(pointerId)
    edge ||= atEdge(clientX)
    // The shell goes by what it was told when the finger came down: what was typed meanwhile may make a layer ask.
    tell()
    if (isPrimary) aimedAtPage = saidBack?.does === 'shell'
  } else if (type === 'pointerup' || type === 'pointercancel') down.delete(pointerId)
  // One finger of several, or what is left of a touch the system took over.
  if (type === 'pointerup' && (down.size > 0 || lifted)) return
  goneBy()
  // (Where the shell goes back from page to page no layer has a step to be kept for a back that comes late, and what back
  // would do is the page's again when the touch has ended.)
  if (edge && !shellGoesBackPages() && /up|end|cancel/.test(type) && !(e as TouchEvent).touches?.length) {
    down.clear()
    held = { since: performance.now(), tap: held?.tap ?? true }
    return settle()
  }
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
const SIGNS = ['pointerdown', 'click', 'keydown']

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
  undoing = undefined
  // The way back to the page that asks has arrived.
  if (question && !question.layer) {
    clearTimeout(noQuestion)
    noQuestion = setTimeout(() => (question = undefined), DUE_MS)
  }
  release()
  settle()
}

// Tells a shell that goes back itself whether there is a layer for it, when that changes, and once at first.
function tell() {
  if (!shellGoesBack()) return
  const some = layers.some((l) => l.told && !l.closing)
  if (some !== said) setNavLayers((said = some))
  if (!shellGoesBackPages()) return
  const now = backState(some)
  if (now.does !== saidBack?.does || now.asks !== saidBack.asks) setNavBackState((saidBack = now))
}

// The layer that `nav.back` would close.
const topmost = () => [...layers].reverse().find((l) => l.told && !l.closing)
// A finger that is still down, or may be, has closed a layer: the gesture it begins has had its effect.
const closedByTouch = () => (touched || held !== undefined) && wentAt >= touchedAt

function backState(some: boolean): NavBackState {
  if (some) return { does: 'web', asks: topmost()?.stays() ?? false }
  if (closedByTouch()) return { does: 'web', asks: false }
  const root = rootNow()
  if (root !== undefined) return { does: root ? 'web' : 'none', asks: false }
  if (!((stateNow().idx ?? 0) > 0)) return { does: 'none', asks: false }
  // The settings by their address too: it is there before they are drawn, and they are a step in the page all the same.
  if (settingsPlace(pathNow())) return { does: 'web', asks: false }
  const steps = [...inPage]
  return { does: steps.length > 0 ? 'web' : 'shell', asks: askers.size > 0 && !steps.some((s) => s.keeps) }
}
// By the address, which is there before its page is drawn. (The settings over a page are a step in it.)
function rootNow() {
  const path = pathNow()
  if (settingsPlace(path) && (stateNow().idx ?? 0) > 0) return undefined
  return fromRoot?.(path)
}
// (Without the organization it is of.)
const pathNow = () => (win?.location.pathname ?? '').replace(/^\/o\/[^/]+(?=\/|$)/, '') || '/'

function settle() {
  asked = false
  // Not held up by the history: a layer the shell closes has no step.
  tell()
  if (!win || moving || waiting.length > 0) return
  // (The router counts the first page only once this is set up.)
  if (pageIdx === undefined) {
    pageIdx = stateNow().idx
    notePlace()
  }
  for (const l of layers) l.page ??= pageKey
  const want = count(layers)
  if (steps > want) {
    if (!leaving && !touched && !held) step(want - steps)
    return
  }
  // An entry the router did not make (a link to a place in the page) is marked, to be known when it is come back to.
  if (steps === 0 && want > 0 && stateNow().idx === undefined) win.history.replaceState({ ...stateNow(), layer: 0 }, '')
  while (steps < want) {
    try {
      // `idx` stays the page's: the router counts pages by it, and never hears of the steps.
      pageIdx = stateNow().idx
      const state = { ...stateNow(), layer: steps + 1 }
      withPicture(() => win!.history.pushState(state, ''))
    } catch {
      // Safari takes only so many in a while. The layer is open all the same, without a step.
      for (const l of layers.filter((l) => l.page === pageKey).reverse())
        l.steps -= Math.min(l.steps, Math.max(0, count(layers) - steps))
      return
    }
    steps++
    trace?.('push')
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

// Tells a layer to close, the way its own buttons do. False: it stayed.
function shut(layer: Layer) {
  layer.closing = true
  flushSync(layer.close)
  if (!open.has(layer)) return true
  layer.closing = false
  return false
}

// The shell's own gesture, or VoiceOver's: it closes the topmost layer, one with a step as its own button would, and
// never touches the history. `began` is when the finger came down: what has closed since was closed by that touch
// (a press beside a menu), and was what the gesture was for. So was the layer that moved with the finger, and no other.
function shellBack(began?: number, n?: number) {
  trace?.('nav.back', { began, n, wentAt })
  const aimed = aimedAt()
  const top = topmost()
  // For a page, by what the shell knew as the gesture began, or knows now.
  const now = top || aimed !== undefined ? null : backState(false).does
  const forPage = (began !== undefined && aimedAtPage) || now === 'shell'
  aimedAtPage = false
  touchedAt = Infinity
  changed()
  const spent = began !== undefined && began <= wentAt && wentAt <= Date.now()
  const back = backAsked({ n, page: forPage, swiped: forPage && began !== undefined })
  if (unseen(began)) {
    backAsks()
    return letGoOfLayer()
  }
  // What it was for has closed since the finger came down, or another layer has opened: nothing more happens.
  if (spent || (aimed !== undefined && aimed !== top)) {
    backDone(back, 'stayed')
    return letGoOfLayer()
  }
  const close = (layer: Layer) => {
    backDone(back, 'stayed')
    closeBy(layer, () => {
      if (open.has(layer) && !layer.closing) shut(layer)
      changed()
    })
  }
  if (top) return close(top)
  if (!shellGoesBackPages()) return
  // Looked at when it is its turn: one before it may have come to the first page. Or to a question, which was not there to
  // be seen when this one was made: then it is for nothing. Or a layer has opened since, which goes before a page.
  const before = undone
  whenStill(() => {
    if (undone !== before) return
    const over = topmost()
    const root = over ? undefined : rootNow()
    if (over) close(over)
    else if (root !== undefined) {
      root?.()
      backDone(back, 'stayed')
    } else if ((stateNow().idx ?? 0) > 0) {
      backLeft(back)
      goBy(-1)
    } else backDone(back, 'stayed')
  })
}

// Whether a back was made before the question that the one before it led to could be seen.
function unseen(began = Infinity) {
  if (!question) return false
  return question.at === undefined || Math.min(began, Date.now()) < question.at + SEEN_MS
}

// For lib/backing, as a gesture begins: the touch is held to be down until that has ended, however long it takes.
function topForGesture() {
  const top = closedByTouch() ? null : topmost()
  if (top !== undefined) {
    clearTimeout(lifted)
    lifted = undefined
  }
  return top
}
function gestureOver() {
  goneBy()
  down.clear()
  held = undefined
  touchedAt = Infinity
  changed()
}

function onPop(e: Event) {
  // An entry the browser made (a part of the page, by its address): it gets a key before the router reads it. Without one
  // all of them would be the same to the router, and one that is new the same as one that is come back to.
  // It is the one after the page that was on, so that back from it is known to be a page as well.
  if (win && win.history.state == null) {
    const next = pageIdx === undefined ? {} : { idx: pageIdx + 1 }
    win.history.replaceState({ ...next, key: Math.random().toString(36).slice(2, 10) }, '')
  }
  const debt = owed.get(keyOf(stateNow()))
  if (debt) {
    const at = stateNow()
    // A step still has the page's own entry below it, which owes the same.
    const { under, ...state } = debt.state
    win?.history.replaceState({ ...state, idx: at.idx, ...(at.layer ? { layer: at.layer, under } : {}) }, '', debt.url)
    if (!at.layer) owed.delete(keyOf(at))
  }
  const s = stateNow()
  trace?.('popstate')
  // Not asked for here, and past the page: it is for the topmost step (rule 1).
  if (steps > 0 && (!moving || returning !== undefined) && keyOf(s) !== pageKey && s.idx !== askedFor) {
    const past = (pageIdx ?? NaN) - (s.idx ?? NaN)
    if (past > 0) {
      e.stopImmediatePropagation()
      returning ??= steps - 1
      goneBy()
      held = undefined
      return step(past)
    }
  }
  const depth = returning ?? s.layer ?? 0
  returning = askedFor = undefined
  // (Without `idx`, and without the mark `settle` gives, it is a link to a place in the page that was just followed.)
  const samePage = keyOf(s) === pageKey && (s.idx !== undefined || s.layer !== undefined) && (steps > 0 || depth > 0)
  undoing = shellGoesBackPages() ? (pageIdx ?? NaN) - (s.idx ?? NaN) : undefined
  if (undoing !== undefined) backTaken(moving || undoing > 0)
  steps = s.layer ?? 0
  pageIdx = s.idx
  notePlace()
  moving = false
  held = undefined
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
    // It stayed: it gets its steps again.
    if (!shut(top)) break
  }
  flush()
}

// For what must know that something is laid over the page (the announcement bar comes and goes under nothing).
const watchers = new Set<() => void>()
export const anyLayerOpen = () => open.size > 0
export function onLayers(changed: () => void): () => void {
  watchers.add(changed)
  return () => void watchers.delete(changed)
}

/** Says that a layer is open; what it returns says that it is closed. */
export function openLayer(close: () => void, asks = false, parts = layerParts(), stays = () => asks): () => void {
  // (With a mouse on a wide screen back is the page's, but not for a shell that is given every back of the system.)
  const told = shellGoesBack() && (byTouch() || shellGoesBackPages())
  const steps = !told && byTouch() ? (asks ? 2 : 1) : 0
  const layer: Layer = { close, steps, told, page: null, closing: false, parts, stays }
  layers = [...layers, layer]
  open.add(layer)
  if (question && !question.layer) {
    clearTimeout(noQuestion)
    const mine = (question = { layer } as NonNullable<typeof question>)
    const painted = () => (mine.at ??= Date.now())
    requestAnimationFrame(() => requestAnimationFrame(painted))
    // (Where nothing is painted.)
    setTimeout(painted, 1000)
  }
  layerOpened(layer)
  changed()
  watchers.forEach((w) => w())
  return () => {
    if (layer.told) wentAt = Date.now()
    if (question?.layer === layer) question = undefined
    layerGone(layer)
    open.delete(layer)
    layers = layers.filter((l) => l !== layer)
    changed()
    watchers.forEach((w) => w())
  }
}

const wouldStay = (asks: Asks['asks']) => (typeof asks === 'function' ? asks() : !!asks)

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
  for (const type of SIGNS) win?.removeEventListener(type, onSign, true)
  for (const type of TOUCH) win?.removeEventListener(type, onTouch, true)
  navigationOf(win)?.removeEventListener('navigate', onNavigate)
  navigationOf(win)?.removeEventListener('navigateerror', onFailed)
  win = w
  layers = []
  open.clear()
  waiting = []
  owed.clear()
  moving = asked = leaving = edge = false
  held = returning = askedFor = said = saidBack = undefined
  wentAt = touchedAt = -Infinity
  undoing = question = undefined
  clearTimeout(noQuestion)
  aimedAtPage = false
  forgetBack()
  inPage.clear()
  askers.clear()
  offBack?.()
  offBack = shellGoesBack() ? onNavBack(shellBack) : null
  offGone?.()
  offGone = shellGoesBackPages() ? onNavBackGone(pictureGone) : null
  offBacking?.()
  offBacking = followBacking(topForGesture, gestureOver)
  goneBy()
  down.clear()
  clearTimeout(failed)
  clearTimeout(stayed)
  clearTimeout(gaveUp)
  const s = stateNow()
  steps = s.layer ?? 0
  pageKey = keyOf(s)
  pageIdx = s.idx
  places.clear()
  notePlace()
  if (steps > 0 && s.under) owe([])
  // Before the router's own, which is not to hear of every step.
  w.addEventListener('popstate', onPop, true)
  // First: it takes back what the touch before left, and then the new one begins.
  for (const type of SIGNS) w.addEventListener(type, onSign, { capture: true, passive: true })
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
          pageIdx = stateNow().idx
          pageIs(keyOf(stateNow()))
          notePlace()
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
        notePlace()
        if (steps === 0) return
        w.history.replaceState({ ...stateNow(), layer, under }, '')
        owe([was])
      }),
    go: (by: number) => {
      // The router takes the next page that is come to for the end of its undoing: that goes before all that waits.
      if (by !== undoing || moving) return whenStill(() => goBy(by))
      undoing = undefined
      undone++
      question = {}
      clearTimeout(noQuestion)
      // Before the question: a browser's own stops everything on the page, and all that is said to the shell.
      backAsks()
      goBy(by)
    },
  }
}

/**
 * For what is a layer without being one of components/ui: the version history, the search. What it returns is given to
 * LayerPartsContext around it, or takes what moves with the finger; without that nothing does.
 */
export function useLayer(on: boolean, close: () => void, asks: Asks['asks'] = false, busy = false): LayerParts {
  const [parts] = useState(layerParts)
  const latest = useRef({ close, asks, busy })
  useLayoutEffect(() => {
    latest.current = { close, asks, busy }
  })
  useLayoutEffect(
    () =>
      on
        ? openLayer(
            () => latest.current.close(),
            !!latest.current.asks,
            parts,
            () => latest.current.busy || wouldStay(latest.current.asks),
          )
        : undefined,
    [on, parts],
  )
  return parts
}

/**
 * Says that the step back from here is drawn by the web, though it is one of the history: the settings, a side view.
 * `keeps`: the page under it is not left by that step, and does not ask.
 */
export function useStepInPage(on: boolean, keeps: boolean) {
  useLayoutEffect(() => (on ? noted(inPage, { keeps }) : undefined), [on, keeps])
}

/**
 * In an app that leaves every back to the page: where back leads from the pages that places begin at. A function goes there,
 * null leaves the app, and undefined is any other page.
 */
export function backFromRoots(from: (pathname: string) => (() => void) | null | undefined): () => void {
  fromRoot = from
  changed()
  return () => {
    if (fromRoot === from) fromRoot = null
    changed()
  }
}

/** Says that the page would ask before it is left, as things are now. */
export function useAsksToLeave(on: boolean) {
  useLayoutEffect(() => (on ? noted(askers, {}) : undefined), [on])
}

function noted<T>(set: Set<T>, what: T) {
  set.add(what)
  changed()
  return () => {
    set.delete(what)
    changed()
  }
}

export interface Asks {
  /**
   * Closing it may ask first, or be refused, and leave it open (unsaved input, a request on its way). A function says
   * whether it would now: it is called while the finger moves, and asks and changes nothing.
   */
  asks?: boolean | (() => boolean)
  /**
   * Closing it is refused now, for as long as what was sent is on its way. Unlike `asks` it adds no step to the history:
   * it says only that the layer is not to follow the finger.
   */
  busy?: boolean
}

interface Root {
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean, details: any) => void
  actionsRef?: RefObject<{ close: () => void; unmount: () => void } | null>
  // (A function, where the root hands on what its trigger carries.)
  children?: ReactNode | ((payload: any) => ReactNode)
}

// The root of a part of components/ui, as a layer: what it is given, with what is needed to know when it is open and to
// close it the way its own buttons do.
export function useLayerRoot<P extends Root>({ asks, busy, ...props }: P & Asks): Omit<P, keyof Asks> {
  const own = useRef<{ close: () => void; unmount: () => void } | null>(null)
  const actionsRef = props.actionsRef ?? own
  const [shown, setShown] = useState(props.defaultOpen ?? false)
  const parts = useLayer(props.open ?? shown, () => actionsRef.current?.close(), asks, busy)
  const { children } = props
  const within = (what: ReactNode) => createElement(LayerPartsContext.Provider, { value: parts }, what)
  return {
    ...(props as unknown as P),
    children: typeof children === 'function' ? (payload: any) => within(children(payload)) : within(children),
    actionsRef,
    onOpenChange: (next: boolean, details: { isCanceled: boolean }) => {
      props.onOpenChange?.(next, details)
      if (!details.isCanceled) setShown(next)
    },
  }
}
