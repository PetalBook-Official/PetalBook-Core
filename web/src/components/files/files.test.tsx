// @vitest-environment jsdom
import { dragBy } from '@/testing/drag'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Toaster } from 'sonner'
import { markSignedIn } from '@/api/client'
import { keys } from '@/api/hooks'
import type { FixtureOptions } from '@/api/fixtures/data/model'
import { fixtureFetch } from '@/api/fixtures/fetch'
import { createFixtureServer } from '@/api/fixtures/server'
import { PageListView } from '@/components/PageListView'
import { AppSidebar } from '@/components/layout/AppSidebar'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { SidebarProvider } from '@/components/ui/sidebar'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ThemeProvider } from '@/providers/theme'
import { t } from '@/i18n'
import { tc } from '@/i18n/console'
import { onButton } from '@/i18n/menuWords'
import { Breadcrumbs } from './Breadcrumbs'
import { FileOpsProvider } from './FileOps'
import { addPage } from '@/testing/adminScene'

// Menus and dialogs are built only when they open, so a mistake in how they
// are put together shows up only then: each one here is opened.

let host: HTMLElement
let root: Root
let restoreFetch: typeof fetch
let qc: QueryClient
let fixtures: ReturnType<typeof createFixtureServer>

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  // jsdom has no media queries; the sidebar and the breadcrumbs ask for one.
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
    onchange: null,
  })) as typeof window.matchMedia
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Element.prototype.scrollIntoView ??= () => {}
})

const settle = async (check: () => boolean, what: string) => {
  for (let i = 0; i < 100; i++) {
    if (check()) return
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20))
    })
  }
  throw new Error(`never happened: ${what}`)
}

const byLabel = (label: string) => document.querySelector<HTMLElement>(`[aria-label="${label}"]`)
const menuItems = () => [...document.querySelectorAll('[role="menuitem"]')].map((e) => e.textContent?.trim())

async function mount(initial: string, ui: (path: string) => React.ReactNode, options: FixtureOptions = {}) {
  const fx = createFixtureServer({ now: () => Date.now(), ...options })
  fixtures = fx
  restoreFetch = globalThis.fetch
  globalThis.fetch = fixtureFetch(fx)
  markSignedIn()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  await act(async () =>
    root.render(
      <QueryClientProvider client={qc}>
        <ThemeProvider>
          <TooltipProvider>
            <MemoryRouter initialEntries={[initial]}>
              <SidebarProvider>
                <QuickCaptureProvider>
                  <Routes>
                    <Route path="/s/:space/f/*" element={<FileOpsProvider>{ui(initial)}</FileOpsProvider>} />
                  </Routes>
                </QuickCaptureProvider>
              </SidebarProvider>
            </MemoryRouter>
            <Toaster />
          </TooltipProvider>
        </ThemeProvider>
      </QueryClientProvider>,
    ),
  )
}

beforeEach(() => localStorage.clear())
afterEach(async () => {
  vi.restoreAllMocks()
  await act(async () => root.unmount())
  host.remove()
  document.body.innerHTML = ''
  globalThis.fetch = restoreFetch
})

const entry = (key: string) => document.querySelector<HTMLElement>(`[data-file-key="${key}"]`)

describe('the folder listing', () => {
  const listing = () => mount('/s/default/f', () => <PageListView source={{ kind: 'folder', folder: '' }} />)

  it('lists the subfolders before the pages, with the pages in and below each', async () => {
    await listing()
    await settle(
      () => entry('f:随笔') !== null && document.querySelectorAll('[data-file-key^="p:"]').length > 0,
      'listing',
    )
    const keys = [...document.querySelectorAll('[data-file-key]')].map((e) => e.getAttribute('data-file-key')!)
    expect(keys.findIndex((k) => k.startsWith('p:'))).toBeGreaterThan(keys.lastIndexOf('f:随笔'))
    // 随笔 holds 5 pages, 2026 four more below it.
    expect(entry('f:随笔')!.textContent).toContain(t.ftable.pages(9))
    // The inbox is a folder like any other here.
    expect(entry('f:收件箱')).not.toBeNull()
  })

  it('opens the context menu on a folder, and on a page', async () => {
    await listing()
    await settle(() => entry('f:随笔') !== null, 'folders')
    await act(async () => {
      entry('f:随笔')!
        .querySelector('a')!
        .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 40 }))
    })
    await settle(() => menuItems().length > 0, 'folder menu')
    expect(menuItems()).toEqual([
      t.manage.open,
      t.manage.openNewTab,
      t.fav.addFolder,
      t.manage.rename,
      t.icons.menu,
      t.manage.setType,
      t.manage.setTemplate,
      t.exporting.folderMenu,
      t.manage.select,
      t.manage.move,
      t.manage.delete,
    ])
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    await settle(() => menuItems().length === 0, 'menu closed')

    const page = document.querySelector<HTMLElement>('[data-file-key^="p:"]')!
    await act(async () => {
      page
        .querySelector('a')!
        .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 40 }))
    })
    await settle(() => menuItems().length > 0, 'page menu')
    // A page is not renamed here (that is its title, in the editor); it can be opened beside the listing.
    expect(menuItems()).toEqual([
      t.manage.open,
      t.peek.openBeside,
      t.manage.openNewTab,
      t.fav.addFolder,
      t.pins.pin,
      t.icons.menu,
      t.manage.select,
      t.manage.move,
      t.manage.delete,
    ])
  })

  it('opens a menu on empty space with New page and New folder', async () => {
    await listing()
    await settle(() => entry('f:随笔') !== null, 'folders')
    await act(async () => {
      document
        .querySelector('[data-slot="context-menu-trigger"]')!
        .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 500 }))
    })
    await settle(() => menuItems().length > 0, 'empty-space menu')
    expect(menuItems()).toEqual([t.manage.newPage, t.manage.newFolder])
  })

  it('the "…" button of an entry opens the same menu', async () => {
    await listing()
    await settle(() => entry('f:随笔') !== null, 'folders')
    await act(async () => {
      byLabel(`${t.manage.more}: 随笔`)!.click()
    })
    await settle(() => menuItems().length > 0, 'more menu')
    expect(menuItems()).toContain(t.manage.rename)
  })

  it('shows the selection bar once something is selected, and Clear removes it', async () => {
    await listing()
    await settle(() => entry('f:随笔') !== null, 'folders')
    expect(document.querySelector('[role="toolbar"]')).toBeNull()
    await act(async () => byLabel(tc.table.selectRow('随笔'))!.click())
    await act(async () => byLabel(tc.table.selectRow('归档'))!.click())
    const bar = document.querySelector('[role="toolbar"]')!
    expect(bar.textContent).toContain(t.manage.selected(2))
    expect(bar.textContent).toContain(onButton(t.manage.move))
    expect(bar.textContent).toContain(onButton(t.manage.delete))
    await act(async () => byLabel(t.manage.clearSelection)!.click())
    expect(document.querySelector('[role="toolbar"]')).toBeNull()
  })

  it('shift-click selects the run between two entries', async () => {
    await listing()
    await settle(() => entry('f:随笔') !== null, 'folders')
    const keys = [...document.querySelectorAll('[data-file-key]')].map((e) => e.getAttribute('data-file-key')!)
    await act(async () => byLabel(tc.table.selectRow('读书'))!.click())
    const last = entry(keys[3])!.querySelector<HTMLElement>('input[type="checkbox"]')!
    await act(async () =>
      last.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, shiftKey: true })),
    )
    const from = keys.indexOf('f:读书')
    expect(document.querySelector('[role="toolbar"]')!.textContent).toContain(t.manage.selected(Math.abs(from - 3) + 1))
  })

  it('Delete asks to delete the selection (with the page count of its folders), Escape lets go', async () => {
    await listing()
    await settle(() => entry('f:随笔') !== null, 'folders')
    await act(async () => byLabel(tc.table.selectRow('随笔'))!.click())
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }))
    })
    await settle(() => document.querySelector('[role="alertdialog"]') !== null, 'delete dialog')
    const dialog = document.querySelector('[role="alertdialog"]')!.textContent!
    expect(dialog).toContain(t.manage.deleteTitleOne('随笔'))
    expect(dialog).toContain(t.manage.deleteFolderPages(9))
    await act(async () => {
      ;[...document.querySelectorAll<HTMLElement>('[role="alertdialog"] button')]
        .find((b) => b.textContent === t.manage.cancel)!
        .click()
    })
    await settle(() => document.querySelector('[role="alertdialog"]') === null, 'dialog closed')
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    })
    expect(document.querySelector('[role="toolbar"]')).toBeNull()
  })

  it('Move opens the folder picker, which refuses the folder itself and what is inside it', async () => {
    await listing()
    await settle(() => entry('f:随笔') !== null, 'folders')
    await act(async () => byLabel(tc.table.selectRow('随笔'))!.click())
    await act(async () => {
      ;[...document.querySelectorAll<HTMLElement>('[role="toolbar"] button')]
        .find((b) => b.textContent === onButton(t.manage.move))!
        .click()
    })
    await settle(() => document.querySelector('[role="radiogroup"]') !== null, 'picker')
    // The form may shrink to the dialog: a long folder name is cut, it does not push Cancel and Move off the screen.
    const form = document.querySelector('[role="radiogroup"]')!.closest('form')!
    expect(form.className).toContain('min-w-0')
    expect(document.querySelector('[role="radio"] .truncate')).not.toBeNull()
    const options = [...document.querySelectorAll<HTMLButtonElement>('[role="radio"]')]
    const disabled = options.filter((o) => o.disabled).map((o) => o.textContent)
    // The space it is already in, itself, and its subfolders.
    expect(disabled.join(' ')).toContain('随笔')
    expect(disabled.join(' ')).toContain('2026')
    const free = options.filter((o) => !o.disabled).map((o) => o.textContent)
    expect(free.join(' ')).toContain('归档')
    expect(free.join(' ')).not.toContain('2026')
  })

  it('the empty-space menu runs New folder: a dialog that asks for a name only', async () => {
    await listing()
    await settle(() => entry('f:随笔') !== null, 'folders')
    await act(async () => {
      document
        .querySelector('[data-slot="context-menu-trigger"]')!
        .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 500 }))
    })
    await settle(() => menuItems().length > 0, 'menu')
    await act(async () => {
      ;[...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
        .find((e) => e.textContent?.trim() === t.manage.newFolder)!
        .click()
    })
    await settle(() => document.querySelector('[role="dialog"]') !== null, 'new folder dialog')
    const dialog = document.querySelector('[role="dialog"]')!
    expect(dialog.querySelectorAll('input').length).toBe(1)
    expect(dialog.textContent).toContain(t.folder.nameLabel)
  })
})

describe('breadcrumbs', () => {
  it('fold a long path into a "…" menu that lists the hidden folders', async () => {
    await mount('/s/default/f/a/b/c/d/e', () => <Breadcrumbs folder="a/b/c/d/e" />)
    await settle(() => document.querySelector('nav') !== null, 'nav')
    const nav = document.querySelector('nav')!
    // The space, "…", and the last two.
    expect([...nav.querySelectorAll('a')].map((a) => a.textContent)).toEqual([expect.any(String), 'd', 'e'])
    expect(nav.querySelector('a[aria-current="page"]')!.textContent).toBe('e')
    await act(async () => {
      const more = byLabel(t.manage.trailMore)!
      more.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
      more.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
      more.click()
    })
    await settle(() => menuItems().length > 0, 'trail menu')
    expect(menuItems()).toEqual(['a', 'b', 'c'])
  })

  // jsdom lays nothing out: each letter is 10 px wide here, and the title's place as wide as the test says.
  const lay = (room: () => number) => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.dataset.slot === 'bar-name' ? room() : 0
    })
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.tagName === 'OL' ? this.textContent!.length * 10 : 0
    })
  }
  const inBar = () => (
    <div data-slot="bar-name">
      <Breadcrumbs folder="middle/current" />
    </div>
  )
  const names = () => [...document.querySelectorAll('nav a')].map((a) => a.textContent)

  it.each([
    ['all of it', 1000, ['middle', 'current'], false],
    ['the middle as "…"', 100, ['current'], true],
  ])('shows %s where there is that much room', async (_, room, last, more) => {
    lay(() => room)
    await mount('/s/default/f/middle/current', inBar)
    await settle(() => document.querySelector('nav') !== null, 'nav')
    expect(names().slice(-last.length)).toEqual(last)
    expect(byLabel(t.manage.trailMore) !== null).toBe(more)
    for (const link of document.querySelectorAll('nav a')) expect(link.getAttribute('tabindex')).toBeNull()
  })

  it('draws no path where the current folder does not fit whole, and still tells it to a screen reader', async () => {
    lay(() => 30)
    await mount('/s/default/f/middle/current', inBar)
    await settle(() => document.querySelector('nav') !== null, 'nav')
    const nav = document.querySelector('nav')!
    expect(nav.querySelector('ol')!.className).toBe('sr-only')
    // The bar goes on folding for it all the same: were the least width gone, it would unfold and leave still less room.
    expect(nav.className.split(' ')).toContain('min-w-(--trail-min,0px)')
    expect(names().slice(1)).toEqual(['middle', 'current'])
    // Nothing that cannot be seen takes the focus.
    expect([...nav.querySelectorAll('a')].map((a) => a.tabIndex)).toEqual([-1, -1, -1])
    expect(byLabel(t.manage.trailMore)).toBeNull()
  })

  it('cuts no name short of its whole: the current folder has no width of its own', async () => {
    await mount('/s/default/f/a', () => <Breadcrumbs folder="a" />)
    await settle(() => document.querySelector('nav') !== null, 'nav')
    const [first, current] = [...document.querySelectorAll('nav li a')]
    expect(current!.className).not.toMatch(/max-w-/)
    expect(current!.querySelector('span')!.className).not.toContain('truncate')
    // One above it that is very long is cut after many letters.
    expect(first!.className).toContain('max-w-40')
    for (const li of document.querySelectorAll('nav li')) expect(li.className).not.toMatch(/shrink-\[/)
    // To a finger a name of one letter is 44 px wide too.
    for (const link of [first, current]) expect(link!.className.split(' ')).toContain('touch-hit')
  })
})

describe('the sidebar tree', () => {
  const sidebar = () =>
    mount(
      '/s/default/f',
      () => <AppSidebar />,
      // The seed's inbox folder is called 收件箱.
      { inbox: '收件箱' },
    )
  const rowFor = (path: string) => document.querySelector<HTMLElement>(`[data-file-key="f:${path}"]`)

  it('stays as it was read when it is asked for again and no answer comes', async () => {
    await sidebar()
    await settle(() => rowFor('随笔') !== null, 'tree')
    globalThis.fetch = () => Promise.reject(new TypeError('Failed to fetch'))
    const key = keys.tree('default')
    await act(async () => void qc.invalidateQueries({ queryKey: key }))
    await settle(() => qc.getQueryState(key)?.status === 'error', 'the failed read')
    expect(rowFor('随笔')).not.toBeNull()
  })

  it('starts with the top level, then its folders, without the inbox', async () => {
    await sidebar()
    await settle(() => rowFor('随笔') !== null, 'tree')
    expect(rowFor('收件箱')).toBeNull()
    expect(rowFor('归档')).not.toBeNull()
    const heading = [...document.querySelectorAll<HTMLAnchorElement>('a')].find((a) => a.textContent === t.nav.folders)!
    expect(heading.getAttribute('href')).toBe('/s/default/f')
    // The top level has a row of its own at the top of the tree, linking to it:
    // the pages that are in no folder are found there.
    const root = [...document.querySelectorAll<HTMLAnchorElement>('a')].find((a) => a.textContent === t.nav.rootFolder)
    expect(root?.getAttribute('href')).toBe('/s/default/f')
  })

  it('has the same context menu on a folder, without Select', async () => {
    await sidebar()
    await settle(() => rowFor('随笔') !== null, 'tree')
    await act(async () => {
      rowFor('随笔')!
        .querySelector('a')!
        .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 20, clientY: 200 }))
    })
    await settle(() => menuItems().length > 0, 'tree menu')
    expect(menuItems()).toEqual([
      t.manage.open,
      t.manage.openNewTab,
      t.fav.addFolder,
      t.manage.rename,
      t.icons.menu,
      t.manage.setType,
      t.manage.setTemplate,
      t.exporting.folderMenu,
      t.manage.move,
      t.manage.delete,
    ])
  })
})

describe('dragging in the listing', () => {
  const listing = () => mount('/s/default/f', () => <PageListView source={{ kind: 'folder', folder: '' }} />)
  const lit = (el: HTMLElement) => el.className.includes('bg-primary/15')

  it('lights up only the folders that can take what is dragged, and a drop moves it with an undo', async () => {
    await listing()
    await settle(() => entry('f:随笔') !== null && document.querySelector('[data-file-key^="p:"]') !== null, 'listing')
    const page = document.querySelector<HTMLElement>('[data-file-key^="p:"]')!
    const target = entry('f:归档')!.querySelector<HTMLElement>('a')!
    await dragBy(page.querySelector('a')!, { y: 60 }, { over: target, look: () => expect(lit(target)).toBe(true) })
    await settle(() => document.body.textContent!.includes(t.manage.moved(1, '归档')), 'moved toast')
    expect(document.body.textContent).toContain(t.manage.undo)
    // The page left the root listing.
    await settle(
      () => document.querySelector(`[data-file-key="${page.getAttribute('data-file-key')}"]`) === null,
      'page gone from the root',
    )
  })

  it('a server that asks to wait gets the move again, and no error is shown', async () => {
    await listing()
    await settle(() => entry('f:随笔') !== null && entry('f:归档') !== null, 'listing')
    fixtures.fail(
      'POST',
      '/api/spaces/:space/folders/move',
      429,
      { code: 'rate_limited' },
      { headers: { 'Retry-After': '1' }, times: 1 },
    )
    await dragBy(
      entry('f:随笔')!.querySelector('a')!,
      { y: 60 },
      { over: entry('f:归档')!.querySelector<HTMLElement>('a')! },
    )
    await settle(() => document.body.textContent!.includes(t.manage.moved(1, '归档')), 'moved toast')
    expect(document.body.textContent).not.toContain('请稍后再试')
  })

  it('does not light up a folder dragged onto itself', async () => {
    await listing()
    await settle(() => entry('f:随笔') !== null, 'listing')
    const folder = entry('f:随笔')!.querySelector<HTMLElement>('a')!
    await dragBy(folder, { y: 60 }, { over: folder, drop: false, look: () => expect(lit(folder)).toBe(false) })
    // Another folder takes it.
    const other = entry('f:归档')!.querySelector<HTMLElement>('a')!
    const slip = () => document.querySelector('[data-slot="carried"]')
    await dragBy(
      folder,
      { y: 60 },
      {
        over: other,
        drop: false,
        look: () => {
          expect(lit(other)).toBe(true)
          expect(slip()!.textContent).toContain('随笔')
        },
      },
    )
    // Put back by Escape: nothing is left of it, and nothing moved.
    expect(lit(other)).toBe(false)
    expect(slip()).toBeNull()
    expect(entry('f:随笔')).not.toBeNull()
  })
})

// A page's cover on its card: only in the cards layout, only for a file of the space (a picture from elsewhere never
// reaches a listing), fetched only when the card comes near, and in a box that keeps its height either way.
describe('covers on the cards', () => {
  const ids = { file: '', none: '', far: '', pinned: '' }
  const seed = (d: Parameters<NonNullable<FixtureOptions['data']>>[0]) => {
    const s = d.spaces.find((x) => x.info.id === 'default')!
    s.folders.push('Covers')
    const add = (title: string, meta: Record<string, unknown> = {}) => {
      const id = addPage(s, title, `${title}的正文\n`, meta)
      s.pages.at(-1)!.folder = 'Covers'
      return id
    }
    ids.file = add('有封面', { cover: '/assets/01A/sea.png' })
    ids.none = add('没封面')
    ids.far = add('外面的封面', { cover: 'https://example.com/far.png' })
    ids.pinned = add('置顶有封面', { cover: 'lake.jpg' })
    s.pins.Covers = [ids.pinned]
  }
  const listing = (view: 'cards' | 'list') => {
    localStorage.setItem('pb.view.default.folder.Covers', view)
    return mount('/s/default/f/Covers', () => <PageListView source={{ kind: 'folder', folder: 'Covers' }} />, {
      data: seed,
    })
  }
  const card = (id: string) => entry(`p:${id}`)!

  it('a card with a cover has a 2:1 box with a lazy picture; one without has none', async () => {
    await listing('cards')
    await settle(() => entry(`p:${ids.file}`) !== null && entry(`p:${ids.none}`) !== null, 'the cards')
    const box = card(ids.file).querySelector<HTMLElement>('[data-slot="card-cover"]')!
    expect(box.className).toContain('aspect-[2/1]')
    expect(box.className).toContain('bg-muted')
    const img = box.querySelector('img')!
    expect(img.getAttribute('loading')).toBe('lazy')
    expect(img.getAttribute('decoding')).toBe('async')
    expect(img.getAttribute('draggable')).toBe('false')
    expect(img.getAttribute('alt')).toBe('')
    expect(img.getAttribute('src')).toBe('/api/spaces/default/files/assets/01A/sea.png')
    expect(card(ids.none).querySelector('img')).toBeNull()
    expect(card(ids.none).querySelector('[data-slot="card-cover"]')).toBeNull()
  })

  it('a cover from elsewhere gives no picture', async () => {
    await listing('cards')
    await settle(() => entry(`p:${ids.far}`) !== null, 'the cards')
    expect(card(ids.far).querySelector('img')).toBeNull()
  })

  it('a pinned card has its cover too, resolved from the page’s folder', async () => {
    await listing('cards')
    await settle(() => document.querySelector(`[data-pin="${ids.pinned}"] img`) !== null, 'the pinned card')
    expect(document.querySelector(`[data-pin="${ids.pinned}"] img`)!.getAttribute('src')).toBe(
      '/api/spaces/default/files/Covers/lake.jpg',
    )
  })

  it('a picture that cannot be shown leaves the box, empty, at its height', async () => {
    await listing('cards')
    await settle(() => entry(`p:${ids.file}`)?.querySelector('img') != null, 'the card')
    const box = card(ids.file).querySelector<HTMLElement>('[data-slot="card-cover"]')!
    await act(async () => void box.querySelector('img')!.dispatchEvent(new Event('error')))
    expect(box.isConnected).toBe(true)
    expect(box.querySelector('img')).toBeNull()
    expect(box.className).toContain('aspect-[2/1]')
  })

  it('the list layout shows no cover', async () => {
    await listing('list')
    await settle(() => entry(`p:${ids.file}`) !== null, 'the rows')
    expect(document.querySelector('[data-slot="card-cover"]')).toBeNull()
    expect(document.querySelectorAll('[data-file-key^="p:"] img')).toHaveLength(0)
  })
})
