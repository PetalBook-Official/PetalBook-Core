import { useLayoutEffect, useRef, type RefObject } from 'react'
import { useKeyboardOpen } from '@/hooks/use-visual-viewport'

// While the bar above a phone's keyboard is up, the editor's page is laid out inside what the keyboard leaves in
// view, and nothing of it is placed by script while the page scrolls.
//
// The page's shell (the top bar, the page, and the row for the bar at its end) is fixed to the top of the layout
// viewport and is exactly as tall as the visual viewport (`--vvh`, written only when that height changes: the
// keyboard opening or closing, the phone turning). The page scrolls inside it, in its own scroller, and the bar is
// the shell's last row, in the normal flow: the browser's own scrolling moves nothing of it. The document cannot
// scroll then (`html[data-keyboard-shell]` hides its overflow, and the shell is out of the flow); iOS still pans
// the visual viewport to show the cursor when the keyboard opens, and so does Chrome on Android, so a pan is put back
// at once (rare and cheap once the document cannot scroll).
//
// Off again the moment the bar goes (the keyboard closes, the editor loses the focus, the page can no longer be
// written, the page is left): the attributes go, and the document is scrolled to show what the scroller showed.
// Where there is no visual viewport there is no keyboard, and nothing is done.
//
// The shell is placed across the room the page has in the flow (its parent), or, given a `host` (the panel of a side
// peek), across that.

export const SHELL_ATTR = 'data-keyboard-shell'

// What is placed against the text by others (the bubble over a selection, a link's and an image's popover) looks again
// when the window scrolls. When the page scrolls in a scroller of its own and not in the window, they are told when
// that scroller scrolls instead, once a frame. Returns what stops it.
export function forwardScroll(scroller: HTMLElement): () => void {
  let told = 0
  const onScroll = () => {
    if (told) return
    told = requestAnimationFrame(() => {
      told = 0
      window.dispatchEvent(new Event('scroll'))
    })
  }
  scroller.addEventListener('scroll', onScroll, { passive: true })
  return () => {
    scroller.removeEventListener('scroll', onScroll)
    cancelAnimationFrame(told)
  }
}

export function useKeyboardShell(
  shellRef: RefObject<HTMLElement | null>,
  scrollerRef: RefObject<HTMLElement | null>,
  on: boolean,
  hostRef?: RefObject<HTMLElement | null>,
) {
  const keyboard = useKeyboardOpen()
  const wasOpen = useRef(keyboard)
  useLayoutEffect(() => {
    const shell = shellRef.current
    const scroller = scrollerRef.current
    const vv = typeof window === 'undefined' ? null : window.visualViewport
    if (!on || !shell || !scroller || !vv) return
    const root = document.documentElement

    // Across the page's width beside a sidebar (on a tablet): the place it has in the flow, or the panel it is in.
    // A `display: contents` wrapper has no box of its own: the nearest ancestor that has one is the place.
    let host = hostRef?.current ?? shell.parentElement ?? shell
    while (host.parentElement && getComputedStyle(host).display === 'contents') host = host.parentElement
    let left = NaN
    let width = NaN
    const place = () => {
      const r = host.getBoundingClientRect()
      if (r.left !== left) shell.style.setProperty('--kb-left', `${(left = r.left)}px`)
      if (r.width !== width) shell.style.setProperty('--kb-width', `${(width = r.width)}px`)
    }
    // (In the page's own pixels: a browser may zoom the page out for a moment while the phone turns.)
    const inView = () => (vv.scale === 1 ? vv.height : vv.height * vv.scale)
    let height = inView()
    const writeHeight = () => root.style.setProperty('--vvh', `${height}px`)

    // What is on the screen stays where it is: the top of the page, seen at `seen`, is put at the same place in the
    // scroller. iOS may pan as the keyboard opens, to show the cursor: that is left out, KeyboardBar shows the cursor's
    // line. With the keyboard up before (in the title, say) the pan is where the person is looking, and is kept.
    // (`scrollY` and the client coordinates have the pan in them on iOS, and not in every browser: only their sum is used.)
    const from = keyboard && !wasOpen.current ? vv.pageTop - vv.offsetTop : vv.pageTop
    const seen = scroller.getBoundingClientRect().top + window.scrollY - from
    // Back to the top of the shell. `scrollTo` also takes back the pan on iOS, but not in Chrome on Android, where only
    // showing an element does: that is asked for a frame later, if there still is one, and no more once it did not help.
    let looking = 0
    let stuck = false
    const toTop = () => {
      window.scrollTo(0, 0)
      if (looking || stuck) return
      looking = requestAnimationFrame(() => {
        looking = 0
        if (vv.offsetTop < 1 || vv.scale > 1.01) return
        stuck = true
        shell.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'instant' })
        stuck = vv.offsetTop >= 1
      })
    }
    place()
    writeHeight()
    shell.setAttribute(SHELL_ATTR, '')
    root.setAttribute(SHELL_ATTR, '')
    toTop()
    scroller.scrollTop = Math.max(0, scroller.getBoundingClientRect().top - seen)

    const onResize = () => {
      const now = inView()
      if (now !== height) {
        height = now
        writeHeight()
      }
      place()
    }
    // The only thing done while scrolling, and only when the document was moved after all. (Zoomed in with two
    // fingers, the person moves about in it.)
    const onScroll = () => {
      if (vv.scale > 1.01) return
      if (vv.offsetTop !== 0 || window.scrollY !== 0) toTop()
    }
    // The page's place can change with no resize of the window (a sidebar opening beside it).
    const sized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(place)
    sized?.observe(host)
    // The window no longer scrolls: what is placed against the text is told when the page does (forwardScroll).
    // Nothing of the shell or the bar is moved by this.
    const stopForwarding = forwardScroll(scroller)
    vv.addEventListener('resize', onResize)
    vv.addEventListener('scroll', onScroll)
    window.addEventListener('resize', onResize)
    return () => {
      sized?.disconnect()
      stopForwarding()
      cancelAnimationFrame(looking)
      vv.removeEventListener('resize', onResize)
      vv.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onResize)
      const shown = scroller.getBoundingClientRect().top - scroller.scrollTop
      shell.removeAttribute(SHELL_ATTR)
      root.removeAttribute(SHELL_ATTR)
      root.style.removeProperty('--vvh')
      shell.style.removeProperty('--kb-left')
      shell.style.removeProperty('--kb-width')
      // (A page that is being left has nothing to show.)
      if (scroller.isConnected) {
        const top = scroller.getBoundingClientRect().top + window.scrollY
        window.scrollTo(0, Math.max(0, top - shown))
      }
    }
  }, [shellRef, scrollerRef, on, hostRef, keyboard])
  // After the effect above, which asks how it was before.
  useLayoutEffect(() => {
    wasOpen.current = keyboard
  }, [keyboard])
}
