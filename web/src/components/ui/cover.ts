import { useLayoutEffect } from 'react'
import { makeGhost, showSpinner, spinnerShown } from '@/components/ui/exitGhost'
import { flow, motionOk, MS } from '@/lib/motion'

// A copy of the page that was left lies over the next one while that is put in place, takes no tap, and fades away. The
// next page is under it from the first frame and can be used at once. Where old and new are alike, nothing is seen to
// change. Two places raise one: the sign-in on its way into the app (the next page may be another of its kind, whose card
// goes on from this one's instead: it drops the copy), and a crossing between the app and the administration
// (components/ui/motion, Crossover).

// The longest the sign-in's copy stays in full, however long the app takes.
const HOLD_MS = 500
// More elements than this and a copy of the whole page would be felt: the new page fades in instead.
export const COPY_LIMIT = 2500

interface Cover {
  el: HTMLElement
  timer: ReturnType<typeof setTimeout>
  // What moves in the copy as it leaves.
  leaving?: (copy: HTMLElement) => void
}

let holds = 0
let asked = false
let cover: Cover | null = null
// Copies that are fading, so that a new one does not come to lie among them.
const fading = new Set<HTMLElement>()
// When the last one began to fade.
let lifted = -Infinity
const FRAME_MS = 32

// Whether what is put in the page now comes to light as a copy fades off it: nothing else is to bring it in.
export const covered = () => cover !== null || performance.now() - lifted < FRAME_MS

function box(z: number): HTMLElement {
  // On the ground of the page, which its own lets through: the next page does not show under it before it fades.
  const el = document.createElement('div')
  el.className = 'bg-background'
  el.dataset.motionGhost = ''
  el.setAttribute('inert', '')
  el.setAttribute('aria-hidden', 'true')
  Object.assign(el.style, { position: 'fixed', pointerEvents: 'none', zIndex: String(z) })
  return el
}

function hang(el: HTMLElement, hold: number, leaving?: Cover['leaving']) {
  fading.forEach((old) => old.remove())
  fading.clear()
  cover = { el, leaving, timer: setTimeout(fade, hold) }
}

// The sign-in's: over the card's screen.
export function raiseCover(screen: HTMLElement | null) {
  dropCover()
  asked = false
  if (!screen?.isConnected || !motionOk()) return
  const at = screen.getBoundingClientRect()
  const wait = spinnerShown(screen)
  const copy = makeGhost(screen)
  copy.style.height = '100%'
  const el = box(60)
  el.append(copy)
  Object.assign(el.style, {
    left: `${at.left}px`,
    top: `${at.top}px`,
    width: `${at.width}px`,
    height: `${at.height}px`,
  })
  showSpinner(el, wait)
  // The dots of a password stay, over letters that mean nothing: the field would seem to be cleared as it is accepted.
  const typed = screen.querySelectorAll('input')
  el.querySelectorAll('input').forEach((field, i) => {
    if (typed[i]?.type !== 'password') return
    field.style.setProperty('-webkit-text-security', 'disc')
    field.value = 'x'.repeat(typed[i].value.length)
  })
  document.body.append(el)
  hang(el, HOLD_MS)
}

// A copy of the whole page as it is on the screen, scrolled as it is, but for the bar at the bottom of a phone, which
// stays live and shows its press at once. False for a page too large to copy. A copy that is still waited under stays:
// a redirect must not photograph the empty page it passes through.
export function raisePageCover(page: HTMLElement, hold: number, leaving?: Cover['leaving']): boolean {
  if (cover || !motionOk()) return true
  asked = false
  const originals = [page, ...page.querySelectorAll<HTMLElement>('*')]
  if (originals.length > COPY_LIMIT) return false
  const at = page.getBoundingClientRect()
  const sticky: [number, DOMRect][] = []
  const scrolled: [number, number, number][] = []
  originals.forEach((el, i) => {
    if (el.scrollTop || el.scrollLeft) scrolled.push([i, el.scrollTop, el.scrollLeft])
    if (getComputedStyle(el).position === 'sticky') sticky.push([i, el.getBoundingClientRect()])
  })
  const bar = page.querySelector<HTMLElement>('[data-slot="bottom-bar"]')?.getBoundingClientRect()
  const copy = makeGhost(page)
  const copies = [copy, ...copy.querySelectorAll<HTMLElement>('*')]
  copy.querySelector('[data-slot="bottom-bar"]')?.remove()
  const el = box(45)
  // A box of its own (`contain`), so that what is fixed in the page is placed in the copy as it was on the screen.
  Object.assign(el.style, { left: '0', top: '0', width: '100%', height: '100%', overflow: 'clip', contain: 'paint' })
  if (bar && bar.height > 0) el.style.clipPath = `inset(0 0 ${Math.max(0, window.innerHeight - bar.top)}px 0)`
  Object.assign(copy.style, {
    position: 'absolute',
    left: `${at.left}px`,
    top: `${at.top}px`,
    width: `${at.width}px`,
    height: `${at.height}px`,
  })
  el.append(copy)
  document.body.append(el)
  for (const [i, top, left] of scrolled) Object.assign(copies[i]!, { scrollTop: top, scrollLeft: left })
  // Nothing scrolls in the copy, so what stuck is put where it was seen.
  for (const [i] of sticky) Object.assign(copies[i]!.style, { position: 'relative', top: '0px', bottom: 'auto' })
  for (const [i, was] of sticky) {
    const now = copies[i]!.getBoundingClientRect()
    copies[i]!.style.top = `${was.top - now.top}px`
  }
  hang(el, hold, leaving)
  return true
}

// What shows under it is not the next page yet: it stays while this is on, within its longest time.
export function useHoldCover(on: boolean) {
  useLayoutEffect(() => {
    if (!on) return
    holds++
    return () => {
      holds--
      // In one commit one holder may go and the next come: looked at once both are done.
      queueMicrotask(() => {
        if (holds === 0 && asked) fade()
      })
    }
  }, [on])
}

export function dropCover() {
  lifted = -Infinity
  fading.forEach((old) => old.remove())
  fading.clear()
  if (!cover) return
  clearTimeout(cover.timer)
  cover.el.remove()
  cover = null
}

// The next page is there.
export function liftCover() {
  asked = true
  if (holds === 0) fade()
}

function fade() {
  asked = false
  if (!cover) return
  const { el, timer, leaving } = cover
  clearTimeout(timer)
  cover = null
  lifted = performance.now()
  fading.add(el)
  el.style.opacity = '0'
  leaving?.(el)
  flow(el, [{ opacity: 1 }, { opacity: 0 }], { ms: MS.base, ease: 'ease-out' }).onfinish = () => {
    fading.delete(el)
    el.remove()
  }
}
