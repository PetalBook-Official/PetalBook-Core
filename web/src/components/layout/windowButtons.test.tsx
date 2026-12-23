// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SidebarProvider } from '@/components/ui/sidebar'
import { t } from '@/i18n'
import { installTitleBar } from '@/lib/titleBar'
import { installDomShims } from '@/testing/harness'
import { installFakeShell } from '@/testing/fakeShell'
import { WindowButtons } from './WindowButtons'

beforeAll(installDomShims)

let undo: (() => void)[] = []
let root: Root
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null)
  const fake = installFakeShell({ controls: 'left' })
  undo = [installTitleBar(), fake.remove]
})
afterEach(async () => {
  await act(async () => root.unmount())
  undo.forEach((u) => u())
  document.body.innerHTML = ''
  delete (window as { navigation?: unknown }).navigation
  vi.restoreAllMocks()
})

// A stand-in for the Navigation API, which the test environment does not have.
function history(canGoBack: boolean, canGoForward: boolean) {
  const nav = Object.assign(new EventTarget(), { canGoBack, canGoForward })
  Object.defineProperty(window, 'navigation', { configurable: true, value: nav })
  return (back: boolean, forward: boolean) =>
    act(async () => {
      Object.assign(nav, { canGoBack: back, canGoForward: forward })
      nav.dispatchEvent(new Event('currententrychange'))
    })
}
async function draw() {
  const host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  await act(async () =>
    root.render(
      <MemoryRouter>
        <SidebarProvider open>
          <WindowButtons where="sidebar" />
        </SidebarProvider>
      </MemoryRouter>,
    ),
  )
}
const button = (label: string) => document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!
const off = () => [t.nav.back, t.nav.forward].map((l) => button(l).getAttribute('aria-disabled') === 'true')

describe('Back and Forward', () => {
  it('are off when there is nowhere to go, and follow the history', async () => {
    const go = vi.spyOn(window.history, 'go').mockImplementation(() => {})
    const move = history(false, false)
    await draw()
    expect(off()).toEqual([true, true])
    await act(async () => button(t.nav.back).click())
    expect(go).not.toHaveBeenCalled()
    await move(true, false)
    expect(off()).toEqual([false, true])
    await act(async () => button(t.nav.back).click())
    expect(go).toHaveBeenLastCalledWith(-1)
    await move(false, true)
    expect(off()).toEqual([true, false])
    await act(async () => button(t.nav.forward).click())
    expect(go).toHaveBeenLastCalledWith(1)
  })

  it('keep the focus when the last step is gone', async () => {
    const move = history(true, false)
    await draw()
    button(t.nav.back).focus()
    await move(false, true)
    expect(document.activeElement).toBe(button(t.nav.back))
  })

  it('can both be tried where the engine does not say', async () => {
    await draw()
    expect(off()).toEqual([false, false])
  })

  it.each([
    ['MacIntel', '⌘[', '⌘]'],
    ['Win32', 'Alt+←', 'Alt+→'],
    ['Linux x86_64', 'Alt+←', 'Alt+→'],
  ])('name the shortcut of the system (%s)', async (platform, back, forward) => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform)
    await draw()
    expect(button(t.nav.back).title).toBe(`${t.nav.back} (${back})`)
    expect(button(t.nav.forward).title).toBe(`${t.nav.forward} (${forward})`)
  })

  it('have the tap area of the buttons beside them', async () => {
    await draw()
    const all = [...document.querySelectorAll('[data-slot="window-buttons"] button')]
    expect(all).toHaveLength(4)
    for (const b of all) {
      expect(b.className).toMatch(/\btouch-hit\b/)
      expect(b.className).toMatch(/(^| )size-7( |$)/)
    }
  })
})
