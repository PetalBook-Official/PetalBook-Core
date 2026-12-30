// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { markSignedIn } from '@/api/client'
import { emptySpace, sharedSpace, type FixtureData } from '@/api/fixtures/data/model'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { addSpaces } from '@/api/fixtures/data/scenes'
import { fixtureFetch } from '@/api/fixtures/fetch'
import { createFixtureServer } from '@/api/fixtures/server'
import { t } from '@/i18n'
import { settingsItem, spaceSettingsItem } from '@/i18n/menuWords'
import { click, installDomShims, press, settle, type } from '@/testing/harness'

// What the space menu holds, from the top: the space in use, what is done with it, the other spaces.

beforeAll(installDomShims)

let host: HTMLElement | undefined
let root: Root | undefined
const realFetch = globalThis.fetch

beforeEach(() => localStorage.clear())
afterEach(async () => {
  if (root) await act(async () => root!.unmount())
  host?.remove()
  document.body.innerHTML = ''
  globalThis.fetch = realFetch
  markSignedIn()
  root = host = undefined
  vi.resetModules()
})

async function boot(scene: (d: FixtureData) => void, at = '/') {
  const fx = createFixtureServer({ now: () => Date.now(), mode: 'accounts', data: (d) => void scene(d) })
  globalThis.fetch = fixtureFetch(fx)
  await globalThis.fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: MOCK_ADMIN.username, password: MOCK_ADMIN.password }),
  })
  window.history.pushState({}, '', at)
  const { default: App } = await import('@/App')
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root!.render(<App />))
  return fx
}

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)
const menu = () => $('[data-menu="space"]')
const action = (key: string) => $(`[data-menu="space"] [data-action="${key}"]`)
const rows = () =>
  [...document.querySelectorAll('[data-slot="space-row"] [data-slot="menu-name"]')].map((e) => e.textContent)
const head = () => $('[data-slot="space-head"]')?.textContent ?? ''
const search = () => $<HTMLInputElement>('[data-slot="space-search"]')

async function open(name?: string) {
  const trigger = () => $('[data-slot="switcher"]')
  await settle(() => !!trigger() && (!name || !!trigger()!.textContent?.includes(name)), 'the switcher')
  await click(trigger())
  await settle(() => !!$('[data-slot="space-head"]'), 'the menu')
}

// The space in use is a shared one in which the person has `role`.
const shared = (role: 'owner' | 'editor' | 'viewer') => (d: FixtureData) => {
  d.spaces = []
  sharedSpace(d, role, '团队资料')
}

describe('with one space', () => {
  it('has the head, the buttons and New space, and no list', async () => {
    await boot(() => {})
    await open()
    expect(head()).toContain(t.spaces.personalSpace)
    expect($('[data-slot="space-row"]')).toBeNull()
    expect(search()).toBeNull()
    expect(action('all')).toBeNull()
    expect(action('new')).not.toBeNull()
    // Nobody else comes into a personal space: renaming stands where inviting would.
    expect(action('invite')).toBeNull()
    expect(action('rename')!.getAttribute('aria-label')).toBe(t.spaces.rename)
    expect(action('rename')!.getAttribute('aria-disabled')).not.toBe('true')
    expect(action('settings')!.textContent).toBe(settingsItem())
    expect(action('settings')!.getAttribute('aria-label')).toBe(spaceSettingsItem())
  })

  it('offers to add people in the place of renaming, to whoever may manage members, and opens the dialog', async () => {
    await boot(shared('owner'))
    await open('团队资料')
    expect(head()).toContain(t.spaces.youAre.owner)
    expect(action('rename')).toBeNull()
    // A shared space of the personal home: people are invited to it, as its settings say.
    expect(action('invite')!.textContent).toBe(t.spaces.invite)
    await click(action('invite'))
    await settle(() => !!$('[role="dialog"]'), 'the dialog')
  })

  it('keeps renaming, off, for a viewer', async () => {
    await boot(shared('viewer'))
    await open('团队资料')
    expect(head()).toContain(t.spaces.youAre.viewer)
    expect(action('invite')).toBeNull()
    expect(action('rename')!.getAttribute('aria-disabled')).toBe('true')
    expect(action('settings')!.getAttribute('aria-disabled')).not.toBe('true')
  })
})

describe('with a few spaces', () => {
  it('lists them, the one in use chosen, with a small line only where there is something to say', async () => {
    await boot((d) => {
      d.spaces.push(emptySpace({ id: '01FSOLD', name: 'Old', disabled: true }))
      d.spaces.push(emptySpace({ id: '01FSPLAIN', name: 'Plain' }))
    })
    await open()
    expect(rows()).toHaveLength(3)
    const chosen = document.querySelectorAll('[role="menuitemradio"][aria-checked="true"]')
    expect(chosen).toHaveLength(1)
    const row = (name: string) =>
      [...document.querySelectorAll('[role="menuitemradio"]')].find((r) => r.textContent?.includes(name))!
    expect(row('Old').textContent).toBe(`Old${t.spaces.disabledMark}`)
    expect(row('Plain').textContent).toBe('Plain')
    // Every space has a mark: the plain book where it has no icon of its own.
    expect(row('Plain').querySelector('[data-slot="space-plain"]')).not.toBeNull()
  })
})

describe('the rows', () => {
  it('have a gap between them, so the one in use and the one under the pointer are two', async () => {
    await boot((d) => void addSpaces(d, 3))
    await open()
    const last = $('[data-slot="space-row"]:last-child')!
    expect(last.parentElement!.className.split(' ')).toContain('gap-0.5')
    expect(action('new')!.parentElement!.className.split(' ')).toContain('gap-0.5')
  })
})

describe('with many spaces', () => {
  it('has the pinned and the recently opened under their headings, a search that marks what it found', async () => {
    await boot((d) => addSpaces(d, 14, { pinned: [1], visits: [null, null, 5] }))
    await open()
    const headings = [...menu()!.querySelectorAll('[data-slot="dropdown-menu-label"]')].map((e) => e.textContent)
    expect(headings).toEqual([t.spaces.pinnedMark, t.spaces.recentHead])
    expect(action('all')!.textContent).toContain('15')
    expect(search()!.placeholder).toBe(t.spaces.searchCount(15))
    await type(search()!, 'ace 1')
    await settle(() => rows().length === 5, 'the matches')
    expect([...menu()!.querySelectorAll('mark')].map((m) => m.textContent)).toEqual(Array(5).fill('ace 1'))
    expect(menu()!.querySelectorAll('[data-slot="dropdown-menu-label"]')).toHaveLength(0)
  })

  it('reaches the search and every button with the arrows, and keeps the letters typed in the search', async () => {
    await boot((d) => {
      addSpaces(d, 14)
    })
    await open()
    const at = () => document.activeElement as HTMLElement
    const down = async () => {
      await press(at(), 'ArrowDown')
    }
    await act(async () => action('settings')!.focus())
    await down()
    expect(at()).toBe(action('rename'))
    await press(at(), 'ArrowLeft')
    expect(at()).toBe(action('settings'))
    await press(at(), 'ArrowRight')
    expect(at()).toBe(action('rename'))
    await down()
    expect(at()).toBe(search())
    await press(at(), 's')
    expect(at()).toBe(search())
    await down()
    expect(at().getAttribute('role')).toBe('menuitemradio')
    await press(at(), 'ArrowUp')
    expect(at()).toBe(search())
    await press(at(), 'ArrowUp')
    expect(at()).toBe(action('rename'))
  })
})
