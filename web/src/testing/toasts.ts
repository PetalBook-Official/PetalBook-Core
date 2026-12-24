// Toasts a test file leaves behind. A toast that goes away is taken out of the list by a timer of sonner's that
// nothing clears, not even the unmount of its Toaster: one that fires after the file's jsdom is gone reads `window` and
// fails the whole run ("window is not defined"), although every test passed. So the file waits for them before it ends.

import { vi } from 'vitest'

// sonner's own time between a toast going and its removal is 200 ms.
const REMOVAL_MS = 250

// sonner puts its styles into the page when it is loaded: a file without them never had a toast.
const loaded = () =>
  typeof document !== 'undefined' &&
  [...document.querySelectorAll('style')].some((s) => s.textContent.includes('[data-sonner-toaster]'))

export async function settleToasts() {
  if (!loaded()) return
  // Not loaded here: importing it is the module the file used (or what the file put in its place).
  const { toast } = await import('sonner')
  if (!vi.isMockFunction(toast) && !toast.getHistory?.().length) return
  vi.useRealTimers()
  // Those still shown, by a Toaster nobody unmounted, would go on their own seconds later.
  toast.dismiss?.()
  await new Promise((done) => setTimeout(done, REMOVAL_MS / 5))
  await new Promise((done) => setTimeout(done, REMOVAL_MS))
}
