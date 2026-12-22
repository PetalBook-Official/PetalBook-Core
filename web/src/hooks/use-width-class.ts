import { useSyncExternalStore } from 'react'
import { PHONE_MAX, TABLET_MAX, type WidthClass } from '@/lib/sidebarMemory'

// The viewport's width class (phone, tablet, desktop): for what depends on the screen itself, as the sidebar's
// starting state does. What lives inside the page is decided by the width of its own container, not by this.
//
// The media queries answer it, not `window.innerWidth`: Chrome on a touch screen makes that as wide as content that is
// wider than the screen, and how wide the content is depends on the class (the sidebar beside it). The two went back
// and forth without end when a tablet was turned.
const phone = `(max-width: ${PHONE_MAX}px)`
const tablet = `(max-width: ${TABLET_MAX}px)`
const matches = (query: string) => window.matchMedia(query).matches

function subscribe(onChange: () => void) {
  const lists = [phone, tablet].map((q) => window.matchMedia(q))
  lists.forEach((l) => l.addEventListener('change', onChange))
  return () => lists.forEach((l) => l.removeEventListener('change', onChange))
}

export function useWidthClass(): WidthClass {
  return useSyncExternalStore(
    subscribe,
    () => (matches(phone) ? 'phone' : matches(tablet) ? 'tablet' : 'desktop'),
    () => 'desktop',
  )
}
