// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ThemeToggle } from '@/components/layout/ThemeToggle'
import { t } from '@/i18n'
import { appColors } from '@/lib/appColors'
import type { PaletteId } from '@/lib/palettes'
import { useTheme } from './theme'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'

beforeAll(installDomShims)
beforeEach(() => {
  localStorage.clear()
  document.documentElement.removeAttribute('data-palette')
  vi.resetModules()
})
afterEach(() => vi.restoreAllMocks())

describe('the palette', () => {
  it('is applied as this module loads, before anything renders', async () => {
    localStorage.setItem('pb.palette', 'gruvbox')
    await import('./theme')
    expect(document.documentElement.getAttribute('data-palette')).toBe('gruvbox')
  })

  it('the default is no attribute at all', async () => {
    const { applyPalette } = await import('./theme')
    applyPalette('nord')
    expect(document.documentElement.getAttribute('data-palette')).toBe('nord')
    applyPalette('default')
    expect(document.documentElement.hasAttribute('data-palette')).toBe(false)
  })

  it('ignores a stored value that is not a palette', async () => {
    localStorage.setItem('pb.palette', 'neon')
    const { storedPalette } = await import('./theme')
    expect(storedPalette()).toBe('default')
    expect(document.documentElement.hasAttribute('data-palette')).toBe(false)
  })

  it('survives storage that throws', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked')
    })
    const { storedPalette } = await import('./theme')
    expect(storedPalette()).toBe('default')
  })
})

describe('the small theme toggle', () => {
  let m: FxMounted | undefined
  afterEach(async () => {
    await m?.unmount()
  })
  it('opens with light, dark and system, and choosing one is remembered', async () => {
    m = await mount(<ThemeToggle />, { fixtures: true })
    await click(document.querySelector(`[aria-label="${t.theme.toggle}"]`))
    await settle(() => document.querySelectorAll('[role="menuitemradio"]').length === 3, 'menu')
    expect([...document.querySelectorAll('[role="menuitemradio"]')].map((e) => e.textContent?.trim())).toEqual([
      t.theme.light,
      t.theme.dark,
      t.theme.system,
    ])
    await click([...document.querySelectorAll('[role="menuitemradio"]')][1])
    expect(localStorage.getItem('theme')).toBe('dark')
  })
})

describe('in a shell', () => {
  // The shell keeps it, for what it draws before there is a page the next time.
  it.each(['light', 'dark', null])('tells the shell at the start what was chosen before: %s', async (chosen) => {
    if (chosen) localStorage.setItem('theme', chosen)
    const { installFakeShell } = await import('@/testing/fakeShell')
    const fake = installFakeShell({ calls: ['theme.set'] })
    const m = await mount(<ThemeToggle />, { fixtures: true })
    await settle(() => fake.calls.length > 0, 'told')
    expect(fake.calls).toEqual([{ name: 'theme.set', payload: { mode: chosen ?? 'system' } }])
    await m.unmount()
    fake.remove()
  })

  it('says nothing to a shell that cannot take it', async () => {
    const { installFakeShell } = await import('@/testing/fakeShell')
    const fake = installFakeShell({ calls: [] })
    const m = await mount(<ThemeToggle />, { fixtures: true })
    expect(fake.calls).toEqual([])
    await m.unmount()
    fake.remove()
  })

  it('tells the shell the chosen mode, at the start and on a change', async () => {
    const { installFakeShell } = await import('@/testing/fakeShell')
    const fake = installFakeShell({ calls: ['theme.set'] })
    const m = await mount(<ThemeToggle />, { fixtures: true })
    await click(document.querySelector(`[aria-label="${t.theme.toggle}"]`))
    await settle(() => document.querySelectorAll('[role="menuitemradio"]').length === 3, 'menu')
    await click([...document.querySelectorAll('[role="menuitemradio"]')][1])
    await settle(() => fake.calls.length === 2, 'told')
    expect(fake.calls.map((c) => c.payload)).toEqual([{ mode: 'system' }, { mode: 'dark' }])
    await m.unmount()
    fake.remove()
  })

  it('tells the shell the colors of the palette, at the start and as soon as another is chosen', async () => {
    localStorage.setItem('pb.palette', 'nord')
    const { installFakeShell } = await import('@/testing/fakeShell')
    const fake = installFakeShell({ calls: ['theme.colors'] })
    let choose: (id: PaletteId) => void = () => {}
    const Chooser = () => {
      choose = useTheme().setPalette
      return null
    }
    const m = await mount(<Chooser />, { fixtures: true })
    await act(async () => choose('gruvbox'))
    expect(fake.calls).toEqual(
      (['nord', 'gruvbox'] as const).map((id) => ({ name: 'theme.colors', payload: appColors(id) })),
    )
    await m.unmount()
    fake.remove()
  })
})
