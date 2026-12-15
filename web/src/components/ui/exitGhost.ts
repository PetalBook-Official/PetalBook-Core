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
      const ghost = gone.cloneNode(true) as HTMLElement
      ghost.removeAttribute('data-open')
      ghost.removeAttribute('data-starting-style')
      ghost.removeAttribute('id')
      for (const el of ghost.querySelectorAll('[id]')) el.removeAttribute('id')
      // Nothing typed stays: the copy is for the eye. Passwords go altogether; no role, so no shortcut sees a dialog.
      for (const el of ghost.querySelectorAll<HTMLInputElement>('input[type="password"]')) el.remove()
      for (const el of ghost.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')) {
        el.value = ''
        el.removeAttribute('value')
        el.textContent = ''
      }
      ghost.removeAttribute('role')
      ghost.removeAttribute('aria-modal')
      for (const el of ghost.querySelectorAll('[role="dialog"], [role="alertdialog"], [aria-modal]')) {
        el.removeAttribute('role')
        el.removeAttribute('aria-modal')
      }
      ghost.setAttribute('inert', '')
      ghost.setAttribute('aria-hidden', 'true')
      ghost.dataset.exitGhost = ''
      ghost.style.pointerEvents = 'none'
      document.body.appendChild(ghost)
      // One frame in the open look, so that a transition has something to start from; then the closed one.
      void ghost.offsetWidth
      ghost.setAttribute('data-closed', '')
      ghost.setAttribute('data-ending-style', '')
      setTimeout(() => ghost.remove(), EXIT_MS)
    })
  }, [])
}
