// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useWidthClass } from './use-width-class'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// A screen `screen` wide, whose media queries answer for it.
let screen = 0
const real = window.matchMedia
beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    get matches() {
      return screen <= Number(/max-width: (\d+)px/.exec(query)![1])
    },
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia
})
let unmount = () => {}
afterEach(() => {
  unmount()
  window.matchMedia = real
  vi.unstubAllGlobals()
})

async function answers(whenAnswered: (cls: string) => void = () => {}) {
  const said: string[] = []
  function Probe() {
    const cls = useWidthClass()
    said.push(cls)
    whenAnswered(cls)
    return null
  }
  const root = createRoot(document.createElement('div'))
  unmount = () => act(() => root.unmount())
  await act(async () => root.render(<Probe />))
  return said
}

describe('the width class', () => {
  it.each([
    ['phone', [320, 375, 767]],
    ['tablet', [768, 820, 1023]],
    ['desktop', [1024, 1280, 1440]],
  ])('is %s at %j', async (cls, widths) => {
    for (const width of widths) {
      screen = width
      vi.stubGlobal('innerWidth', width)
      expect((await answers()).at(-1)).toBe(cls)
      unmount()
      unmount = () => {}
    }
  })

  // Chrome on a tablet makes the window as wide as content that is wider than the screen. What is laid out by the class
  // changes how wide that is: an answer from the window's width went back and forth until React gave up.
  it('is that of the screen, whatever the width of what is on it', async () => {
    screen = 800
    vi.stubGlobal('innerWidth', 1280)
    const said = await answers((cls) => vi.stubGlobal('innerWidth', cls === 'desktop' ? 800 : 1280))
    expect(new Set(said)).toEqual(new Set(['tablet']))
  })
})
