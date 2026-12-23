import { useSyncExternalStore } from 'react'

const MOBILE_BREAKPOINT = 768
const query = `(max-width: ${MOBILE_BREAKPOINT - 1}px)`

const subscribeTo = (q: string) => (onChange: () => void) => {
  const mql = window.matchMedia(q)
  mql.addEventListener('change', onChange)
  return () => mql.removeEventListener('change', onChange)
}
const subscribe = subscribeTo(query)

export function useIsMobile() {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  )
}

// A touch screen that narrow: a phone, or a folded one. (A window of a computer made narrow is not.)
const touchPhone = `(pointer: coarse) and ${query}`
const subscribeTouchPhone = subscribeTo(touchPhone)
export function useTouchPhone() {
  return useSyncExternalStore(
    subscribeTouchPhone,
    () => window.matchMedia(touchPhone).matches,
    () => false,
  )
}
