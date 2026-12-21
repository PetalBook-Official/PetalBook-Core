// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { markSignedIn } from '@/api/client'
import { fixtureFetch } from '@/api/fixtures/fetch'
import type { FixtureData } from '@/api/fixtures/data/model'
import { addFolders } from '@/api/fixtures/data/scenes'
import { createFixtureServer } from '@/api/fixtures/server'
import { folderEntries, searchFolders } from '@/lib/folderList'
import { t } from '@/i18n'
import { click, installDomShims, settle, type } from '@/testing/harness'

// The folders of the sidebar are bounded (twelve, the one being viewed kept, "All folders" only when some are left out,
// ten entries under an open folder) and the page of all of them searches and shows 50 at a time.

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

// A space with only the folders of the scene; `path` is under the space ("f/Area 30", "folders").
async function boot(scene: (d: FixtureData) => void, path = '') {
  const fx = createFixtureServer({
    now: () => Date.now(),
    mode: 'single',
    local: true,
    data: (d) => {
      d.spaces[0].folders = ['']
      d.spaces[0].pages = []
      scene(d)
    },
  })
  globalThis.fetch = fixtureFetch(fx)
  window.history.pushState({}, '', `/s/${fx.data.spaces[0].info.id}/${path}`)
  const { default: App } = await import('@/App')
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root!.render(<App />))
  return fx
}

// The folders of the sidebar (the inbox has its own link).
const links = () =>
  [...document.querySelectorAll<HTMLAnchorElement>('[data-sidebar] a[href*="/f/"]')].filter((a) =>
    /^(Area|Sub|Café)/.test(a.querySelector('span.truncate')?.textContent ?? ''),
  )
const labels = () => links().map((a) => a.querySelector('span.truncate')?.textContent ?? '')
const allLink = (n: number) =>
  [...document.querySelectorAll<HTMLAnchorElement>('a')].find((a) => a.textContent === t.nav.allFoldersLink(n))
const moreLink = (n: number) =>
  [...document.querySelectorAll<HTMLAnchorElement>('a')].filter((a) => a.textContent === t.nav.moreItems(n))

describe('the sidebar', () => {
  it('lists twelve top-level folders and a link to all of them', async () => {
    await boot((d) => addFolders(d, 30, { each: 0 }))
    await settle(() => links().length > 0, 'the folders')
    expect(links()).toHaveLength(12)
    expect(labels()[0]).toBe('Area 01')
    expect(labels()[11]).toBe('Area 12')
    expect(allLink(30)).toBeDefined()
    expect(allLink(30)!.getAttribute('href')).toMatch(/\/folders$/)
    // No scroll area of its own around the list: the sidebar has the one.
    expect(links()[0].closest('[class*="max-h-"]')).toBeNull()
  })

  it('keeps the top folder of the one being viewed, even when it would be cut off', async () => {
    await boot((d) => addFolders(d, 30, { each: 0 }), 'f/Area 25')
    await settle(() => links().length > 0, 'the folders')
    expect(labels()).toHaveLength(13)
    expect(labels()[12]).toBe('Area 25')
    expect(allLink(30)).toBeDefined()
  })

  it('keeps the ancestor of a deep folder in view', async () => {
    await boot(
      (d) => addFolders(d, 30, { each: 0, kids: Object.assign(Array(30).fill(0), { 24: 3 }) }),
      'f/Area 25/Sub 02',
    )
    await settle(() => labels().includes('Sub 02'), 'the subfolder')
    expect(labels().filter((l) => l.startsWith('Area'))).toHaveLength(13)
    expect(labels()).toContain('Sub 02')
  })

  it('has no link to all folders when none is cut', async () => {
    await boot((d) => addFolders(d, 12, { each: 0 }))
    await settle(() => links().length > 0, 'the folders')
    expect(links()).toHaveLength(12)
    expect(allLink(12)).toBeUndefined()
    expect(document.body.textContent).not.toContain(t.nav.allFoldersLink(12))
  })

  it('lists ten subfolders of an open folder, then a "more" row to the folder', async () => {
    await boot((d) => addFolders(d, 3, { each: 0, kids: [15] }), 'f/Area 01')
    await settle(() => links().length > 0, 'the folders')
    const subs = labels().filter((l) => l.startsWith('Sub'))
    expect(subs).toHaveLength(10)
    const more = moreLink(5)
    expect(more).toHaveLength(1)
    expect(more[0].textContent).toBe(t.nav.moreItems(5))
    expect(more[0].getAttribute('href')).toMatch(/\/f\/Area%2001$|\/f\/Area 01$/)
    // The top level was not cut, so there is no link to all folders.
    expect(allLink(3 + 3 * 0 + 15 + 0)).toBeUndefined()
  })
})

describe('the page of all folders', () => {
  const rows = () => [...document.querySelectorAll<HTMLElement>('[data-slot="all-folders-row"]')]
  const search = () => document.querySelector<HTMLInputElement>(`input[aria-label="${t.allFolders.search}"]`)
  const more = () =>
    [...document.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) => b.textContent?.startsWith('Show') || b.textContent?.startsWith('再显示'),
    )

  it('lists 50 at a time and shows more on request', async () => {
    await boot((d) => addFolders(d, 60, { each: 1 }), 'folders')
    await settle(() => rows().length > 0, 'the list')
    expect(rows()).toHaveLength(50)
    expect(document.body.textContent).toContain(t.allFolders.summary(120))
    await click(more())
    await settle(() => rows().length === 100, 'the second page')
    await click(more())
    await settle(() => rows().length === 120, 'the last page')
    expect(more()).toBeUndefined()
  })

  it('searches the path with case and accents ignored, and starts again from the first page', async () => {
    await boot((d) => addFolders(d, 60, { each: 1, names: ['Café notes'] }), 'folders')
    await settle(() => rows().length === 50, 'the list')
    await type(search()!, 'CAFE')
    // The folder and its subfolder: the path is searched, not only the name.
    await settle(() => rows().length === 2, 'the matches')
    expect(rows().map((r) => r.querySelector('a')?.getAttribute('title'))).toEqual(['Café notes', 'Café notes/Sub 01'])
    await type(search()!, 'nothing like it')
    await settle(() => rows().length === 0, 'no match')
    expect(document.body.textContent).toContain(t.allFolders.noMatch)
  })

  it('has a link to each folder', async () => {
    await boot((d) => addFolders(d, 2, { each: 1 }), 'folders')
    await settle(() => rows().length > 0, 'the list')
    expect(rows()[1].querySelector('a')?.getAttribute('href')).toMatch(
      /\/f\/Area%2001%2FSub%2001$|\/f\/Area%2001\/Sub%2001$/,
    )
  })
})

describe('the entries of the page', () => {
  it('counts the pages in a folder and below it, leaves out the top, and orders as the tree', () => {
    const e = folderEntries([
      { path: '', pages: 9 },
      { path: 'b', pages: 1 },
      { path: 'a/x', pages: 2 },
      { path: 'a', pages: 3 },
    ])
    expect(e.map((x) => [x.path, x.total, x.depth, x.parent])).toEqual([
      ['a', 5, 0, ''],
      ['a/x', 2, 1, 'a'],
      ['b', 1, 0, ''],
    ])
    expect(searchFolders(e, 'X').map((x) => x.path)).toEqual(['a/x'])
  })
})
