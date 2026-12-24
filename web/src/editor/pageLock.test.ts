// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { alone, beat, hold, settled } from './pageLock'

// Without navigator.locks (an address without https, an old web view): notes in the storage. Those of a browser are its
// own; what is asked of them is tried in draftSender.test.tsx.

const keys = () => Object.keys(localStorage).filter((k) => k.startsWith('pb.lock.'))
beforeEach(() => {
  localStorage.clear()
  vi.useFakeTimers()
})
afterEach(() => void vi.useRealTimers())
const run = async <T>(p: Promise<T>, ms = 500) => {
  await vi.advanceTimersByTimeAsync(ms)
  return p
}

describe('a page among windows without locks', () => {
  it('is left to an open editor, and free when that is closed', async () => {
    const release = hold('page/a')
    const fn = vi.fn(async () => 1)
    expect(await run(alone('page/a', fn))).toBeNull()
    expect(await run(alone('page/b', fn))).toEqual({ value: 1 })
    release()
    expect(await run(alone('page/a', fn))).toEqual({ value: 1 })
    expect(keys()).toEqual([])
  })

  it('is had by one of two that begin at once', async () => {
    const fn = vi.fn(() => new Promise<number>((r) => setTimeout(() => r(1), 300)))
    const both = Promise.all([alone('page/a', fn), alone('page/a', fn)])
    expect((await run(both, 1000)).filter(Boolean)).toHaveLength(1)
    expect(fn).toHaveBeenCalledTimes(1)
  })

  it('is given up when an editor opens in the same moment', async () => {
    const fn = vi.fn(async () => 1)
    const sending = alone('page/a', fn)
    const release = hold('page/a')
    expect(await run(sending)).toBeNull()
    expect(fn).not.toHaveBeenCalled()
    release()
  })

  it('stays held for hours, also by a hidden window that runs once a minute', async () => {
    const every = beat.every
    beat.every = 60_000
    const release = hold('page/a')
    await vi.advanceTimersByTimeAsync(3 * 60 * 60_000)
    expect(await run(alone('page/a', async () => 1))).toBeNull()
    release()
    beat.every = every
  })

  it('is free some time after its window was killed', async () => {
    localStorage.setItem('pb.lock.page/a|open|dead', String(Date.now()))
    expect(await run(alone('page/a', async () => 1))).toBeNull()
    await vi.advanceTimersByTimeAsync(beat.stale)
    expect(await run(alone('page/a', async () => 1))).toEqual({ value: 1 })
    expect(keys()).toEqual([])
  })

  it('is let go when what was run fails', async () => {
    const failing = expect(alone('page/a', () => Promise.reject(new Error('no')))).rejects.toThrow('no')
    await vi.advanceTimersByTimeAsync(500)
    await failing
    expect(keys()).toEqual([])
  })

  it('is waited for by an editor that opens, not for ever', async () => {
    let done = false
    void alone('page/a', () => new Promise<void>((r) => setTimeout(r, 1000)))
    void settled('page/a').then(() => (done = true))
    await vi.advanceTimersByTimeAsync(700)
    expect(done).toBe(false)
    await vi.advanceTimersByTimeAsync(800)
    expect(done).toBe(true)
    localStorage.setItem('pb.lock.page/b|alone|stuck', String(Date.now()))
    done = false
    void settled('page/b').then(() => (done = true))
    await vi.advanceTimersByTimeAsync(4_100)
    expect(done).toBe(true)
  })
})
