// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toast, Toaster } from 'sonner'
import { settleToasts } from './toasts'

// Every timer set while a test runs, until it fired or was cleared.
function trackTimers() {
  const waiting = new Set<unknown>()
  const set = globalThis.setTimeout
  const clear = globalThis.clearTimeout
  vi.stubGlobal('setTimeout', (fn: () => void, ms?: number) => {
    const id = set(() => {
      waiting.delete(id)
      fn()
    }, ms)
    waiting.add(id)
    return id
  })
  vi.stubGlobal('clearTimeout', (id: number) => {
    waiting.delete(id)
    clear(id)
  })
  return waiting
}

let root: Root
const mount = async () => {
  root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () => root.render(<Toaster />))
}
const pause = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))))
const shown = () => document.querySelectorAll('[data-sonner-toast]').length

afterEach(async () => {
  await act(async () => root.unmount())
  vi.unstubAllGlobals()
})

describe('the toasts of a test file that ends', () => {
  it('leave no timer behind when their Toaster was unmounted while one was going', async () => {
    await mount()
    const waiting = trackTimers()
    toast('Saved')
    await pause(50)
    expect(shown()).toBe(1)
    toast.dismiss()
    await pause(50)
    await act(async () => root.unmount())
    // The removal, which the unmount does not take back.
    expect(waiting.size).toBeGreaterThan(0)
    await settleToasts()
    expect(waiting.size).toBe(0)
  })

  it('are taken away where nobody unmounted the Toaster', async () => {
    await mount()
    const waiting = trackTimers()
    toast('Saved')
    await pause(50)
    expect(shown()).toBe(1)
    // As after the last test, where React draws by itself.
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false)
    await settleToasts()
    expect(shown()).toBe(0)
    expect(waiting.size).toBe(0)
  })
})
