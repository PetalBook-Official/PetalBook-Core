// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { t } from '@/i18n'
import { click, installDomShims, settle } from '@/testing/harness'
import { bootApp } from '@/testing/shellApp'

beforeAll(installDomShims)
let app: Awaited<ReturnType<typeof bootApp>> | null = null
afterEach(async () => {
  await app?.stop()
  app = null
})

const buttons = () => [...document.querySelectorAll<HTMLElement>('[data-titlebar-menu]')]
const toggle = () => document.querySelector<HTMLElement>(`button[data-slot="sidebar-trigger"]`)
const ready = () =>
  settle(() => document.querySelector('[data-slot="topbar-title"], header[data-fold]') !== null, 'the page')
const popups = () => app!.fake!.calls.filter((c) => c.name === 'menu.popup')
// Where the one button is.
const where = () => {
  expect(buttons()).toHaveLength(1)
  const b = buttons()[0]
  return b.closest('[data-slot="sidebar-header"]') ? 'sidebar' : b.closest('header') ? 'topbar' : 'strip'
}
const key = (type: 'keydown' | 'keyup', init: KeyboardEventInit, at?: number) =>
  act(async () => {
    const e = new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init })
    if (at !== undefined) Object.defineProperty(e, 'timeStamp', { value: at })
    window.dispatchEvent(e)
  })
const altTap = async (between?: () => unknown, held = 100) => {
  await key('keydown', { key: 'Alt', altKey: true }, 1000)
  await between?.()
  await key('keyup', { key: 'Alt' }, 1000 + held)
}

describe('the menu button', () => {
  it('is one: in the sidebar while it is open, else in the top bar', async () => {
    app = await bootApp({ shell: {} })
    await ready()
    if (!document.querySelector('[data-slot="sidebar"][data-state="expanded"]')) await click(toggle())
    await settle(() => buttons().length === 1, 'the button')
    expect(where()).toBe('sidebar')
    await click(toggle())
    await settle(() => buttons()[0]?.closest('header') !== null, 'the bar has it')
    expect(where()).toBe('topbar')
  })

  it('is in the top bar while the sidebar is a drawer', async () => {
    app = await bootApp({ shell: {}, phone: true })
    await ready()
    await settle(() => buttons().length === 1, 'the button')
    expect(where()).toBe('topbar')
  })

  it('stands alone on a page with no row of its own, and opens the menu at its bottom left', async () => {
    app = await bootApp({ shell: {}, path: '/login', signIn: false })
    await settle(() => document.querySelector('[data-slot="auth-shell"]') !== null, 'sign-in')
    await settle(() => buttons().length === 1, 'the button')
    expect(where()).toBe('strip')
    const button = buttons()[0]
    button.getBoundingClientRect = () => ({ left: 12.4, bottom: 45.6 }) as DOMRect
    expect(button.getAttribute('aria-haspopup')).toBe('menu')
    expect(button.getAttribute('aria-label')).toBe(t.nav.menu)
    await click(button)
    expect(popups()).toEqual([{ name: 'menu.popup', payload: { x: 12, y: 46 } }])
    expect(button.getAttribute('aria-expanded')).toBe('true')
    await act(async () => app!.fake!.closeMenu())
    await settle(() => button.getAttribute('aria-expanded') === 'false', 'closed')
    // The click that closed the menu does not open it again.
    await click(button)
    expect(popups()).toHaveLength(1)
    const now = performance.now()
    vi.spyOn(performance, 'now').mockReturnValue(now + 1000)
    await click(button)
    expect(popups()).toHaveLength(2)
  })

  it('pressed with the mouse, it leaves the focus and the selection where they were', async () => {
    app = await bootApp({ shell: {}, path: '/login', signIn: false })
    await settle(() => buttons().length === 1 && document.querySelector('input') !== null, 'the button')
    const field = document.querySelector('input')!
    await act(async () => field.focus())
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true })
    await act(async () => void buttons()[0].dispatchEvent(down))
    // What a browser does on a press, the focus and the selection, is its default.
    expect(down.defaultPrevented).toBe(true)
    await click(buttons()[0])
    expect(document.activeElement).toBe(field)
    await act(async () => app!.fake!.closeMenu())
    expect(document.activeElement).toBe(field)
  })

  it('is not there where the shell has no menu to open, nor in a browser', async () => {
    app = await bootApp({ shell: { calls: ['titlebar.set'] } })
    await ready()
    expect(buttons()).toEqual([])
    await altTap()
    expect(app.fake!.calls.some((c) => c.name === 'menu.popup')).toBe(false)
  })

  it('is opened by a tap of Alt, and by nothing that only uses Alt', async () => {
    app = await bootApp({ shell: {}, path: '/login', signIn: false })
    await settle(() => buttons().length === 1, 'the button')
    await altTap(() => key('keydown', { key: 'Tab', altKey: true }))
    await altTap(() => act(async () => void window.dispatchEvent(new PointerEvent('pointerdown'))))
    await altTap(() => act(async () => void window.dispatchEvent(new Event('blur'))))
    await altTap(() => act(async () => void window.dispatchEvent(new Event('wheel'))))
    await altTap(undefined, 600)
    await key('keydown', { key: 'Alt', altKey: true, ctrlKey: true }, 1000)
    await key('keyup', { key: 'Alt' }, 1010)
    await key('keydown', { key: 'AltGraph' }, 1000)
    await key('keyup', { key: 'AltGraph' }, 1010)
    await key('keydown', { key: 'Alt', altKey: true, isComposing: true }, 1000)
    await key('keyup', { key: 'Alt' }, 1010)
    expect(popups()).toEqual([])
    await altTap()
    expect(popups()).toHaveLength(1)
  })
})
