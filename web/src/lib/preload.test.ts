// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The settings chunk is read before the click: when the app is idle, and when a pointer or the keyboard reaches a way in;
// never on a connection that saves data or is as slow as 2g.

const read = { times: 0 }

const setConnection = (c: object | undefined) =>
  Object.defineProperty(navigator, 'connection', { value: c, configurable: true })

let preload: typeof import('./preload')
beforeEach(async () => {
  read.times = 0
  vi.resetModules()
  preload = await import('./preload')
  vi.spyOn(preload.chunks, 'settings').mockImplementation(() => {
    read.times++
    return Promise.resolve({ default: () => null }) as never
  })
})
afterEach(() => {
  setConnection(undefined)
  vi.useRealTimers()
  delete (window as { requestIdleCallback?: unknown }).requestIdleCallback
})

describe('preloading the settings', () => {
  it('reads nothing until asked', () => {
    expect(read.times).toBe(0)
  })

  it('reads on hover and on focus of a way in', async () => {
    preload.settingsPreload.onPointerEnter()
    await vi.waitFor(() => expect(read.times).toBe(1))
    // Once: a second hover and a focus find it read.
    preload.settingsPreload.onFocus()
    preload.settingsPreload.onPointerEnter()
    await Promise.resolve()
    expect(read.times).toBe(1)
  })

  it('hands the dialog over as it is once it is read, so it is drawn without a wait', async () => {
    expect(preload.settingsReady()).toBeNull()
    preload.preloadSettings()
    await vi.waitFor(() => expect(preload.settingsReady()).not.toBeNull())
  })

  it('reads when the browser is idle, with a timeout for it', async () => {
    const calls: { f: () => void; timeout?: number }[] = []
    ;(window as { requestIdleCallback?: unknown }).requestIdleCallback = (f: () => void, o?: { timeout: number }) =>
      calls.push({ f, timeout: o?.timeout })
    preload.preloadSettingsWhenIdle()
    expect(calls).toHaveLength(1)
    expect(calls[0].timeout).toBeGreaterThan(0)
    expect(read.times).toBe(0)
    calls[0].f()
    await vi.waitFor(() => expect(read.times).toBe(1))
  })

  it('without requestIdleCallback it waits a moment and reads', async () => {
    vi.useFakeTimers()
    preload.preloadSettingsWhenIdle()
    expect(read.times).toBe(0)
    await vi.advanceTimersByTimeAsync(5000)
    vi.useRealTimers()
    await vi.waitFor(() => expect(read.times).toBe(1))
  })

  it('a canceled wait reads nothing', async () => {
    vi.useFakeTimers()
    const cancel = preload.preloadSettingsWhenIdle()
    cancel()
    await vi.advanceTimersByTimeAsync(5000)
    expect(read.times).toBe(0)
  })

  it.each([
    ['saving data', { saveData: true, effectiveType: '4g' }],
    ['2g', { saveData: false, effectiveType: '2g' }],
    ['slow 2g', { effectiveType: 'slow-2g' }],
  ])('reads nothing on a connection that is %s', async (_, c) => {
    setConnection(c)
    preload.settingsPreload.onPointerEnter()
    preload.preloadSettings()
    await Promise.resolve()
    expect(read.times).toBe(0)
    // The click still gets it: the route's own read is not held back.
    await preload.loadSettings()
    expect(read.times).toBe(1)
  })

  it('reads on a good connection', async () => {
    setConnection({ saveData: false, effectiveType: '4g' })
    preload.preloadSettings()
    await vi.waitFor(() => expect(read.times).toBe(1))
  })
})

describe('reading the administration ahead', () => {
  const admin = { times: 0 }
  beforeEach(() => {
    admin.times = 0
    vi.spyOn(preload.chunks, 'admin').mockImplementation(() => {
      admin.times++
      return Promise.resolve({ default: () => null }) as never
    })
  })

  it('reads once when a pointer, a finger or the keyboard reaches a way in', async () => {
    expect(admin.times).toBe(0)
    preload.adminPreload.onPointerEnter()
    preload.adminPreload.onPointerDown()
    preload.adminPreload.onFocus()
    await vi.waitFor(() => expect(preload.adminReady()).not.toBeNull())
    expect(admin.times).toBe(1)
  })

  it('reads nothing on a connection that saves data, until it is asked for', async () => {
    setConnection({ saveData: true })
    preload.adminPreload.onPointerEnter()
    preload.preloadAdmin()
    await Promise.resolve()
    expect(admin.times).toBe(0)
    await preload.loadAdmin()
    expect(admin.times).toBe(1)
  })

  it('tries again after a read that failed', async () => {
    vi.mocked(preload.chunks.admin).mockImplementationOnce(() => Promise.reject(new Error('gone')) as never)
    preload.preloadAdmin()
    await new Promise((r) => setTimeout(r, 0))
    preload.preloadAdmin()
    await vi.waitFor(() => expect(preload.adminReady()).not.toBeNull())
    expect(admin.times).toBe(1)
  })
})
