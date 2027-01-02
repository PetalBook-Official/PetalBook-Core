// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { giveSpaceIcon } from '@/api/fixtures/data/avatars'
import { addSpaces } from '@/api/fixtures/data/scenes'
import type { FixtureData } from '@/api/fixtures/data/model'
import { t } from '@/i18n'
import { forgetPlaces } from '@/lib/navPlaces'
import { click, installDomShims, press, settle } from '@/testing/harness'
import { openApp, type PhoneApp } from '@/testing/phoneApp'

// The home of a space on a narrow window says which space it is in a capsule at the top left, and switches from there.

const level = vi.hoisted(() => vi.fn())
vi.mock('@/lib/pageMotion', async (actual) => {
  const real = await actual<typeof import('@/lib/pageMotion')>()
  return { ...real, goLevel: () => (level(), real.goLevel()) }
})

beforeAll(installDomShims)

let app: PhoneApp | undefined
beforeEach(() => {
  localStorage.clear()
  forgetPlaces()
  level.mockClear()
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
})
afterEach(async () => {
  await app?.close()
  app = undefined
  window.history.replaceState(null, '', '/')
})

const home =
  (path = '') =>
  (fx: { data: FixtureData }) =>
    `/s/${fx.data.spaces[0].info.id}${path}`
const capsule = () => document.querySelector<HTMLElement>('header [data-slot="space-capsule"]')
const logo = (root: ParentNode | null | undefined) => root?.querySelector('img[src="/favicon.svg"]') ?? null
const plain = (root: ParentNode | null | undefined) => root?.querySelector('[data-slot="space-plain"]') ?? null
const icon = (root: ParentNode | null | undefined) => root?.querySelector('[data-slot="space-icon"]') ?? null
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-slot="space-row"] [role="menuitemradio"]')]
const row = (name: string) => rows().find((r) => r.textContent!.includes(name))!
const shown = () => settle(() => capsule() !== null, 'the capsule')
async function openMenu() {
  await shown()
  await click(capsule())
  await settle(() => rows().length > 0, 'the menu')
}

// Two spaces: the first with an emoji, the second with none.
const two = (d: FixtureData) => {
  d.spaces.splice(1)
  addSpaces(d, 1, {})
  d.spaces[0].info.name = '我的笔记'
  d.spaces[1].info.name = 'Research'
  giveSpaceIcon(d, d.spaces[0].info.id, { emoji: '🌸' })
}

describe('the capsule', () => {
  it('stands at the start of the top bar with the icon, the name and what switches', async () => {
    app = await openApp(home(), { data: two })
    await shown()
    expect(capsule()!.closest('[data-slot="bar-title"]')).not.toBeNull()
    expect(capsule()!.textContent).toContain('我的笔记')
    expect(icon(capsule())!.textContent).toBe('🌸')
    expect(logo(capsule())).toBeNull()
    expect(capsule()!.getAttribute('aria-label')).toBe(t.fmt.labeled(t.spaces.switcher, '我的笔记'))
    expect(capsule()!.querySelector('.truncate')!.textContent).toBe('我的笔记')
    // The page says the name nowhere else.
    expect(document.querySelector('[data-slot="home"] [data-slot="space-name"]')).toBeNull()
    expect(document.querySelector('header [data-slot="bar-page-title"]')).toBeNull()
  })

  it('has the place of the drawer’s button on Home, which the other pages keep', async () => {
    const toggle = () => document.querySelector(`header [aria-label="${t.nav.toggleSidebar}"]`)
    app = await openApp(home(), { data: two })
    await shown()
    expect(toggle()).toBeNull()
    await app.close()
    app = await openApp(home('/recent'), { data: two })
    await settle(() => toggle() !== null, 'the drawer’s button')
    expect(capsule()).toBeNull()
  })

  it('has a plain book, not the logo, for a space with no icon', async () => {
    app = await openApp((fx) => `/s/${fx.data.spaces[1].info.id}`, { data: two })
    await shown()
    expect(plain(capsule())).not.toBeNull()
    expect(logo(capsule())).toBeNull()
    expect(capsule()!.textContent).not.toContain('R\u200b')
    expect(capsule()!.textContent!.replace('Research', '')).toBe('')
  })

  it('has the plain book where the picture cannot be loaded', async () => {
    app = await openApp(home(), {
      data: (d) => {
        two(d)
        giveSpaceIcon(d, d.spaces[0].info.id, 'picture')
      },
    })
    await settle(() => (icon(capsule()) as HTMLImageElement | null)?.tagName === 'IMG', 'the picture')
    await act(async () => void icon(capsule())!.dispatchEvent(new Event('error')))
    expect(icon(capsule())).toBeNull()
    expect(plain(capsule())).not.toBeNull()
    expect(logo(capsule())).toBeNull()
  })

  it('is not there from 768 px', async () => {
    app = await openApp(home(), { width: 768, data: two })
    await settle(() => document.querySelector('header h1') !== null, 'the title')
    expect(capsule()).toBeNull()
  })

  it('only names the space where there is nothing to switch to', async () => {
    app = await openApp(home(), { mode: 'single', data: two })
    await shown()
    expect(capsule()!.textContent).toContain('我的笔记')
    expect(capsule()!.matches('button, a')).toBe(false)
  })

  it('stands on the home of a space that is switched off', async () => {
    app = await openApp(home(), {
      data: (d) => {
        two(d)
        d.spaces[0].info.disabled = true
      },
    })
    await shown()
    expect(capsule()!.textContent).toContain('我的笔记')
  })

  it('stands on the home of a space that is archived, over the wait', async () => {
    app = await openApp(home(), {
      data: (d) => {
        two(d)
        d.spaces[0].info.storage = { cache: 'archived', assets: 'space', remote: null }
      },
    })
    await shown()
    await settle(() => document.querySelector('[role="status"]') !== null, 'the wait')
    expect(capsule()!.textContent).toContain('我的笔记')
  })
})

describe('its menu', () => {
  it('is the switcher’s, with the plain book in the rows of spaces with no icon', async () => {
    app = await openApp(home(), { data: two })
    await openMenu()
    expect(rows()).toHaveLength(2)
    expect(icon(row('我的笔记'))).not.toBeNull()
    expect(logo(row('我的笔记'))).toBeNull()
    expect(document.querySelectorAll('[data-slot="space-pin"]')).toHaveLength(2)
    const items = [...document.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent)
    expect(items).toContain(t.spaces.new)
    // It takes the height there is and scrolls inside, its list first.
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!
    expect(menu.className).toContain('flex-col')
  })

  // jsdom has no layout: what is checked is what makes the bar fold Share's word before the name is a sliver, and a
  // row's mark go to a second line rather than break by the letter.
  it('keeps room for a long name, in the capsule and in its row', async () => {
    app = await openApp(home(), {
      data: (d) => {
        two(d)
        d.spaces[1].info.name = 'Quarterly planning'
        d.spaces[1].info.disabled = true
      },
    })
    await openMenu()
    // The name is cut short where there is no room, and what is said about it stands under it.
    const name = row('Quarterly').querySelector('.truncate')!
    expect(name.parentElement!.className).toContain('flex-col')
    expect(row('Quarterly').textContent).toContain(t.spaces.disabledMark)
    await app.close()
    app = await openApp(home(), {
      data: (d) => {
        two(d)
        d.spaces[0].info.name = 'Quarterly planning'
      },
    })
    await shown()
    expect(capsule()!.querySelector('.truncate')!.className).toContain('min-w-[3em]')
  })

  it('gives the focus back to the capsule', async () => {
    app = await openApp(home(), { data: two })
    await openMenu()
    await press(document.activeElement as HTMLElement, 'Escape')
    await settle(() => rows().length === 0, 'the menu closing')
    await settle(() => document.activeElement === capsule(), 'the focus')
  })

  it('switches to the home of another space, level, with the focus on its capsule', async () => {
    app = await openApp(home(), { data: two })
    await openMenu()
    const other = app.fx.data.spaces[1].info.id
    await click(row('Research'))
    await settle(() => capsule()?.textContent?.includes('Research') === true, 'the other space')
    expect(window.location.pathname.replace(/\/$/, '')).toBe(`/s/${other}`)
    expect(level).toHaveBeenCalled()
    await settle(() => rows().length === 0, 'the menu closing')
    await settle(() => document.activeElement === capsule(), 'the focus')
    expect(document.body.textContent).not.toContain('我的笔记')
  })

  it('closes on the space in use', async () => {
    app = await openApp(home(), { data: two })
    await openMenu()
    await click(row('我的笔记'))
    await settle(() => rows().length === 0, 'the menu closing')
  })
})
