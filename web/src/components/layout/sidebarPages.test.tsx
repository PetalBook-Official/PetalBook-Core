// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { markSignedIn } from '@/api/client'
import { fixtureFetch } from '@/api/fixtures/fetch'
import type { FixtureData } from '@/api/fixtures/data/model'
import { addFolders } from '@/api/fixtures/data/scenes'
import { createFixtureServer } from '@/api/fixtures/server'
import { SIDEBAR_FOLDER_ENTRIES } from '@/lib/folderList'
import { t } from '@/i18n'
import { click, installDomShims, press, settle } from '@/testing/harness'

// The folder tree of the sidebar opens to show a folder's pages: read when it opens, at most ten entries, the page
// being read highlighted, what was opened remembered per space, and the keyboard of a tree.

beforeAll(installDomShims)

let host: HTMLElement | undefined
let root: Root | undefined
const realFetch = globalThis.fetch
let listings: string[] = []

beforeEach(() => {
  localStorage.clear()
  listings = []
})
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

function pageIn(d: FixtureData, folder: string, n: number) {
  const id = `01SB${folder.replace(/\W/g, '').toUpperCase().slice(0, 6).padEnd(6, 'X')}${String(n).padStart(4, '0')}`
  d.spaces[0].pages.push({
    id,
    folder,
    file: `Note ${n}.md`,
    meta: { id, title: `${folder || 'Top'} note ${String(n).padStart(2, '0')}`, created: '2026-11-20' },
    body: 'text\n',
    updated: Date.now() - n * 60_000,
  })
  return id
}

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
  const inner = fixtureFetch(fx)
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (/\/pages\?/.test(url) && /folder=/.test(url)) listings.push(decodeURIComponent(url))
    return inner(input, init)
  }) as typeof fetch
  const space = fx.data.spaces[0].info.id
  window.history.pushState({}, '', `/s/${space}/${path}`)
  const { default: App } = await import('@/App')
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root!.render(<App />))
  return { fx, space }
}

const tree = () => document.querySelector<HTMLElement>('[role="tree"]')
const folderLink = (name: string) =>
  [...(tree()?.querySelectorAll<HTMLAnchorElement>('a[data-tree-path]') ?? [])].find(
    (a) => a.querySelector('span.truncate')?.textContent === name,
  )
const itemOf = (name: string) => folderLink(name)?.closest<HTMLElement>('[role="treeitem"]')
const chevron = (name: string) => itemOf(name)?.querySelector<HTMLButtonElement>('button[aria-expanded]')
const pageLinks = (name: string) => [
  ...(itemOf(name)?.querySelectorAll<HTMLAnchorElement>('[role="group"] a[href*="/p/"]') ?? []),
]
const moreRow = (name: string) =>
  [...(itemOf(name)?.querySelectorAll<HTMLAnchorElement>('[role="group"] a') ?? [])].find((a) =>
    /^(\d+ more|更多 \d+ 项)$/.test(a.textContent ?? ''),
  )
// The reads the sidebar makes for the pages of an open folder (the folder page's order, with its pins).
const previews = () => listings.filter((u) => u.includes('pins=first'))

describe('a folder of the sidebar with pages', () => {
  it('reads no pages until it is opened, then once, and shows subfolders before pages', async () => {
    await boot((d) => {
      addFolders(d, 1, { each: 2 })
      for (let n = 1; n <= 3; n++) pageIn(d, 'Area 01', n)
    })
    await settle(() => folderLink('Area 01') !== undefined, 'the folder')
    expect(previews()).toHaveLength(0)
    expect(itemOf('Area 01')?.getAttribute('aria-expanded')).toBe('false')
    await click(chevron('Area 01'))
    await settle(() => pageLinks('Area 01').length === 3, 'the pages')
    expect(previews()).toHaveLength(1)
    expect(previews()[0]).toContain('folder=Area+01')
    expect(itemOf('Area 01')?.getAttribute('aria-expanded')).toBe('true')
    const rows = [...itemOf('Area 01')!.querySelectorAll('[role="group"] > li a')].map(
      (a) => a.querySelector('span.truncate')?.textContent,
    )
    expect(rows.slice(0, 2)).toEqual(['Sub 01', 'Sub 02'])
    expect(rows.slice(2)).toHaveLength(3)
    // The listing asks for no more than the cap and one more.
    expect(previews()[0]).toContain(`limit=${SIDEBAR_FOLDER_ENTRIES + 1}`)
    // Folding it keeps the pages out of the way, and opening it again uses what was read.
    await click(chevron('Area 01'))
    expect(pageLinks('Area 01')).toHaveLength(0)
    expect(itemOf('Area 01')?.getAttribute('aria-expanded')).toBe('false')
    await click(chevron('Area 01'))
    await settle(() => pageLinks('Area 01').length === 3, 'the pages again')
    expect(previews()).toHaveLength(1)
  })

  it('opens a page from its row, and the folder name still goes to the folder', async () => {
    const { space } = await boot((d) => {
      addFolders(d, 1, { each: 0 })
      pageIn(d, 'Area 01', 1)
    })
    await settle(() => folderLink('Area 01') !== undefined, 'the folder')
    expect(folderLink('Area 01')!.getAttribute('href')).toMatch(/\/f\/Area(%20| )01$/)
    await click(chevron('Area 01'))
    await settle(() => pageLinks('Area 01').length === 1, 'the page')
    expect(pageLinks('Area 01')[0].getAttribute('href')).toMatch(new RegExp(`/s/${space}/p/01SB`))
    expect(pageLinks('Area 01')[0].getAttribute('title')).toBe('Area 01 note 01')
  })

  it('shows at most ten entries, then "N more" linking to the folder page', async () => {
    await boot((d) => {
      addFolders(d, 1, { each: 3 })
      for (let n = 1; n <= 12; n++) pageIn(d, 'Area 01', n)
    })
    await settle(() => folderLink('Area 01') !== undefined, 'the folder')
    await click(chevron('Area 01'))
    await settle(() => pageLinks('Area 01').length > 0, 'the pages')
    // Three subfolders and seven pages are ten entries; five pages are left.
    expect(pageLinks('Area 01')).toHaveLength(SIDEBAR_FOLDER_ENTRIES - 3)
    const more = moreRow('Area 01')
    expect(more?.textContent).toBe(t.nav.moreItems(5))
    expect(more?.getAttribute('href')).toMatch(/\/f\/Area(%20| )01$/)
  })

  it('reads no pages when the subfolders fill the ten entries', async () => {
    await boot((d) => {
      addFolders(d, 1, { kids: [11] })
      pageIn(d, 'Area 01', 1)
    })
    await settle(() => folderLink('Area 01') !== undefined, 'the folder')
    await click(chevron('Area 01'))
    await settle(() => moreRow('Area 01') !== undefined, 'the more row')
    expect(previews()).toHaveLength(0)
    expect(moreRow('Area 01')?.textContent).toBe(t.nav.moreItems(2))
  })

  it('has a chevron on the top level when it has pages, and lists them', async () => {
    await boot((d) => {
      pageIn(d, '', 1)
      pageIn(d, '', 2)
    })
    await settle(() => tree()?.querySelector('a[data-tree-path=""]') != null, 'the top level')
    const topItem = tree()!.querySelector<HTMLElement>('[role="treeitem"]')!
    await click(topItem.querySelector('button[aria-expanded]'))
    await settle(() => topItem.querySelectorAll('[role="group"] a[href*="/p/"]').length === 2, 'the pages')
  })

  it('opens the folders of the page being read and highlights it', async () => {
    let id = ''
    await boot((d) => {
      addFolders(d, 1, { each: 1 })
      pageIn(d, 'Area 01', 1)
      id = pageIn(d, 'Area 01/Sub 01', 1)
    }, '')
    window.history.pushState({}, '', `${window.location.pathname}p/${id}`)
    await act(async () => window.dispatchEvent(new PopStateEvent('popstate')))
    await settle(
      () => document.querySelector('[role="tree"] a[aria-current="page"][href*="/p/"]') !== null,
      'the page row',
    )
    const current = document.querySelector<HTMLAnchorElement>('[role="tree"] a[aria-current="page"][href*="/p/"]')!
    expect(current.getAttribute('href')).toContain(id)
    expect(current.hasAttribute('data-active')).toBe(true)
    expect(itemOf('Area 01')?.getAttribute('aria-expanded')).toBe('true')
  })

  it('still shows the page being read when it is beyond the first ten, before the "more" row', async () => {
    let id = ''
    await boot((d) => {
      addFolders(d, 1, { each: 0 })
      for (let n = 1; n <= 11; n++) pageIn(d, 'Area 01', n)
      // The oldest, so the tenth entry is not it.
      id = pageIn(d, 'Area 01', 12)
    })
    window.history.pushState({}, '', `${window.location.pathname}p/${id}`)
    await act(async () => window.dispatchEvent(new PopStateEvent('popstate')))
    await settle(() => pageLinks('Area 01').length > 0, 'the pages')
    await settle(() => moreRow('Area 01') !== undefined, 'the more row')
    const links = pageLinks('Area 01')
    expect(links).toHaveLength(SIDEBAR_FOLDER_ENTRIES + 1)
    const current = links[links.length - 1]
    expect(current.getAttribute('aria-current')).toBe('page')
    expect(current.getAttribute('href')).toContain(id)
    expect(current.textContent).toBe('Area 01 note 12')
    // Ten and the page itself are shown; one is left.
    expect(moreRow('Area 01')?.textContent).toBe(t.nav.moreItems(1))
    const all = [...itemOf('Area 01')!.querySelectorAll('[role="group"] a')]
    expect(all[all.length - 2]).toBe(current)
  })

  it('remembers what was opened for this space, and forgets folders that are gone', async () => {
    const { space } = await boot((d) => {
      addFolders(d, 2, { each: 0 })
      pageIn(d, 'Area 01', 1)
      localStorage.setItem(
        `pb.folders.open.${d.spaces[0].info.id}`,
        JSON.stringify({ 'Gone/Away': true, 'Area 02': true }),
      )
    })
    await settle(() => folderLink('Area 01') !== undefined, 'the folders')
    await click(chevron('Area 01'))
    await settle(() => pageLinks('Area 01').length === 1, 'the page')
    const stored = JSON.parse(localStorage.getItem(`pb.folders.open.${space}`) ?? '{}')
    expect(stored).toEqual({ 'Area 01': true, 'Area 02': true })
    expect(Object.keys(localStorage).filter((k) => k.startsWith('pb.folders.open'))).toEqual([
      `pb.folders.open.${space}`,
    ])
  })

  it('starts opened the way it was left', async () => {
    await boot((d) => {
      addFolders(d, 1, { each: 0 })
      pageIn(d, 'Area 01', 1)
      localStorage.setItem(`pb.folders.open.${d.spaces[0].info.id}`, JSON.stringify({ 'Area 01': true }))
    })
    await settle(() => pageLinks('Area 01').length === 1, 'the page of the folder left open')
  })
})

describe('the keyboard of the tree', () => {
  const rowOf = (a: Element | null | undefined) => a as HTMLElement
  it('is a tree with levels in groups', async () => {
    await boot((d) => {
      addFolders(d, 1, { each: 1 })
      pageIn(d, 'Area 01', 1)
    })
    await settle(() => folderLink('Area 01') !== undefined, 'the folder')
    expect(tree()?.getAttribute('aria-label')).toBe(t.nav.folders)
    await click(chevron('Area 01'))
    await settle(() => pageLinks('Area 01').length === 1, 'the page')
    expect(itemOf('Area 01')?.querySelector(':scope > [role="group"]')).not.toBeNull()
  })

  it('opens with Right, steps in, goes down and up, closes with Left, and steps out', async () => {
    await boot((d) => {
      addFolders(d, 2, { each: 0 })
      pageIn(d, 'Area 01', 1)
    })
    await settle(() => folderLink('Area 01') !== undefined, 'the folder')
    const first = rowOf(folderLink('Area 01'))
    first.focus()
    await press(first, 'ArrowRight')
    await settle(() => pageLinks('Area 01').length === 1, 'the page')
    expect(itemOf('Area 01')?.getAttribute('aria-expanded')).toBe('true')
    // A second Right steps into the folder.
    await press(first, 'ArrowRight')
    const page = pageLinks('Area 01')[0]
    expect(document.activeElement).toBe(page)
    // Down goes to the next folder, Up back to the page.
    await press(page, 'ArrowDown')
    expect(document.activeElement).toBe(folderLink('Area 02'))
    await press(rowOf(folderLink('Area 02')), 'ArrowUp')
    expect(document.activeElement).toBe(page)
    // Left on a page steps out to its folder; Left on the open folder closes it.
    await press(page, 'ArrowLeft')
    expect(document.activeElement).toBe(first)
    await press(first, 'ArrowLeft')
    expect(itemOf('Area 01')?.getAttribute('aria-expanded')).toBe('false')
    expect(pageLinks('Area 01')).toHaveLength(0)
  })

  it('follows a page link on Enter (the link itself)', async () => {
    await boot((d) => {
      addFolders(d, 1, { each: 0 })
      pageIn(d, 'Area 01', 1)
    })
    await settle(() => folderLink('Area 01') !== undefined, 'the folder')
    await click(chevron('Area 01'))
    await settle(() => pageLinks('Area 01').length === 1, 'the page')
    // The page row is a real link, so Enter opens it; Up/Down never take Enter away from it.
    const link = pageLinks('Area 01')[0]
    expect(link.tagName).toBe('A')
    const down = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    link.dispatchEvent(down)
    expect(down.defaultPrevented).toBe(false)
  })
})
