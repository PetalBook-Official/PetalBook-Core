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
import { QueryClient } from '@tanstack/react-query'
import { invalidateDraftLabels, invalidateListings, keys } from '@/api/hooks'
import { setOpen } from '@/lib/sidebarOpen'
import { byLabel, click, installDomShims, press, settle, type } from '@/testing/harness'

// The folder tree of the sidebar opens to show a folder's pages: read when it opens, at most ten entries, the page
// being read highlighted, what was opened remembered per space, and the keyboard of a tree.

beforeAll(() => {
  installDomShims()
  // The page editor, when a test opens a page.
  if (!Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList
    Range.prototype.getBoundingClientRect = () => new DOMRect()
  }
  document.elementFromPoint ??= () => null
})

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

const idOf = (folder: string, n: number) =>
  `01SB${folder.replace(/\W/g, '').toUpperCase().slice(0, 6).padEnd(6, 'X')}${String(n).padStart(4, '0')}`

function pageIn(d: FixtureData, folder: string, n: number) {
  const id = idOf(folder, n)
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
const itemOf = (name: string) => folderLink(name)?.closest<HTMLElement>('li')
const expandedOf = (name: string) => folderLink(name)?.getAttribute('aria-expanded')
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
    expect(expandedOf('Area 01')).toBe('false')
    await click(chevron('Area 01'))
    await settle(() => pageLinks('Area 01').length === 3, 'the pages')
    expect(previews()).toHaveLength(1)
    expect(previews()[0]).toContain('folder=Area+01')
    expect(expandedOf('Area 01')).toBe('true')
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
    expect(expandedOf('Area 01')).toBe('false')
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
    const topItem = tree()!.querySelector<HTMLElement>('li')!
    await click(topItem.querySelector('button[aria-expanded]'))
    await settle(() => topItem.querySelectorAll('[role="group"] a[href*="/p/"]').length === 2, 'the pages')
  })

  it('opens the folders of the page being read and highlights it', async () => {
    let id = ''
    const errors = vi.spyOn(console, 'error')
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
    expect(expandedOf('Area 01')).toBe('true')
    // Nothing was told to draw again while another part was being drawn.
    expect(errors.mock.calls.filter(([text]) => String(text).includes('Cannot update a component'))).toEqual([])
    errors.mockRestore()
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
      localStorage.setItem(`pb.folders.open.${d.spaces[0].info.id}`, JSON.stringify(['Gone/Away', 'Area 02']))
    })
    await settle(() => folderLink('Area 01') !== undefined, 'the folders')
    await click(chevron('Area 01'))
    await settle(() => pageLinks('Area 01').length === 1, 'the page')
    const stored = JSON.parse(localStorage.getItem(`pb.folders.open.${space}`) ?? '[]')
    expect(stored).toEqual(['Area 02', 'Area 01'])
    expect(Object.keys(localStorage).filter((k) => k.startsWith('pb.folders.open'))).toEqual([
      `pb.folders.open.${space}`,
    ])
  })

  it('starts opened the way it was left', async () => {
    await boot((d) => {
      addFolders(d, 1, { each: 0 })
      pageIn(d, 'Area 01', 1)
      localStorage.setItem(`pb.folders.open.${d.spaces[0].info.id}`, JSON.stringify(['Area 01']))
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
    expect(itemOf('Area 01')?.querySelector('[role="group"]')).not.toBeNull()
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
    expect(expandedOf('Area 01')).toBe('true')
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
    expect(expandedOf('Area 01')).toBe('false')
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

const currentRow = () => document.querySelector<HTMLAnchorElement>('[role="tree"] a[aria-current="page"][href*="/p/"]')

describe('where the page being read is', () => {
  it('keeps the folder of the page in the tree when it is past the cap, opened, with the page marked', async () => {
    await boot(
      (d) => {
        addFolders(d, 15, { each: 0 })
        pageIn(d, 'Area 14', 1)
      },
      `p/${idOf('Area 14', 1)}`,
    )
    await settle(() => currentRow() !== null, 'the page row')
    expect(expandedOf('Area 14')).toBe('true')
    expect(currentRow()!.getAttribute('href')).toContain(idOf('Area 14', 1))
  })

  it('keeps the subfolder chain of the page when it is past the cap', async () => {
    await boot(
      (d) => {
        addFolders(d, 1, { kids: [14] })
        pageIn(d, 'Area 01/Sub 13', 1)
      },
      `p/${idOf('Area 01/Sub 13', 1)}`,
    )
    await settle(() => currentRow() !== null, 'the page row')
    expect(folderLink('Sub 13')).toBeDefined()
    expect(expandedOf('Area 01')).toBe('true')
  })

  it('follows a rename as it is typed, and a move at once', async () => {
    const restoreMedia = window.matchMedia
    window.matchMedia = ((query: string) => ({
      matches: query.includes('pointer: fine'),
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
      onchange: null,
    })) as typeof window.matchMedia
    try {
      await boot(
        (d) => {
          d.spaces[0].folders.push('Area 01', 'Area 02')
          for (let n = 1; n <= 12; n++) pageIn(d, 'Area 01', n)
        },
        `p/${idOf('Area 01', 12)}`,
      )
      // The oldest of twelve: past the first ten of its folder.
      await settle(() => currentRow() !== null, 'the page row')
      expect(currentRow()!.textContent).toBe('Area 01 note 12')
      // A rename shows at once, before anything is saved or listed again.
      const titleField = () =>
        [...document.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>('textarea, input')].find(
          (f) => f.placeholder === t.editor.titlePlaceholder,
        )
      await settle(() => titleField() !== undefined, 'the editor')
      await type(titleField()!, 'Renamed note')
      await settle(() => currentRow()?.textContent === 'Renamed note', 'the new title')
      // A move: its new folder opens with the page in it, and the old one no longer has it.
      await click(byLabel(t.editor.more))
      const field = () => document.querySelector<HTMLInputElement>('[data-slot="action-menu"] input[role="combobox"]')
      await settle(() => field() !== null, 'the page menu')
      await type(field()!, 'move')
      const moveLine = () =>
        [...document.querySelectorAll('[role="option"]')].find((o) => o.textContent?.trim() === t.editor.move)
      await settle(() => moveLine() !== undefined, 'the move line')
      await click(moveLine())
      const path = () => document.querySelector<HTMLInputElement>('[role="dialog"] input[list]')
      await settle(() => path() !== null, 'the move dialog')
      await type(path()!, 'Area 02')
      await click(
        [...document.querySelectorAll('[role="dialog"] button')].find((b) => b.textContent === t.move.confirm),
      )
      await settle(
        () => folderLink('Area 02')?.closest('li')?.querySelector('[role="group"] a[aria-current="page"]') != null,
        'the page in its new folder',
      )
      expect(currentRow()!.textContent).toBe('Renamed note')
      expect(folderLink('Area 01')?.closest('li')?.querySelector('a[aria-current="page"]')).toBeNull()
    } finally {
      window.matchMedia = restoreMedia
    }
  })

  it('follows a rename of a page that is among the first ten of its folder', async () => {
    await boot(
      (d) => {
        addFolders(d, 1, { each: 0 })
        for (let n = 1; n <= 3; n++) pageIn(d, 'Area 01', n)
      },
      `p/${idOf('Area 01', 2)}`,
    )
    await settle(() => currentRow() !== null, 'the page row')
    expect(pageLinks('Area 01')).toHaveLength(3)
    const titleField = () =>
      [...document.querySelectorAll<HTMLTextAreaElement | HTMLInputElement>('textarea, input')].find(
        (f) => f.placeholder === t.editor.titlePlaceholder,
      )
    await settle(() => titleField() !== undefined, 'the editor')
    await type(titleField()!, 'Renamed in place')
    await settle(() => currentRow()?.textContent === 'Renamed in place', 'the new title')
    expect(pageLinks('Area 01')).toHaveLength(3)
  })

  it('opens the folder again for another page after it was closed by hand, and keeps nothing', async () => {
    await boot(
      (d) => {
        addFolders(d, 1, { each: 0 })
        pageIn(d, 'Area 01', 1)
        pageIn(d, 'Area 01', 2)
      },
      `p/${idOf('Area 01', 1)}`,
    )
    await settle(() => currentRow() !== null, 'the page row')
    expect(expandedOf('Area 01')).toBe('true')
    await click(chevron('Area 01'))
    expect(expandedOf('Area 01')).toBe('false')
    // Nothing about it is kept for the next visit.
    const kept = Object.keys(localStorage).find((k) => k.startsWith('pb.folders.open'))
    expect(kept === undefined || localStorage.getItem(kept) === '[]').toBe(true)
    // Another page of the folder (from a link on the page): its folder is opened again.
    await click(folderLink('Area 01'))
    await settle(() => expandedOf('Area 01') === 'true', 'the folder opened by hand')
    await click(pageLinks('Area 01').find((a) => a.getAttribute('href')?.includes(idOf('Area 01', 2))))
    await settle(() => currentRow()?.getAttribute('href')?.includes(idOf('Area 01', 2)) === true, 'the other page')
    expect(expandedOf('Area 01')).toBe('true')
  })
})

describe('the rows that are on screen', () => {
  const rows = () => [...tree()!.querySelectorAll<HTMLElement>('[data-tree-row]')]

  it('keeps a tab stop when the row that had it goes away', async () => {
    await boot(
      (d) => {
        addFolders(d, 2, { each: 0 })
        pageIn(d, 'Area 01', 1)
        pageIn(d, 'Area 02', 1)
      },
      `p/${idOf('Area 01', 1)}`,
    )
    await settle(() => currentRow() !== null, 'the page row')
    // Area 02 is opened by hand; Area 01 is open only because its page is the one being read.
    await click(chevron('Area 02'))
    await settle(() => pageLinks('Area 02').length === 1, 'the other folder')
    const mine = pageLinks('Area 01')[0]
    await act(async () => mine.focus())
    expect(rows().filter((r) => r.tabIndex === 0)).toEqual([mine])
    // Reading the page of the other folder closes the first, with the row that was the tab stop.
    await click(pageLinks('Area 02')[0])
    await settle(() => currentRow()?.getAttribute('href')?.includes(idOf('Area 02', 1)) === true, 'the other page')
    await settle(() => expandedOf('Area 01') === 'false', 'the first folder closed')
    expect(mine.isConnected).toBe(false)
    expect(rows().filter((r) => r.tabIndex === 0)).toHaveLength(1)
    expect(rows().find((r) => r.tabIndex === 0)).toBe(tree()!.querySelector('a[data-tree-path=""]'))
  })

  it('says the level of a row by where it is in the tree', async () => {
    await boot((d) => {
      addFolders(d, 1, { each: 1 })
      pageIn(d, '', 1)
      pageIn(d, 'Area 01/Sub 01', 1)
    })
    await settle(() => folderLink('Area 01') !== undefined, 'the folders')
    const level = (el: Element | null | undefined) => el?.getAttribute('aria-level')
    expect(level(tree()!.querySelector('a[data-tree-path=""]'))).toBe('1')
    expect(level(folderLink('Area 01'))).toBe('1')
    await click(tree()!.querySelector('li button[aria-expanded]'))
    await settle(() => tree()!.querySelectorAll('[role="group"] a[href*="/p/"]').length === 1, 'the top-level page')
    expect(level(tree()!.querySelector('[role="group"] a[href*="/p/"]'))).toBe('2')
    await click(chevron('Area 01'))
    await settle(() => folderLink('Sub 01') !== undefined, 'the subfolder')
    expect(level(folderLink('Sub 01'))).toBe('2')
    await click(chevron('Sub 01'))
    await settle(() => pageLinks('Sub 01').length === 1, 'its page')
    expect(level(pageLinks('Sub 01')[0])).toBe('3')
  })
})

describe('the tree for assistive technology', () => {
  it('has one tab stop, rows that say their level and state, and a tab stop that follows the focus', async () => {
    await boot((d) => {
      addFolders(d, 2, { each: 0 })
      pageIn(d, 'Area 01', 1)
    })
    await settle(() => folderLink('Area 02') !== undefined, 'the folders')
    await click(chevron('Area 01'))
    await settle(() => pageLinks('Area 01').length === 1, 'the page')
    const rows = () => [...tree()!.querySelectorAll<HTMLElement>('[data-tree-row]')]
    expect(rows().every((r) => r.getAttribute('role') === 'treeitem')).toBe(true)
    expect(rows().filter((r) => r.tabIndex === 0)).toHaveLength(1)
    expect(rows().every((r) => r.getAttribute('aria-level') !== null)).toBe(true)
    expect(folderLink('Area 01')!.getAttribute('aria-expanded')).toBe('true')
    expect(pageLinks('Area 01')[0].getAttribute('aria-level')).toBe('2')
    const second = folderLink('Area 02')!
    await act(async () => second.focus())
    expect(rows().filter((r) => r.tabIndex === 0)).toEqual([second])
  })

  it('gives the "more" row no mark of being the current page', async () => {
    await boot((d) => {
      addFolders(d, 1, { each: 12 })
    }, 'f/Area 01')
    await settle(() => moreRow('Area 01') !== undefined, 'the more row')
    expect(moreRow('Area 01')!.hasAttribute('aria-current')).toBe(false)
    expect(moreRow('Area 01')!.hasAttribute('data-active')).toBe(false)
  })
})

describe('the menu of a folder', () => {
  const menuOn = async (el: Element) => {
    await act(async () => {
      el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 40 }))
    })
    await new Promise((r) => setTimeout(r, 50))
    return document.querySelector('[role="menu"]') !== null
  }
  it('opens on a folder and not on the top level', async () => {
    await boot((d) => {
      addFolders(d, 1, { each: 0 })
      pageIn(d, '', 1)
    })
    await settle(() => folderLink('Area 01') !== undefined, 'the folders')
    expect(tree()!.querySelector('a[data-tree-path=""]')!.closest('[data-file-key]')).toBeNull()
    expect(await menuOn(tree()!.querySelector('a[data-tree-path=""]')!)).toBe(false)
    expect(await menuOn(folderLink('Area 01')!)).toBe(true)
  })
})

describe('what is read again', () => {
  it('reads the open folders again for a change of the listings, not for a stored draft', async () => {
    const qc = new QueryClient()
    const key = [...keys.sidebar('s'), 'Area 01', 11]
    qc.setQueryData(key, { items: [], next: '' })
    qc.setQueryData([...keys.pages('s'), 'list', {}], { items: [], next: '' })
    await invalidateDraftLabels(qc, 's')
    expect(qc.getQueryState(key)?.isInvalidated).toBe(false)
    await invalidateListings(qc, 's')
    expect(qc.getQueryState(key)?.isInvalidated).toBe(true)
  })
})

describe('the remembered folders', () => {
  it('keeps the most recent two hundred, whatever the names are, and the last one opened is among them', () => {
    let state: string[] = []
    // Names like "2024" are integer-like keys, which an object lists first whatever their age.
    for (let i = 0; i < 205; i++) state = setOpen(state, i % 2 === 0 ? `${2000 + i}` : `f${i}`, true)
    state = setOpen(state, '2000', true)
    expect(state).toHaveLength(200)
    expect(state.at(-1)).toBe('2000')
    expect(state).not.toContain('f1')
    expect(state).toContain('f203')
    expect(state).toContain('2204')
    expect(setOpen(state, '2000', false)).not.toContain('2000')
  })
})

describe('the rows above the folders', () => {
  const names = () =>
    [...document.querySelectorAll('[data-slot="sidebar-content"] [data-slot="sidebar-menu-button"]')].map(
      (r) => r.textContent ?? '',
    )
  const marked = () =>
    [...document.querySelectorAll('[data-slot="sidebar-content"] [data-slot="sidebar-menu-button"][data-active]')].map(
      (r) => r.textContent ?? '',
    )

  it('come all at once, so none pushes the others down later', async () => {
    let first: string[] | undefined
    const seen = new MutationObserver(() => {
      if (!first && names().some((n) => n.includes(t.nav.home))) first = names()
    })
    seen.observe(document.body, { childList: true, subtree: true })
    await boot((d) => {
      d.spaces[0].info.inbox = 'Inbox'
    })
    await settle(() => names().some((n) => n.includes(t.nav.inbox)), 'the inbox')
    seen.disconnect()
    expect(first!.some((n) => n.includes(t.nav.inbox))).toBe(true)
    expect(document.querySelector('[data-slot="sidebar-waiting"]')).toBeNull()
  })

  it('keep the mark of the page behind the settings', async () => {
    await boot(() => {}, 'recent')
    await settle(() => marked().includes(t.nav.recent), 'the mark')
    const open = byLabel(t.nav.settings)
    await click(open)
    await settle(() => document.querySelector('[data-slot="settings-dialog"]') !== null, 'the settings')
    expect(window.location.pathname).toMatch(/^\/settings\//)
    expect(marked()).toEqual([t.nav.recent])
  })
})
