// The pages around the app (sign-in and its like) are laid out inside what the keyboard leaves in view (edges.css), so the
// system has no need to move them to show the field: a page would be seen to jump, and stop where the system likes.
import { useLayoutEffect, useState, type RefObject } from 'react'
import { inPhoneApp } from './shell'

// (docs/design/apps.md §7.8: the shell holds its native scroll view at 0 for as long.)
const STILL_ATTR = 'data-page-still'

/** Whether the page is to scroll in a box of its own: in a phone app. In a browser what the system moved is put back. */
export function useStillPage(): boolean {
  const [app] = useState(inPhoneApp)
  useLayoutEffect(() => {
    const root = document.documentElement
    if (app) {
      root.toggleAttribute(STILL_ATTR, true)
      return () => root.removeAttribute(STILL_ATTR)
    }
    const vv = window.visualViewport
    if (!vv) return
    const back = () => {
      if (root.hasAttribute('data-keyboard') && vv.scale < 1.01 && vv.offsetTop > 0 && window.scrollY === 0)
        window.scrollTo(0, 0)
    }
    vv.addEventListener('scroll', back)
    return () => vv.removeEventListener('scroll', back)
  }, [app])
  return app
}

// Between the first button and the end of what is in view.
const UNDER = 12
// While a keyboard comes up it may still say another height; after this the page stands.
const COMES_MS = 500
const px = (value: string) => parseFloat(value) || 0
const inGhost = (el: Element) => el.closest('[data-motion-ghost]') !== null

/**
 * Where what is worked with stands beside a keyboard on the screen: in the middle of what is left as the keyboard comes, and
 * then it stays. Another step, a message, or a keyboard with or without its row of suggestions makes it longer below and
 * moves nothing, unless the first button would be hidden: then it goes up by as much as that takes, and where even that is
 * not enough the mark makes room (`data-low`). Everything is measured.
 */
export function useAuthPlace(shellRef: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const shell = shellRef.current
    const above = shell?.firstElementChild as HTMLElement | null | undefined
    const card = shell?.querySelector<HTMLElement>('[data-slot="auth-card"]')
    if (!shell || !above || !card) return
    const root = document.documentElement
    const keyboard = () => px(root.style.getPropertyValue('--keyboard'))
    // What the page keeps clear below without a keyboard. (While its border still moves it says something in between.)
    let rest = keyboard() ? 0 : px(getComputedStyle(shell).borderBottomWidth)
    let was = 0
    // The tallest the keyboard has been since it came: a lower one gives nothing back.
    let tallest = 0
    let came = 0
    let place: number | null = null
    let width = window.innerWidth

    const least = () => px(getComputedStyle(above).minHeight)
    const room = (under: number) => window.innerHeight - px(getComputedStyle(shell).borderTopWidth) - under
    const middle = (inView: number) => {
      const low = px(getComputedStyle(shell.lastElementChild!).minHeight)
      const free = inView - card.offsetHeight
      return Math.round(Math.max(least(), Math.min(free / 2, free - low)))
    }
    // Another way of saying the same height is no motion.
    const at = (flex: string) => {
      above.style.transition = 'none'
      above.style.flex = flex
      void above.offsetHeight
      above.style.removeProperty('transition')
    }
    const go = (to: number) => {
      // It goes from where it stands, also when that was only the middle.
      if (!above.style.flex) at(`0 0 ${above.offsetHeight}px`)
      above.style.flex = `0 0 ${to}px`
    }
    const free = () => void (above.style.flex && at(''))

    const look = () => {
      const now = keyboard()
      const turned = window.innerWidth !== width
      width = window.innerWidth
      if (turned) {
        tallest = 0
        came = performance.now()
      }
      if (now && !tallest && !turned) came = performance.now()
      const grew = now > tallest
      tallest = now ? Math.max(tallest, now) : 0
      const inView = room(tallest || rest)
      const higher = inView > was + 1
      was = inView

      const mark = shell.querySelector<HTMLElement>('[data-slot="auth-mark"]')
      const button = [...card.querySelectorAll('[type="submit"]')].find((el) => !inGhost(el)) ?? card
      const used = button.getBoundingClientRect().bottom - card.getBoundingClientRect().top + UNDER
      let without = used
      if (mark) {
        const words = mark.firstElementChild!
        const own = [...words.children].reduce((sum, el) => sum + el.getBoundingClientRect().height, 0)
        const gaps = px(getComputedStyle(words).rowGap) * Math.max(0, words.children.length - 1)
        without = used - mark.getBoundingClientRect().height
        // Only a keyboard takes the mark: without one the page scrolls.
        if (!now) shell.removeAttribute('data-low')
        else if (least() + without + own + gaps + UNDER > inView) shell.setAttribute('data-low', '')
        // (A step that needs less does not bring it back: it would come and go from step to step.)
        else if (higher) shell.removeAttribute('data-low')
      }

      if (!now) {
        if (place !== null) go(middle(inView))
        place = null
        return
      }
      const fits = Math.max(least(), Math.floor(inView - (shell.hasAttribute('data-low') ? without : used)))
      const next = Math.min(
        place === null || (grew && performance.now() - came < COMES_MS) ? middle(inView) : place,
        fits,
      )
      if (next !== place) go(next)
      place = next
    }
    const settled = (e: TransitionEvent) => {
      if (keyboard()) return
      if (e.target !== shell) return
      free()
      rest = px(getComputedStyle(shell).borderBottomWidth)
      look()
    }
    look()
    const marks = new MutationObserver(look)
    marks.observe(root, { attributes: true, attributeFilter: ['style', 'data-keyboard'] })
    const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(look)
    sized?.observe(card)
    window.addEventListener('resize', look)
    shell.addEventListener('transitionend', settled)
    return () => {
      marks.disconnect()
      sized?.disconnect()
      window.removeEventListener('resize', look)
      shell.removeEventListener('transitionend', settled)
      free()
    }
  }, [shellRef])
}
