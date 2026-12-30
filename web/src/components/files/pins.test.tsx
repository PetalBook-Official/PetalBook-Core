// @vitest-environment jsdom
import { dragBy, layOut } from '@/testing/drag'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { t } from '@/i18n'
import { apiErrorText } from '@/i18n/apiErrors'
import { sharedSpace } from '@/api/fixtures/data/model'
import { FileOpsProvider } from '@/components/files/FileOps'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { SidebarProvider } from '@/components/ui/sidebar'
import PageEditor from '@/pages/PageEditor'
import { listShell, sender, type Send } from '@/testing/listKit'
import { byLabel, click, installDomShims, mount, press, settle, type FxMounted } from '@/testing/harness'
import { expectCompactHit } from '@/testing/touch'

// The pinned section of a folder: what comes first, how it is put in order (buttons, keys, dragging), what happens
// when somebody else changed the pins meanwhile, who sees the controls, and how it is laid out on a phone and a tablet.
// jsdom has no layout, so the widths are checked by the classes that decide them and by the width given to matchMedia.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
let restoreMedia: (() => void) | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  restoreMedia?.()
  restoreMedia = undefined
})

// A screen under 768 px wide, or one of a tablet's 768 px (which is not a phone).
function width(px: number) {
  const real = window.matchMedia
  window.matchMedia = ((query: string) => ({
    matches: px < 768 && /max-width: 767px/.test(query),
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
    onchange: null,
  })) as typeof window.matchMedia
  restoreMedia = () => void (window.matchMedia = real)
}

interface Scene {
  ids: string[]
  send: Send
}

async function open(
  options: { path?: string; readOnly?: boolean; pin?: number[]; layout?: 'cards'; before?: (s: Scene) => void } = {},
) {
  let scene!: Scene
  m = await mount(listShell, {
    fixtures: {
      mode: 'single',
      empty: true,
      data: options.readOnly
        ? (d) => {
            d.spaces[0].info.permissions = ['read']
            d.spaces[0].info.role = 'viewer'
          }
        : undefined,
    },
    entries: (server) => {
      const send = sender(server)
      send('POST', '/folders', { path: '文案' })
      const ids = ['甲', '乙', '丙', '丁', '戊'].map(
        (title) =>
          (
            send('POST', '/pages', { folder: '文案', meta: { title, tags: ['常用'] }, body: `${title}\n` }).body as {
              id: string
            }
          ).id,
      )
      for (const i of options.pin ?? []) send('POST', '/folders/pins', { folder: '文案', pin: ids[i] })
      scene = { ids, send }
      options.before?.(scene)
      return [options.path ?? '/s/default/f/文案']
    },
  })
  await settle(() => document.querySelector('[data-file-key^="p:"]') !== null, 'the listing')
  return scene
}

const section = () => document.querySelector<HTMLElement>('[data-slot="pinned-section"]')
const pinnedTitles = () =>
  [...(section()?.querySelectorAll('li[data-pin] [data-file-key]') ?? [])].map((e) => e.textContent?.slice(0, 1))
const pinnedIds = () =>
  [...(section()?.querySelectorAll<HTMLElement>('li[data-pin]') ?? [])].map((e) => e.getAttribute('data-pin')!)
const rowKeys = () =>
  [...document.querySelectorAll<HTMLElement>('[data-file-key^="p:"]')]
    .filter((e) => !section()?.contains(e))
    .map((e) => e.getAttribute('data-file-key')!.slice(2))
const orderRequests = () => m!.requests.filter((r) => r.method === 'PUT' && r.url.endsWith('/folders/pins'))
const pinRow = (id: string) => section()!.querySelector<HTMLElement>(`li[data-pin="${id}"]`)!
// "Move up" or "Move down" in the menu of a pinned page.
const moveItem = async (id: string, by: -1 | 1) => {
  await act(async () => {
    const at = { bubbles: true, cancelable: true, clientX: 5, clientY: 5, button: 2 }
    pinRow(id).querySelector('a')!.dispatchEvent(new MouseEvent('contextmenu', at))
  })
  await settle(() => document.querySelector(`[role="menuitem"][data-sort-move="${by}"]`) !== null, 'the menu')
  return document.querySelector<HTMLElement>(`[role="menuitem"][data-sort-move="${by}"]`)!
}
const move = async (id: string, by: -1 | 1) => click(await moveItem(id, by))
const listQueries = () =>
  m!.requests
    .filter((r) => r.method === 'GET' && /\/pages\?/.test(r.url))
    .map((r) => new URL(r.url, 'http://x').searchParams)

describe('the pinned section', () => {
  it('comes first, in the order of the pins, and the rows leave those pages out', async () => {
    const s = await open({ pin: [3, 1] })
    expect(section()!.querySelector('h2')!.textContent).toBe(t.pins.heading)
    expect(pinnedIds()).toEqual([s.ids[3], s.ids[1]])
    expect(pinnedTitles()).toEqual(['丁', '乙'])
    expect(rowKeys().sort()).toEqual([s.ids[0], s.ids[2], s.ids[4]].sort())
    // The listing asked for it; the section comes before the rows.
    expect(listQueries().some((q) => q.get('pins') === 'first' && q.get('folder') === '文案')).toBe(true)
    const all = [...document.querySelectorAll('[data-file-key^="p:"]')]
    expect(section()!.contains(all[0])).toBe(true)
  })

  it('is not there when nothing is pinned, nor in a listing that a filter narrows', async () => {
    await open()
    expect(section()).toBeNull()
    await m!.unmount()
    m = undefined
    await open({ path: '/s/default/t/常用', pin: [0] })
    expect(section()).toBeNull()
    expect(listQueries().every((q) => !q.has('pins'))).toBe(true)
  })

  it('marks a pinned page where there is no section', async () => {
    const s = await open({ path: '/s/default/t/常用', pin: [2] })
    const mark = document.querySelector(`[data-file-key="p:${s.ids[2]}"] [data-slot="pin-mark"]`)
    expect(mark?.getAttribute('aria-label')).toBe(t.pins.mark)
    expect(document.querySelectorAll('[data-slot="pin-mark"]')).toHaveLength(1)
  })

  it('moves a page down and up from its menu, where the ends have no way on', async () => {
    const s = await open({ pin: [0, 1, 2] })
    const up = await moveItem(s.ids[0], -1)
    expect(up.textContent).toBe(t.sort.up)
    expect(up.hasAttribute('data-disabled')).toBe(true)
    const down = document.querySelector<HTMLElement>('[role="menuitem"][data-sort-move="1"]')!
    expect(down.textContent).toBe(t.sort.down)
    await click(down)
    await settle(() => pinnedIds()[0] === s.ids[1], 'the new order')
    expect(pinnedIds()).toEqual([s.ids[1], s.ids[0], s.ids[2]])
    const sent = JSON.parse(orderRequests()[0].body!)
    expect(sent).toMatchObject({ folder: '文案', pins: [s.ids[1], s.ids[0], s.ids[2]] })
    expect(sent.baseRev).toMatch(/^[0-9a-f]{40}$/)
    await settle(() => document.querySelector('[role="menu"]') === null, 'the menu gone')
    await move(s.ids[2], -1)
    await settle(() => pinnedIds()[1] === s.ids[2], 'moved up')
    expect(pinnedIds()).toEqual([s.ids[1], s.ids[2], s.ids[0]])
  })

  it('moves a page with Alt+Up and Alt+Down on its row', async () => {
    const s = await open({ pin: [0, 1] })
    const row = section()!.querySelector<HTMLElement>(`li[data-pin="${s.ids[1]}"]`)!
    await press(row, 'ArrowUp', { altKey: true })
    await settle(() => pinnedIds()[0] === s.ids[1], 'moved by key')
    // Without Alt nothing moves.
    await press(row, 'ArrowDown')
    expect(orderRequests()).toHaveLength(1)
    await press(row, 'ArrowDown', { altKey: true })
    await settle(() => pinnedIds()[0] === s.ids[0], 'moved back')
  })

  it('sends the order of a drag of one row to the place of another', async () => {
    const s = await open({ pin: [0, 1, 2] })
    layOut(s.ids.slice(0, 3).map(pinRow))
    await dragBy(pinRow(s.ids[0]), { y: 80 })
    await settle(() => pinnedIds()[2] === s.ids[0], 'the dropped order')
    expect(JSON.parse(orderRequests()[0].body!).pins).toEqual([s.ids[1], s.ids[2], s.ids[0]])
    expect(pinnedIds()).toEqual([s.ids[1], s.ids[2], s.ids[0]])
  })

  it('taken out of the section it is moved: dropped on a folder it goes there, and the order stays', async () => {
    const s = await open({ pin: [0, 1, 2], before: (sc) => void sc.send('POST', '/folders', { path: '文案/旧' }) })
    await settle(() => document.querySelector('[data-file-key="f:文案/旧"]') !== null, 'the folder')
    layOut(s.ids.slice(0, 3).map(pinRow))
    const folder = document.querySelector('[data-file-key="f:文案/旧"] a')!
    await dragBy(
      pinRow(s.ids[0]).querySelector('a')!,
      { y: 400 },
      {
        over: folder,
        look: () => expect(document.querySelector('[data-slot="carried"]')).not.toBeNull(),
      },
    )
    await settle(() => document.body.textContent!.includes(t.manage.moved(1, '旧')), 'moved')
    expect(orderRequests()).toHaveLength(0)
  })

  it('reads the pins again and makes the move once more when somebody changed them meanwhile', async () => {
    const s = await open({ pin: [0, 1] })
    // Another person pins a third page after this one loaded the section.
    s.send('POST', '/folders/pins', { folder: '文案', pin: s.ids[2] })
    await move(s.ids[0], 1)
    await settle(() => orderRequests().length === 2, 'the second try')
    const [first, second] = orderRequests().map((r) => JSON.parse(r.body!))
    expect(first.pins).toEqual([s.ids[1], s.ids[0]])
    // The same move on the pins as they are now: 甲 one place down.
    expect(second.pins).toEqual([s.ids[1], s.ids[0], s.ids[2]])
    expect(second.baseRev).not.toBe(first.baseRev)
    await settle(() => pinnedIds().length === 3 && pinnedIds()[0] === s.ids[1], 'the result')
    expect(pinnedIds()).toEqual([s.ids[1], s.ids[0], s.ids[2]])
  })

  it('tells the person when the move no longer makes sense after the pins changed', async () => {
    const s = await open({ pin: [0, 1] })
    s.send('POST', '/folders/pins', { folder: '文案', unpin: s.ids[0] })
    await move(s.ids[0], 1)
    await settle(() => document.body.textContent?.includes(t.pins.reorderFailed) === true, 'the notice')
    expect(orderRequests()).toHaveLength(1)
  })

  it('reads the listing again from the top, once, when the pins changed before the next page', async () => {
    const s = await open({
      pin: [0],
      before: (sc) => {
        for (let i = 0; i < 55; i++)
          sc.send('POST', '/pages', { folder: '文案', meta: { title: `多${i}` }, body: 'x\n' })
      },
    })
    const loadMore = () =>
      [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === t.list.loadMore)
    await settle(() => loadMore() !== undefined, 'the button for more')
    // Somebody else pins a page after the first page was loaded.
    s.send('POST', '/folders/pins', { folder: '文案', pin: s.ids[4] })
    const before = listQueries().length
    await click(loadMore())
    await settle(() => pinnedIds().includes(s.ids[4]), 'the section as it is now')
    const asked = listQueries().slice(before)
    // The next page was refused, the first page was read again, and nothing more without the person asking.
    expect(asked.map((q) => q.has('cursor'))).toEqual([true, false])
    expect(document.body.textContent).not.toContain(t.list.loadingMore)
    // The rows leave both pinned pages out, and the next page now comes.
    expect(rowKeys()).not.toContain(s.ids[4])
    await click(loadMore())
    await settle(() => rowKeys().length === 58, 'every row')
    expect(new Set(rowKeys()).size).toBe(58)
  })

  it('has no buttons and cannot be dragged for someone who cannot write', async () => {
    await open({ pin: [0, 1], readOnly: true })
    expect(section()).not.toBeNull()
    expect(section()!.querySelectorAll('[data-sort-move]')).toHaveLength(0)
    expect(section()!.querySelector('[data-pick]')).toBeNull()
  })
})

describe('pinning from the menu', () => {
  const menuItems = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map((i) => i.textContent)
  const openMenu = async (id: string) => {
    await act(async () => {
      document
        .querySelector(`[data-file-key="p:${id}"] a`)!
        .dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 40 }))
    })
    await settle(() => menuItems().length > 0, 'the menu')
  }
  const item = (text: string) =>
    [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent === text)

  it('offers Pin to top for a page, which then shows in the section, and Unpin for a pinned one', async () => {
    const s = await open({ pin: [0] })
    await openMenu(s.ids[2])
    expect(menuItems()).toContain(t.pins.pin)
    expect(menuItems()).not.toContain(t.pins.unpin)
    await click(item(t.pins.pin))
    await settle(() => pinnedIds().includes(s.ids[2]), 'the page in the section')
    expect(
      JSON.parse(m!.requests.find((r) => r.method === 'POST' && r.url.endsWith('/folders/pins'))!.body!),
    ).toMatchObject({
      folder: '文案',
      pin: s.ids[2],
    })
    await act(async () => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    await settle(() => menuItems().length === 0, 'closed')
    await openMenu(s.ids[0])
    expect(menuItems()).toContain(t.pins.unpin)
    await click(item(t.pins.unpin))
    await settle(() => !pinnedIds().includes(s.ids[0]), 'the page out of the section')
  })

  it('says the folder has as many pins as it may when it is full', async () => {
    const s = await open({
      before: (sc) => {
        for (let i = 0; i < 20; i++) {
          const id = (
            sc.send('POST', '/pages', { folder: '文案', meta: { title: `满${i}` }, body: 'x\n' }).body as { id: string }
          ).id
          sc.send('POST', '/folders/pins', { folder: '文案', pin: id })
        }
      },
    })
    await openMenu(s.ids[0])
    await click(item(t.pins.pin))
    const limit = apiErrorText('pin_limit', {}, '')!
    await settle(() => document.body.textContent?.includes(limit) === true, 'the limit in the notice')
  })

  it('is not in the menu for someone who cannot write', async () => {
    const s = await open({ readOnly: true })
    await openMenu(s.ids[0])
    expect(menuItems()).not.toContain(t.pins.pin)
    expect(menuItems()).not.toContain(t.pins.unpin)
  })
})

describe('pinning from the page', () => {
  it('says the folder has as many pins as it may when it is full', async () => {
    let opened = ''
    m = await mount(null, {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: (fx) => {
        const space = sharedSpace(fx.data, 'editor').info.id
        const owner = fx.on(space)
        const make = (title: string) =>
          (owner('POST', '/pages', { folder: 'Notes', meta: { title }, body: '正文' }).body as { id: string }).id
        for (let i = 0; i < 20; i++) owner('POST', '/folders/pins', { folder: 'Notes', pin: make(`满${i}`) })
        opened = make('当前页')
        return [`/s/${space}/p/${opened}`]
      },
      routes: [
        {
          path: '/s/:space/p/:id',
          element: (
            <SidebarProvider>
              <QuickCaptureProvider>
                <FileOpsProvider>
                  <PageEditor />
                </FileOpsProvider>
              </QuickCaptureProvider>
            </SidebarProvider>
          ),
        },
      ],
    })
    await settle(() => byLabel(t.editor.more) !== null, 'the editor')
    await click(byLabel(t.editor.more))
    const pinItem = () =>
      [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((i) => i.textContent === t.pins.pin)
    await settle(() => pinItem() !== undefined, 'the menu')
    await click(pinItem())
    const limit = apiErrorText('pin_limit', {}, '')!
    await settle(() => document.body.textContent?.includes(limit) === true, 'the limit in the notice')
    expect(opened).not.toBe('')
  })
})

describe('on a phone and a tablet', () => {
  const check = () => {
    const rows = [...section()!.querySelectorAll<HTMLElement>('li[data-pin]')]
    expect(rows.length).toBe(2)
    for (const row of rows) {
      // The row has the whole width, may shrink, and is picked up anywhere; there is nothing beside it.
      expect(row.className).toMatch(/\bmin-w-0\b/)
      expect(row.hasAttribute('data-pick')).toBe(true)
      expect(row.children).toHaveLength(1)
    }
    expect(section()!.className).not.toMatch(/overflow-x/)
    expect(section()!.querySelector('ul')!.className).not.toMatch(/overflow-x/)
  }

  it('375 px: the same rows', async () => {
    width(375)
    await open({ pin: [0, 1] })
    check()
  })

  it('375 px: a pinned page is the row every list has, with its own menu button', async () => {
    width(375)
    const s = await open({ pin: [0, 1] })
    const rows = [...section()!.querySelectorAll<HTMLElement>('li[data-pin]')]
    for (const row of rows) {
      expect(row.querySelectorAll('[data-slot="entry-row"]')).toHaveLength(1)
      const more = row.querySelector<HTMLElement>('[data-slot="entry-row"] button[aria-label^="' + t.manage.more + '"]')
      expectCompactHit(more)
    }
    expect(pinnedIds()).toEqual([s.ids[0], s.ids[1]])
  })

  it('768 px: the same rows', async () => {
    width(768)
    await open({ pin: [0, 1] })
    check()
  })
})
