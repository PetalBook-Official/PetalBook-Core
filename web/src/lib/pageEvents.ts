import type { Page } from '@/api/types'
import type { HeaderChange } from '@/editor/saveController'

// A page saved in this tab by something other than its editor (the icon picker, the cover picker), with what that
// save changed in its header: the editor open on it takes those keys and the new file as its base at once, rather than
// meeting it at its next save as a change made elsewhere.
const target = new EventTarget()

type Saved = { space: string; page: Page; change: HeaderChange }

export function announcePageSaved(space: string, page: Page, change: HeaderChange) {
  target.dispatchEvent(new CustomEvent<Saved>('saved', { detail: { space, page, change } }))
}

export function onPageSaved(fn: (space: string, page: Page, change: HeaderChange) => void): () => void {
  const listener = (e: Event) => {
    const { space, page, change } = (e as CustomEvent<Saved>).detail
    fn(space, page, change)
  }
  target.addEventListener('saved', listener)
  return () => target.removeEventListener('saved', listener)
}
