// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { toast } from 'sonner'
import { byLabel, click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { sharedSpace } from '@/api/fixtures/data/model'
import { listShell, putViews, seedWork, sender, TASK, viewsOf, type Send } from '@/testing/listKit'
import { tb } from '@/i18n/boards'
import { t } from '@/i18n'

// A view sorted by hand: its pages in the order of the view, dragged with the pointer, moved from the keyboard, written
// into the view with its rev (and once more after a 409), a board's columns in the same order, and no dragging over 1000
// pages; against the fixture server.

beforeAll(() => {
  installDomShims()
  // A carried item near the top of the window scrolls it; jsdom has no scrolling.
  window.scrollBy = () => {}
})
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  vi.restoreAllMocks()
})

type Ids = ReturnType<typeof seedWork>
const FOLDER = { folder: 'Work' }
const items = () => [...document.querySelectorAll<HTMLElement>('[data-slot="manual-item"]')]
const titles = () => items().map((e) => e.querySelector('a .truncate')?.textContent ?? '')
const puts = () => m!.requests.filter((r) => r.method === 'PUT' && r.url.endsWith('/views'))
const listQueries = () =>
  m!.requests
    .filter((r) => r.method === 'GET' && /\/pages\?/.test(r.url))
    .map((r) => new URL(r.url, 'http://x').searchParams)
const live = () => document.querySelector('[data-slot="sort-live"]')?.textContent ?? ''
const orderOnServer = () => viewsOf(sender(m!.fx), 'folder=Work').views[0].order as string[]

async function open(view: (ids: Ids) => Record<string, unknown>, scene?: (send: Send, ids: Ids) => void) {
  m = await mount(listShell, {
    fixtures: true,
    entries: (server) => {
      const send = sender(server)
      const ids = seedWork(server)
      scene?.(send, ids)
      putViews(send, FOLDER, [view(ids)])
      return ['/s/default/f/Work']
    },
  })
  await settle(() => document.querySelector('[role="tab"]') !== null, 'the listing')
  return m
}

const LIST = (ids: Ids) => ({ name: '手动', layout: 'list', sort: 'manual', order: [ids.C.id, ids.A.id] })

describe('a list sorted by hand', () => {
  it('asks for the order of its view and shows the pages in it, the others after by date', async () => {
    await open(LIST)
    expect(titles()).toEqual(['C', 'A', 'B', 'D'])
    const q = listQueries().find((s) => s.get('sort') === 'manual')!
    expect(q.get('view')).toMatch(/^[a-z0-9]{6}$/)
    expect(q.get('folder')).toBe('Work')
  })

  it('offers "Manual (drag)" among the sorts of a saved view', async () => {
    await open(LIST)
    const select = byLabel(t.list.sort) as HTMLSelectElement
    expect([...select.options].map((o) => o.textContent)).toContain(t.list.sorts.manual)
    expect(select.value).toBe('manual')
  })

  it('moves a page down or up from the keyboard, says so, and writes the order into the view with its rev', async () => {
    await open(LIST)
    const rev = viewsOf(sender(m!.fx), 'folder=Work').rev
    const down = byLabel(t.list.manual.down('C'))!
    down.focus()
    await click(down)
    await settle(() => puts().length === 1, 'the write')
    const sent = JSON.parse(puts()[0].body!)
    expect(sent.baseRev).toBe(rev)
    const ids = (await Promise.resolve(m!.fx.data.spaces[0].pages)).reduce<Record<string, string>>(
      (acc, p) => ({ ...acc, [String(p.meta.title)]: p.id }),
      {},
    )
    expect(sent.views[0].order).toEqual([ids.A, ids.C, ids.B, ids.D])
    expect(sent.views[0].sort).toBe('manual')
    await settle(() => titles().join('') === 'ACBD', 'the new order')
    expect(live()).toBe(t.list.manual.moved('C', 2, 4))
    expect(orderOnServer()).toEqual([ids.A, ids.C, ids.B, ids.D])
    // The button that asked has the focus still.
    await settle(() => document.activeElement === byLabel(t.list.manual.down('C')), 'the focus')
    await click(byLabel(t.list.manual.up('B')))
    await settle(() => puts().length === 2, 'the second write')
    await settle(() => titles().join('') === 'ABCD', 'the second order')
  })

  it('has no way up for the first page and none down for the last', async () => {
    await open(LIST)
    expect(byLabel(t.list.manual.up('C'))!.getAttribute('aria-disabled')).toBe('true')
    expect(byLabel(t.list.manual.down('D'))!.getAttribute('aria-disabled')).toBe('true')
    await click(byLabel(t.list.manual.up('C')))
    expect(puts()).toHaveLength(0)
  })

  it('keeps a finger on the handle to itself: the menu of the list, which a long press opens, stays away', async () => {
    await open(LIST)
    const menu = () => document.querySelector('[data-slot="context-menu-content"]')
    const hold = async (el: Element) => {
      const e = new Event('touchstart', { bubbles: true, cancelable: true })
      Object.assign(e, { touches: [{ clientX: 5, clientY: 5 }] })
      await act(async () => {
        el.dispatchEvent(e)
        await new Promise((r) => setTimeout(r, 650))
      })
    }
    await hold(byLabel(t.list.manual.handle('C'))!)
    expect(menu()).toBeNull()
    // Beside the handle a long press still opens it.
    await hold(items()[0].querySelector('a')!)
    expect(menu()).not.toBeNull()
  })

  it('is dragged by the handle: a page dropped on the lower half of another goes after it', async () => {
    await open(LIST)
    const handle = byLabel(t.list.manual.handle('C'))!
    const target = items()[3] // D
    vi.spyOn(target, 'getBoundingClientRect').mockReturnValue({
      top: 100,
      height: 40,
      bottom: 140,
      left: 0,
      right: 100,
      width: 100,
      x: 0,
      y: 100,
    } as DOMRect)
    document.elementFromPoint = () => target.querySelector('a')
    const fire = (type: string, y: number) =>
      act(async () => {
        const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: 10, clientY: y })
        Object.assign(e, { pointerId: 1, pointerType: 'mouse' })
        handle.dispatchEvent(e)
      })
    await fire('pointerdown', 10)
    await fire('pointermove', 135)
    await fire('pointerup', 135)
    await settle(() => puts().length === 1, 'the write')
    const ids = m!.fx.data.spaces[0].pages.reduce<Record<string, string>>(
      (a, p) => ({ ...a, [String(p.meta.title)]: p.id }),
      {},
    )
    expect(JSON.parse(puts()[0].body!).views[0].order).toEqual([ids.A, ids.B, ids.D, ids.C])
    await settle(() => titles().join('') === 'ABDC', 'the order')
  })

  it('is picked up by a finger only after a long press, so a swipe still scrolls', async () => {
    await open(LIST)
    const handle = byLabel(t.list.manual.handle('C'))!
    const touch = (type: string, x = 10, y = 10) =>
      act(async () => {
        const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y })
        Object.assign(e, { pointerId: 2, pointerType: 'touch' })
        handle.dispatchEvent(e)
      })
    const wait = (ms: number) => act(() => new Promise<void>((r) => setTimeout(r, ms)))
    await touch('pointerdown')
    await wait(100)
    expect(live()).toBe('')
    await touch('pointermove', 10, 60) // strays before the press is long enough: not picked up
    await wait(400)
    expect(live()).toBe('')
    await touch('pointerdown')
    await wait(400)
    expect(live()).toBe(t.list.manual.grabbed('C'))
    await touch('pointercancel')
    expect(live()).toBe(t.list.manual.canceled)
  })

  it('writes the move once more on the views as they are when they were changed meanwhile (409)', async () => {
    await open(LIST)
    // Someone else renames the view: the rev this page holds is stale.
    const send = sender(m!.fx)
    const cur = viewsOf(send, 'folder=Work')
    send('PUT', '/views', { folder: 'Work', baseRev: cur.rev, views: [{ ...cur.views[0], name: '改名' }] })
    await settle(() => byLabel(t.list.manual.down('C')) !== null, 'the move button')
    await click(byLabel(t.list.manual.down('C')))
    await settle(() => puts().length === 2, 'the retry')
    expect(puts().map((p) => m!.requests.find((r) => r === p)!.url).length).toBe(2)
    await settle(() => titles().join('') === 'ACBD', 'the order')
    // The other person's change is kept.
    expect(viewsOf(send, 'folder=Work').views[0].name).toBe('改名')
  })

  it('tells the person when the view is gone by then, and leaves the pages as they were', async () => {
    const err = vi.spyOn(toast, 'error')
    await open(LIST)
    const send = sender(m!.fx)
    const cur = viewsOf(send, 'folder=Work')
    send('PUT', '/views', { folder: 'Work', baseRev: cur.rev, views: [] })
    await settle(() => byLabel(t.list.manual.down('C')) !== null, 'the move button')
    await click(byLabel(t.list.manual.down('C')))
    await settle(() => err.mock.calls.length > 0, 'the notice')
    expect(err).toHaveBeenCalledWith(t.list.manual.gone)
    expect(puts()).toHaveLength(1)
  })

  it('cannot be dragged by someone who may only read, who still sees the order', async () => {
    m = await mount(listShell, {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: (fx) => {
        const space = sharedSpace(fx.data, 'viewer').info.id
        const send = sender(fx, space)
        send('PUT', '/types/task', TASK)
        send('POST', '/folders', { path: 'Work' })
        const make = (title: string) =>
          send('POST', '/pages', { folder: 'Work', meta: { title }, body: '' }).body as { id: string }
        const a = make('A')
        const b = make('B')
        const cur = send('GET', '/views?folder=Work').body as { rev: string }
        send('PUT', '/views', {
          folder: 'Work',
          baseRev: cur.rev,
          views: [{ name: '手动', layout: 'list', sort: 'manual', order: [b.id, a.id] }],
        })
        return [`/s/${space}/f/Work`]
      },
    })
    await settle(() => items().length > 0, 'the listing')
    expect(titles()).toEqual(['B', 'A'])
    expect(document.querySelector('[data-sort-action]')).toBeNull()
  })
})

describe('more than 1000 pages', () => {
  it('turn dragging off and say so', async () => {
    await open(LIST, (send) => {
      for (let i = 0; i < 1000; i++) send('POST', '/pages', { folder: 'Work', meta: { title: `P${i}` }, body: '' })
    })
    await settle(() => document.querySelector('[data-slot="manual-note"]') !== null, 'the note')
    expect(document.querySelector('[data-slot="manual-note"]')!.textContent).toBe(t.list.manual.tooMany(1000))
    expect(document.querySelector('[data-sort-action]')).toBeNull()
    expect(items().length).toBeGreaterThan(0)
  }, 60_000)
})

describe('a board sorted by hand', () => {
  const BOARD = (ids: Ids & { Z: { id: string } }) => ({
    name: '看板',
    layout: 'board',
    group: 'status',
    sort: 'manual',
    order: [ids.Z.id, ids.B.id],
  })
  const col = (id: string) => document.querySelector<HTMLElement>(`[data-column="${id}"]`)!
  const cardsIn = (id: string) =>
    [...(col(id) ?? document.createElement('div')).querySelectorAll<HTMLElement>('[data-card]')].map((c) =>
      c.getAttribute('aria-label'),
    )
  const patches = () => m!.requests.filter((r) => r.method === 'PATCH')

  async function openBoard() {
    m = await mount(listShell, {
      fixtures: true,
      entries: (server) => {
        const send = sender(server)
        const ids = { ...seedWork(server) } as Ids & { Z: { id: string } }
        // Two more cards in "todo": B is in it, Y and Z come after it by date unless the order says otherwise.
        const make = (title: string) =>
          send('POST', '/pages', { folder: 'Work', meta: { title, status: 'todo' }, body: '' }).body as { id: string }
        const Y = make('Y')
        ids.Z = make('Z')
        void Y
        putViews(send, FOLDER, [BOARD(ids)])
        return ['/s/default/f/Work']
      },
    })
    await settle(() => cardsIn('o:todo').length === 3, 'the todo column')
  }

  it('shows a column in the order of the view', async () => {
    await openBoard()
    expect(cardsIn('o:todo')).toEqual(['Z', 'B', 'Y'])
    const q = listQueries().find((s) => s.get('sort') === 'manual')!
    expect(q.get('view')).toBeTruthy()
  })

  it('reorders within a column by a card dropped between two others, and writes it', async () => {
    await openBoard()
    const card = (title: string) =>
      [...document.querySelectorAll<HTMLElement>('[data-card]')].find((c) => c.getAttribute('aria-label') === title)!
    const y = card('Y')
    vi.spyOn(card('Z'), 'getBoundingClientRect').mockReturnValue({
      top: 0,
      height: 40,
      bottom: 40,
      left: 0,
      right: 10,
      width: 10,
      x: 0,
      y: 0,
    } as DOMRect)
    const dt = { setData() {}, effectAllowed: '', dropEffect: '', types: [] as string[] }
    const fire = (el: Element, type: string, y = 0) =>
      act(async () => {
        const e = new Event(type, { bubbles: true, cancelable: true })
        Object.assign(e, { dataTransfer: dt, clientY: y })
        el.dispatchEvent(e)
      })
    await fire(y, 'dragstart')
    // Over the upper half of Z: Y goes before Z.
    await fire(card('Z'), 'dragover', 5)
    await fire(card('Z'), 'drop', 5)
    await fire(y, 'dragend')
    await settle(() => puts().length === 1, 'the write')
    expect(patches()).toHaveLength(0)
    await settle(() => cardsIn('o:todo').join('') === 'YZB', 'the new order')
    expect(orderOnServer().length).toBe(3)
  })

  it('changes the value of a card dropped on another column, and puts it where it was dropped', async () => {
    await openBoard()
    const card = (title: string) =>
      [...document.querySelectorAll<HTMLElement>('[data-card]')].find((c) => c.getAttribute('aria-label') === title)!
    await settle(() => cardsIn('o:doing').length === 1, 'the doing column')
    const c = card('C')
    const dt = { setData() {}, effectAllowed: '', dropEffect: '', types: [] as string[] }
    const fire = (el: Element, type: string) =>
      act(async () => {
        const e = new Event(type, { bubbles: true, cancelable: true })
        Object.assign(e, { dataTransfer: dt })
        el.dispatchEvent(e)
      })
    // Dropped on the column itself, not on a card: it goes last there.
    await fire(c, 'dragstart')
    await fire(col('o:todo'), 'dragover')
    await fire(col('o:todo'), 'drop')
    await fire(c, 'dragend')
    await settle(() => patches().length === 1, 'the patch')
    await settle(() => puts().length === 1, 'the order')
    await settle(() => cardsIn('o:todo').join('') === 'ZBYC', 'the card in its place')
  })

  it('has a "move up" and a "move down" on a card, for the keyboard', async () => {
    await openBoard()
    await click(byLabel(t.list.manual.down('Z')))
    await settle(() => puts().length === 1, 'the write')
    await settle(() => cardsIn('o:todo').join('') === 'BZY', 'the order')
    expect(tb.board.label).toBeTruthy()
  })
})

describe('a move changes only the order of the view', () => {
  it('leaves what the person changed without saving unsaved, and saves the order', async () => {
    // The view is sorted by created; "manual" is chosen on screen without saving, then a page is moved.
    await open((ids) => ({ name: '手动', layout: 'list', sort: 'created', order: [ids.C.id, ids.A.id] }))
    const select = byLabel(t.list.sort) as HTMLSelectElement
    await act(async () => {
      select.value = 'manual'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await settle(() => titles().join('') === 'CABD', 'the manual order')
    await settle(() => byLabel(t.list.manual.down('C')) !== null, 'the move button')
    await click(byLabel(t.list.manual.down('C')))
    await settle(() => puts().length === 1, 'the write')
    const sent = JSON.parse(puts()[0].body!).views[0]
    expect(sent.sort).toBe('created')
    const ids = m!.fx.data.spaces[0].pages.reduce<Record<string, string>>(
      (a, p) => ({ ...a, [String(p.meta.title)]: p.id }),
      {},
    )
    expect(sent.order).toEqual([ids.A, ids.C, ids.B, ids.D])
    await settle(() => titles().join('') === 'ACBD', 'the new order')
    // As stored: the sort is not saved; on screen it is still manual and the view is marked as changed.
    const stored = viewsOf(sender(m!.fx), 'folder=Work').views[0]
    expect(stored.sort).toBe('created')
    expect(stored.order).toEqual([ids.A, ids.C, ids.B, ids.D])
    expect((byLabel(t.list.sort) as HTMLSelectElement).value).toBe('manual')
    expect(document.querySelector('[data-slot="modified"]')).not.toBeNull()
  })
})

describe('the reading layout', () => {
  it('follows the manual order', async () => {
    await open((ids) => ({ name: '读', layout: 'read', sort: 'manual', order: [ids.C.id, ids.A.id] }))
    await settle(() => listQueries().some((s) => s.get('sort') === 'manual' && !!s.get('view')), 'the reading listing')
    await settle(() => document.querySelectorAll('[data-reading-id]').length === 4, 'the pages')
    const ids = m!.fx.data.spaces[0].pages.reduce<Record<string, string>>(
      (a, p) => ({ ...a, [String(p.meta.title)]: p.id }),
      {},
    )
    const shown = [...document.querySelectorAll('[data-reading-id]')].map((e) => e.getAttribute('data-reading-id'))
    expect(shown).toEqual([ids.C, ids.A, ids.B, ids.D])
  })
})
