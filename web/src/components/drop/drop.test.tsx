// @vitest-environment jsdom
import { connection } from '@/api/exchange'
import { api, ApiError } from '@/api/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { Route, Routes } from 'react-router'
import { seedDrop } from '@/api/fixtures/data/drop'
import type { FixtureData } from '@/api/fixtures/data/model'
import { Toaster } from '@/components/ui/sonner'
import { SidebarProvider } from '@/components/ui/sidebar'
import {
  click,
  installDomShims,
  LocationProbe,
  locationText,
  mount,
  press,
  settle,
  type,
  type FxMounted,
} from '@/testing/harness'
import { FakeXhr } from '@/testing/fakeXhr'
import { tdr } from '@/i18n/drop'
import DropPage from './DropPage'
import { DropShortcut } from './DropShortcut'
import { expectTapArea } from '@/testing/touch'

// The drop area's page (docs/api.md, "Drop area"): what it shows, what a paste, a drop and the buttons of an item send, the
// live stream, and where it is not offered.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// A fake EventSource the test drives: the page opens one, the test says what the server sent.
class FakeSource {
  static all: FakeSource[] = []
  url: string
  closed = false
  onopen: (() => void) | null = null
  onerror: (() => void) | null = null
  listeners: Record<string, (() => void)[]> = {}
  constructor(url: string) {
    this.url = url
    FakeSource.all.push(this)
  }
  addEventListener(name: string, fn: () => void) {
    ;(this.listeners[name] ??= []).push(fn)
  }
  close() {
    this.closed = true
  }
  emit(name: string) {
    for (const fn of this.listeners[name] ?? []) fn()
  }
}

const page = (
  <SidebarProvider>
    <Toaster />
    <LocationProbe />
    <DropShortcut />
    <Routes>
      <Route path="/drop" element={<DropPage />} />
      <Route path="*" element={<div>elsewhere</div>} />
    </Routes>
  </SidebarProvider>
)

async function boot(scene?: (d: FixtureData) => void, mode: 'accounts' | 'single' = 'accounts') {
  FakeSource.all = []
  vi.stubGlobal('EventSource', FakeSource)
  m = await mount(page, {
    entries: ['/drop'],
    signIn: mode === 'accounts',
    fixtures: {
      mode,
      empty: true,
      data: (d) => {
        if (mode === 'accounts') seedDrop(d.drop, d.auth.users[0]!.id, Date.now())
        scene?.(d)
      },
    },
  })
  if (mode === 'accounts') await settle(() => rows().length > 0, 'the items')
}
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-drop-item]')]
const row = (id: string) => document.querySelector<HTMLElement>(`[data-drop-item="${id}"]`)!
const button = (within: ParentNode, label: string) =>
  [...within.querySelectorAll<HTMLElement>('button, a')].find((b) => b.getAttribute('aria-label') === label)!
const box = () => document.querySelector<HTMLTextAreaElement>('textarea')!
const posts = (url: string) => m!.requests.filter((r) => r.method === 'POST' && r.url.startsWith(url))
const reads = () => m!.requests.filter((r) => r.method === 'GET' && r.url === '/api/drop').length

// A paste event as a browser sends it: with the text, and any files, in its clipboard data.
function paste(target: Element | Document, data: { text?: string; files?: File[] }) {
  const ev = new Event('paste', { bubbles: true, cancelable: true }) as Event & { clipboardData: unknown }
  ev.clipboardData = { files: data.files ?? [], getData: (k: string) => (k === 'text/plain' ? (data.text ?? '') : '') }
  act(() => void target.dispatchEvent(ev))
  return ev
}
const png = (name = 'image.png') =>
  new File([Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0])], name, { type: 'image/png' })

describe('what the page shows', () => {
  it('a list that could not be read is one part among the others of the page', async () => {
    vi.stubGlobal('EventSource', FakeSource)
    vi.spyOn(api, 'drop').mockRejectedValue(new ApiError(500, 'internal', 'Broken.'))
    m = await mount(page, { entries: ['/drop'], signIn: true, fixtures: { mode: 'accounts', empty: true } })
    await settle(() => document.querySelector('[data-slot="error-state"]') !== null, 'the failure')
    // Not the tall block of a page that is all list.
    expect(document.querySelector('[data-slot="error-state"]')!.className).not.toContain('min-h-')
    vi.restoreAllMocks()
  })

  it('lists the pinned item first, then the newest, with the room used and the expiry', async () => {
    await boot()
    expect(rows()[0].dataset.drop_item ?? rows()[0].getAttribute('data-drop-item')).toBe('01FDROP001')
    expect(rows().map((r) => r.getAttribute('data-drop-item'))).toEqual([
      '01FDROP001',
      '01FDROP002',
      '01FDROP003',
      '01FDROP004',
      '01FDROP005',
    ])
    expect(document.querySelector('[data-slot="drop-usage"]')!.textContent).toContain('/')
    expect(document.querySelector<HTMLSelectElement>('select')!.value).toBe('7')
    expect(document.title).toBe(tdr.title)
  })

  it('shows every text as text, a link only as an http(s) anchor, a picture as a picture and a file as a download', async () => {
    await boot((d) => {
      const me = d.auth.users[0]!.id
      d.drop.byUser[me]!.items.push({
        id: '01FDROPEVIL',
        kind: 'link',
        url: 'javascript:alert(1)',
        bytes: 19,
        pinned: false,
        created: Date.now() - 10_000,
        expiresAt: null,
      })
    })
    const text = row('01FDROP002')
    expect(text.textContent).toContain('Wifi at the studio: crocus-77 (the <b>lower</b> case one)')
    expect(text.querySelector('b')).toBeNull()
    const link = row('01FDROP001').querySelector('a[href^="https://example.org"]')!
    expect(link.getAttribute('rel')).toBe('noopener noreferrer')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(row('01FDROPEVIL').querySelector('a[href]')).toBeNull()
    expect(row('01FDROPEVIL').textContent).toContain('javascript:alert(1)')
    const img = row('01FDROP004').querySelector('img')!
    expect(img.getAttribute('src')).toBe('/api/drop/01FDROP004/file?inline=1')
    const dl = row('01FDROP004').querySelector<HTMLAnchorElement>('a[download]')!
    expect(dl.getAttribute('href')).toBe('/api/drop/01FDROP004/file')
    expect(row('01FDROP005').querySelector('img')).toBeNull()
  })

  it('folds a long text until asked', async () => {
    await boot()
    const long = row('01FDROP003')
    const more = [...long.querySelectorAll('button')].find((b) => b.textContent === tdr.item.showMore)!
    expect(long.querySelector('p')!.className).toContain('line-clamp-6')
    expect(more.getAttribute('aria-expanded')).toBe('false')
    await click(more)
    expect(long.querySelector('p')!.className).not.toContain('line-clamp-6')
  })

  it('says what to do when there is nothing yet', async () => {
    FakeSource.all = []
    vi.stubGlobal('EventSource', FakeSource)
    m = await mount(page, { entries: ['/drop'], signIn: true, fixtures: { mode: 'accounts', empty: true } })
    await settle(() => document.querySelector('[data-slot="drop-empty"]') !== null, 'the empty state')
    expect(document.querySelector('[data-slot="drop-empty"]')!.textContent).toBe(tdr.list.empty)
  })

  it('is a not-found page in single-user mode, where there is no drop area', async () => {
    await boot(undefined, 'single')
    await settle(() => m!.requests.some((r) => r.url === '/api/session'), 'the session')
    await settle(() => document.querySelector('[data-slot="drop-page"]') === null, 'the page to be a not-found page')
    expect(document.body.textContent).not.toContain(tdr.title)
    expect(m!.requests.filter((r) => r.url.startsWith('/api/drop'))).toHaveLength(0)
  })

  it('has touch targets of 44 px on every button of an item and no fixed width that could push a phone sideways', async () => {
    await boot()
    for (const b of row('01FDROP002').querySelectorAll<HTMLElement>('button, a[download]')) {
      expectTapArea(b, b.getAttribute('aria-label') ?? '')
    }
    // The expiry shares the line of the actions only while it has room there.
    expect(row('01FDROP002').querySelector('[data-slot="expires"]')!.className).toContain('basis-24')
    const page = document.querySelector<HTMLElement>('[data-slot="drop-page"]')!
    expect(page.innerHTML).not.toMatch(/\bw-\[\d{3,}px\]|\bmin-w-\[\d{3,}px\]/)
  })
})

describe('putting things in', () => {
  it('adds a typed text, and a typed address as a link; asks for something to write first', async () => {
    await boot()
    const form = document.querySelector('form')!
    await act(async () => void form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    expect(posts('/api/drop')).toHaveLength(0)
    await type(box(), 'a note for later')
    await act(async () => void form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
    await settle(() => posts('/api/drop').length === 1, 'the post')
    expect(JSON.parse(posts('/api/drop')[0].body!)).toEqual({ kind: 'text', text: 'a note for later' })
    await settle(() => box().value === '', 'the box to clear')
    await type(box(), '  https://example.org/read  ')
    await press(box(), 'Enter', { ctrlKey: true })
    await settle(() => posts('/api/drop').length === 2, 'the second post')
    expect(JSON.parse(posts('/api/drop')[1].body!)).toEqual({ kind: 'link', url: 'https://example.org/read' })
  })

  it('takes a text pasted anywhere on the page at once, and leaves a paste into the box in the box', async () => {
    await boot()
    const ev = paste(document.body, { text: 'pasted on the page' })
    expect(ev.defaultPrevented).toBe(true)
    await settle(() => posts('/api/drop').length === 1, 'the post')
    expect(JSON.parse(posts('/api/drop')[0].body!)).toEqual({ kind: 'text', text: 'pasted on the page' })
    const inBox = paste(box(), { text: 'typed in the box' })
    expect(inBox.defaultPrevented).toBe(false)
    expect(posts('/api/drop')).toHaveLength(1)
    // A field that is not the box keeps its own paste.
    const other = document.createElement('input')
    document.body.appendChild(other)
    expect(paste(other, { text: 'elsewhere' }).defaultPrevented).toBe(false)
    other.remove()
  })

  it('sends a picture pasted anywhere, named for the moment as browsers all call it image.png', async () => {
    await boot()
    paste(document.body, { files: [png()] })
    await settle(() => posts('/api/drop/files').length === 1, 'the upload')
    const url = posts('/api/drop/files')[0].url
    expect(decodeURIComponent(url)).toMatch(/name=pasted-\d{8}-\d{6}\.png$/)
    await settle(() => rows().some((r) => r.textContent!.includes('pasted-')), 'the new item')
    // The same inside the box.
    paste(box(), { files: [png('holiday.png')] })
    await settle(() => posts('/api/drop/files').length === 2, 'the second upload')
    expect(posts('/api/drop/files')[1].url).toBe('/api/drop/files?name=holiday.png')
  })

  it('sends dropped files and shows where to let go while dragging', async () => {
    await boot()
    const dz = document.querySelector<HTMLElement>('[data-slot="drop-page"]')!
    const dt = { types: ['Files'], files: [png('dropped.png')], getData: () => '', dropEffect: 'none' }
    const fire = (name: string) =>
      act(async () => {
        const e = new Event(name, { bubbles: true, cancelable: true }) as Event & { dataTransfer: unknown }
        e.dataTransfer = dt
        dz.dispatchEvent(e)
      })
    await fire('dragenter')
    expect(document.querySelector('[data-slot="drop-overlay"]')!.textContent).toContain(tdr.add.dropHere)
    await fire('drop')
    expect(document.querySelector('[data-slot="drop-overlay"]')).toBeNull()
    await settle(() => posts('/api/drop/files').length === 1, 'the upload')
    expect(posts('/api/drop/files')[0].url).toBe('/api/drop/files?name=dropped.png')
  })

  it('does not send a file over the cap, and says so', async () => {
    await boot()
    const big = new File([new Uint8Array(8)], 'huge.bin')
    Object.defineProperty(big, 'size', { value: 200 * 1024 * 1024 })
    paste(document.body, { files: [big] })
    await settle(() => document.body.textContent!.includes('huge.bin'), 'the notice')
    expect(posts('/api/drop/files')).toHaveLength(0)
    expect(document.body.textContent).toContain('100 MB')
  })

  it('shows the server’s refusal in words when there is no room', async () => {
    await boot()
    m!.fx.fail('POST', '/api/drop', 413, { code: 'drop_quota_exceeded', limit: 1073741824, used: 1073741000 })
    await type(box(), 'x')
    await act(
      async () =>
        void document.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })),
    )
    await settle(() => document.querySelector('[data-sonner-toast][data-type="error"]') !== null, 'the notice')
    expect(box().value).toBe('x')
  })
})

describe('the buttons of an item', () => {
  it('copies a text and a link; says so', async () => {
    await boot()
    const writeText = vi.fn(async () => undefined)
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })
    await click(button(row('01FDROP002'), tdr.item.copy))
    expect(writeText).toHaveBeenCalledWith('Wifi at the studio: crocus-77 (the <b>lower</b> case one)')
    await settle(() => button(row('01FDROP002'), tdr.item.copied) !== undefined, 'the mark')
    await click(button(row('01FDROP001'), tdr.item.copy))
    expect(writeText).toHaveBeenLastCalledWith('https://example.org/trip?day=3')
    // A file has no copy button.
    expect(button(row('01FDROP005'), tdr.item.copy)).toBeUndefined()
  })

  it('selects the text for the person when no way of copying works', async () => {
    await boot()
    vi.stubGlobal('navigator', { ...navigator, clipboard: undefined })
    document.execCommand = vi.fn(() => false)
    await click(button(row('01FDROP002'), tdr.item.copy))
    await settle(() => document.querySelector('[data-sonner-toast]') !== null, 'the hint')
    await settle(() => window.getSelection()!.toString().includes('Wifi at the studio'), 'the text to be selected')
  })

  it('pins and unpins', async () => {
    await boot()
    await click(button(row('01FDROP002'), tdr.item.pin))
    await settle(() => m!.requests.some((r) => r.method === 'PATCH' && r.url === '/api/drop/01FDROP002'), 'the patch')
    expect(JSON.parse(m!.requests.find((r) => r.method === 'PATCH')!.body!)).toEqual({ pinned: true })
    await settle(
      () =>
        rows()[0].getAttribute('data-drop-item') !== '01FDROP001' ||
        rows()[1].getAttribute('data-drop-item') === '01FDROP001',
      'the order',
    )
    await settle(() => button(row('01FDROP002'), tdr.item.unpin) !== undefined, 'the unpin button')
  })

  it('deletes only on the second tap', async () => {
    await boot()
    await click(button(row('01FDROP005'), tdr.item.delete))
    expect(m!.requests.some((r) => r.method === 'DELETE')).toBe(false)
    const sure = [...row('01FDROP005').querySelectorAll('button')].find((b) => b.textContent === tdr.item.deleteSure)!
    await click(sure)
    await settle(() => m!.requests.some((r) => r.method === 'DELETE' && r.url === '/api/drop/01FDROP005'), 'the delete')
    await settle(() => !rows().some((r) => r.getAttribute('data-drop-item') === '01FDROP005'), 'the row to go')
  })

  it('moves an item to the inbox: a page is made and the item goes', async () => {
    await boot()
    await click(button(row('01FDROP002'), tdr.item.toInbox))
    await settle(() => posts('/api/drop/01FDROP002/inbox').length === 1, 'the move')
    await settle(() => !rows().some((r) => r.getAttribute('data-drop-item') === '01FDROP002'), 'the row to go')
    const pages = m!.fx.data.spaces[0].pages
    expect(pages.some((p) => p.body.includes('Wifi at the studio'))).toBe(true)
    await settle(() => document.body.textContent!.includes(tdr.item.movedToInbox), 'the notice')
  })

  it('changes the expiry, which the server applies to what is there', async () => {
    await boot()
    const select = document.querySelector<HTMLSelectElement>('select')!
    await type(select, '30')
    await settle(() => m!.requests.some((r) => r.method === 'PUT' && r.url === '/api/drop/expiry'), 'the put')
    expect(JSON.parse(m!.requests.find((r) => r.method === 'PUT')!.body!)).toEqual({ days: 30 })
    await settle(() => document.querySelector<HTMLSelectElement>('select')!.value === '30', 'the choice')
  })
})

describe('shortening the expiry', () => {
  const dialog = () => document.querySelector<HTMLElement>('[role="alertdialog"]')
  const put = () => m!.requests.filter((r) => r.method === 'PUT' && r.url === '/api/drop/expiry')
  const dialogButton = (label: string) =>
    [...dialog()!.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent === label)!

  it('asks first when the new choice would delete items now, says how many, and changes nothing on cancel', async () => {
    await boot()
    const select = document.querySelector<HTMLSelectElement>('select')!
    // The one item made 26 hours ago is past one day; the pinned one and the younger ones are not.
    await type(select, '1')
    await settle(() => dialog() !== null, 'the question')
    expect(dialog()!.textContent).toContain(tdr.expiry.confirmBody(1, false))
    expect(put()).toHaveLength(0)
    await click(dialogButton(tdr.expiry.cancel))
    await settle(() => dialog() === null, 'the question to close')
    expect(put()).toHaveLength(0)
    expect(document.querySelector<HTMLSelectElement>('select')!.value).toBe('7')
  })

  it('changes the choice when the question is confirmed', async () => {
    await boot()
    await type(document.querySelector<HTMLSelectElement>('select')!, '1')
    await settle(() => dialog() !== null, 'the question')
    await click(dialogButton(tdr.expiry.confirmAction))
    await settle(() => put().length === 1, 'the put')
    expect(JSON.parse(put()[0].body!)).toEqual({ days: 1 })
    await settle(() => document.querySelector<HTMLSelectElement>('select')!.value === '1', 'the choice')
  })

  it('does not ask for a longer choice, for never, or when nothing would go', async () => {
    await boot()
    const select = () => document.querySelector<HTMLSelectElement>('select')!
    await type(select(), '30')
    await settle(() => put().length === 1, 'the longer choice')
    await settle(() => select().value === '30', 'the choice')
    await type(select(), '0')
    await settle(() => put().length === 2, 'never')
    expect(dialog()).toBeNull()
  })

  it('counts from the fresh start of an item that was unpinned lately, not from when it was made', async () => {
    await boot((d) => {
      // Made 26 hours ago, unpinned just now: it has 7 days from now, so one day does not delete it.
      const it = d.drop.byUser[d.auth.users[0]!.id]!.items.find((x) => x.id === '01FDROP005')!
      it.expiresAt = Date.now() + 7 * 24 * 3_600_000
    })
    await type(document.querySelector<HTMLSelectElement>('select')!, '1')
    await settle(() => put().length === 1, 'the put')
    expect(dialog()).toBeNull()
  })

  it('says "at least" when more items are not loaded yet', async () => {
    await boot((d) => {
      const p = d.drop.byUser[d.auth.users[0]!.id]!
      for (let i = 0; i < 60; i++)
        p.items.push({
          id: `01FDOLD${String(i).padStart(3, '0')}`,
          kind: 'text',
          text: 'old',
          bytes: 3,
          pinned: false,
          created: Date.now() - 5 * 24 * 3_600_000 - i,
          expiresAt: Date.now() + 2 * 24 * 3_600_000 - i,
        })
    })
    await type(document.querySelector<HTMLSelectElement>('select')!, '1')
    await settle(() => dialog() !== null, 'the question')
    // The first page holds 50 items: 45 of the old ones and the one made 26 hours ago are past one day.
    expect(dialog()!.textContent).toContain(tdr.expiry.confirmBody(46, true))
  })

  it('asks when none of the loaded items is past the time but more are not loaded, and not for a longer one', async () => {
    await boot((d) => {
      // 60 items made just now push the one of 26 hours ago off the first page.
      const p = d.drop.byUser[d.auth.users[0]!.id]!
      for (let i = 0; i < 60; i++)
        p.items.push({
          id: `01FDNEW${String(i).padStart(3, '0')}`,
          kind: 'text',
          text: 'new',
          bytes: 3,
          pinned: false,
          created: Date.now() - i,
          expiresAt: Date.now() + 7 * 24 * 3_600_000 - i,
        })
    })
    const select = () => document.querySelector<HTMLSelectElement>('select')!
    await type(select(), '1')
    await settle(() => dialog() !== null, 'the question')
    expect(dialog()!.textContent).toContain('可能有超过该期限的项目')
    expect(dialog()!.textContent).not.toMatch(/\d/)
    expect(put()).toHaveLength(0)
    await click(dialogButton(tdr.expiry.cancel))
    await settle(() => dialog() === null, 'the question to close')
    await type(select(), '30')
    await settle(() => put().length === 1, 'the longer choice')
    expect(dialog()).toBeNull()
  })
})

describe('the live stream', () => {
  it('reads the list again when another device changes something, and closes with the page', async () => {
    await boot()
    expect(FakeSource.all).toHaveLength(1)
    expect(FakeSource.all[0].url).toBe('/api/drop/events')
    const before = reads()
    m!.fx.data.drop.byUser[m!.fx.data.auth.users[0]!.id]!.items.push({
      id: '01FDROPNEW',
      kind: 'text',
      text: 'from the phone',
      bytes: 14,
      pinned: false,
      created: Date.now(),
      expiresAt: null,
    })
    await act(async () => FakeSource.all[0].emit('added'))
    await settle(
      () => reads() > before && rows().some((r) => r.getAttribute('data-drop-item') === '01FDROPNEW'),
      'the new item',
    )
    await m!.unmount()
    m = undefined
    expect(FakeSource.all.every((s) => s.closed)).toBe(true)
  })

  it('an open stream that ends is no suspicion, and is opened again after 1 to 5 seconds, not all at one moment', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const random = vi.spyOn(Math, 'random').mockReturnValue(0.75)
    try {
      await boot()
      const trouble = vi.fn()
      const off = connection.onTrouble(trouble)
      await act(async () => {
        FakeSource.all[0].onopen?.()
        FakeSource.all[0].onerror?.()
      })
      await act(async () => void (await vi.advanceTimersByTimeAsync(3_500)))
      expect(FakeSource.all).toHaveLength(1)
      await act(async () => void (await vi.advanceTimersByTimeAsync(1_000)))
      expect(FakeSource.all).toHaveLength(2)
      expect(trouble).not.toHaveBeenCalled()
      // One that does not open is a reason to ask.
      await act(async () => FakeSource.all[1].onerror?.())
      expect(trouble).toHaveBeenCalledTimes(1)
      off()
    } finally {
      random.mockRestore()
      vi.useRealTimers()
    }
  })

  it('a stream that says nothing for a minute, not even that it is alive, is closed and opened again; so is one that does not open', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      await boot()
      await act(async () => FakeSource.all[0].onopen?.())
      for (let i = 0; i < 4; i++) {
        await act(async () => void (await vi.advanceTimersByTimeAsync(25_000)))
        await act(async () => FakeSource.all[0].emit('alive'))
      }
      expect(FakeSource.all[0].closed).toBe(false)
      await act(async () => void (await vi.advanceTimersByTimeAsync(66_000)))
      expect(FakeSource.all[0].closed).toBe(true)
      expect(FakeSource.all).toHaveLength(2)
      await act(async () => void (await vi.advanceTimersByTimeAsync(16_000)))
      expect(FakeSource.all[1].closed).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not reconnect after the server evicts it, until the tab gets focus', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      await boot()
      expect(FakeSource.all).toHaveLength(1)
      // The server sends "evicted" and ends the stream: the browser then reports an error.
      await act(async () => {
        FakeSource.all[0].emit('evicted')
        FakeSource.all[0].onerror?.()
      })
      await act(async () => void (await vi.advanceTimersByTimeAsync(10 * 60_000)))
      expect(FakeSource.all).toHaveLength(1)
      expect(FakeSource.all[0].closed).toBe(true)
      // The list is still read now and then, as without a stream.
      await act(async () => void window.dispatchEvent(new Event('focus')))
      expect(FakeSource.all).toHaveLength(2)
      expect(FakeSource.all[1].closed).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('does not reconnect after an eviction until the tab is shown again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    let state: DocumentVisibilityState = 'visible'
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => state)
    try {
      await boot()
      await act(async () => {
        FakeSource.all[0].emit('evicted')
        FakeSource.all[0].onerror?.()
      })
      await act(async () => void (await vi.advanceTimersByTimeAsync(5 * 60_000)))
      expect(FakeSource.all).toHaveLength(1)
      state = 'hidden'
      await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
      expect(FakeSource.all).toHaveLength(1)
      state = 'visible'
      await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
      expect(FakeSource.all).toHaveLength(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('polls instead when the browser has no EventSource', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      FakeSource.all = []
      vi.stubGlobal('EventSource', undefined)
      m = await mount(page, { entries: ['/drop'], signIn: true, fixtures: { mode: 'accounts', empty: true } })
      await settle(() => document.querySelector('[data-slot="drop-empty"]') !== null, 'the page')
      expect(document.body.textContent).toContain(tdr.stream.offline)
      const before = reads()
      await act(async () => void (await vi.advanceTimersByTimeAsync(21_000)))
      expect(reads()).toBeGreaterThan(before)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('the shortcut', () => {
  it('Alt+Shift+D opens the drop area from any page, and not with another modifier or over a dialog', async () => {
    FakeSource.all = []
    vi.stubGlobal('EventSource', FakeSource)
    m = await mount(page, { entries: ['/elsewhere'], signIn: true, fixtures: { mode: 'accounts', empty: true } })
    await settle(() => document.body.textContent!.includes('elsewhere'), 'the page')
    // The shortcut is there once the session says who is signed in.
    await settle(() => m!.requests.some((r) => r.url === '/api/session'), 'the session')
    await act(async () => void (await new Promise((r) => setTimeout(r, 100))))
    const key = (init: KeyboardEventInit) =>
      act(
        async () =>
          void window.dispatchEvent(
            new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code: 'KeyD', ...init }),
          ),
      )
    await key({ altKey: true })
    await key({ altKey: true, shiftKey: true, ctrlKey: true })
    expect(locationText()).not.toContain('/drop')
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    document.body.appendChild(dialog)
    await key({ altKey: true, shiftKey: true })
    expect(locationText()).not.toContain('/drop')
    dialog.remove()
    await key({ altKey: true, shiftKey: true })
    await settle(() => locationText().includes('/drop'), 'the drop area to open')
  })
})

describe('an upload on its way, and the kinds of item', () => {
  const bars = () => [...document.querySelectorAll<HTMLElement>('[data-sending]')]

  it('shows how far each file is, as a bar with its percent', async () => {
    await boot()
    let release: () => void = () => {}
    FakeXhr.onSend = (x) => {
      x.progress(3, 8)
      return new Promise<void>((r) => (release = r))
    }
    paste(document.body, { files: [png('slow.png')] })
    await settle(() => bars().length === 1, 'the item on its way')
    await settle(
      () => bars()[0].querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow') === '37',
      'the percent',
    )
    expect(bars()[0].textContent).toContain('37%')
    expect(bars()[0].textContent).toContain('slow.png')
    await act(async () => release())
    await settle(() => bars().length === 0, 'the item to be done')
    await settle(() => rows().some((r) => r.textContent!.includes('slow.png')), 'the new item')
  })

  it('says only that it is uploading, without a number, while nothing is said of its way', async () => {
    await boot()
    FakeXhr.onSend = () => new Promise<void>(() => {})
    paste(document.body, { files: [png('mute.png')] })
    await settle(() => bars().length === 1, 'the item on its way')
    expect(bars()[0].textContent).toContain(tdr.add.sending('mute.png'))
    expect(bars()[0].textContent).not.toMatch(/\d%/)
    const bar = bars()[0].querySelector('[role="progressbar"]')!
    expect(bar.hasAttribute('aria-valuenow')).toBe(false)
  })

  it('calls an upload off with its button, with no error and nothing added', async () => {
    await boot()
    FakeXhr.onSend = () => new Promise<void>(() => {})
    paste(document.body, { files: [png('never.png')] })
    await settle(() => bars().length === 1, 'the item on its way')
    const cancel = button(bars()[0], tdr.add.cancel('never.png'))
    expect(cancel).toBeTruthy()
    await click(cancel)
    await settle(() => bars().length === 0, 'the item to go')
    expect(document.body.textContent).not.toContain('never.png')
    expect(rows().some((r) => r.textContent!.includes('never.png'))).toBe(false)
  })

  it('cannot be called off once every byte is sent: it says it is processing, and the item is kept', async () => {
    await boot()
    let release: () => void = () => {}
    FakeXhr.onSend = (x) => {
      x.progress(8, 8)
      return new Promise<void>((r) => (release = r))
    }
    paste(document.body, { files: [png('done.png')] })
    await settle(() => bars().length === 1 && bars()[0].textContent!.includes(tdr.add.processing), 'processing')
    const cancel = button(bars()[0], tdr.add.cancel('done.png')) as HTMLButtonElement
    expect(cancel.disabled).toBe(true)
    await act(async () => release())
    await settle(() => rows().some((r) => r.textContent!.includes('done.png')), 'the new item')
  })

  it('skips a file called off while it waited for the one before', async () => {
    await boot()
    FakeXhr.onSend = () => new Promise<void>(() => {})
    paste(document.body, { files: [png('first.png'), png('second.png')] })
    await settle(() => bars().length === 2, 'both on their way')
    await click(button(bars()[1], tdr.add.cancel('second.png')))
    await settle(() => bars().length === 1, 'the second to go')
    expect(FakeXhr.sent).toHaveLength(1)
  })

  it('gives every kind of item an icon in the same place and size', async () => {
    await boot()
    const kinds = new Set(rows().map((r) => r.dataset.kind))
    expect(kinds.has('text')).toBe(true)
    expect(kinds.has('link')).toBe(true)
    expect(kinds.has('file')).toBe(true)
    for (const r of rows()) {
      const icons = r.querySelectorAll('[data-slot="kind-icon"]')
      expect(icons, r.dataset.kind).toHaveLength(1)
      expect(icons[0].parentElement).toBe(r.firstElementChild)
      expect(icons[0].parentElement!.firstElementChild).toBe(icons[0])
      expect(icons[0].getAttribute('class')).toContain('size-3.5')
    }
  })
})
