// The pages around the app (sign-in and its like) are laid out inside what the keyboard leaves in view (edges.css), so the
// system has no need to move them to show the field: a page would be seen to jump, and stop where the system likes.
import { useLayoutEffect, useState } from 'react'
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
