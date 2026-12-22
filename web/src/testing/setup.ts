// Runs in every test file (vite.config.ts, test.setupFiles).

import { afterAll, beforeEach } from 'vitest'
import { limits } from '@/api/limits'
import { writeIds } from '@/api/writeIds'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { destroyEditors } from './editors'
import { installFakeXhr } from './fakeXhr'

// A dialog closed by unmounting leaves a copy for its exit animation; tests would find it with their queries.
exitGhostSwitch.off = true
// A refusal a test makes with a 5xx is what the page shows, at once.
limits.serverError = null

// What is large goes out over XMLHttpRequest: here to whatever stands in for fetch.
installFakeXhr()

beforeEach(() => writeIds.clear())
afterAll(destroyEditors)
