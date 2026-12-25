import { useCallback, useLayoutEffect, useRef } from 'react'
import { placeOf, slidesAlike } from '@/components/ui/slide'
import { exits, makeGhost, scrolls, scrollTo } from '@/components/ui/exitGhost'
import { EASE, flow, motionOk, MS } from '@/lib/motion'
import { underPicture } from '@/lib/pageBack'
import { swiped } from '@/lib/swiped'

// On a phone the settings and each of their pages come and go as every page does (ui/slide): the whole of it from the right,
// over what gives way by a third and gets a little darker, and Back the same the other way round.
const ASIDE = 'translateX(-33.333%)'
const OUT = 'translateX(100%)'
const DARK = 0.1
// That of the settings.
const LAYER = '50'
const WAY = { ms: MS.page, ease: EASE.page, held: true }

// What gives way to the last one, and the dark over it.
let below: Animation[] = []

/**
 * `page` comes over what is `under` it, or, as a copy, goes and leaves that. What is under it gets dark, by a shade laid
 * right over one of the settings' own (`over`), or else before the page.
 */
export function goesOver(page: HTMLElement, under: (HTMLElement | null)[], back: boolean, over?: HTMLElement) {
  // Turned round halfway, each goes on from where it is.
  const from = back ? placeOf(page) : 0
  const stand = under.map((el) => (el ? placeOf(el) : 0))
  below.forEach((m) => m.cancel())
  const shade = document.createElement('div')
  shade.dataset.motionGhost = ''
  shade.setAttribute('aria-hidden', 'true')
  Object.assign(shade.style, {
    position: over ? 'absolute' : 'fixed',
    zIndex: over ? '' : LAYER,
    inset: '0',
    background: '#000',
    opacity: '0',
    pointerEvents: 'none',
  })
  if (over) over.after(shade)
  else page.before(shade)
  const way = back
    ? flow(page, [{ transform: from ? `translateX(${from}px)` : 'none' }, { transform: OUT }], { ...WAY, keep: true })
    : flow(page, { transform: OUT }, WAY)
  const dark = DARK * (1 - from / window.innerWidth)
  below = [flow(shade, [{ opacity: back ? dark : 0 }, { opacity: back ? 0 : DARK }], WAY)]
  under.forEach((el, i) => {
    if (!el) return
    const at = stand[i] ? `translateX(${stand[i]}px)` : 'none'
    below.push(flow(el, back ? { transform: from ? at : ASIDE } : [{ transform: at }, { transform: ASIDE }], WAY))
  })
  const gone = () => {
    shade.remove()
    if (back) page.remove()
  }
  void way.finished.then(gone, gone)
  // (By the clock where a motion does not end: a tab that is hidden.)
  setTimeout(gone, 2 * MS.page)
  slidesAlike(back, [way, ...below])
}

const place = () => (window.history.state as { idx?: number } | null)?.idx
const underneath = () => [
  document.querySelector<HTMLElement>('main[data-slot="sidebar-inset"]'),
  document.querySelector<HTMLElement>('[data-slot="bottom-bar"]'),
]

/** The ref of the settings' own popup. `leave`: what leaves a copy of it where it does not go this way. */
export function useSettingsWay(narrow: boolean, pop: boolean, leave: (node: HTMLElement | null) => void) {
  const popup = useRef<HTMLElement | null>(null)
  const opened = useRef<number | undefined>(undefined)
  const phone = useRef(narrow)
  const come = useRef(pop)
  const slid = useRef(false)
  // Opened by an address, or by a swipe forward, it is there.
  const slides = useCallback(
    () => phone.current && motionOk() && place() !== undefined && !underPicture() && !(come.current && swiped()),
    [],
  )
  useLayoutEffect(() => {
    phone.current = narrow
  }, [narrow])
  // (Its popup is drawn a moment after it, when an app has been told of the step.)
  useLayoutEffect(() => void (slides() && slidesAlike(false)), [slides])
  useLayoutEffect(
    () => () => {
      const el = popup.current
      if (!el) return
      // What fades it out is a class of its own.
      el.style.removeProperty('animation')
      const now = place()
      const back = now !== undefined && opened.current !== undefined && now < opened.current
      slid.current = phone.current && back && el.isConnected && motionOk() && !exits.has(el)
      // (The step was drawn already, by the browser or by a shell.)
      if (!slid.current || swiped() || underPicture()) return
      const at = scrolls(el)
      const copy = makeGhost(el)
      for (const name of ['data-open', 'data-starting-style']) copy.removeAttribute(name)
      copy.dataset.motionGhost = ''
      copy.style.animation = 'none'
      copy.style.transform = getComputedStyle(el).transform
      document.body.appendChild(copy)
      scrollTo(copy, at)
      goesOver(copy, underneath(), true)
    },
    [],
  )
  return useCallback(
    (node: HTMLElement | null) => {
      if (!node) {
        if (!slid.current) leave(null)
        return
      }
      leave(node)
      if (popup.current === node) return
      popup.current = node
      opened.current = place()
      if (!phone.current) return
      node.style.animation = 'none'
      if (slides()) goesOver(node, underneath(), false)
    },
    [leave, slides],
  )
}
