// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { KEYBOARD_GONE_MS, KEYBOARD_TURN_MS, useKeyboardOpen } from './use-visual-viewport'

// The keyboard's state is a yes or no: what shows it is drawn again when it changes, not on every scroll of the
// visual viewport.

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const listeners = new Set<() => void>()
const vv = {
  height: 800,
  width: 375,
  offsetTop: 0,
  offsetLeft: 0,
  scale: 1,
  addEventListener: (_t: string, f: () => void) => void listeners.add(f),
  removeEventListener: (_t: string, f: () => void) => void listeners.delete(f),
}
Object.defineProperty(window, 'visualViewport', { value: vv, configurable: true })
const sizes = { inner: 800, client: 0 }
Object.defineProperty(window, 'innerHeight', { get: () => sizes.inner, configurable: true })
Object.defineProperty(document.documentElement, 'clientHeight', { get: () => sizes.client, configurable: true })

const change = (patch: Partial<typeof vv>) =>
  act(async () => {
    Object.assign(vv, patch)
    listeners.forEach((f) => f())
  })

const wait = (ms: number) => act(async () => void vi.advanceTimersByTime(ms))

let unmount: (() => void) | null = null
beforeEach(() => void vi.useFakeTimers())
afterEach(() => {
  unmount?.()
  unmount = null
  Object.assign(vv, { height: 800, width: 375, offsetTop: 0, scale: 1 })
  Object.assign(sizes, { inner: 800, client: 0 })
  vi.useRealTimers()
})

async function render(node: React.ReactNode) {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  await act(async () => root.render(node))
  unmount = () => {
    act(() => root.unmount())
    host.remove()
  }
}

describe('the keyboard as a yes or no', () => {
  it('draws again only when the keyboard comes or goes, not as the viewport scrolls or resizes', async () => {
    let renders = 0
    let open = false
    function Probe() {
      renders++
      open = useKeyboardOpen()
      return null
    }
    await render(<Probe />)
    const first = renders
    await change({ height: 400 })
    expect(open).toBe(true)
    expect(renders).toBe(first + 1)
    for (let i = 1; i <= 10; i++) await change({ offsetTop: i * 7, height: 400 - i })
    expect(renders).toBe(first + 1)
    await change({ height: 800, offsetTop: 0 })
    await wait(KEYBOARD_GONE_MS)
    expect(open).toBe(false)
    expect(renders).toBe(first + 2)
  })

  // Every answer it gave, one after the other.
  async function answers() {
    const said: boolean[] = []
    function Probe() {
      const open = useKeyboardOpen()
      if (said.at(-1) !== open) said.push(open)
      return null
    }
    await render(<Probe />)
    return said
  }

  // Measured in the app on an iPhone and in Safari: `innerHeight` shrinks with the keyboard, the root element does not.
  it.each([
    ['the app on an iPhone', { client: 874, inner: 565, height: 546 }],
    ['Safari on an iPhone', { client: 714, inner: 348, height: 348 }],
    ['Chrome on Android, which leaves both', { client: 800, inner: 800, height: 480 }],
  ])('sees the keyboard in %s', async (_, { client, inner, height }) => {
    Object.assign(sizes, { client, inner: client })
    vv.height = client
    const said = await answers()
    expect(said).toEqual([false])
    sizes.inner = inner
    await change({ height })
    expect(said).toEqual([false, true])
  })

  it('does not take the bars of a browser, or a row of keys of a hardware keyboard, for one', async () => {
    Object.assign(sizes, { client: 800, inner: 860 })
    vv.height = 860
    const said = await answers()
    await change({ height: 790 })
    expect(said).toEqual([false])
  })

  it('stays through a turn of the phone, while the keyboard is away for a moment', async () => {
    Object.assign(sizes, { client: 874, inner: 874 })
    vv.height = 874
    const said = await answers()
    await change({ height: 546 })
    // Away, still upright; then sideways, still away; then back, lower.
    await change({ height: 874 })
    await wait(KEYBOARD_GONE_MS - 50)
    Object.assign(sizes, { client: 402, inner: 402 })
    await change({ width: 874, height: 402 })
    await wait(KEYBOARD_TURN_MS - 50)
    await change({ height: 190 })
    await wait(5_000)
    expect(said).toEqual([false, true])
    // Turned with the keyboard gone for good: once, when that is sure.
    await change({ height: 402 })
    await wait(KEYBOARD_GONE_MS)
    expect(said).toEqual([false, true, false])
  })

  // The page laid out for the keyboard can measure differently. An answer read from the viewport each time it is asked
  // would go back and forth without end.
  it('does not answer to what the page measures between two events', async () => {
    Object.assign(sizes, { client: 800, inner: 1700 })
    const said: boolean[] = []
    function Probe() {
      const open = useKeyboardOpen()
      said.push(open)
      sizes.inner = open ? 800 : 1700
      return null
    }
    await render(<Probe />)
    await change({ height: 790 })
    expect(said.length).toBeLessThan(6)
    expect(said.at(-1)).toBe(true)
  })
})
