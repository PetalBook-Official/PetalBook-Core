import { afterEach, describe, expect, it } from 'vitest'
import { appTooOld, noteAnswer } from './appTooOld'

describe('an app that is too old', () => {
  const later = () => performance.now() + 1
  afterEach(() => noteAnswer('/spaces', later() + 1000))

  it('is known from the answer, and until something else of the server is answered', () => {
    const before = performance.now() - 1
    expect(appTooOld.get()).toBe(false)
    noteAnswer('/spaces', before, 'client_too_old')
    expect(appTooOld.get()).toBe(true)
    // Sent before the app knew its own version.
    noteAnswer('/spaces', before)
    expect(appTooOld.get()).toBe(true)
    for (const path of ['/meta', '/session', '/ping', '/logout', '/links/x/open', '/shared/s/p/state'])
      noteAnswer(path, later())
    expect(appTooOld.get()).toBe(true)
    noteAnswer('/shared', later())
    expect(appTooOld.get()).toBe(false)
  })
})
