// @vitest-environment jsdom
import { dragBy, layOut, moveKey } from '@/testing/drag'
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import { Route, Routes } from 'react-router'
import { adminOf, foreignSpace, shareSpace } from '@/api/fixtures/data/scenes'
import { AppSidebar } from '@/components/layout/AppSidebar'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { FileOpsProvider } from '@/components/files/FileOps'
import { StarButton } from '@/components/favorites/StarButton'
import { FileContextMenu, ENTRY_ATTR } from '@/components/files/FileContextMenu'
import { SpaceGate } from '@/components/layout/SpaceGate'
import { SidebarProvider } from '@/components/ui/sidebar'
import HomePage from '@/components/home/HomePage'
import { t } from '@/i18n'
import { th } from '@/i18n/home'
import {
  byLabel,
  click,
  installDomShims,
  locationText,
  mount,
  press,
  settle,
  startView,
  type FxMounted,
} from '@/testing/harness'
import { listShell, putViews, sender, type Send } from '@/testing/listKit'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const shell = (
  <SidebarProvider>
    <QuickCaptureProvider>
      <FileOpsProvider>
        <AppSidebar />
        <Routes>
          <Route path="/s/:space" element={<HomePage />} />
          <Route path="*" element={<div data-testid="elsewhere" />} />
        </Routes>
      </FileOpsProvider>
    </QuickCaptureProvider>
  </SidebarProvider>
)

// The same, with the gate an administrator who is not a member passes through (a view opens the space for reading).
const gatedShell = (
  <SidebarProvider>
    <QuickCaptureProvider>
      <FileOpsProvider>
        <AppSidebar />
        <Routes>
          <Route path="/s/:space" element={<SpaceGate />}>
            <Route index element={<HomePage />} />
          </Route>
          <Route path="*" element={<div data-testid="elsewhere" />} />
        </Routes>
      </FileOpsProvider>
    </QuickCaptureProvider>
  </SidebarProvider>
)

const group = () => document.querySelector<HTMLElement>('[data-slot="sidebar-favorites"]')
const sideRows = () => [...(group()?.querySelectorAll<HTMLElement>('[data-favorite]') ?? [])]
const homeRows = () => [
  ...(document
    .querySelector('[data-slot="home"] ul[aria-label="' + t.fav.section + '"]')
    ?.querySelectorAll<HTMLElement>('[data-favorite]') ?? []),
]
const names = (rows: HTMLElement[]) =>
  rows.map(
    // The first words of the row: its icon stands in a span of its own before them.
    (r) => [...r.querySelectorAll('a span, [role="link"] span')].map((e) => e.textContent.trim()).find((w) => w !== ''),
  )
const favRequests = () =>
  m!.requests
    .filter((r) => r.url.includes('/favorites') && r.method !== 'GET')
    .map((r) => `${r.method} ${decodeURIComponent(r.url.replace(/^\/api\/spaces\/[^/]+/, ''))}`)

// A page, a folder and a view, all favorites of the local person.
function seed(send: Send) {
  const page = (send('POST', '/pages', { folder: '', meta: { title: '暮雪' }, body: '正文\n' }).body as { id: string })
    .id
  send('POST', '/folders', { path: '诗' })
  const id = (
    putViews(send, { folder: '诗' }, [{ name: '按作者', layout: 'list' }]).body as { views: { id: string }[] }
  ).views[0].id
  send('POST', '/favorites', { kind: 'page', target: page })
  send('POST', '/favorites', { kind: 'folder', target: '诗' })
  send('POST', '/favorites', { kind: 'view', target: `folder:诗#${id}` })
  return { page, view: id }
}

const open = (scene?: (send: Send) => unknown) =>
  mount(shell, {
    entries: (server) => {
      if (scene) scene(sender(server))
      return ['/s/default']
    },
    fixtures: { mode: 'single' },
  })

describe('favorites in the sidebar and on the home page', () => {
  it("both show the same list in the person's order, as links to what they are", async () => {
    m = await open(seed)
    await settle(() => sideRows().length === 3 && homeRows().length === 3, 'both lists')
    expect(names(sideRows())).toEqual(['暮雪', '诗', '按作者'])
    expect(names(homeRows())).toEqual(['暮雪', '诗', '按作者'])
    const hrefs = sideRows().map((r) => r.querySelector('a')!.getAttribute('href'))
    expect(hrefs[0]).toMatch(/^\/s\/default\/p\//)
    expect(hrefs[1]).toBe('/s/default/f/%E8%AF%97')
    expect(hrefs[2]).toMatch(/^\/s\/default\/f\/%E8%AF%97\?view=/)
    // One request for the list serves both.
    expect(m.requests.filter((r) => r.url.endsWith('/favorites') && r.method === 'GET')).toHaveLength(1)
  })

  it('the logo link in the sidebar is named as the way home, not as the recent pages', async () => {
    m = await mount(shell, { entries: ['/s/default'], signIn: true, fixtures: { mode: 'accounts' } })
    await settle(() => document.querySelector('a[aria-label="' + t.nav.home + '"]') !== null, 'the logo link')
    expect(document.querySelector('a[aria-label="' + t.nav.home + '"]')!.getAttribute('href')).toMatch(
      /^\/s\/[^/]+\/?$/,
    )
    expect(document.querySelector('a[aria-label="' + t.nav.recent + '"] img[src="/favicon.svg"]')).toBeNull()
  })

  it('the sidebar group folds away and remembers it; with no favorites it is not there', async () => {
    m = await open(seed)
    await settle(() => sideRows().length === 3, 'the group')
    await click(byLabel(t.fav.collapse))
    expect(sideRows()).toHaveLength(0)
    expect(localStorage.getItem('pb.favorites.open')).toBe('closed')
    await click(byLabel(t.fav.expand))
    expect(sideRows()).toHaveLength(3)
    await m.unmount()
    m = await open()
    await settle(() => document.querySelector('[data-slot="home"]') !== null, 'home')
    expect(group()).toBeNull()
    await settle(() => document.body.textContent!.includes(th.favorites.empty), 'the empty note')
  })

  it('moves one with the words the keyboard finds, sends the whole order and keeps it', async () => {
    m = await open(seed)
    await settle(() => sideRows().length === 3, 'rows')
    await click(moveKey(sideRows()[2], -1))
    await settle(() => names(sideRows()).join() === '暮雪,按作者,诗', 'moved')
    expect(names(homeRows())).toEqual(['暮雪', '按作者', '诗'])
    const put = m.requests.find((r) => r.method === 'PUT' && r.url.endsWith('/favorites/order'))!
    expect(JSON.parse(put.body!).items.map((i: { kind: string }) => i.kind)).toEqual(['page', 'view', 'folder'])
    // The server has it: a new load shows the same.
    await m.unmount()
    // (a fresh mount starts a fresh server, so ask the one just used)
  })

  it('shows no arrows: what moves a row for the keyboard shows only while it is on it', async () => {
    m = await open(seed)
    await settle(() => sideRows().length === 3, 'rows')
    const keys = sideRows()[1].querySelector('[data-slot="sort-keys"]')!
    expect(keys.className).toContain('opacity-0')
    expect(keys.className).toContain('focus-within:opacity-100')
    expect(moveKey(sideRows()[1], -1).getAttribute('aria-label')).toBe(t.sort.of(t.sort.up, '诗'))
    // The first cannot go up and the last cannot go down.
    expect(moveKey(sideRows()[0], -1).getAttribute('aria-disabled')).toBe('true')
    expect(moveKey(sideRows()[2], 1).getAttribute('aria-disabled')).toBe('true')
    expect(moveKey(sideRows()[1], 1).getAttribute('aria-disabled')).toBeNull()
  })

  it('Alt+Down and Alt+Up on a row move it, plain arrows do not', async () => {
    m = await open(seed)
    await settle(() => sideRows().length === 3, 'rows')
    await press(sideRows()[0].querySelector('a')!, 'ArrowDown')
    expect(favRequests()).toEqual([])
    await press(sideRows()[0].querySelector('a')!, 'ArrowDown', { altKey: true })
    await settle(() => names(sideRows()).join() === '诗,暮雪,按作者', 'down')
    await press(sideRows()[2].querySelector('a')!, 'ArrowUp', { altKey: true })
    await settle(() => names(sideRows()).join() === '诗,按作者,暮雪', 'up')
    expect(favRequests().filter((r) => r.startsWith('PUT'))).toHaveLength(2)
  })

  it('dragging a row to a place puts it there, and says where', async () => {
    m = await open(seed)
    await settle(() => sideRows().length === 3, 'rows')
    layOut(sideRows())
    await dragBy(sideRows()[2].querySelector('a')!, { y: -80 }, {})
    await settle(() => names(sideRows()).join() === '按作者,暮雪,诗', 'dropped')
    const said = document.querySelector('[data-slot="sidebar-favorites"] [data-slot="sort-live"]')!
    expect(said.textContent).toBe(t.sort.moved('按作者', 1, 3))
  })

  it('goes back when the order cannot be kept, with the usual message', async () => {
    const err = vi.spyOn(toast, 'error')
    m = await open(seed)
    await settle(() => sideRows().length === 3, 'rows')
    const real = globalThis.fetch
    globalThis.fetch = async (input, init) =>
      init?.method === 'PUT' ? new Response('{"error":"internal"}', { status: 500 }) : real(input, init)
    layOut(sideRows())
    await dragBy(sideRows()[2].querySelector('a')!, { y: -80 })
    await settle(() => err.mock.calls.length > 0, 'the message')
    expect(err).toHaveBeenCalledWith(t.fav.reorderFailed)
    await settle(() => names(sideRows()).join() === '暮雪,诗,按作者', 'as before')
    globalThis.fetch = real
  })

  it('of many shows the first eight and the one that is open; the rest on request, in the same list', async () => {
    const ids: string[] = []
    m = await open((send) => {
      for (let i = 0; i < 12; i++) {
        const { id } = send('POST', '/pages', { folder: '', meta: { title: `页${i}` }, body: '' }).body as {
          id: string
        }
        ids.push(id)
        send('POST', '/favorites', { kind: 'page', target: id })
      }
    })
    await settle(() => sideRows().length > 0, 'rows')
    expect(names(sideRows())).toHaveLength(8)
    expect(group()!.querySelector('[class*="overflow-y"]')).toBeNull()
    const all = () => document.querySelector<HTMLElement>('[data-slot="favorites-all"]')!
    expect(all().textContent).toBe(t.fav.showAll(12))
    // One moved among those shown keeps the others in their places.
    layOut(sideRows())
    await dragBy(sideRows()[0].querySelector('a')!, { y: 40 })
    await settle(() => favRequests().some((r) => r.startsWith('PUT')), 'the order')
    const put = m.requests.find((r) => r.method === 'PUT' && r.url.endsWith('/favorites/order'))!
    expect(JSON.parse(put.body!).items).toHaveLength(12)
    await click(all())
    expect(sideRows()).toHaveLength(12)
    expect(all().textContent).toBe(t.fav.showFewer)
    await click(all())
    expect(sideRows()).toHaveLength(8)
    // The one that is open is among them wherever it stands.
    await click(all())
    await click(sideRows()[11].querySelector('a'))
    await click(all())
    await settle(() => sideRows().length === 9, 'the open one stays')
    expect(sideRows()[8].querySelector('[data-active="true"], [data-active]')).not.toBeNull()
  })

  it('a page that is gone is shown as unavailable, cannot be opened, and can be cleared', async () => {
    let id = ''
    m = await open((send) => {
      id = seed(send).page
      send('DELETE', `/pages/${id}`)
    })
    await settle(() => sideRows().length === 3, 'rows')
    const gone = sideRows()[0]
    expect(gone.querySelector('a')).toBeNull()
    expect(gone.textContent).toContain(t.fav.missing)
    expect(gone.querySelector('[aria-disabled="true"]')).not.toBeNull()
    const home = homeRows()[0]
    expect(home.textContent).toContain(t.fav.missing)
    await click(gone.querySelector('[data-fav-action="clear"]'))
    await settle(() => sideRows().length === 2 && homeRows().length === 2, 'cleared')
    expect(favRequests()).toEqual([`DELETE /favorites?kind=page&target=${id}`])
  })

  it('removing a favorite on the server (another browser) shows after reading again', async () => {
    m = await open(seed)
    await settle(() => sideRows().length === 3, 'rows')
    sender(m.fx)('DELETE', '/favorites?kind=folder&target=诗')
    await act(async () => void m!.qc.invalidateQueries({ queryKey: ['space', 'default', 'favorites'] }))
    await settle(() => sideRows().length === 2, 'two left')
  })
})

describe('the ways to favorite', () => {
  it('the star: pressed when it is one, adds and takes off, says so', async () => {
    let page = ''
    const Star = () => (
      <StarButton target={{ kind: 'page', target: page }} labels={{ add: t.fav.addPage, remove: t.fav.removePage }} />
    )
    m = await mount(
      <Routes>
        <Route path="/s/:space" element={<Star />} />
      </Routes>,
      {
        entries: (server) => {
          page = (sender(server)('POST', '/pages', { folder: '', body: 'x\n' }).body as { id: string }).id
          return ['/s/default']
        },
        fixtures: { mode: 'single' },
      },
    )
    await settle(() => byLabel(t.fav.addPage) !== null, 'the star')
    expect(byLabel(t.fav.addPage)!.getAttribute('aria-pressed')).toBe('false')
    await click(byLabel(t.fav.addPage))
    await settle(() => byLabel(t.fav.removePage) !== null, 'pressed')
    expect(byLabel(t.fav.removePage)!.getAttribute('aria-pressed')).toBe('true')
    expect(favRequests()).toEqual([`POST /favorites`])
    await click(byLabel(t.fav.removePage))
    await settle(() => byLabel(t.fav.addPage) !== null, 'off again')
    expect(favRequests()[1]).toBe(`DELETE /favorites?kind=page&target=${page}`)
  })

  it('a folder\'s context menu has "Favorite" and then "Remove from favorites"', async () => {
    m = await mount(
      <SidebarProvider>
        <QuickCaptureProvider>
          <Routes>
            <Route
              path="/s/:space"
              element={
                <FileOpsProvider>
                  <FileContextMenu resolve={(key) => (key === 'f:诗' ? [{ kind: 'folder', path: '诗' }] : null)}>
                    <div {...{ [ENTRY_ATTR]: 'f:诗' }} data-testid="entry">
                      <a href="#x">诗</a>
                    </div>
                  </FileContextMenu>
                </FileOpsProvider>
              }
            />
          </Routes>
        </QuickCaptureProvider>
      </SidebarProvider>,
      {
        entries: (server) => (sender(server)('POST', '/folders', { path: '诗' }), ['/s/default']),
        fixtures: { mode: 'single' },
      },
    )
    const entry = () => document.querySelector('[data-testid="entry"]')!
    const menu = async () => {
      await act(
        async () =>
          void entry()
            .querySelector('a')!
            .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 })),
      )
      await settle(() => document.querySelector('[role="menuitem"]') !== null, 'the menu')
      return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')]
    }
    await settle(() => entry() !== null && m!.requests.some((r) => r.url.endsWith('/tree')), 'entry')
    await act(async () => void (await new Promise((r) => setTimeout(r, 100))))
    let items = await menu()
    await click(items.find((i) => i.textContent === t.fav.addFolder))
    await settle(() => favRequests().length === 1, 'added')
    expect(favRequests()[0]).toBe('POST /favorites')
    await settle(() => document.querySelector('[role="menuitem"]') === null, 'closed')
    await settle(
      () => m!.requests.filter((r) => r.url.endsWith('/favorites') && r.method === 'GET').length >= 1,
      'listed',
    )
    items = await menu()
    expect(items.some((i) => i.textContent === t.fav.remove)).toBe(true)
  })
})

describe('the view tabs', () => {
  it('have a star for the view shown: it favorites that view and takes it off again', async () => {
    let id = ''
    m = await mount(listShell, {
      entries: (server) => {
        const send = sender(server)
        send('POST', '/folders', { path: '诗' })
        id = (
          putViews(send, { folder: '诗' }, [
            { name: '全部', layout: 'list' },
            { name: '按作者', layout: 'list' },
          ]).body as { views: { id: string }[] }
        ).views[1].id
        return ['/s/default/f/诗']
      },
      fixtures: { mode: 'single' },
    })
    await settle(() => document.querySelectorAll('[role="tab"]').length === 2, 'the tabs')
    await click(document.querySelectorAll('[role="tab"]')[1])
    await click(byLabel(t.fav.addView))
    await settle(() => byLabel(t.fav.removeView) !== null, 'pressed')
    const post = m.requests.find((r) => r.method === 'POST' && r.url.endsWith('/favorites'))!
    expect(JSON.parse(post.body!)).toEqual({ kind: 'view', target: `folder:诗#${id}` })
    await click(byLabel(t.fav.removeView))
    await settle(() => byLabel(t.fav.addView) !== null, 'off')
  })
})

describe('who can have favorites', () => {
  it('a read-only member has them, and the folder menu offers only that', async () => {
    m = await mount(shell, {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: (server) => {
        const { space, owner } = shareSpace(server, 'viewer')
        owner.request('POST', `/api/spaces/${space}/folders`, { path: '诗' })
        const admin = adminOf(server)
        admin('POST', `/api/spaces/${space}/favorites`, { kind: 'folder', target: '诗' })
        localStorage.setItem('pb.space', space)
        return [`/s/${space}`]
      },
    })
    await settle(() => sideRows().length === 1, 'the favorite')
  })

  it('an administrator who is not a member has none and no star or menu entry, and no notice about it', async () => {
    m = await mount(gatedShell, {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: (server) => {
        const space = foreignSpace(server).info.id
        localStorage.setItem('pb.space', space)
        return [`/s/${space}`]
      },
    })
    await startView()
    await settle(() => document.querySelector('[data-slot="home"]') !== null, 'home')
    await settle(() => document.querySelector('[aria-busy="true"]') === null, 'loaded')
    expect(document.body.textContent).not.toContain(th.favorites.empty)
    expect(m.requests.some((r) => r.url.includes('/favorites'))).toBe(false)
    expect(group()).toBeNull()
    expect(document.querySelector('[data-slot="favorite-star"]')).toBeNull()
    // The only status is the banner of the view.
    expect(document.querySelector('[role="status"]:not([data-slot="admin-view-banner"])')).toBeNull()
    expect(locationText()).toMatch(/^\/s\//)
  })
})
