// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { markSignedIn } from '@/api/client'
import { fixtureFetch } from '@/api/fixtures/fetch'
import { emptySpace, type FixtureData } from '@/api/fixtures/data/model'
import { addSpaces } from '@/api/fixtures/data/scenes'
import { createFixtureServer } from '@/api/fixtures/server'
import { t } from '@/i18n'
import { click, installDomShims, settle, type } from '@/testing/harness'

// The switcher of the engine of several spaces with many spaces: a search box, the pinned spaces in the order they were
// pinned, the last visited that are not pinned, and the page of all of them; with few, the list of all, as ever.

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
  vi.unstubAllGlobals()
  markSignedIn()
  root = host = undefined
  vi.resetModules()
})

async function boot(scene: (d: FixtureData) => void, path = '/') {
  const fx = createFixtureServer({
    now: () => Date.now(),
    mode: 'single',
    local: true,
    data: (d) => {
      d.spaces[0].info.name = 'My notes'
      scene(d)
    },
  })
  globalThis.fetch = fixtureFetch(fx)
  window.history.pushState({}, '', path)
  const { default: App } = await import('@/App')
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root!.render(<App />))
  return fx
}

const where = () => window.location.pathname.replace(/\/$/, '')
const trigger = () => document.querySelector<HTMLElement>(`button[aria-label^="${t.spaces.switcher}"]`)
const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"],[role="menuitemradio"]')]
const item = (label: string) => items().find((e) => e.textContent?.includes(label))
// The names in the rows, in order.
const rows = () =>
  [...document.querySelectorAll<HTMLElement>('[data-slot="space-row"]')].map(
    (r) => r.querySelector('[role="menuitemradio"] span.truncate')?.textContent ?? '',
  )
const search = () => document.querySelector<HTMLInputElement>('[data-slot="space-search"]')
const pin = (name: string) => document.querySelector<HTMLElement>(`[data-slot="space-pin"][aria-label$="“${name}”"]`)

async function openMenu() {
  await settle(() => trigger() !== null, 'the space switcher')
  await click(trigger())
  await settle(() => items().length > 0, 'the menu')
}

// Fourteen spaces: "My notes" (the one in use), Research, and twelve more. Space 04 and Space 01 are pinned (in that
// order); ten were visited at the minutes given, Space 09 the longest ago.
const many = (d: FixtureData) => {
  d.spaces.push(emptySpace({ id: '01FSRESEAR', name: 'Research' }))
  addSpaces(d, 12, {
    pinned: [3, 0],
    visits: [50, 20, 30, 5, 60, 70, 80, 90, 100, 110, null, null],
  })
}

describe('with ten spaces or fewer', () => {
  it('lists them all, with no search box and no page of all', async () => {
    await boot((d) => d.spaces.push(emptySpace({ id: '01FSRESEAR', name: 'Research' })))
    await openMenu()
    expect(rows()).toEqual(['My notes', 'Research'])
    expect(search()).toBeNull()
    expect(item(t.spaces.allSpaces)).toBeUndefined()
    // Each row has the pin.
    expect(pin('Research')).not.toBeNull()
  })

  it('lists ten of them all', async () => {
    await boot((d) => addSpaces(d, 9))
    await openMenu()
    expect(rows()).toHaveLength(10)
    expect(search()).toBeNull()
  })
})

describe('with more than ten', () => {
  it('has a search box, the pinned spaces in pin order, then the last visited that are not pinned, then All spaces', async () => {
    await boot(many)
    await openMenu()
    expect(search()).not.toBeNull()
    // Pinned: Space 04 was pinned before Space 01. Then eight at most that are not pinned: the space in use, then the
    // visited ones, the last visited first (Space 10, the 8th visited, does not fit).
    expect(rows()).toEqual([
      'Space 04',
      'Space 01',
      'My notes',
      'Space 02',
      'Space 03',
      'Space 05',
      'Space 06',
      'Space 07',
      'Space 08',
      'Space 09',
    ])
    expect(item('Space 10')).toBeUndefined()
    expect(item('Research')).toBeUndefined()
    expect(item(t.spaces.allSpaces)).toBeDefined()
  })

  it('opens the page of all spaces', async () => {
    await boot(many)
    await openMenu()
    await click(item(t.spaces.allSpaces))
    await settle(() => where() === '/spaces', 'the page of all spaces')
  })

  it('searches by name, with case and accents ignored, across all of them', async () => {
    await boot((d) => {
      many(d)
      d.spaces.push(emptySpace({ id: '01FSCAFE', name: 'Café notes' }))
    })
    await openMenu()
    await type(search()!, 'CAFE')
    await settle(() => rows().length === 1, 'the match')
    expect(rows()).toEqual(['Café notes'])
    await type(search()!, 'space 1')
    await settle(() => rows().length === 3, 'the matches')
    expect(rows().sort()).toEqual(['Space 10', 'Space 11', 'Space 12'])
    await type(search()!, 'zzz')
    await settle(() => rows().length === 0, 'no match')
    expect(document.body.textContent).toContain(t.spaces.noMatchSpaces)
    // The page of all of them stays one choice away.
    expect(item(t.spaces.allSpaces)).toBeDefined()
  })

  it('pins a space from its row, which moves it to the pinned ones, and unpins it', async () => {
    const fx = await boot(many)
    await openMenu()
    await click(pin('Space 05'))
    await settle(() => rows()[2] === 'Space 05', 'the new pin after the others')
    expect(rows().slice(0, 3)).toEqual(['Space 04', 'Space 01', 'Space 05'])
    expect(fx.requests.some((r) => r.method === 'PUT' && r.url === '/api/spaces/01FMANY005/pin')).toBe(true)
    // The menu stays open, so the next pin can be made.
    expect(search()).not.toBeNull()
    await click(pin('Space 04'))
    await settle(() => !rows().slice(0, 2).includes('Space 04'), 'the unpin')
    expect(fx.requests.some((r) => r.method === 'DELETE' && r.url === '/api/spaces/01FMANY004/pin')).toBe(true)
    expect(fx.data.spaces.find((s) => s.info.id === '01FMANY004')!.info.pinned).toBe(false)
  })
})
