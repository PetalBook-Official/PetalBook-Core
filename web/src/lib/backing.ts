import { createContext, useCallback, useContext, type Ref } from 'react'
import { exits } from '@/components/ui/exitGhost'
import { EASE, motionOk, MS } from './motion'
import { onNavBacking, type NavBacking } from './shell'

// Back that follows the finger (docs/design/apps.md §7.6, docs/design/motion.md): while a shell's gesture is under way
// it sends `nav.backing`, and the layer that back would close moves with it. This is the only place that hears it.
//
// - `begin` asks lib/layers once which layer that is, and it stays that one. If the touch that began the gesture has
//   closed it already, nothing moves, and never what lies under it.
// - What moves is a script's animation held still at a moment (`currentTime`). It lies over the element's own transitions
//   and animations, which neither trail behind the finger nor start again after it, and leaves nothing in its style.
// - Letting go is lib/layers' (`nav.back`): it closes the layer as its own button does, and the exit goes on from where
//   the finger left it, also on the copy of a layer that is unmounted at once (components/ui/exitGhost). A layer that is
//   still open afterwards springs back.
// - One that would ask or refuse (`stays`) moves a little only, and is back in its place before it is asked to close: a
//   question of the browser's own stops everything on the page as it stands.

/** What of a layer moves. Filled in by the components that draw it (`useLayerPart`). */
export interface LayerParts {
  popup: HTMLElement | null
  scrim: HTMLElement | null
  take: (part: 'popup' | 'scrim', node: HTMLElement | null) => void
}
export interface BackingLayer {
  parts: LayerParts
  // Whether closing it now would ask first, or be refused. Asked while the finger moves: it has no effect of its own.
  stays: () => boolean
}

/** The layer that a component is part of; null where it is of none (the settings, which are a page). */
export const LayerPartsContext = createContext<LayerParts | null>(null)
export function layerParts(): LayerParts {
  const parts: LayerParts = { popup: null, scrim: null, take: (part, node) => void (parts[part] = node) }
  return parts
}

function give(ref: Ref<HTMLElement> | undefined, node: HTMLElement | null) {
  if (typeof ref === 'function') ref(node)
  else if (ref) ref.current = node
}

/** The ref of what moves (`popup`) or of the ground under it (`scrim`), along with a ref it has already. */
export function useLayerPart(part: 'popup' | 'scrim', also?: Ref<HTMLElement>) {
  const parts = useContext(LayerPartsContext)
  return useCallback(
    (node: HTMLElement | null) => {
      parts?.take(part, node)
      give(also, node)
    },
    [parts, part, also],
  )
}

// Which way a layer goes. `aside`: a panel as wide as the window goes with the finger, to either side.
type Way = 'down' | 'up' | 'left' | 'right' | 'aside' | 'shrink'
const WAYS: readonly string[] = ['down', 'up', 'left', 'right'] satisfies Way[]
const SIDES: Record<string, Way> = { bottom: 'down', top: 'up', left: 'left', right: 'right' }

// By where it stands now, which follows the window: a dialog in the middle is a sheet, or a page, on a phone. The widths
// are those of the classes that place it (`max-sm`, `md`). `data-back-way` is for what is drawn by hand.
function wayOf(popup: HTMLElement): Way {
  const { backWay, side, layer, sheet, full } = popup.dataset
  if (backWay && WAYS.includes(backWay)) return backWay as Way
  if (layer === 'sheet') return SIDES[side ?? ''] ?? 'right'
  if (layer === 'window') return window.matchMedia('(max-width: 767px)').matches ? 'aside' : 'shrink'
  if (layer === 'dialog' && window.matchMedia('(max-width: 639px)').matches) {
    if (full !== undefined) return 'aside'
    if (sheet !== undefined) return 'down'
  }
  return 'shrink'
}

interface Look {
  x: number
  y: number
  scale: number
  opacity: number
  // Of the scrim: how much of it is left.
  scrim: number
}
const REST: Look = { x: 0, y: 0, scale: 1, opacity: 1, scrim: 1 }
// How far a layer goes that is not going to close, in pixels.
const LITTLE = 16
// The shell repeats the progress every 300 ms while the finger rests; without news for this long the gesture is over.
const SILENCE = 1000
// The length of the held animation: its moment is how far the layer has gone, in thousandths.
const SPAN = 1000

// A layer on its way: at `at` (0: in its place, 1: at `full`), held there, springing back, or leaving for `end`.
interface Moved {
  popup: HTMLElement
  scrim: HTMLElement | null
  full: Look
  end: Look
  // How far the finger's progress goes to reach `full`: a panel narrower than the window is out before the finger is.
  reach: number
  // Where it was when the finger took hold of it (it was still springing back).
  base: number
  at: number
  running: Animation[]
  now: 'held' | 'back' | 'leaving'
}

interface Gesture {
  // Null: it is gone, and what is left of the gesture is for nothing.
  layer: BackingLayer | null
  moved: Moved | null
  silence?: ReturnType<typeof setTimeout>
}

let gesture: Gesture | undefined
// Back in its place first, and then asked to close.
let asking: { timer: ReturnType<typeof setTimeout> } | undefined
const moving = new WeakMap<BackingLayer, Moved>()
const leaving = new WeakMap<HTMLElement, Moved>()

const mix = (a: Look, b: Look, k: number): Look => ({
  x: a.x + (b.x - a.x) * k,
  y: a.y + (b.y - a.y) * k,
  scale: a.scale + (b.scale - a.scale) * k,
  opacity: a.opacity + (b.opacity - a.opacity) * k,
  scrim: a.scrim + (b.scrim - a.scrim) * k,
})
const popupFrame = (l: Look): Keyframe => ({
  transform: `translate(${l.x}px, ${l.y}px) scale(${l.scale})`,
  opacity: l.opacity,
})
const scrimFrame = (l: Look): Keyframe => ({ opacity: l.scrim })

function looks(popup: HTMLElement, edge: NavBacking['edge'], stays: boolean) {
  const way = wayOf(popup)
  if (way === 'shrink') {
    const full = stays ? { ...REST, scale: 0.98 } : { ...REST, scale: 0.9, opacity: 0.85, scrim: 0.5 }
    return { full, end: { ...REST, scale: 0.85, opacity: 0, scrim: 0 }, reach: 1 }
  }
  const { offsetWidth: width, offsetHeight: height } = popup
  const down = way === 'down' || way === 'up'
  const sign = way === 'left' || way === 'up' || (way === 'aside' && edge === 'right') ? -1 : 1
  const go = (by: number, scrim: number): Look => ({ ...REST, [down ? 'y' : 'x']: sign * by, scrim })
  const end = go(down ? height : width, 0)
  if (stays) return { full: go(LITTLE, 1), end, reach: 1 }
  // Up and down is not the finger's way: half of it, and the rest when it lets go.
  if (down) return { full: go(height / 2, 0.5), end, reach: 1 }
  // Sideways as far as the finger has gone.
  return { full: end, end, reach: Math.min(1, width / Math.max(1, window.innerWidth)) }
}

function play(m: Moved, from: Look, to: Look, timing: KeyframeAnimationOptions) {
  const before = m.running
  m.running = [m.popup.animate([popupFrame(from), popupFrame(to)], { fill: 'both', ...timing })]
  if (m.scrim) m.running.push(m.scrim.animate([scrimFrame(from), scrimFrame(to)], { fill: 'both', ...timing }))
  for (const a of before) a.cancel()
}
function stop(m: Moved) {
  for (const a of m.running) a.cancel()
  m.running = []
}

// How far it is now, also on its way back.
function where(m: Moved): number {
  if (m.now !== 'back') return m.at
  return m.at * (1 - (m.running[0]?.effect?.getComputedTiming().progress ?? 1))
}

function takeHold(layer: BackingLayer, edge: NavBacking['edge']): Moved | null {
  const { popup, scrim } = layer.parts
  if (!popup?.isConnected || !motionOk()) return null
  const before = moving.get(layer)
  const base = before ? where(before) : 0
  const m: Moved = {
    popup,
    scrim,
    ...looks(popup, edge, layer.stays()),
    base,
    at: base,
    running: before?.running ?? [],
    now: 'held',
  }
  play(m, REST, m.full, { duration: SPAN })
  for (const a of m.running) a.pause()
  moving.set(layer, m)
  return m
}

function moveTo(m: Moved, progress: number) {
  m.at = Math.min(1, progress / m.reach + m.base * (1 - progress))
  for (const a of m.running) a.currentTime = m.at * SPAN
}

// (What it returns puts it there at once.)
function springBack(layer: BackingLayer, m: Moved, ms: number = MS.base): () => void {
  const done = () => {
    if (m.now !== 'back') return
    stop(m)
    if (moving.get(layer) === m) moving.delete(layer)
  }
  m.now = 'back'
  if (m.at === 0) {
    done()
    return done
  }
  play(m, mix(REST, m.full, m.at), REST, { duration: ms, easing: EASE.enter })
  const mine = m.running[0]!
  mine.onfinish = () => m.running[0] === mine && done()
  return done
}

const leavesIn = () => ({ duration: MS.base, easing: EASE.enter, fill: 'both' }) as const

function leave(m: Moved) {
  m.at = where(m)
  m.now = 'leaving'
  play(m, mix(REST, m.full, m.at), m.end, leavesIn())
  const parts = [m.popup, m.scrim] as const
  parts.forEach((el, part) => {
    if (!el) return
    leaving.set(el, m)
    exits.set(el, (copy) => goesOn(m, part as 0 | 1, copy))
  })
  // It is taken off the page when this has ended. One that is kept there is not to be found out of its place.
  setTimeout(() => forget(m), 1000)
}
function forget(m: Moved) {
  stop(m)
  for (const el of [m.popup, m.scrim]) {
    if (!el || leaving.get(el) !== m) continue
    leaving.delete(el)
    exits.delete(el)
  }
}

// A copy takes the place of what leaves: it goes on from there.
function goesOn(m: Moved, part: 0 | 1, copy: HTMLElement) {
  const frame = part ? scrimFrame : popupFrame
  const real = m.running[part]
  const a = copy.animate([frame(mix(REST, m.full, m.at)), frame(m.end)], leavesIn())
  if (real?.currentTime != null) a.currentTime = real.currentTime
  real?.cancel()
  // What is in it has been seen long since: in a copy its own fades would begin again.
  for (const inner of copy.getAnimations?.({ subtree: true }) ?? [])
    if (
      (inner.effect as KeyframeEffect | null)?.target !== copy &&
      inner.effect?.getComputedTiming().endTime !== Infinity
    )
      inner.finish()
}

/** A layer opens. The last one may have left in the same element. */
export function layerOpened(layer: BackingLayer) {
  for (const el of [layer.parts.popup, layer.parts.scrim]) {
    const m = el && leaving.get(el)
    if (m) forget(m)
  }
}

/** A layer has closed, however it came to that. */
export function layerGone(layer: BackingLayer) {
  const m = moving.get(layer)
  moving.delete(layer)
  if (gesture?.layer === layer) Object.assign(gesture, { layer: null, moved: null })
  if (m) leave(m)
}

/** What the gesture under way is for: a layer; null, one that is gone; undefined, there is none, or it is not a layer's. */
export const aimedAt = (): BackingLayer | null | undefined => gesture?.layer

let whenOver: (() => void) | undefined

/** The gesture is over: what it moved, and is still open, goes back to its place. */
export function letGo() {
  if (!gesture) return
  const { layer, moved, silence } = gesture
  clearTimeout(silence)
  gesture = undefined
  if (layer && moved) springBack(layer, moved)
  whenOver?.()
}

/** Closes the layer by `act`: at once, or once it is back in its place where it is going to ask. */
export function closeBy(layer: BackingLayer, act: () => void) {
  if (asking) {
    clearTimeout(asking.timer)
    asking = undefined
  }
  const moved = gesture?.layer === layer ? gesture.moved : null
  if (!moved || moved.at === 0 || !layer.stays()) {
    act()
    // It is still there after all.
    return letGo()
  }
  clearTimeout(gesture!.silence)
  gesture = undefined
  const inPlace = springBack(layer, moved, MS.fast)
  whenOver?.()
  // Seen in its place, that is: a browser may be late with the motion, and the question stops the page as it was painted
  // last.
  const mine = { timer: setTimeout(settled, MS.fast) }
  asking = mine
  function settled() {
    inPlace()
    const ask = () => {
      if (asking !== mine) return
      clearTimeout(mine.timer)
      asking = undefined
      act()
    }
    requestAnimationFrame(() => setTimeout(ask))
    // (Where nothing is painted.)
    mine.timer = setTimeout(ask, 100)
  }
}

/**
 * Follows the shell's gesture. `top` says which layer back would close: null for one the gesture's own touch has closed,
 * undefined where back is not for a layer. `over` is told when a gesture has ended.
 */
export function followBacking(top: () => BackingLayer | null | undefined, over: () => void): () => void {
  const listen = () => {
    clearTimeout(gesture?.silence)
    if (gesture) gesture.silence = setTimeout(letGo, SILENCE)
  }
  const off = onNavBacking(({ phase, progress, edge }) => {
    if (phase === 'begin') {
      letGo()
      // (While one is about to ask, a further gesture is for nothing.)
      const layer = asking ? null : top()
      if (layer === undefined) return
      gesture = { layer, moved: layer && takeHold(layer, edge) }
    }
    if (!gesture) return
    if (phase === 'cancel') return letGo()
    if (gesture.moved) moveTo(gesture.moved, progress)
    listen()
  })
  whenOver = over
  return () => {
    off?.()
    whenOver = undefined
    letGo()
    clearTimeout(asking?.timer)
    asking = undefined
  }
}
