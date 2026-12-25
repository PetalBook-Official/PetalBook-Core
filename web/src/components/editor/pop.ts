// What floats over the page of the editor and is drawn by hand (the panels at a link, a selection and a picture, the
// suggestions of a field) comes and goes as a popover does (docs/design/motion.md, "What is laid over the page").
import { useLayoutEffect, useRef, type RefObject } from 'react'
import { makeGhost, scrolls, scrollTo } from '@/components/ui/exitGhost'
import { PHONE } from '@/components/ui/slide'
import { EASE, flow, motionOk, MS, typing } from '@/lib/motion'

const phone = () => window.matchMedia(PHONE).matches

// It is on the page, and grows from its own `transform-origin`.
export function popIn(el: HTMLElement) {
  if (!motionOk()) return
  const small = phone()
  flow(
    el,
    { opacity: 0, transform: `scale(${small ? 0.6 : 0.95})` },
    small ? { ms: MS.rise, ease: EASE.move } : { ms: MS.fast },
  )
}

// It has gone: a copy goes out in its place, in `within`, which it stood in. Returns how to take the copy away at once,
// for one that comes back. `box`: what is seen stands in a box that only places it, with this look.
export function popOut(
  el: HTMLElement,
  within: HTMLElement,
  { box, scrolled = [] }: { box?: Partial<CSSStyleDeclaration>; scrolled?: ReturnType<typeof scrolls> } = {},
): () => void {
  if (!motionOk()) return () => {}
  const small = phone()
  const ghost = copyInto(el, within)
  Object.assign(ghost.style, box)
  scrollTo(ghost, scrolled)
  return goes(ghost, box ? ghost.firstElementChild! : ghost, {
    transform: `scale(${small ? 0.85 : 0.95})`,
    ms: small ? MS.base : MS.fast,
  })
}

function copyInto(el: HTMLElement, within: HTMLElement): HTMLElement {
  const ghost = makeGhost(el)
  ghost.dataset.motionGhost = ''
  within.append(ghost)
  return ghost
}
function goes(ghost: HTMLElement, seen: Element = ghost, { transform = 'none', ms = MS.fast as number } = {}) {
  const gone = () => ghost.remove()
  const frames = [
    { opacity: 1, transform: 'none' },
    { opacity: 0, transform },
  ]
  flow(seen, frames, { ms, ease: 'ease-out', keep: true }).onfinish = gone
  return gone
}

// What React takes off the page while what is around it stays (`beside`, or where it stood) is told, with how it was
// scrolled. Not when the page goes as a whole, which has its own motion, nor when it is only put back.
function useGone(
  ref: RefObject<HTMLElement | null>,
  gone: (el: HTMLElement, around: HTMLElement, scrolled: ReturnType<typeof scrolls>) => void,
  beside?: () => Element,
) {
  const latest = useRef({ gone, beside })
  useLayoutEffect(() => {
    latest.current = { gone, beside }
  })
  useLayoutEffect(() => {
    const el = ref.current!
    return () => {
      const around = el.parentElement
      if (!around || !motionOk()) return
      const { gone, beside } = latest.current
      const scrolled = scrolls(el)
      queueMicrotask(() => {
        if (!el.isConnected && around.isConnected && (beside?.() ?? around).isConnected) gone(el, around, scrolled)
      })
    }
  }, [ref])
}

// For a list that is there while it is open. Not while somebody types: then it follows the words.
export function usePops(ref: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    if (!typing()) popIn(ref.current!)
  }, [ref])
  useGone(ref, (el, around, scrolled) => void (typing() || popOut(el, around, { scrolled })))
}

// For handles that show beside what the pointer is over: they fade in (`pb-fade`) and out.
export function useFadesOut(ref: RefObject<HTMLElement | null>, beside: () => Element) {
  useGone(ref, (el, around) => void goes(copyInto(el, around)), beside)
}
