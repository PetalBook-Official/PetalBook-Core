// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SaveSnapshot } from '@/editor/saveController'
import { QUIET_MS, useCalmSave } from './useCalmSave'

// The icon keeps still while somebody types, and is late only in the safe direction.

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

async function watch(first: SaveSnapshot = { state: 'saved' }) {
  const host = document.createElement('div')
  const root = createRoot(host)
  const seen: string[] = []
  let shown = first
  function Probe({ snapshot }: { snapshot: SaveSnapshot }) {
    shown = useCalmSave(snapshot)
    return null
  }
  const to = (snapshot: SaveSnapshot) =>
    act(async () => {
      root.render(createElement(Probe, { snapshot }))
    })
  await to(first)
  return {
    to: async (snapshot: SaveSnapshot) => {
      await to(snapshot)
      seen.push(shown.state)
    },
    wait: async (ms: number) => {
      await act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
      seen.push(shown.state)
    },
    shown: () => shown,
    seen,
  }
}

const kind = (s: string) => (s === 'saved' || s === 'drafted' ? 'check' : s)
const offline: SaveSnapshot = { state: 'error', error: new Error('network') }

describe('the calm save state', () => {
  it('shows a page as it opens at once', async () => {
    expect((await watch({ state: 'drafted' })).shown().state).toBe('drafted')
  })

  it('shows one icon for ten seconds of typing with a store in between', async () => {
    const w = await watch()
    for (let i = 0; i < 4; i++) {
      await w.to({ state: 'dirty' })
      await w.wait(1500)
      await w.to({ state: 'storing' })
      await w.wait(300)
      await w.to({ state: 'drafted' })
      await w.wait(700)
    }
    expect(w.seen.every((s) => s === 'dirty' || s === 'storing')).toBe(true)
  })

  it('has the check after a quiet second', async () => {
    const w = await watch()
    await w.to({ state: 'dirty' })
    await w.to({ state: 'drafted' })
    await w.wait(QUIET_MS - 1)
    expect(kind(w.shown().state)).not.toBe('check')
    await w.wait(1)
    expect(w.shown().state).toBe('drafted')
  })

  it('goes from one saved state to the other at once', async () => {
    const w = await watch({ state: 'drafted' })
    await w.to({ state: 'saved' })
    expect(w.shown().state).toBe('saved')
  })

  it('keeps the failure while somebody types offline, until a save has gone through', async () => {
    const w = await watch()
    await w.to(offline)
    for (const state of ['dirty', 'storing'] as const) await w.to({ state })
    await w.to(offline)
    await w.to({ state: 'dirty' })
    await w.wait(5000)
    expect(w.seen.every((s) => s === 'error')).toBe(true)
    await w.to({ state: 'drafted' })
    await w.wait(QUIET_MS)
    expect(w.shown().state).toBe('drafted')
  })

  it('shows a conflict at once', async () => {
    const w = await watch({ state: 'storing' })
    await w.to({ state: 'conflict' })
    expect(w.shown().state).toBe('conflict')
  })
})
