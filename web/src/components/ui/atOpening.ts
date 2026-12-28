import { useState } from 'react'

// What a menu offers, as it was when the menu was last opened (docs/design/motion.md, "What is laid over the page"):
// an answer that comes while it is open would move its entries under the pointer, so it waits for the next opening.
// Give the second to the menu's `onOpenChange`, and draw the entries from the first; also while it closes.
export function useAtOpening<T>(now: T): [T, (open: boolean) => void] {
  const [held, setHeld] = useState<{ value: T } | null>(null)
  return [held ? held.value : now, (open) => void (open && setHeld({ value: now }))]
}
