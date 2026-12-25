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
const px = (value: string) => parseFloat(value) || 0
const inGhost = (el: Element) => el.closest('[data-motion-ghost]') !== null

/** Takes the mark away (`data-low` on the page) where what is worked with has no room beside it. Everything is measured. */
export function useMarkRoom(shellRef: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const shell = shellRef.current
    if (!shell) return
    const root = document.documentElement
    const keyboard = () => px(root.style.getPropertyValue('--keyboard'))
    // What the page keeps clear below without a keyboard. (While its border still moves it says something in between.)
    let rest = keyboard() ? 0 : px(getComputedStyle(shell).borderBottomWidth)
    let was = 0
    const look = () => {
      const mark = shell.querySelector<HTMLElement>('[data-slot="auth-mark"]')
      const card = shell.querySelector<HTMLElement>('[data-slot="auth-card"]')
      if (!mark || !card) return
      const inView = window.innerHeight - px(getComputedStyle(shell).borderTopWidth) - (keyboard() || rest)
      const higher = inView > was + 1
      was = inView
      const button = [...card.querySelectorAll('[type="submit"]')].find((el) => !inGhost(el)) ?? card
      const words = mark.firstElementChild!
      const own = [...words.children].reduce((sum, el) => sum + el.getBoundingClientRect().height, 0)
      const gaps = px(getComputedStyle(words).rowGap) * Math.max(0, words.children.length - 1)
      const above = px(getComputedStyle(shell.firstElementChild!).minHeight) + UNDER
      const needed =
        above + own + gaps + UNDER + button.getBoundingClientRect().bottom - mark.getBoundingClientRect().bottom
      if (needed > inView) shell.setAttribute('data-low', '')
      // (A step that needs less does not bring it back: it would come and go from step to step.)
      else if (higher) shell.removeAttribute('data-low')
    }
    const settled = (e: TransitionEvent) => {
      if (e.target !== shell || keyboard()) return
      rest = px(getComputedStyle(shell).borderBottomWidth)
      look()
    }
    look()
    const marks = new MutationObserver(look)
    marks.observe(root, { attributes: true, attributeFilter: ['style', 'data-keyboard'] })
    const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(look)
    const card = shell.querySelector('[data-slot="auth-card"]')
    if (card) sized?.observe(card)
    window.addEventListener('resize', look)
    shell.addEventListener('transitionend', settled)
    return () => {
      marks.disconnect()
      sized?.disconnect()
      window.removeEventListener('resize', look)
      shell.removeEventListener('transitionend', settled)
    }
  }, [shellRef])
}
