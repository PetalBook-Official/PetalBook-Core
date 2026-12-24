import { useCallback, useLayoutEffect, useRef, useState } from 'react'

// Most dialogs here are drawn as `{thing && <Dialog open onOpenChange={(o) => !o && close()}>}`: the close request is
// answered by unmounting, so the exit animation would never run and the dialog would pop away. A popup or backdrop
// given this as its `ref` leaves a copy of itself when it is unmounted while still open: the copy takes the closed
// state (so the same exit classes play) and is removed when they are done. It is inert and takes no pointer. The same
// for a sheet whose page goes while it is closing (`owner`): the copy goes on from there. A dialog whose owner keeps it mounted through
// the exit leaves nothing.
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

// What leaves from where a finger had moved it to (lib/backing, which knows this file and not the other way round): how
// its copy goes on from there.
export const exits = new WeakMap<HTMLElement, (copy: HTMLElement) => void>()

// A copy of an element for the eye alone, while it leaves: inert, out of the accessibility tree, with no ids, names or
// roles, so nothing in the page (a shortcut, a label, a password manager, a screen reader) takes it for the real one.
// Nothing typed stays in it, except in a field marked `data-ghost-text` (the address and the used code on the
// sign-in page, the search of a list, the quick note). A password field becomes an empty box of the same size, and so
// does a frame, which would load again.
// `made`: a copy that is there already, with what each element of it was made from; `seen`: it is
// to look the very same (what is written in the fields too, but for passwords), so it keeps what the stylesheet goes by.
export function makeGhost(
  from: HTMLElement,
  { made = wholeOf(from), seen = false }: { made?: Map<Element, Element>; seen?: boolean } = {},
): HTMLElement {
  const all = [...made.keys()] as HTMLElement[]
  const ghost = all[0]!
  // A clone of a list to choose from is at its first choice again.
  for (const [el, was] of made)
    if (el instanceof HTMLSelectElement) el.selectedIndex = (was as HTMLSelectElement).selectedIndex
  for (const el of all) {
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      const secret = el instanceof HTMLInputElement && el.type === 'password'
      if (secret) el.type = 'text'
      if (seen && !secret) el.value = (made.get(el) as HTMLInputElement).value
      else if (!el.hasAttribute('data-ghost-text')) {
        el.value = ''
        el.removeAttribute('value')
        if (el instanceof HTMLTextAreaElement) el.textContent = ''
      }
      el.removeAttribute('autocomplete')
      el.removeAttribute('autofocus')
    }
    for (const name of ['id', 'name', 'for', 'aria-modal', 'aria-live']) el.removeAttribute(name)
    if (!seen || /dialog/.test(el.getAttribute('role') ?? '')) el.removeAttribute('role')
  }
  // A placeholder is as far as it had come in (it comes late), and is no wait of the page's any more.
  for (const el of all) {
    if (!el.hasAttribute('data-placeholder')) continue
    el.style.opacity = getComputedStyle(made.get(el)!).opacity
    el.removeAttribute('data-placeholder')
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

function wholeOf(from: HTMLElement): Map<Element, Element> {
  const copy = from.cloneNode(true) as HTMLElement
  const [copies, originals] = [copy.querySelectorAll('*'), from.querySelectorAll('*')]
  return new Map<Element, Element>([[copy, from], ...[...copies].map((el, i) => [el, originals[i]!] as const)])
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

// How far everything in an element is scrolled, by its place in it: a copy starts at the top.
export function scrolls(el: HTMLElement): [number, number, number][] {
  return [el, ...el.querySelectorAll('*')].flatMap((x, i) =>
    x.scrollTop || x.scrollLeft ? [[i, x.scrollTop, x.scrollLeft] as [number, number, number]] : [],
  )
}

export function scrollTo(copy: HTMLElement, scrolled: [number, number, number][]) {
  if (scrolled.length === 0) return
  const all = [copy, ...copy.querySelectorAll('*')]
  for (const [i, top, left] of scrolled) {
    // (What was scrolled may be there no longer.)
    const el = all[i]
    if (el) Object.assign(el, { scrollTop: top, scrollLeft: left })
  }
}

// The component a sheet's popup and backdrop are drawn by. It stays through an ordinary exit; when it goes itself, it
// notes how the popup was scrolled, while that is still in the page (it is no longer when the popup's own ref is let go).
export interface ExitOwner {
  take: (popup: HTMLElement) => void
  // Set once the owner has gone.
  gone: () => { scrolled: [number, number, number][] } | null
  here: () => () => void
}

function exitOwner(): ExitOwner {
  let popup: HTMLElement | null = null
  let gone: { scrolled: [number, number, number][] } | null = null
  return {
    take: (node) => void (popup = node),
    gone: () => gone,
    here: () => {
      gone = null
      return () => void (gone = { scrolled: popup && !exitGhostSwitch.off ? scrolls(popup) : [] })
    },
  }
}

export function useExitOwner(): ExitOwner {
  const [owner] = useState(exitOwner)
  useLayoutEffect(() => owner.here(), [owner])
  return owner
}

// With `owner`, a copy is left as well when the owner goes while this is closing; `popup` is the one that scrolls.
export function useExitGhost(owner?: ExitOwner, popup = false) {
  const held = useRef<HTMLElement | null>(null)
  // Its exit: null while it is open; `since`, the first frame that showed it going (none yet: it is still seen open).
  const closing = useRef<{ since: number | null } | null>(null)
  const watch = useRef<MutationObserver | null>(null)
  return useCallback(
    (node: HTMLElement | null) => {
      if (node) {
        held.current = node
        if (!owner || exitGhostSwitch.off) return
        if (popup) owner.take(node)
        watch.current?.disconnect()
        closing.current = null
        watch.current = new MutationObserver(() => {
          if (node.hasAttribute('data-open')) closing.current = null
          else if (!closing.current) {
            const exit: { since: number | null } = { since: null }
            closing.current = exit
            requestAnimationFrame(() => (exit.since = performance.now()))
          }
        })
        watch.current.observe(node, { attributes: true, attributeFilter: ['data-open'] })
        return
      }
      const gone = held.current
      held.current = null
      watch.current?.disconnect()
      if (!gone) return
      // The node is taken out of the page after this runs, with what is in it still in it: look then.
      queueMicrotask(() => {
        if (exitGhostSwitch.off || gone.isConnected) return
        // With less motion asked for it is gone at once.
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return
        const left = owner?.gone() ?? null
        const scrolled = popup && left ? left.scrolled : []
        // Closed by the press that takes its page away as well, which comes a moment later: the copy goes on from there.
        const exit = left && closing.current
        const begun = exit ? (exit.since === null ? 0 : performance.now() - exit.since) : null
        if (!gone.hasAttribute('data-open') && (begun === null || begun >= EXIT_MS)) return
        const ghost = makeGhost(gone)
        for (const name of ['data-open', 'data-starting-style', 'data-closed', 'data-ending-style'])
          ghost.removeAttribute(name)
        ghost.dataset.exitGhost = ''
        if (begun !== null) ghost.style.transitionDelay = ghost.style.animationDelay = `${-Math.round(begun)}ms`
        document.body.appendChild(ghost)
        scrollTo(ghost, scrolled)
        // One frame in the open look, so that a transition has something to start from; then the closed one.
        void ghost.offsetWidth
        ghost.setAttribute('data-closed', '')
        ghost.setAttribute('data-ending-style', '')
        // Let go of by a finger that had moved it (lib/backing): from where it was.
        exits.get(gone)?.(ghost)
        setTimeout(() => ghost.remove(), EXIT_MS)
      })
    },
    [owner, popup],
  )
}
