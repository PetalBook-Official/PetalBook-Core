// Runs in every test file (vite.config.ts, test.setupFiles).

import { afterAll, beforeEach } from 'vitest'
import { connection, wire } from '@/api/exchange'
import { limits } from '@/api/limits'
import { writeIds } from '@/api/writeIds'
import { pace } from '@/lib/connection'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { destroyEditors } from './editors'
import { installFakeXhr } from './fakeXhr'
import { settleToasts } from './toasts'

// A dialog closed by unmounting leaves a copy for its exit animation; tests would find it with their queries.
exitGhostSwitch.off = true
// A refusal a test makes with a 5xx is what the page shows, at once.
limits.serverError = null
// A connection a test breaks is broken at once, and a test may hold back as many reads as it likes.
Object.assign(pace, { between: 0, background: 0 })
wire.readsAtOnce = () => Infinity

// What is large goes out over XMLHttpRequest: here to whatever stands in for fetch.
installFakeXhr()

beforeEach(() => {
  writeIds.clear()
  // What the test before left of the connection.
  connection.heard(null, 0)
})
afterAll(destroyEditors)
afterAll(settleToasts)

// jsdom answers media queries itself, for a window of 1024 by 768. A test says what the screen is where it matters, and
// one that does not gets the stand-in of installDomShims, to which no query applies. Nor does a pointer that a test
// makes up exist for jsdom, which refuses to capture it.
if (typeof window !== 'undefined') {
  delete (window as { matchMedia?: unknown }).matchMedia
  for (const name of ['setPointerCapture', 'releasePointerCapture', 'hasPointerCapture'])
    delete (Element.prototype as unknown as Record<string, unknown>)[name]
}
