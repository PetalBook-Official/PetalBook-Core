import { useLayoutEffect, useState, type RefObject } from 'react'
import { useLocation } from 'react-router'
import { useKeyboardOpen } from '@/hooks/use-visual-viewport'
import { underPicture } from '@/lib/pageBack'
import { inPhoneApp } from '@/lib/shell'
import { typedIn } from '@/lib/typedIn'

// In a phone app a page that can be written in scrolls in a box of its own from the moment it is opened, and the document
// never does. The keyboard shell (keyboardShell.ts) then changes nothing of what scrolls as the keyboard comes and goes.
// Where the document scrolls, that change is seen: WebKit's own scroll view follows what a script says of the document a
// frame or two late, and for so long the bars at the top are painted hundreds of pixels away.
//
// Not in a browser, whose bars fold away only when the document scrolls. What it costs in an app: a tap on the system's
// status no longer goes to the top of such a page, for it moves the document alone. So a page that can only be read, and
// the history over a page, scroll with the document as ever.
//
// So on such a page no field is brought into view by a scroll of the document either, nor by the system, which may be kept
// from moving the page (docs/design/apps.md §7.8). For every field of it, and not only for the text, the page is laid out
// inside what the keyboard leaves (useFieldShell).
//
// The other keeper of places (lib/navPlaces) puts back the document's scroll only: this one keeps the box's, by the entry
// of the history, for Back and Forward.

// The box, below the top bar. What the page keeps free at the bottom of the screen is in it, so that the text goes on
// behind it to the edge; `text`: a page of text, and not the panes of the source, which end there.
// (`relative`: what is placed absolutely in the text must not make the document taller.)
export const ownScroller = (text: boolean) =>
  `relative flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain scroll-pb-[calc(var(--bottom-inset)+0.5rem)] ${text ? 'max-md:pb-[calc(var(--bottom-inset)+1rem)]' : 'max-md:pb-(--bottom-inset)'} group-data-[keyboard-shell]/shell:scroll-pb-0 group-data-[keyboard-shell]/shell:pb-0 print:overflow-visible`

const kept = new Map<string, number>()
/** How far down the page of this entry is, or was left, if it scrolls in its own box. */
export const ownPlace = (key: string) => kept.get(key)
/** How far down the page on the screen is, whichever of the two scrolls it. */
export const pageScroll = () =>
  document.querySelector('[data-own-scroll] [data-keyboard-scroller]')?.scrollTop ?? window.scrollY

// How long a page may still grow to where it was left.
const GROWS_MS = 1000

// Whether this page is one of those. It is what it was when the page was opened: a role that changes under it moves
// nothing.
export function useScrollsItself(writable: boolean): boolean {
  const [own] = useState(() => writable && inPhoneApp())
  return own
}

export function useOwnScroll(scrollerRef: RefObject<HTMLElement | null>, on: boolean) {
  const { key } = useLocation()
  useLayoutEffect(() => {
    const box = scrollerRef.current
    if (!on || !box) return
    // (A page that is opened anew has a key of its own, and begins at its top.)
    const y = kept.get(key) ?? 0
    let grows: ResizeObserver | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    const hands = ['touchstart', 'wheel', 'keydown', 'pointerdown'] as const
    const letGo = () => {
      // (A finger under a shell's picture of the page does not scroll it.)
      if (!underPicture()) settle()
    }
    const settle = () => {
      grows?.disconnect()
      grows = null
      clearTimeout(timer)
      hands.forEach((e) => window.removeEventListener(e, letGo, true))
    }
    if (y > 0) {
      const go = () => void (box.scrollTop = y)
      go()
      if (typeof ResizeObserver !== 'undefined') {
        grows = new ResizeObserver(go)
        for (const el of box.children) grows.observe(el)
      }
      timer = setTimeout(settle, GROWS_MS)
      hands.forEach((e) => window.addEventListener(e, letGo, { capture: true, passive: true }))
    }
    // (While it is put back it may be too short for its place yet: that is not where it is left.)
    const note = () => {
      if (!grows) kept.set(key, box.scrollTop)
    }
    box.addEventListener('scroll', note, { passive: true })
    return () => {
      settle()
      box.removeEventListener('scroll', note)
    }
  }, [scrollerRef, on, key])
}

const FIELD = 'input, textarea, select, [contenteditable="true"], [contenteditable=""]'
// On <html> while the page brings into view itself whatever is written in: a shell may hold its own scroll view still for as
// long (docs/design/apps.md §7.8). Not while a field of a popover has the focus, which nothing here scrolls.
const STILL_ATTR = 'data-page-still'

// Whether the page is laid out inside what the keyboard leaves for a field of it: the title, the tags, a property, the
// source. (For the text: useBarPlace.) Between two fields, and where the focus goes to nothing that is typed in, it stays as it is
// until the keyboard is down.
export function useFieldShell(shellRef: RefObject<HTMLElement | null>, on: boolean): boolean {
  const keyboard = useKeyboardOpen()
  const [inside, setInside] = useState(false)
  useLayoutEffect(() => {
    if (!on) return
    const root = document.documentElement
    const look = () => {
      const at = document.activeElement
      const field = at?.matches(FIELD) ?? false
      const mine = !!at && !!shellRef.current?.contains(at)
      root.toggleAttribute(STILL_ATTR, !field || mine || !!at?.closest('[data-layer]'))
      if (mine && field) setInside(true)
      else if (!mine && typedIn(at)) setInside(false)
    }
    look()
    document.addEventListener('focusin', look)
    return () => {
      document.removeEventListener('focusin', look)
      root.removeAttribute(STILL_ATTR)
    }
  }, [shellRef, on])
  return on && keyboard && inside
}
