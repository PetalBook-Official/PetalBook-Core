import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Label } from './connectionLabel'
import { barPace, createOfflineBar, type Told } from './offlineBar'

let label: Label
let tell: () => void
let bar: ReturnType<typeof createOfflineBar>
const set = (next: Label) => {
  label = next
  tell()
}
beforeEach(() => {
  vi.useFakeTimers()
  label = null
  bar = createOfflineBar({
    get: () => label,
    subscribe: (fn) => {
      tell = fn
      return () => undefined
    },
  })
})
afterEach(() => void vi.useRealTimers())

it('comes with the label, and says for 2 seconds after it that the connection is back', () => {
  const seen: Told[] = []
  bar.subscribe(() => seen.push(bar.get()))
  set('away')
  set('slow')
  vi.advanceTimersByTime(barPace.back - 1)
  expect(bar.get()).toBe('back')
  vi.advanceTimersByTime(1)
  expect(seen).toEqual(['away', 'back', null])
})

it('stays when the connection goes again while it says that it is back', () => {
  set('away')
  set(null)
  vi.advanceTimersByTime(1_000)
  set('away')
  vi.advanceTimersByTime(60_000)
  expect(bar.get()).toBe('away')
})

it('does not come and go with a connection that does: the label says that, until it is away for 10 seconds', () => {
  set('away')
  // Not back: the label says "unstable".
  set('unstable')
  expect(bar.get()).toBeNull()
  for (let i = 0; i < 3; i++) {
    set('away')
    vi.advanceTimersByTime(barPace.wobble - 1)
    expect(bar.get()).toBe('wobble')
    set('unstable')
    vi.advanceTimersByTime(10_000)
    expect(bar.get()).toBeNull()
  }
  set('away')
  vi.advanceTimersByTime(barPace.wobble)
  expect(bar.get()).toBe('away')
})
