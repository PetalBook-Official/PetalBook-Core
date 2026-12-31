// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SaveSnapshot } from '@/editor/saveController'
import { QUIET_MS, TRYING_MS, useAskedRetry, useCalmSave } from './useCalmSave'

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

  it('has no old failure from the first store that went through, however long the typing goes on', async () => {
    const w = await watch()
    await w.to(offline)
    for (const state of ['dirty', 'storing', 'drafted', 'dirty'] as const) await w.to({ state })
    expect(w.shown().state).toBe('dirty')
    // Also where the text was typed on while the store was out: the state goes from storing to dirty.
    await w.to(offline)
    for (const state of ['dirty', 'storing', 'dirty'] as const) await w.to({ state })
    expect(w.shown().state).toBe('dirty')
  })

  it.each(['dirty', 'drafted', 'saved'] as const)('leaves a settled conflict at once (%s)', async (state) => {
    const w = await watch()
    await w.to({ state: 'conflict' })
    await w.to({ state })
    expect(w.shown().state).toBe(state)
  })

  it('shows a conflict at once', async () => {
    const w = await watch({ state: 'storing' })
    await w.to({ state: 'conflict' })
    expect(w.shown().state).toBe('conflict')
  })
})

describe('a retry the person asked for', () => {
  async function asked() {
    let now!: { shown: SaveSnapshot; retrying: boolean; ask: () => void }
    function Probe({ snapshot }: { snapshot: SaveSnapshot }) {
      now = useAskedRetry(snapshot)
      return null
    }
    const root = createRoot(document.createElement('div'))
    const to = (snapshot: SaveSnapshot) =>
      act(async () => {
        root.render(createElement(Probe, { snapshot }))
      })
    await to({ state: 'saved' })
    await to(offline)
    return { to, ask: () => act(async () => now.ask()), now: () => now }
  }

  it('is running while the request is out, with the failure still shown', async () => {
    const w = await asked()
    expect(w.now().retrying).toBe(false)
    await w.ask()
    await w.to({ state: 'storing' })
    expect([w.now().retrying, w.now().shown.state]).toEqual([true, 'error'])
  })

  it('shows its success at once, and its failure', async () => {
    const w = await asked()
    await w.ask()
    await w.to({ state: 'storing' })
    await w.to({ state: 'drafted' })
    expect([w.now().retrying, w.now().shown.state]).toEqual([false, 'drafted'])
    await w.to(offline)
    await w.ask()
    await w.to({ state: 'committing' })
    await w.to({ ...offline })
    expect([w.now().retrying, w.now().shown.state]).toEqual([false, 'error'])
  })

  it('is over: the next autosave is not called a retry', async () => {
    const w = await asked()
    await w.ask()
    await w.to({ state: 'storing' })
    await w.to({ state: 'drafted' })
    await w.to({ state: 'storing' })
    expect(w.now().retrying).toBe(false)
  })
})

describe('a failure that is tried again by itself', () => {
  const failed = (again: SaveSnapshot['again']): SaveSnapshot => ({ state: 'error', error: new Error('500'), again })
  async function watchAll(safe = true) {
    let now!: ReturnType<typeof useAskedRetry>
    function Probe({ snapshot }: { snapshot: SaveSnapshot }) {
      now = useAskedRetry(snapshot, safe)
      return null
    }
    const root = createRoot(document.createElement('div'))
    const to = (snapshot: SaveSnapshot) => act(async () => root.render(createElement(Probe, { snapshot })))
    await to({ state: 'saved' })
    return { to, wait: (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms))), now: () => now }
  }

  it('is no news while it is short: the text is on its way', async () => {
    const w = await watchAll()
    for (const s of [{ state: 'dirty' }, { state: 'storing' }, failed('soon'), { state: 'storing' }, failed('soon')]) {
      await w.to(s as SaveSnapshot)
      await w.wait(2000)
      expect(['dirty', 'storing']).toContain(w.now().shown.state)
    }
    await w.to({ state: 'drafted' })
    await w.wait(QUIET_MS)
    expect(w.now().shown.state).toBe('drafted')
  })

  it('is said at once when nothing has the text but the page', async () => {
    const w = await watchAll(false)
    await w.to(failed('soon'))
    expect(w.now().shown.state).toBe('error')
  })

  it('stays as it is while tries that end at once come and go', async () => {
    const w = await watchAll()
    await w.to(failed('later'))
    for (let i = 0; i < 5; i++) {
      await w.to({ state: 'storing' })
      await w.wait(TRYING_MS - 100)
      expect([w.now().shown.again, w.now().trying]).toEqual(['later', false])
      await w.to(failed('later'))
      await w.wait(1000)
      expect([w.now().shown.again, w.now().trying]).toEqual(['later', false])
    }
  })

  it('says a try that takes longer, for a second at least', async () => {
    const w = await watchAll()
    await w.to(failed('later'))
    await w.to({ state: 'storing' })
    await w.wait(TRYING_MS)
    expect(w.now().trying).toBe(true)
    await w.to(failed('later'))
    await w.wait(QUIET_MS - 100)
    expect(w.now().trying).toBe(true)
    await w.wait(100)
    expect(w.now().trying).toBe(false)
  })
})
