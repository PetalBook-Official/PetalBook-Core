import { useEffect } from 'react'

// A bar that floats at the bottom of the screen while the page scrolls under it (the actions on ticked rows, the save
// bar of a settings page). It is sticky inside its page, so it never covers what is below it, and keeps clear of the
// home indicator of a phone.
export const floatingBarClass =
  'sticky bottom-[max(1rem,env(safe-area-inset-bottom))] z-30 mx-auto flex w-max max-w-full flex-wrap items-center justify-center gap-1.5 rounded-xl border bg-popover p-1.5 pl-3 text-popover-foreground shadow-lg ring-1 ring-foreground/5'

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
