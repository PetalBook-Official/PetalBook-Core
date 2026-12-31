import { createContext, useContext, useLayoutEffect, useRef } from 'react'

// What a page says right under its bar, whichever bar that is at the time: the loader's, and then the editor's in its
// place. The element is one and the same, and is moved from the one to the other, so that what is in it stays, and
// leaves with its motion. (Above the bar it would lie under the rows over the app and the window's own buttons, which
// only the bar leaves room for.)
export const UnderBarContext = createContext<HTMLElement | null>(null)

export function makeUnderBar(): HTMLElement {
  const el = document.createElement('div')
  el.dataset.slot = 'under-bar'
  return el
}

export function UnderBar() {
  const what = useContext(UnderBarContext)
  const place = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (what) place.current!.append(what)
  }, [what])
  return <div ref={place} className="shrink-0 print:hidden" />
}
