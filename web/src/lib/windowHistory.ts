// Whether the window's history has a page before and after this one (the Navigation API). Where the engine does not say,
// both may be tried: going nowhere does nothing.
import { useSyncExternalStore } from 'react'

interface Steps extends EventTarget {
  canGoBack: boolean
  canGoForward: boolean
}
const steps = () => (window as unknown as { navigation?: Steps }).navigation

// Every page opened, replaced or gone to makes this event, and nothing else changes what is before and after.
function subscribe(notify: () => void) {
  const nav = steps()
  nav?.addEventListener('currententrychange', notify)
  return () => nav?.removeEventListener('currententrychange', notify)
}

export function useWindowHistory() {
  return {
    canGoBack: useSyncExternalStore(subscribe, () => steps()?.canGoBack ?? true),
    canGoForward: useSyncExternalStore(subscribe, () => steps()?.canGoForward ?? true),
  }
}
