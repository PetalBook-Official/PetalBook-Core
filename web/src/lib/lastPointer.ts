// A touch screen with a mouse attached: its main pointer does not hover, another one does. There, what shows on hover
// shows only while the last pointer was one that hovers, so that a tap by a finger leaves nothing looking hovered.
// `data-hovers` on <html> says so to the stylesheet (the `hover` variant in index.css), useMouseOnTouch to a component.
import { useSyncExternalStore } from 'react'

const TOUCH_AND_MOUSE = '(hover: none) and (any-hover: hover)'

const listeners = new Set<() => void>()
let last: 'mouse' | 'pen' | null = null

function set(next: typeof last) {
  if (next === last) return
  last = next
  document.documentElement.toggleAttribute('data-hovers', next !== null)
  listeners.forEach((notify) => notify())
}

function onPointer(e: PointerEvent) {
  if (e.pointerType === 'mouse') set('mouse')
  else if (e.pointerType !== 'pen') set(null)
  // A pen hovers when it moves without touching; one that touches first does not.
  else if (e.type === 'pointermove' && e.buttons === 0) set('pen')
  else if (last === 'mouse') set(null)
}

// Before the first render. Nothing is listened to on a device whose main pointer hovers, or that has none that does.
// Returns how to take it down again.
export function installLastPointer(): () => void {
  const media = window.matchMedia(TOUCH_AND_MOUSE)
  const stop = () => {
    window.removeEventListener('pointermove', onPointer, true)
    window.removeEventListener('pointerdown', onPointer, true)
    set(null)
  }
  const look = () => {
    stop()
    if (!media.matches) return
    window.addEventListener('pointermove', onPointer, { capture: true, passive: true })
    window.addEventListener('pointerdown', onPointer, { capture: true, passive: true })
  }
  look()
  media.addEventListener('change', look)
  return () => {
    media.removeEventListener('change', look)
    stop()
  }
}

const subscribe = (notify: () => void) => {
  listeners.add(notify)
  return () => void listeners.delete(notify)
}

export function useMouseOnTouch() {
  return useSyncExternalStore(
    subscribe,
    () => last !== null,
    () => false,
  )
}
