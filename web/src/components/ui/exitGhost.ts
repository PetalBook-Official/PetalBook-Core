import { useCallback, useRef } from 'react'

// Most dialogs here are drawn as `{thing && <Dialog open onOpenChange={(o) => !o && close()}>}`: the close request is
// answered by unmounting, so the exit animation would never run and the dialog would pop away. A popup or backdrop
// given this as its `ref` leaves a copy of itself when it is unmounted while still open: the copy takes the closed
// state (so the same exit classes play) and is removed when they are done. It is inert and takes no pointer. A dialog
// whose owner keeps it mounted through the exit (it is no longer `data-open`) leaves nothing.
export const EXIT_MS = 250
// Off in the unit tests, where a copy left in the page would be found by their queries; the one test of this switches it on.
// Kept on the global object: a test that resets its modules still reaches the same switch.
const globalSwitch = globalThis as { __pbExitGhostOff?: boolean }
export const exitGhostSwitch = {
  get off() {
    return globalSwitch.__pbExitGhostOff === true
  },
  set off(value: boolean) {
    globalSwitch.__pbExitGhostOff = value
  },
}

// A copy of an element for the eye alone, while it leaves: inert, out of the accessibility tree, with no ids, names or
// roles, so nothing in the page (a shortcut, a label, a password manager, a screen reader) takes it for the real one.
// Nothing typed stays in it, except in a field marked `data-ghost-text` (the address and the used code on the
// sign-in page, the quick note). A password field becomes an empty box of the same size, and so does a frame, which
// would load again.
export function makeGhost(from: HTMLElement): HTMLElement {
  const ghost = from.cloneNode(true) as HTMLElement
  const all = [ghost, ...ghost.querySelectorAll<HTMLElement>('*')]
  for (const el of all) {
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      if (el instanceof HTMLInputElement && el.type === 'password') el.type = 'text'
      if (!el.hasAttribute('data-ghost-text')) {
        el.value = ''
        el.removeAttribute('value')
        if (el instanceof HTMLTextAreaElement) el.textContent = ''
      }
      el.removeAttribute('autocomplete')
      el.removeAttribute('autofocus')
    }
    for (const name of ['id', 'name', 'for', 'role', 'aria-modal', 'aria-live']) el.removeAttribute(name)
  }
  for (const frame of ghost.querySelectorAll('iframe')) {
    const box = document.createElement('div')
    box.className = frame.className
    box.style.cssText = frame.style.cssText
    for (const side of ['width', 'height'] as const) {
      const size = frame.getAttribute(side)
      if (size && !box.style[side]) box.style[side] = /^\d+$/.test(size) ? `${size}px` : size
    }
    frame.replaceWith(box)
  }
  ghost.setAttribute('inert', '')
  ghost.setAttribute('aria-hidden', 'true')
  ghost.style.pointerEvents = 'none'
  return ghost
}

// How far the spinner of a waiting button had come in (it comes late), for a copy, which starts nothing over.
const SPINNER = '[data-slot="button-spinner"]'
export function spinnerShown(from: Element): string {
  const el = from.querySelector(SPINNER)
  return el ? getComputedStyle(el).opacity : ''
}
export function showSpinner(ghost: Element, opacity: string) {
  const el = ghost.querySelector<HTMLElement>(SPINNER)
  if (el) el.style.opacity = opacity
  // The words it lies over fade as it comes.
  const words = ghost.querySelector<HTMLElement>('[data-slot="button-words"]')
  if (words && opacity) words.style.opacity = `${1 - Number(opacity)}`
}

export function useExitGhost() {
  const held = useRef<HTMLElement | null>(null)
  return useCallback((node: HTMLElement | null) => {
    if (node) {
      held.current = node
      return
    }
    const gone = held.current
    held.current = null
    if (!gone) return
    // The node is taken out of the page after this runs, with what is in it still in it: look then.
    queueMicrotask(() => {
      if (exitGhostSwitch.off || gone.isConnected || !gone.hasAttribute('data-open')) return
      const ghost = makeGhost(gone)
      ghost.removeAttribute('data-open')
      ghost.removeAttribute('data-starting-style')
      ghost.dataset.exitGhost = ''
      document.body.appendChild(ghost)
      // One frame in the open look, so that a transition has something to start from; then the closed one.
      void ghost.offsetWidth
      ghost.setAttribute('data-closed', '')
      ghost.setAttribute('data-ending-style', '')
      setTimeout(() => ghost.remove(), EXIT_MS)
    })
  }, [])
}
