import { useEffect, useState } from 'react'
import { MS } from '@/lib/motion'
import { exitGhostSwitch } from './exitGhost'

// A bar that floats at the bottom of the screen while the page scrolls under it (the actions on ticked rows, the save
// bar of a settings page). It is sticky inside its page, so it never covers what is below it, and keeps clear of the
// home indicator of a phone and of the bar at the bottom of its screen (--bottom-inset).
export const floatingBarClass =
  'pb-bar sticky bottom-[calc(var(--bottom-inset)+0.5rem)] md:bottom-[max(1rem,env(safe-area-inset-bottom))] z-30 mx-auto flex w-max max-w-full flex-wrap items-center justify-center gap-1.5 rounded-xl border bg-popover p-1.5 pl-3 text-popover-foreground shadow-lg ring-1 ring-foreground/5'

// How many bars are up: a toast is lifted above them (index.css), and only the last bar going away lets it down again.
let up = 0

// While a bar is shown a toast is lifted above it: it would cover the bar's buttons on a phone.
export function useFloatingBar(shown: boolean) {
  useEffect(() => {
    if (!shown) return
    up++
    document.documentElement.setAttribute('data-floating-bar', '')
    return () => {
      up--
      if (up <= 0) {
        up = 0
        document.documentElement.removeAttribute('data-floating-bar')
      }
    }
  }, [shown])
}

// How long a bar takes to go (index.css, .pb-bar): it is out of the page after that.
export const BAR_EXIT_MS = MS.fast

// A bar that fades in with a slight rise and out again (the motion is CSS, `.pb-bar` by `data-state`). Wanted, it is
// drawn open at once; no longer wanted, it stays `closed` for its exit and is then taken out of the page. While it goes
// it must be `inert` (nothing in it takes the focus or a click) and says what it said last: `last` is the content it was
// last wanted with. Where there is no motion (prefers-reduced-motion, and the unit tests) it is gone at once.
export function useBarPresence<T>(shown: boolean, content: T): { render: boolean; state: 'open' | 'closed'; last: T } {
  // What the bar last said while it was wanted (compared by value: the caller makes its content anew each time).
  const key = JSON.stringify(content)
  const [held, setHeld] = useState({ key, content })
  if (shown && held.key !== key) setHeld({ key, content })
  const [leaving, setLeaving] = useState(false)
  const still =
    exitGhostSwitch.off || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)
  // `leaving` is true from the moment the bar is no longer wanted until its exit ends.
  const [was, setWas] = useState(shown)
  if (was !== shown) {
    setWas(shown)
    setLeaving(!shown && !still)
  }
  useEffect(() => {
    if (!leaving) return
    const timer = setTimeout(() => setLeaving(false), BAR_EXIT_MS)
    return () => clearTimeout(timer)
  }, [leaving])
  return { render: shown || leaving, state: shown ? 'open' : 'closed', last: shown ? content : held.content }
}
