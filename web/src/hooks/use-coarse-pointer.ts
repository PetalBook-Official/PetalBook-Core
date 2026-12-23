import { useSyncExternalStore } from 'react'

// A screen that is mainly touched.
const query = '(pointer: coarse)'

const media = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query) : null

function subscribe(onChange: () => void) {
  const mql = media()
  mql?.addEventListener('change', onChange)
  return () => mql?.removeEventListener('change', onChange)
}

export function useCoarsePointer() {
  return useSyncExternalStore(
    subscribe,
    () => media()?.matches ?? false,
    () => false,
  )
}
