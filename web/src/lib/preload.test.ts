// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement, type ComponentType } from 'react'
import { createRoot } from 'react-dom/client'

// The settings chunk is read before the click: when the app is idle, and when a pointer or the keyboard reaches a way in;
// never on a connection that saves data or is as slow as 2g.

const read = { times: 0 }

// The part is shown: its code is asked for.
async function ask(Part: ComponentType) {
  const root = createRoot(document.createElement('div'), { onUncaughtError: () => {} })
  await act(async () => root.render(createElement(Part)))
  await act(async () => root.unmount())
}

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
    expect(preload.SettingsRoute.ready()).toBeNull()
    preload.preloadSettings()
    await vi.waitFor(() => expect(preload.SettingsRoute.ready()).not.toBeNull())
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
    await ask(preload.SettingsRoute)
    expect(read.times).toBe(1)
  })

  it('reads on a good connection', async () => {
    setConnection({ saveData: false, effectiveType: '4g' })
    preload.preloadSettings()
    await vi.waitFor(() => expect(read.times).toBe(1))
  })
})

describe('reading the usual pages', () => {
  const usual = ['home', 'page', 'table', 'viewTools', 'settings'] as const
  let order: string[]
  let arrive: (() => void)[]
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    order = []
    arrive = []
    for (const name of [...usual, 'admin'] as const)
      vi.spyOn(preload.chunks as Record<string, () => Promise<unknown>>, name).mockImplementation(() => {
        order.push(name)
        return new Promise<never>((r) => arrive.push(() => r({ default: () => null } as never)))
      })
  })
  const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)

  it('reads one after the other, and never the administration', async () => {
    preload.readUsualWhenIdle()
    expect(order).toEqual([])
    for (let n = 1; n <= usual.length; n++) {
      await pass(6000)
      expect(order).toEqual(usual.slice(0, n))
      arrive.at(-1)!()
    }
    await pass(20_000)
    expect(order).toEqual(usual)
  })

  it('waits for the first page, and while the person types', async () => {
    const wait = document.body.appendChild(document.createElement('span'))
    wait.dataset.slot = 'code-wait'
    const stop = preload.readUsualWhenIdle()
    await pass(6000)
    expect(order).toEqual([])
    wait.remove()
    for (let i = 0; i < 20; i++) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }))
      await pass(500)
    }
    expect(order).toEqual([])
    await pass(4000)
    expect(order).toEqual(['home'])
    stop()
    arrive[0]!()
    await pass(20_000)
    expect(order).toEqual(['home'])
  })

  it.each([{ saveData: true }, { effectiveType: '2g' }])('reads nothing on a connection like %o', async (c) => {
    setConnection(c)
    preload.readUsualWhenIdle()
    await pass(20_000)
    expect(order).toEqual([])
  })

  it('in an app reads the settings only, as before', async () => {
    vi.stubGlobal('petalbookShell', { bridge: 1, platform: 'ios', calls: [], events: [], call: vi.fn(), on: vi.fn() })
    preload.readUsualWhenIdle()
    await pass(6000)
    arrive[0]!()
    await pass(20_000)
    expect(order).toEqual(['settings'])
    vi.unstubAllGlobals()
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
    await vi.waitFor(() => expect(preload.AdminRoute.ready()).not.toBeNull())
    expect(admin.times).toBe(1)
  })

  it('reads nothing on a connection that saves data, until it is asked for', async () => {
    setConnection({ saveData: true })
    preload.adminPreload.onPointerEnter()
    preload.preloadAdmin()
    await Promise.resolve()
    expect(admin.times).toBe(0)
    await ask(preload.AdminRoute)
    expect(admin.times).toBe(1)
  })

  it('reads nothing while the browser is offline', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    preload.preloadAdmin()
    await Promise.resolve()
    expect(admin.times).toBe(0)
    online.mockRestore()
  })

  it('does not reload the page for a read that failed, whoever listens for it', async () => {
    const stale = await import('./staleChunk')
    const reload = vi.fn()
    stale.env.reload = reload
    stale.env.served = () => Promise.resolve(true)
    stale.installStaleChunkHandler()
    const fail = () =>
      Promise.resolve().then(() => {
        const error = new TypeError('Failed to fetch dynamically imported module: http://x/assets/A-1.js')
        const event = Object.assign(new Event('vite:preloadError', { cancelable: true }), { payload: error })
        window.dispatchEvent(event)
        if (!event.defaultPrevented) throw error
      })
    vi.mocked(preload.chunks.admin).mockImplementation(fail as never)
    vi.mocked(preload.chunks.settings).mockImplementation(fail as never)
    preload.preloadAdmin()
    preload.preloadSettings()
    await new Promise((r) => setTimeout(r, 20))
    expect(reload).not.toHaveBeenCalled()
    // Asked for, it is the only way to the page.
    await ask(preload.AdminRoute)
    await new Promise((r) => setTimeout(r, 20))
    expect(reload).toHaveBeenCalledTimes(1)
  })

  it('tries again after a read that failed', async () => {
    vi.mocked(preload.chunks.admin).mockImplementationOnce(() => Promise.reject(new Error('gone')) as never)
    preload.preloadAdmin()
    await new Promise((r) => setTimeout(r, 0))
    preload.preloadAdmin()
    await vi.waitFor(() => expect(preload.AdminRoute.ready()).not.toBeNull())
    expect(admin.times).toBe(1)
  })
})
