// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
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
const sizes = { inner: 800, client: 800 }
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
  Object.assign(sizes, { inner: 800, client: 800 })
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

  // Chrome on a phone or a tablet, as a page is opened: what is wider than the screen makes the window as large as the
  // whole of it for a moment (measured: 1027 by 2223 on a screen of 390 by 844), and no event tells of its end.
  it('takes no content wider than the screen for a keyboard, as it starts or later', async () => {
    Object.assign(sizes, { client: 844, inner: 2223 })
    Object.assign(vv, { height: 844, width: 390 })
    const said = await answers()
    sizes.inner = 844
    await wait(5_000)
    expect(said).toEqual([false])
    sizes.inner = 2223
    await change({ offsetTop: 1 })
    expect(said).toEqual([false])
    // The whole of it shown, smaller: more of the page is in view, with a keyboard as without.
    await change({ height: 2223, width: 1027, scale: 0.38 })
    expect(said).toEqual([false])
    await change({ height: 1359 })
    expect(said).toEqual([false, true])
  })

  it('stays while the page is zoomed in with two fingers, and zooming alone does not bring it', async () => {
    Object.assign(sizes, { client: 874, inner: 874 })
    vv.height = 874
    const said = await answers()
    await change({ height: 546.25, scale: 1.6 })
    await wait(5_000)
    expect(said).toEqual([false])
    await change({ height: 546, scale: 1 })
    await change({ height: 341.25, scale: 1.6 })
    await wait(5_000)
    expect(said).toEqual([false, true])
    // The keyboard goes while the page is still zoomed in.
    await change({ height: 546.25 })
    await wait(KEYBOARD_GONE_MS)
    expect(said).toEqual([false, true, false])
  })

  // The page laid out for the keyboard can measure differently. An answer read from the viewport each time it is asked
  // would go back and forth without end.
  it('does not answer to what the page measures between two events', async () => {
    Object.assign(sizes, { client: 1700, inner: 1700 })
    const said: boolean[] = []
    function Probe() {
      const open = useKeyboardOpen()
      said.push(open)
      sizes.client = open ? 800 : 1700
      return null
    }
    await render(<Probe />)
    await change({ height: 790 })
    expect(said.length).toBeLessThan(6)
    expect(said.at(-1)).toBe(true)
  })

  // An app whose web view gets shorter by the keyboard: both viewports shrink together, and only the shell can tell.
  // Measured on Android with WebView 113 and 133: 867 without the keyboard, 611 with it, in both.
  describe('told by a shell', () => {
    let fake: FakeShell | null = null
    afterEach(() => {
      unmount?.()
      unmount = null
      fake?.remove()
      fake = null
    })
    const tell = (bottom: number) => act(async () => fake!.emit('keyboard.frame', { bottom, duration: 0 }))
    const shorten = (height: number) => {
      Object.assign(sizes, { client: height, inner: height })
      return change({ height })
    }

    it('comes and goes with keyboard.frame, whichever is first, the event or the new size', async () => {
      fake = installFakeShell({ platform: 'android', calls: [], events: ['keyboard.frame'] })
      await shorten(867)
      const said = await answers()
      await tell(280)
      await shorten(611)
      expect(said).toEqual([false, true])
      await shorten(867)
      await wait(5_000)
      expect(said).toEqual([false, true])
      await tell(0)
      await wait(KEYBOARD_GONE_MS)
      expect(said).toEqual([false, true, false])
      await shorten(611)
      await tell(280)
      expect(said).toEqual([false, true, false, true])
    })

    it('stays while the keyboard is given another height, or is away for a moment', async () => {
      fake = installFakeShell({ platform: 'android', calls: [], events: ['keyboard.frame'] })
      const said = await answers()
      await tell(280)
      await tell(320)
      await tell(0)
      await wait(KEYBOARD_GONE_MS - 50)
      await tell(200)
      await wait(5_000)
      expect(said).toEqual([false, true])
    })

    it('takes a row of keys of a hardware keyboard for none', async () => {
      fake = installFakeShell({ platform: 'android', calls: [], events: ['keyboard.frame'] })
      const said = await answers()
      await tell(48)
      expect(said).toEqual([false])
    })

    // The shell says it again to whoever starts to listen: a page opened while the keyboard is up knows of it.
    it('is known to a page that is opened with the keyboard up, and forgotten when nobody listens', async () => {
      fake = installFakeShell({ platform: 'android', calls: [], events: ['keyboard.frame'] })
      let said = await answers()
      await tell(280)
      expect(said).toEqual([false, true])
      unmount!()
      said = await answers()
      expect(said.at(-1)).toBe(true)
      unmount!()
      await tell(0)
      said = await answers()
      expect(said).toEqual([false])
    })

    it('goes by the viewport alone where the shell does not send it', async () => {
      fake = installFakeShell({ platform: 'ios', calls: [], events: ['insets'] })
      const said = await answers()
      await tell(280)
      expect(said).toEqual([false])
      await change({ height: 480 })
      expect(said).toEqual([false, true])
    })
  })
})
