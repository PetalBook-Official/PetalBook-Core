import { afterEach, beforeEach, describe, it, vi } from 'vitest'
import { ONLY, SCALE, runSequence } from './modelHarness'

// One slice of the model-based test (see modelHarness.ts). It has a file of its own
// so the test runner runs the slices side by side.
describe('model-based: random sequences against the in-memory server', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('holds them when the browser is killed and its storage comes back as it was some steps earlier', async () => {
    if (ONLY !== undefined) return
    for (let seed = 1_100_000; seed < 1_100_000 + Math.floor(1500 * SCALE); seed++)
      await runSequence(seed, { steps: 20, profile: 'crash' })
  }, 120_000)
})
