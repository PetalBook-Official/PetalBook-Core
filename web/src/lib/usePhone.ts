import { useSyncExternalStore } from 'react'

// A phone: narrower than Tailwind's `sm` (640px). Where the browser has no media queries (a test) it is not one.
const PHONE = '(max-width: 639px)'

const mql = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(PHONE) : null

export function usePhone(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const m = mql()
      m?.addEventListener('change', onChange)
      return () => m?.removeEventListener('change', onChange)
    },
    () => mql()?.matches ?? false,
    () => false,
  )
}
