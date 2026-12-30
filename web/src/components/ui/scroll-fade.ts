import { useEffect, useRef, type RefObject } from 'react'
import { motionOk } from '@/lib/motion'
import { FADES_BOTH } from '@/lib/scrolledUnder'

const FADE = 24
const MASK =
  '[mask-image:linear-gradient(to_right,transparent,#000_var(--fade-left,0px),#000_calc(100%-var(--fade-right,0px)),transparent)]'

// The classes that go with the hook: no scrollbar, and the mask the fade is drawn with.
export const scrollFadeClass = `overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${MASK}`
// For tables: the bar and the fade apply on touch screens only, and a mouse keeps its scrollbar.
export const scrollFadeTouchClass = `overflow-x-auto pointer-coarse:[scrollbar-width:none] pointer-coarse:[&::-webkit-scrollbar]:hidden pointer-coarse:${MASK}`

// A strip that scrolls sideways without a scrollbar: where there is more to see, that edge fades out (the start, the
// end, or both, by where the scroll is). Give the scrolling element a ref and the class above:
//   const strip = useRef<HTMLDivElement>(null)
//   useScrollFade(strip)
//   <div ref={strip} className={`${scrollFadeClass} flex gap-2`}>
export function useScrollFade(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => {
      const max = el.scrollWidth - el.clientWidth
      const left = Math.abs(el.scrollLeft)
      const before = max > 1 && left > 1 ? FADE : 0
      const after = max > 1 && left < max - 1 ? FADE : 0
      // In a right-to-left strip the start is on the right.
      const rtl = getComputedStyle(el).direction === 'rtl'
      el.style.setProperty('--fade-left', `${rtl ? after : before}px`)
      el.style.setProperty('--fade-right', `${rtl ? before : after}px`)
    }
    el.addEventListener('scroll', update, { passive: true })
    // (The observer says it first in this frame, when the page is laid out anyway. Asked here, each time the strip is drawn,
    // the whole page would be laid out for the answer. Without one the fade follows the scroll only.)
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    if (!ro) update()
    ro?.observe(el)
    for (const c of Array.from(el.children)) ro?.observe(c)
    return () => {
      el.removeEventListener('scroll', update)
      ro?.disconnect()
    }
  })
}

// A strip of tabs: the current one (aria-current) is brought into view when the strip appears and whenever the current
// one changes, so a tab far along the strip is not left off-screen. While the page loads the strip still changes (an entry
// before it appears, a font comes), so the current tab is brought back each time, until the person does something of their
// own or the page has had its time to load. Only the strip itself moves: `scrollIntoView` would scroll the page to it as
// well, away from where Back has just put it.
const OWN_MOVES = ['wheel', 'touchmove', 'pointerdown', 'keydown'] as const
const SETTLE_MS = 10_000

// `glide`: another one was chosen in a strip that is looked at, so it goes there; the first one is simply in view.
function keepInView(strip: HTMLElement, cur: Element, glide: boolean) {
  const behavior = glide && motionOk() ? 'smooth' : 'auto'
  const show = () => {
    const [at, box] = [cur.getBoundingClientRect(), strip.getBoundingClientRect()]
    const left = strip.scrollLeft + (at.left + at.width / 2) - (box.left + box.width / 2)
    // On a wide screen the strip of the settings is a list, which scrolls down.
    // (Its end fades where there is more below.)
    const edge = parseFloat(getComputedStyle(strip).scrollPaddingBottom) || 0
    const down = Math.min(0, at.top - box.top) || Math.max(0, at.bottom + edge - box.bottom)
    strip.scrollTo?.({ left, top: strip.scrollTop + down, behavior })
  }
  show()
  if (typeof ResizeObserver === 'undefined') return { watch: () => {}, stop: () => {} }
  const sized = new ResizeObserver(show)
  const stop = () => {
    window.clearTimeout(timer)
    sized.disconnect()
    for (const e of OWN_MOVES) document.removeEventListener(e, stop, true)
    kept.watch = () => {}
  }
  const timer = window.setTimeout(stop, SETTLE_MS)
  // (An element observed already is not observed twice; a part of the strip that came since is.)
  const kept = {
    watch: () => {
      sized.observe(strip)
      for (const c of Array.from(strip.children)) sized.observe(c)
    },
    stop,
  }
  for (const e of OWN_MOVES) document.addEventListener(e, stop, { capture: true, passive: true })
  kept.watch()
  return kept
}

export function useScrollCurrentIntoView(ref: RefObject<HTMLElement | null>) {
  const shown = useRef<Element | null>(null)
  const kept = useRef<ReturnType<typeof keepInView> | null>(null)
  useEffect(() => () => kept.current?.stop(), [])
  useEffect(() => {
    let frame = 0
    let tries = 0
    const run = () => {
      const cur = ref.current?.querySelector('[aria-current]') ?? null
      if (cur && cur === shown.current) {
        kept.current?.watch()
        return
      }
      // A dialog is built after the page that holds it, and may not be laid out yet (nothing to scroll to): the
      // strip is looked for again on the next frames.
      if (
        (!cur || cur.getClientRects().length === 0) &&
        !shown.current &&
        typeof requestAnimationFrame !== 'undefined' &&
        tries++ < 30
      ) {
        frame = requestAnimationFrame(run)
        return
      }
      const glide = shown.current !== null
      shown.current = cur
      kept.current?.stop()
      kept.current = cur && ref.current ? keepInView(ref.current, cur, glide) : null
    }
    run()
    return () => cancelAnimationFrame(frame)
  })
}

// A list that scrolls down: where there is more below, its end fades out. The class goes with the hook, or with the
// component that has both (`ScrollDown`, scroll-down.tsx). What is brought into view stops short of the faded edge.
const DOWN = 'overflow-y-auto scroll-pb-6 forced-colors:[mask-image:none]'
export const scrollFadeDownClass = `${DOWN} [mask-image:linear-gradient(to_bottom,#000_calc(100%-var(--fade-bottom,0px)),transparent)]`

// The same where the start fades out as well once the list was scrolled.
export const scrollFadeUpDownClass = `${FADES_BOTH} ${DOWN} scroll-pt-6 [mask-image:linear-gradient(to_bottom,transparent,#000_var(--fade-top,0px),#000_calc(100%-var(--fade-bottom,0px)),transparent)]`

// Whether the pointer moved last, and no key was pressed since.
let pointed = false
if (typeof document !== 'undefined') {
  document.addEventListener('mousemove', () => (pointed = true), { capture: true, passive: true })
  document.addEventListener('keydown', () => (pointed = false), { capture: true, passive: true })
}

/**
 * Brings the chosen row of a list into view, clear of the edges that fade. Not one that was chosen by moving the pointer
 * to it, which is seen already: the list would move away under it, and what is pressed would be another row.
 */
export function bringRow(row: Element | null | undefined) {
  if (row && !(pointed && row.matches(':hover'))) row.scrollIntoView?.({ block: 'nearest' })
}

// (It goes with the last of the way, so that nothing jumps at the end.)
const fadeOf = (rest: number) => `${rest > 1 ? Math.min(FADE, Math.round(rest)) : 0}px`

/** Says at a list how much of its ends fades, as it is scrolled, grows or gets other rows. Gives back what ends it. */
export function fadesDown(el: HTMLElement): () => void {
  const update = () => {
    el.style.setProperty('--fade-top', fadeOf(el.scrollTop))
    el.style.setProperty('--fade-bottom', fadeOf(el.scrollHeight - el.clientHeight - el.scrollTop))
  }
  el.addEventListener('scroll', update, { passive: true })
  // (As in `useScrollFade`: the observer says it first.)
  const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
  if (!ro) update()
  const watch = () => {
    ro?.disconnect()
    ro?.observe(el)
    for (const c of Array.from(el.children)) ro?.observe(c)
  }
  watch()
  const rows = typeof MutationObserver === 'undefined' ? null : new MutationObserver(watch)
  rows?.observe(el, { childList: true })
  return () => {
    el.removeEventListener('scroll', update)
    ro?.disconnect()
    rows?.disconnect()
  }
}

export function useScrollFadeDown(ref: RefObject<HTMLElement | null>) {
  const on = useRef<{ el: HTMLElement; stop: () => void } | null>(null)
  // The list may come later than what it is in.
  useEffect(() => {
    const el = ref.current
    if (el === (on.current?.el ?? null)) return
    on.current?.stop()
    on.current = el && { el, stop: fadesDown(el) }
  })
  useEffect(
    () => () => {
      on.current?.stop()
      on.current = null
    },
    [],
  )
}
