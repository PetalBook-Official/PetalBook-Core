// The pages around the app (sign-in and its like) are laid out inside what the keyboard leaves in view (edges.css), so the
// system has no need to move them to show the field: a page would be seen to jump, and stop where the system likes.
import { useLayoutEffect, useState, type RefObject } from 'react'
import { EASE, flow, motionOk } from './motion'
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

// --- rows that open under a button ----------------------------------------------

// Between the last row, or the pressed button, and the edge of what is in view.
const EDGE = 16

export interface PlaceHold {
  /** The rows open: `end` is where the last one will end, `button` where what was pressed begins (both as seen now). */
  open(end: number, button: number, motion: Animation | null): void
  /** They close: the page goes back to where it was, then everything is let go (`done`). */
  close(motion: Animation | null, done: () => void): void
  /** At once: another step, or a window of another size. */
  release(): void
}

/**
 * Rows that open in the card, under a button, open downwards: the room above the card is held as it is, so nothing goes up
 * for them, the button least of all. Where the room below is not enough, the page scrolls by what is missing, in step with
 * the motion that opens them; never so far that the button leaves the window. Once released, the card is in the middle
 * again. With a keyboard on the screen the room above is held already (useAuthPlace), and only the scrolling is done here.
 */
export function holdAuthPlace(shell: HTMLElement): PlaceHold {
  const above = shell.firstElementChild as HTMLElement
  const card = shell.querySelector<HTMLElement>('[data-slot="auth-card"]')
  const keyboard = px(document.documentElement.style.getPropertyValue('--keyboard'))
  // In a phone app the page scrolls in itself (useStillPage).
  const scroller = shell.hasAttribute('data-box') ? shell : (document.scrollingElement ?? document.documentElement)
  const origin = scroller.scrollTop
  const size = () => `${window.innerWidth} ${document.documentElement.clientHeight}`
  const at = (flex: string) => {
    above.style.transition = 'none'
    above.style.flex = flex
    void above.offsetHeight
    above.style.removeProperty('transition')
  }
  const flex = keyboard ? '' : `0 0 ${above.offsetHeight}px`
  if (flex) at(flex)
  // What the browser says for it, to know later that it is still ours.
  const held = above.style.flex
  let frame = 0
  let room: HTMLElement | null = null

  const still = () => {
    cancelAnimationFrame(frame)
    room?.remove()
    room = null
    shell.style.removeProperty('position')
  }
  // The page goes to `to`, as far along at every frame as the rows are.
  const scroll = (to: number, motion: Animation | null, done?: () => void) => {
    still()
    const from = scroller.scrollTop
    const end = () => {
      scroller.scrollTop = to
      still()
      done?.()
    }
    if (!motion) return end()
    // Room to scroll in from the first frame, before the rows have made it themselves; it moves nothing.
    if (Math.max(from, to) > 0) {
      room = document.createElement('div')
      room.setAttribute('aria-hidden', 'true')
      const height = Math.max(from, to) + scroller.clientHeight
      room.style.cssText = `position:absolute;left:0;top:${height - 1}px;width:1px;height:1px;pointer-events:none`
      shell.style.position = 'relative'
      shell.append(room)
    }
    const step = () => {
      const done = motion.effect?.getComputedTiming().progress
      if (motion.playState === 'finished' || done == null) return end()
      scroller.scrollTop = from + (to - from) * done
      frame = requestAnimationFrame(step)
    }
    step()
  }

  let before = size()
  const resized = () => {
    if (size() !== before) release()
    before = size()
  }
  window.addEventListener('resize', resized)
  function release() {
    still()
    window.removeEventListener('resize', resized)
    // (A keyboard that came meanwhile has its own say.)
    if (held && above.style.flex === held) at('')
  }

  return {
    open(end, button, motion) {
      const top = px(getComputedStyle(shell).borderTopWidth)
      const bottom = window.innerHeight - px(getComputedStyle(shell).borderBottomWidth)
      const more = Math.min(end + EDGE - bottom, button - top - EDGE)
      scroll(Math.max(origin, scroller.scrollTop + more), motion)
    },
    close(motion, done) {
      scroll(origin, motion, () => {
        // Something in the card got longer or shorter meanwhile (a message): it glides to the middle.
        const was = card?.getBoundingClientRect().top ?? 0
        release()
        const moved = was - (card?.getBoundingClientRect().top ?? 0)
        if (card && Math.abs(moved) > 0.5 && motionOk())
          flow(card, { transform: `translateY(${moved}px)` }, { ease: EASE.move })
        done()
      })
    },
    release,
  }
}
