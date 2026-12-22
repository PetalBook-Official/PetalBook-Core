import { useCallback, useState } from 'react'

export interface Notice {
  text: string
  // How many times something was said: the same words again are a new message.
  attempt: number
  // Another try is on its way: the message is the last one's.
  stale: boolean
  say: (text: string) => void
  // Keeps what is said, dimmed, until the answer comes: `say` replaces it, `settle` takes it away if nothing was said.
  hold: () => void
  settle: () => void
}

// What a form says about its last try (components/auth/Field, FormNotice).
export function useNotice(initial = ''): Notice {
  const [now, set] = useState({ text: initial, attempt: 0, stale: false })
  const say = useCallback(
    (text: string) => set((p) => ({ text, attempt: text ? p.attempt + 1 : p.attempt, stale: false })),
    [],
  )
  const hold = useCallback(() => set((p) => (p.text ? { ...p, stale: true } : p)), [])
  const settle = useCallback(() => set((p) => (p.stale ? { ...p, text: '', stale: false } : p)), [])
  return { ...now, say, hold, settle }
}
