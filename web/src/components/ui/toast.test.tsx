// @vitest-environment jsdom
import { act } from 'react'
// @ts-expect-error: a test runs in Node, whose types the app does not load
import { readFileSync, existsSync } from 'node:fs'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { Toaster } from '@/components/ui/sonner'
import { ThemeProvider } from '@/providers/theme'
import { installDomShims, settle } from '@/testing/harness'
import { createRoot, type Root } from 'react-dom/client'

// The notices (ui/sonner, toast.css): the app's own capsule, not sonner's box.

let host: HTMLDivElement
let root: Root
const width = window.innerWidth
beforeEach(() => installDomShims())
afterEach(async () => {
  await act(async () => void toast.dismiss())
  await act(async () => root?.unmount())
  host?.remove()
  document.body.innerHTML = ''
  Object.defineProperty(window, 'innerWidth', { value: width, configurable: true })
})

async function show(narrow = false) {
  if (narrow) {
    window.matchMedia = ((q: string) => ({
      matches: q.includes('max-width: 767px'),
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    })) as unknown as typeof window.matchMedia
  }
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  await act(async () =>
    root.render(
      <ThemeProvider>
        <Toaster />
      </ThemeProvider>,
    ),
  )
  await act(async () => {
    toast.success('Saved to the inbox', {
      action: { label: 'Open', onClick: () => {} },
      cancel: { label: 'Undo', onClick: () => {} },
      closeButton: true,
    })
  })
  await settle(() => document.querySelector('[data-sonner-toast]') !== null, 'the notice')
  return document.querySelector<HTMLElement>('[data-sonner-toast]')!
}

describe('a notice', () => {
  it('takes none of sonner’s look, and its buttons are 44 px to the touch without growing to the eye', async () => {
    const it = await show()
    expect(it.dataset.styled).toBe('false')
    for (const b of it.querySelectorAll('button')) expect(b.className, b.textContent ?? '').toContain('touch-hit')
    expect(it.querySelectorAll('button')).toHaveLength(3)
  })

  it('stands at the bottom right of a wide window', async () => {
    const it = await show()
    expect([it.dataset.yPosition, it.dataset.xPosition]).toEqual(['bottom', 'right'])
  })

  it('stands under the top bar of a phone', async () => {
    const it = await show(true)
    expect([it.dataset.yPosition, it.dataset.xPosition]).toEqual(['top', 'center'])
  })
})

describe('the look of a notice (toast.css)', () => {
  const css = (): string => {
    expect(existsSync('src/toast.css'), 'src/toast.css').toBe(true)
    return (readFileSync('src/toast.css', 'utf8') as string).replace(/\/\*[\s\S]*?\*\//g, '')
  }

  it('is part of the app’s style', () => {
    expect(readFileSync('src/index.css', 'utf8')).toContain('@import "./toast.css";')
  })

  it('is that of what floats: the ground, the line and shadow, the blur; a capsule of one line, 18 px of more', () => {
    expect(css()).toContain('var(--bar-ground)')
    expect(css()).toContain('box-shadow: var(--bar-shadow)')
    expect(css()).toMatch(/backdrop-filter: blur\(/)
    expect(css()).toContain('border-radius: 20px;')
    expect(css()).toContain('border-radius: 18px;')
  })

  it('keeps 16 px from the sides and 10 from the top bar, and clear of the safe areas', () => {
    expect(css()).toContain('top: calc(var(--view-top) + var(--topbar-h) + 10px')
    expect(css()).toContain('left: calc(16px + var(--safe-left))')
    expect(css()).toContain('right: calc(16px + var(--safe-right))')
    expect(css()).toContain('var(--keyboard) + 10px')
  })

  it('moves in 150 to 250 ms, and not at all for a person who asked for that', () => {
    expect(css()).toContain('@media (prefers-reduced-motion: no-preference)')
    // The app's own durations (motion.css: 150 to 250 ms), and no number of its own.
    expect(css()).toContain('var(--transition-duration-base)')
    expect(css()).not.toMatch(/[\d.]m?s\b/)
  })
})
