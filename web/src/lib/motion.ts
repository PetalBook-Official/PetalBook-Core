import { exitGhostSwitch } from '@/components/ui/exitGhost'

// The script side of the app's motion (docs/design/motion.md): the same durations and curves as motion.css, and the one
// question everything that animates from script asks first.
export const MS = { press: 100, fast: 150, base: 200, slow: 250, grow: 320, rise: 450, sink: 300, page: 400 } as const
export const EASE = {
  enter: 'cubic-bezier(0.22, 1, 0.36, 1)',
  leave: 'cubic-bezier(0.4, 0, 1, 1)',
  move: 'cubic-bezier(0.32, 0.72, 0, 1)',
  page: 'cubic-bezier(0.4, 0, 0.2, 1)',
} as const
// The sidebar beside the page, and all that goes with it (its button, Back and the name, the buttons of the top bar): one
// time and one curve, each started from script in the same turn, so that nothing is a frame ahead of the rest.
export const SIDE = { ms: MS.page, ease: EASE.page } as const
// The only distance arriving content travels, in pixels.
export const SHIFT = 8
// Further than this what is below something does not travel: it is simply there.
export const ROOM_MAX = 240
// The name of every motion of a height, for a surface that has to know its final one (ui/motion, Steps).
export const ROOM = 'pb-reveal'

// Whether anything may move: not for a person who asked for less motion, nor where the browser cannot, nor in the unit
// tests (the switch the dialogs' exits have). The page is finished and usable either way.
export function motionOk(): boolean {
  return (
    !exitGhostSwitch.off &&
    typeof Element.prototype.animate === 'function' &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

// Whether an input is one that is written in. A box that is ticked, a choice and a slider send `input` too, right after the
// press: what they change is not typed.
const PRESSED = /^(?:checkbox|radio|range|color|file|button|submit|reset|image|date|datetime-local|month|week|time)$/
function written(el: EventTarget | null): boolean {
  if (el instanceof HTMLInputElement) return !PRESSED.test(el.type)
  return el instanceof HTMLTextAreaElement || (el instanceof Element && el.closest('[contenteditable]') !== null)
}

// When a person last typed: what follows the words of a search as they are typed is simply there. Enter and a press end
// it (what they ask for is not typing).
let typed = -Infinity
const TYPING_MS = 1500
if (typeof window !== 'undefined') {
  const done = () => void (typed = -Infinity)
  window.addEventListener('input', (e) => written(e.target) && void (typed = performance.now()), {
    capture: true,
    passive: true,
  })
  window.addEventListener('keydown', (e) => e.key === 'Enter' && done(), { capture: true, passive: true })
  window.addEventListener('pointerdown', done, { capture: true, passive: true })
}
export const typing = () => performance.now() - typed < TYPING_MS

// Runs an element from how it looked to how it is. Nothing is kept when it ends or is cut short: the element is then
// simply in its final state, so a motion can never leave a page half drawn.
export function flow(
  el: Element,
  from: Keyframe | Keyframe[],
  // `keep`: it stays as it ends until it is canceled, by who asked for it (and is as it begins until then).
  {
    ms = MS.base,
    ease = EASE.enter,
    delay = 0,
    keep = false,
  }: { ms?: number; ease?: string; delay?: number; keep?: boolean } = {},
): Animation {
  return el.animate(Array.isArray(from) ? from : [from, {}], {
    duration: ms,
    easing: ease,
    delay,
    fill: keep ? 'both' : delay > 0 ? 'backwards' : 'none',
  })
}
