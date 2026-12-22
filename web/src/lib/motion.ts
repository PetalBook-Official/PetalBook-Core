import { exitGhostSwitch } from '@/components/ui/exitGhost'

// The script side of the app's motion (docs/design/motion.md): the same durations and curves as motion.css, and the one
// question everything that animates from script asks first.
export const MS = { press: 100, fast: 150, base: 200, slow: 250 } as const
export const EASE = {
  enter: 'cubic-bezier(0.22, 1, 0.36, 1)',
  leave: 'cubic-bezier(0.4, 0, 1, 1)',
  move: 'cubic-bezier(0.32, 0.72, 0, 1)',
} as const
// The only distance arriving content travels, in pixels.
export const SHIFT = 8

// Whether anything may move: not for a person who asked for less motion, nor where the browser cannot, nor in the unit
// tests (the switch the dialogs' exits have). The page is finished and usable either way.
export function motionOk(): boolean {
  return (
    !exitGhostSwitch.off &&
    typeof Element.prototype.animate === 'function' &&
    !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

// When a person last typed: what follows the words of a search as they are typed is simply there. Enter and a press end
// it (what they ask for is not typing).
let typed = -Infinity
const TYPING_MS = 1500
if (typeof window !== 'undefined') {
  const done = () => void (typed = -Infinity)
  window.addEventListener('input', () => void (typed = performance.now()), { capture: true, passive: true })
  window.addEventListener('keydown', (e) => e.key === 'Enter' && done(), { capture: true, passive: true })
  window.addEventListener('pointerdown', done, { capture: true, passive: true })
}
export const typing = () => performance.now() - typed < TYPING_MS

// Runs an element from how it looked to how it is. Nothing is kept when it ends or is cut short: the element is then
// simply in its final state, so a motion can never leave a page half drawn.
export function flow(
  el: Element,
  from: Keyframe | Keyframe[],
  { ms = MS.base, ease = EASE.enter, delay = 0 }: { ms?: number; ease?: string; delay?: number } = {},
): Animation {
  return el.animate(Array.isArray(from) ? from : [from, {}], {
    duration: ms,
    easing: ease,
    delay,
    fill: delay > 0 ? 'backwards' : 'none',
  })
}
