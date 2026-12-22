// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useEffect } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { ThemeProvider, useTheme } from './theme'

// The colors move from one theme to the other (docs/design/motion.md): a class on <html> for as long as they do, and
// none for a person who asked for less motion, or when the page is first drawn.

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

const moving = () => document.documentElement.classList.contains('pb-theme')

beforeEach(async () => {
  less = false
  document.documentElement.className = ''
  vi.useFakeTimers()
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
  vi.useRealTimers()
})

describe('theme change', () => {
  it('is still when the page is first drawn', () => {
    expect(moving()).toBe(false)
  })

  it('lets the colors move, then takes the class away', async () => {
    await act(async () => choose.setTheme('dark'))
    expect(document.documentElement.classList.contains('dark')).toBe(true)
    expect(moving()).toBe(true)
    await act(async () => void vi.advanceTimersByTime(400))
    expect(moving()).toBe(false)
  })

  it('covers a change of palette', async () => {
    await act(async () => choose.setPalette('nord'))
    expect(moving()).toBe(true)
  })

  it('does nothing with less motion', async () => {
    less = true
    await act(async () => choose.setTheme('dark'))
    expect(moving()).toBe(false)
  })
})
