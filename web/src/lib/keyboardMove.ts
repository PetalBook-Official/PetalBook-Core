// What a phone's keyboard covers of the page, and how it is moving there: by the word of a shell (`keyboard`,
// docs/design/apps.md §7.8), which comes as the movement begins, else by the visual viewport, which tells the end of the
// movement in one step at some moment of it.
//
// The last news counts. For as long as a movement that a shell told of lasts, and a little longer, the visual viewport is
// not asked: what it says then may still be about the movement before. After that it is right where it has said anything
// since the message, and where it has not (a message without a resize) the message is.
import { onKeyboard, type KeyboardCurve } from './shell'

export interface KeyboardMove {
  // When it began (performance.now()), how long it takes, and its curve.
  at: number
  ms: number
  ease: string
}

// The system's curve on iOS, which has no name in CSS.
const SYSTEM = 'cubic-bezier(0.38, 0.7, 0.125, 1)'
const easeOf = (curve: KeyboardCurve) => (curve === 'system' ? SYSTEM : `cubic-bezier(${curve.join(', ')})`)
// How long the bar takes where only the visual viewport tells.
export const KEYBOARD_MS = 250
// How much longer than the movement the layout waits before it takes its final form: nobody sees it wait.
export const KEYBOARD_REST_MS = 80
// How much longer than the movement the visual viewport may still tell of what was before.
const LATE_MS = 200

const listeners = new Set<() => void>()
let stops: (() => void)[] = []
let told: { height: number; until: number } | null = null
let sized = false
let timer: ReturnType<typeof setTimeout> | undefined
let move: KeyboardMove = { at: -Infinity, ms: 0, ease: SYSTEM }

const now = () => performance.now()
const tell = () => [...listeners].forEach((f) => f())

// What a shell says is covered, in px from the bottom of the page; null: ask the visual viewport.
export const keyboardTold = () => told?.height ?? null
// The movement that is under way, or was the last.
export const keyboardMove = () => move

function onResize() {
  sized = true
  if (told && now() < told.until) return
  told = null
  move = { at: now(), ms: KEYBOARD_MS, ease: SYSTEM }
}

function rest() {
  if (!told || !sized) return
  told = null
  move = { at: now(), ms: KEYBOARD_MS, ease: SYSTEM }
  tell()
}

// Told of every message, and once more when the visual viewport is asked again. Whoever follows the resizes of the visual
// viewport as well asks here first, so that this is up to date by then.
export function onKeyboardMove(listener: () => void): () => void {
  if (listeners.size === 0) {
    const vv = window.visualViewport
    vv?.addEventListener('resize', onResize)
    const off = onKeyboard(({ height, duration, curve }) => {
      clearTimeout(timer)
      told = { height, until: now() + duration + LATE_MS }
      sized = false
      move = { at: now(), ms: duration, ease: easeOf(curve) }
      timer = setTimeout(rest, duration + LATE_MS)
      tell()
    })
    stops = [() => vv?.removeEventListener('resize', onResize), () => off?.()]
  }
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size > 0) return
    stops.forEach((f) => f())
    stops = []
    clearTimeout(timer)
    told = null
    move = { ...move, at: -Infinity }
  }
}
