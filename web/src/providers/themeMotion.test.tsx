// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { ThemeProvider, useTheme } from './theme'

// The colors go from one theme to the other (docs/design/motion.md): the browser fades a picture of the old page over the
// new one. Here it is one that only writes down what it is asked for.

let root: Root
let host: HTMLElement
let less = false
let choose: ReturnType<typeof useTheme>

function Probe() {
  const theme = useTheme()
  useEffect(() => {
    choose = theme
  })
  return null
}

const live = () => document.documentElement.classList.contains('pb-theme')
// What the page looked like when each picture was taken, and the end of each motion.
let taken: string[] = []
let ends: (() => void)[] = []

beforeEach(async () => {
  less = false
  document.documentElement.className = ''
  taken = []
  ends = []
  Object.assign(document, {
    startViewTransition: (change: () => void) => {
      taken.push(document.documentElement.className)
      change()
      return { ready: Promise.resolve(), finished: new Promise<void>((end) => ends.push(end)) }
    },
  })
  exitGhostSwitch.off = false
  Object.assign(Element.prototype, { animate: () => ({}) })
  window.matchMedia = ((media: string) => ({
    matches: less && media.includes('reduced-motion'),
    media,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia
  localStorage.clear()
  host = document.createElement('div')
  root = createRoot(host)
  await act(async () =>
    root.render(
      <ThemeProvider>
        <Probe />
      </ThemeProvider>,
    ),
  )
})
afterEach(async () => {
  await act(async () => root.unmount())
  exitGhostSwitch.off = true
  delete (Element.prototype as { animate?: unknown }).animate
  delete (document as { startViewTransition?: unknown }).startViewTransition
})

describe('theme change', () => {
  it('is still when the page is first drawn', () => {
    expect(taken).toEqual([])
  })

  it('fades a picture of the old page over the new one, which is not in a picture itself', async () => {
    await act(async () => choose.setTheme('dark'))
    expect(taken).toEqual([''])
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(live()).toBe(true)
    await act(async () => ends[0]())
    expect(live()).toBe(false)
  })

  it('takes the picture of the next change from the page, though the last one still runs', async () => {
    await act(async () => choose.setTheme('dark'))
    await act(async () => choose.setTheme('light'))
    expect(taken).toEqual(['', 'dark'])
    // The end of the first is not the end of the second.
    await act(async () => ends[0]())
    expect(live()).toBe(true)
    await act(async () => ends[1]())
    expect(live()).toBe(false)
  })

  it('covers a change of palette', async () => {
    await act(async () => choose.setPalette('nord'))
    expect(taken).toHaveLength(1)
    expect(document.documentElement.dataset.palette).toBe('nord')
  })

  it('makes the change at once with less motion, and where the browser has no pictures', async () => {
    less = true
    await act(async () => choose.setTheme('dark'))
    expect(taken).toEqual([])
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    less = false
    delete (document as { startViewTransition?: unknown }).startViewTransition
    await act(async () => choose.setTheme('light'))
    expect(document.documentElement.classList.contains('dark')).toBe(false)
  })
})
