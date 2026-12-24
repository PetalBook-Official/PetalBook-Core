// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, type ReactNode } from 'react'
import { useNavigate } from 'react-router'
import type { Editor } from '@tiptap/core'
import { FolderList, RecentList } from '@/pages/Lists'
import PageEditor from '@/pages/PageEditor'
import { FileOpsProvider } from '@/components/files/FileOps'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { SidebarProvider } from '@/components/ui/sidebar'
import { MainWidth, MainWidthScope } from '@/hooks/use-main-width'
import { putViews, seedWork, sender } from '@/testing/listKit'
import {
  byLabel,
  click,
  installDomShims,
  locationState,
  locationText,
  mount,
  press,
  settle,
  type as typeInto,
} from '@/testing/harness'
import { t } from '@/i18n'
import { PEEK_CLICK_KEY, PEEK_WIDTH_KEY } from './usePeek'
import { editorChunk, retryEditorChunk } from './editorChunk'
import * as stale from '@/lib/staleChunk'
import { draftRef, saveDraft } from '@/editor/draftStore'
import { sharedSpace } from '@/api/fixtures/data/model'
import { click as menuClick } from '@/components/editor/pageTestKit'
import { addPage } from '@/testing/adminScene'
import { expectCompactHit } from '@/testing/touch'

// The side peek of a listing: a page open beside the list (docked on a wide screen, over it on a tablet, in its place in
// a narrow window, where none is opened), named in the address so back and reload agree, and reached by the keyboard.

beforeAll(() => {
  installDomShims()
  if (!Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () => [] as unknown as DOMRectList
    Range.prototype.getBoundingClientRect = () => new DOMRect()
  }
  document.elementFromPoint ??= () => null
})

const realMatchMedia = window.matchMedia
let phone = false
const widthWatchers = new Set<(e: Event) => void>()
// The window made narrow, or wide again.
const makeNarrow = (narrow: boolean) =>
  act(async () => {
    phone = narrow
    for (const tell of [...widthWatchers]) tell(new Event('change'))
  })
beforeEach(() => {
  localStorage.clear()
  phone = false
  widthWatchers.clear()
  window.matchMedia = ((query: string) => ({
    get matches() {
      return phone && query.includes('max-width: 767px')
    },
    media: query,
    addEventListener: (_: string, fn: (e: Event) => void) => void (query.includes('width') && widthWatchers.add(fn)),
    removeEventListener: (_: string, fn: (e: Event) => void) => void widthWatchers.delete(fn),
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
    onchange: null,
  })) as typeof window.matchMedia
})

let m: Awaited<ReturnType<typeof mount>> | undefined
afterEach(async () => {
  vi.restoreAllMocks()
  await m?.unmount()
  m = undefined
  window.matchMedia = realMatchMedia
})

// Back, as the browser's button; and the recent pages, with the same page peeked, as a link elsewhere would.
function Back() {
  const navigate = useNavigate()
  return (
    <>
      <button type="button" data-testid="back" onClick={() => void navigate(-1)} />
      <button type="button" data-testid="to-recent" onClick={() => void navigate(`/s/default/recent?peek=${ids.a}`)} />
    </>
  )
}

const ids = { a: '', b: '', c: '' }
let mainWidth = new MainWidth()

async function openListing(
  opts: {
    width?: number
    peekClick?: 'page' | 'peek'
    at?: (space: string) => string
    cards?: boolean
    delay?: (method: string, url: string) => number
    // Called with the fixture server before the listing is opened.
    seed?: (fx: Parameters<typeof sender>[0]) => void
  } = {},
) {
  if (opts.peekClick) localStorage.setItem(PEEK_CLICK_KEY, JSON.stringify(opts.peekClick))
  if (opts.cards) localStorage.setItem('pb.view.default.folder.Peek', 'cards')
  mainWidth = new MainWidth(opts.width ?? Infinity)
  const wrap = (el: ReactNode) => (
    <MainWidthScope store={mainWidth}>
      {/* What the app shell puts beside a listing: the sidebar's links and buttons. */}
      <nav data-testid="sidebar">
        <a href="#elsewhere">elsewhere</a>
        <button type="button">sidebar button</button>
      </nav>
      <SidebarProvider>
        <QuickCaptureProvider>
          <FileOpsProvider>{el}</FileOpsProvider>
        </QuickCaptureProvider>
      </SidebarProvider>
      <Back />
    </MainWidthScope>
  )
  m = await mount(null, {
    fixtures: true,
    delay: opts.delay,
    entries: (fx) => {
      opts.seed?.(fx)
      const send = sender(fx)
      const make = (title: string) =>
        (send('POST', '/pages', { folder: 'Peek', meta: { title }, body: `${title}的正文` }).body as { id: string }).id
      ids.a = make('甲')
      ids.b = make('乙')
      ids.c = make('丙')
      return [opts.at ? opts.at('default') : '/s/default/f/Peek']
    },
    routes: [
      { path: '/s/:space/f/*', element: wrap(<FolderList />) },
      { path: '/s/:space/recent', element: wrap(<RecentList />) },
      { path: '/s/:space/p/:id', element: wrap(<PageEditor />) },
    ],
  })
  await settle(() => rows().length === 3, 'the rows')
}

const rows = () => [...document.querySelectorAll<HTMLElement>('[data-file-key^="p:"]')]
const rowOf = (id: string) => document.querySelector<HTMLElement>(`[data-file-key="p:${id}"]`)!
const linkOf = (id: string) => rowOf(id).querySelector<HTMLAnchorElement>(`a[href$="/p/${id}"]`)!
const besideOf = (id: string) => rowOf(id).querySelector<HTMLButtonElement>('[data-slot="open-beside"]')!
const panel = () => document.querySelector<HTMLElement>('[data-slot="peek"]')
const listing = () => document.querySelector<HTMLElement>('[data-slot="peek-listing"]')!
const prose = () => panel()?.querySelector<HTMLElement>('.pb-prose') ?? null
const shownText = () => prose()?.textContent ?? ''
const order = () => rows().map((r) => r.getAttribute('data-file-key')!.slice(2))
const rowClick = (el: Element, init: MouseEventInit = {}) =>
  act(async () => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...init }))
  })
// Puts the cursor at the end of the text in the peek, and waits until the text has the focus: the editor takes it in
// the next animation frame, and a key pressed before then is pressed somewhere else.
async function intoText() {
  const editor = (prose() as unknown as { editor: Editor }).editor
  await act(async () => void editor.commands.focus('end'))
  await settle(() => prose()!.contains(document.activeElement), 'the focus in the text')
}

// Animation frames that come late, as on a busy machine: 50 ms after they are asked for, or while the next key is
// handled, whichever is first.
function lateFrames() {
  const real = globalThis.requestAnimationFrame
  let queue: FrameRequestCallback[] = []
  const run = () => {
    const due = queue
    queue = []
    for (const cb of due) cb(performance.now())
  }
  const onKey = () => queueMicrotask(run)
  globalThis.requestAnimationFrame = (cb) => {
    queue.push(cb)
    setTimeout(run, 50)
    return 0
  }
  document.addEventListener('keydown', onKey, true)
  return () => {
    globalThis.requestAnimationFrame = real
    document.removeEventListener('keydown', onKey, true)
  }
}

async function openBeside(id: string) {
  await click(besideOf(id))
  await settle(() => prose() !== null && shownText().length > 0, 'the page in the peek')
}

describe('where the peek stands', () => {
  it('on a wide main column it stands beside the listing, which is a container of its own', async () => {
    await openListing({ width: 1280, cards: true })
    await openBeside(ids.b)
    const p = panel()!
    expect(p.getAttribute('data-peek')).toBe('docked')
    expect(p.getAttribute('role')).toBe('complementary')
    expect(p.className).toContain('sticky')
    expect(p.getAttribute('aria-label')).toBe('乙')
    // The cards follow the room the listing has beside the panel, not the main column's: the container their
    // columns are measured against is the listing's own.
    const cards = listing().querySelector('ul.columns-1')!
    expect(cards.parentElement!.closest('[class*="@container/main"]')).toBe(listing())
    expect(listing().hasAttribute('inert')).toBe(false)
    expect(document.querySelector('[data-slot="peek-backdrop"]')).toBeNull()
  })

  it('on a tablet it covers the listing, over a backdrop, and its controls are 44 px to touch', async () => {
    await openListing({ width: 768 })
    await openBeside(ids.b)
    const p = panel()!
    expect(p.getAttribute('data-peek')).toBe('overlay')
    expect(p.className).toContain('fixed')
    expect(p.getAttribute('role')).toBe('dialog')
    expect(p.getAttribute('aria-modal')).toBe('true')
    expect(document.querySelector('[data-slot="peek-backdrop"]')).not.toBeNull()
    expect(listing().hasAttribute('inert')).toBe(true)
    for (const label of [t.peek.close, t.peek.expand, t.peek.prev, t.peek.next]) expectCompactHit(byLabel(label))
    // The overlay is not resizable.
    expect(p.querySelector('[role="separator"]')).toBeNull()
    await click(document.querySelector('[data-slot="peek-backdrop"]'))
    await settle(() => panel() === null, 'the peek closed')
  })

  it('on a phone there is none: a click opens the page, whatever the choice', async () => {
    phone = true
    await openListing({ width: 375, peekClick: 'peek' })
    expect(rowOf(ids.a).querySelector('[data-slot="open-beside"]')).toBeNull()
    const link = rows()[0].querySelector<HTMLAnchorElement>('a[href*="/p/"]')!
    await click(link)
    await settle(() => /\/s\/default\/p\/[^?]+$/.test(locationText()), 'the full page')
    expect(panel()).toBeNull()
  })

  it('on a phone an address with a peek shows its page, and Back the listing', async () => {
    phone = true
    await openListing({ width: 375, at: () => `/s/default/f/Peek?peek=${ids.a}` })
    await settle(() => shownText().includes('甲的正文'), 'the page')
    expect(panel()!.hasAttribute('data-cover')).toBe(true)
    expect(listing().hasAttribute('inert')).toBe(true)
    await click(panel()!.querySelector(`[aria-label="${t.nav.backTo}"]`))
    await settle(() => panel() === null, 'the listing')
    expect(locationText()).toBe('/s/default/f/Peek')
  })
})

describe('a window made narrow', () => {
  const back = () => click(document.querySelector('[data-testid="back"]'))
  const covers = () => panel()?.hasAttribute('data-cover') === true
  const openFull = async () => {
    await menuClick(panel()!.querySelector(`[aria-label="${t.editor.more}"]`)!)
    const full = () =>
      [...document.querySelectorAll<HTMLElement>('[data-slot="action-menu"] [role="option"]')].find((o) =>
        o.textContent?.includes(t.peek.expand),
      )
    await settle(() => !!full(), 'the menu')
    await click(full()!)
    await settle(() => locationText() === `/s/default/p/${ids.a}`, 'the full page')
  }

  it('goes on with the page that was beside the list, as it was typed, and is beside it again when wide', async () => {
    await openListing({ width: 1440 })
    await openBeside(ids.a)
    const text = prose()!
    await intoText()
    const editor = (text as unknown as { editor: Editor }).editor
    await act(async () => void editor.commands.insertContent('，变窄之前写的'))
    const caret = editor.state.selection.head
    const asked = vi.spyOn(window, 'confirm')
    const reads = () =>
      m!.requests.filter((r) => r.method === 'GET' && r.url.split('?')[0].endsWith(`/${ids.a}`)).length
    const before = reads()
    for (const narrow of [true, false, true, false, true]) await makeNarrow(narrow)
    expect(covers()).toBe(true)
    // The same editor all along: nothing is read again, and nothing asks.
    expect(prose()).toBe(text)
    expect(text.contains(document.activeElement)).toBe(true)
    expect(editor.state.selection.head).toBe(caret)
    expect(shownText()).toContain('变窄之前写的')
    expect(reads()).toBe(before)
    expect(asked).not.toHaveBeenCalled()
    await makeNarrow(false)
    expect(panel()!.getAttribute('data-peek')).toBe('docked')
    expect(prose()).toBe(text)
    expect(document.querySelector('[inert]')).toBeNull()
    // Close still goes back to the entry the listing had.
    await click(byLabel(t.peek.close))
    await settle(() => panel() === null, 'the peek closed')
    expect(locationText()).toBe('/s/default/f/Peek')
    expect(locationState()).toBeNull()
  })

  it('Back leads to the list, once, and the page is not beside it when wide again', async () => {
    await openListing({ width: 1440 })
    await openBeside(ids.a)
    await makeNarrow(true)
    await back()
    await settle(() => panel() === null, 'the listing')
    expect(locationText()).toBe('/s/default/f/Peek')
    await makeNarrow(false)
    expect(panel()).toBeNull()
  })

  it('the full page takes the entry of the page over the list: one Back from it is the list', async () => {
    await openListing({ width: 1440 })
    await openBeside(ids.a)
    await makeNarrow(true)
    // Nothing of a panel beside a list is offered.
    for (const label of [t.peek.close, t.peek.expand, t.peek.next]) expect(byLabel(label)).toBeNull()
    await openFull()
    await back()
    await settle(() => locationText() === '/s/default/f/Peek', 'the listing')
    expect(panel()).toBeNull()
  })

  it('the full page opened from an address with a peek has the list before it', async () => {
    phone = true
    await openListing({ width: 375, at: () => `/s/default/f/Peek?peek=${ids.a}` })
    await settle(() => shownText().includes('甲的正文'), 'the page')
    await openFull()
    await back()
    await settle(() => locationText() === '/s/default/f/Peek', 'the listing')
    expect(panel()).toBeNull()
  })

  it.each([true, false])('Back from the full page opened beside the list (narrow since: %s)', async (narrow) => {
    await openListing({ width: 1440 })
    await openBeside(ids.a)
    await click(byLabel(t.peek.expand))
    await settle(() => locationText() === `/s/default/p/${ids.a}`, 'the full page')
    if (narrow) await makeNarrow(true)
    await back()
    // The same page over the list would look as if Back had done nothing; beside it, it is where one was.
    const list = '/s/default/f/Peek'
    await settle(() => locationText() === (narrow ? list : `${list}?peek=${ids.a}`), 'the listing')
    expect(panel() === null).toBe(narrow)
  })
})

// What can take the focus: a control, a link, a field, the text.
const FOCUSABLE =
  'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"]), [contenteditable="true"], [role="separator"]'
const focusables = (root: ParentNode = document) =>
  [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => !(el as HTMLButtonElement).disabled && !el.closest('[data-testid="back"], [data-testid="to-recent"]'),
  )
// What Tab reaches in the panel, in order (the focus guards of the app's dialogs are not there).
const tabbables = () =>
  focusables(panel()!).filter((el) => el.tabIndex >= 0 && !el.closest('[inert], [hidden], [aria-hidden="true"]'))

describe('over the listing (a tablet)', () => {
  it('is modal: nothing outside it can be reached, the top bar and the sidebar included, until it closes', async () => {
    await openListing({ width: 768 })
    await openBeside(ids.b)
    const outside = focusables().filter((el) => !panel()!.contains(el))
    // The listing's top bar, its rows, and the sidebar.
    expect(outside.some((el) => el.closest('[data-testid="sidebar"]'))).toBe(true)
    expect(outside.some((el) => el.closest('header, [data-slot="top-bar"]'))).toBe(true)
    expect(outside.length).toBeGreaterThan(5)
    expect(outside.filter((el) => !el.closest('[inert]')).map((el) => el.outerHTML.slice(0, 80))).toEqual([])
    // The backdrop covers the whole window, the bar at the top too, under the panel.
    const backdrop = document.querySelector<HTMLElement>('[data-slot="peek-backdrop"]')!
    expect(backdrop.className).toContain('inset-0')
    expect(backdrop.className).not.toContain('top-(--topbar-h)')
    expect(backdrop.closest('[inert]')).toBeNull()
    expect(panel()!.closest('[inert]')).toBeNull()
    await press(panel()!, 'Escape')
    await settle(() => panel() === null, 'the peek closed')
    expect(document.querySelector('[inert]')).toBeNull()
  })

  it('Tab and Shift-Tab go round inside it', async () => {
    await openListing({ width: 768 })
    await openBeside(ids.b)
    const inside = tabbables()
    expect(inside.length).toBeGreaterThan(2)
    const [first, last] = [inside[0], inside[inside.length - 1]]
    // From the panel itself (where the focus is when it opens), Tab goes to its first control.
    expect(document.activeElement).toBe(panel())
    await press(panel()!, 'Tab')
    expect(document.activeElement).toBe(first)
    await act(async () => last.focus())
    await press(last, 'Tab')
    expect(document.activeElement).toBe(first)
    await press(first, 'Tab', { shiftKey: true })
    expect(document.activeElement).toBe(last)
  })

  it('Escape in the text leaves it, and then closes the panel and gives the focus back', async () => {
    await openListing({ width: 768 })
    const opener = besideOf(ids.a)
    await act(async () => opener.focus())
    await openBeside(ids.a)
    await intoText()
    await press(prose()!, 'Escape')
    expect(document.activeElement).toBe(panel())
    await press(panel()!, 'Escape')
    await settle(() => panel() === null, 'the peek closed')
    expect(document.activeElement).toBe(opener)
  })

  it('is as wide as the main column leaves room for, not the window', async () => {
    // So narrow the rows have no "Open beside": the address opens it.
    await openListing({ width: 500, at: () => `/s/default/f/Peek?peek=${ids.a}` })
    await settle(() => shownText().length > 0, 'the page in the peek')
    expect(panel()!.style.width).toBe(`${500 - 48}px`)
    await act(async () => mainWidth.set(900))
    expect(panel()!.style.width).toBe('560px')
  })
})

describe('beside the listing (a wide screen)', () => {
  it('is not modal: the listing stays operable and Tab is left to the browser', async () => {
    await openListing({ width: 1440 })
    await openBeside(ids.a)
    expect(document.querySelector('[inert]')).toBeNull()
    const inside = tabbables()
    const last = inside[inside.length - 1]
    await act(async () => last.focus())
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    await act(async () => void last.dispatchEvent(tab))
    expect(tab.defaultPrevented).toBe(false)
    // A row of the listing still opens its page beside.
    await click(besideOf(ids.b))
    await settle(() => locationText().endsWith(`?peek=${ids.b}`), 'the other page beside')
  })

  it('keeps the page it shows, and what was typed, when the window crosses to the overlay and back', async () => {
    await openListing({ width: 1440 })
    await openBeside(ids.a)
    const editor = (prose() as unknown as { editor: Editor }).editor
    await act(async () => {
      editor.commands.focus('end')
      editor.commands.insertContent('，缩放之前写的')
    })
    const before = prose()
    await act(async () => mainWidth.set(800))
    expect(panel()!.getAttribute('data-peek')).toBe('overlay')
    expect(prose()).toBe(before)
    await act(async () => mainWidth.set(1440))
    expect(panel()!.getAttribute('data-peek')).toBe('docked')
    expect(prose()).toBe(before)
    expect(shownText()).toContain('缩放之前写的')
  })
})

describe('the address', () => {
  it('opening adds ?peek= as a new entry, and back closes it', async () => {
    await openListing()
    await openBeside(ids.a)
    expect(locationText()).toBe(`/s/default/f/Peek?peek=${ids.a}`)
    expect(locationState()).toEqual({ peekPushed: true })
    await click(document.querySelector('[data-testid="back"]'))
    await settle(() => panel() === null, 'the peek closed')
    expect(locationText()).toBe('/s/default/f/Peek')
  })

  it('a reload finds the peek again', async () => {
    await openListing({ at: () => '/s/default/f/Peek' })
    await m!.unmount()
    m = undefined
    await openListing({ at: () => `/s/default/f/Peek?peek=${ids.a}` })
    await settle(() => shownText().includes('甲的正文'), 'the page in the peek')
    // Not pushed by this tab: closing takes the peek out of the address.
    await click(byLabel(t.peek.close))
    await settle(() => panel() === null, 'the peek closed')
    expect(locationText()).toBe('/s/default/f/Peek')
  })

  it('previous and next replace the entry, so back still leaves the peek', async () => {
    await openListing()
    const [first, second] = order()
    await openBeside(first)
    await click(byLabel(t.peek.next))
    await settle(() => locationText().endsWith(`?peek=${second}`), 'the next page')
    expect((byLabel(t.peek.prev) as HTMLButtonElement).disabled).toBe(false)
    await click(document.querySelector('[data-testid="back"]'))
    await settle(() => panel() === null, 'the peek closed')
    expect(locationText()).toBe('/s/default/f/Peek')
  })

  it('a page that is not there says so, with a way out', async () => {
    await openListing({ at: () => '/s/default/f/Peek?peek=01NOPE' })
    await settle(() => panel()?.textContent?.includes(t.peek.notFound) === true, 'the notice')
    const close = [...panel()!.querySelectorAll('button')].find((b) => b.textContent?.trim() === t.common.close)
    await click(close)
    await settle(() => panel() === null, 'the peek closed')
  })

  it('expand opens the full page', async () => {
    await openListing()
    await openBeside(ids.a)
    await click(byLabel(t.peek.expand))
    await settle(() => locationText() === `/s/default/p/${ids.a}`, 'the full page')
    expect(panel()).toBeNull()
    await settle(() => document.querySelector('.pb-prose') !== null, 'the editor')
  })
})

describe('text typed in the peek', () => {
  const typeIn = async (text: string) => {
    const editor = (prose() as unknown as { editor: Editor }).editor
    await act(async () => {
      editor.commands.focus('end')
      editor.commands.insertContent(text)
    })
  }
  const fileBody = (id: string) => (sender(m!.fx)('GET', `/pages/${id}`).body as { body: string }).body

  it('reaches the file when the browser goes back', async () => {
    await openListing()
    await openBeside(ids.a)
    await typeIn('，回去之前写的')
    await click(document.querySelector('[data-testid="back"]'))
    await settle(() => panel() === null, 'the peek closed')
    await settle(() => fileBody(ids.a).includes('回去之前写的'), 'the text in the file')
  })

  it('is there again after a reload', async () => {
    await openListing({ at: () => `/s/default/f/Peek?peek=${ids.a}` })
    await settle(() => shownText().includes('甲的正文'), 'the page in the peek')
    // The network is gone before the tab is: what it typed is only in this browser.
    const online = globalThis.fetch
    globalThis.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url
      if ((init?.method ?? 'GET') !== 'GET' && /\/(draft|commit)$/.test(url.split('?')[0]))
        throw new TypeError('Failed to fetch')
      return online(input, init)
    }
    await typeIn('，重新载入之前写的')
    // The tab goes away: the browser keeps what was typed (the request may not finish).
    await act(async () => void window.dispatchEvent(new Event('pagehide')))
    await m!.unmount()
    m = undefined
    await openListing({ at: () => `/s/default/f/Peek?peek=${ids.a}` })
    await settle(() => shownText().includes('重新载入之前写的'), 'the text in the peek again')
  })
})

// Each time an editor opens a page it starts from a read made after that page's saves settled: never from the copy
// another editor (the peek's, the full page's) started from. Moving between the peek and the full page unmounts one
// editor in the same commit that mounts the other, so nothing else makes that read happen.
describe('the page opened again between the peek and the full page', () => {
  const editorIn = () => (document.querySelector('.pb-prose') as unknown as { editor: Editor }).editor
  const typeHere = async (text: string) => {
    await act(async () => {
      editorIn().commands.focus('end')
      editorIn().commands.insertContent(text)
    })
  }
  const anyText = () => document.querySelector('.pb-prose')?.textContent ?? ''
  const fileBody = (id: string) => (sender(m!.fx)('GET', `/pages/${id}`).body as { body: string }).body
  const lastAt = (method: string, path: RegExp) =>
    m!.requests.findLastIndex((r) => r.method === method && path.test(r.url.split('?')[0]))
  const pageGet = (id: string) => new RegExp(`/pages/${id}$`)
  const writes = (id: string) => new RegExp(`/pages/${id}(/draft|/commit)?$`)
  const saveKeys = () =>
    act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', metaKey: true, bubbles: true, cancelable: true }))
    })
  const conflictShown = () => document.querySelector('[role="dialog"], [role="alertdialog"]') !== null
  const fullPage = async (id: string) => {
    await settle(() => locationText() === `/s/default/p/${id}`, 'the full page')
    await settle(() => panel() === null && document.querySelector('.pb-prose') !== null, 'the editor of the page')
  }
  // Saves with Cmd-S, waits for the file, and checks nothing asked about a conflict.
  const saveAndCheck = async (id: string, text: string) => {
    await saveKeys()
    await settle(() => fileBody(id).includes(text), 'the text in the file')
    expect(conflictShown()).toBe(false)
  }

  it('expand shows what was typed in the peek, read after its save, and the next save is no conflict', async () => {
    await openListing()
    await openBeside(ids.a)
    await typeHere('，在侧栏写的')
    await click(byLabel(t.peek.expand))
    await fullPage(ids.a)
    await settle(() => anyText().includes('在侧栏写的'), 'the text typed in the peek')
    expect(lastAt('GET', pageGet(ids.a))).toBeGreaterThan(lastAt('POST', /\/commit$/))
    expect(fileBody(ids.a)).toContain('在侧栏写的')
    await typeHere('，又在整页写的')
    await saveAndCheck(ids.a, '又在整页写的')
    expect(fileBody(ids.a)).toContain('在侧栏写的')
    expect(conflictShown()).toBe(false)
  })

  it('expand after a save in the peek shows the saved text', async () => {
    await openListing()
    await openBeside(ids.a)
    await typeHere('，先存了')
    await saveAndCheck(ids.a, '先存了')
    const saved = lastAt('POST', /\/commit$/)
    await click(byLabel(t.peek.expand))
    await fullPage(ids.a)
    await settle(() => anyText().includes('先存了'), 'the saved text')
    expect(lastAt('GET', pageGet(ids.a))).toBeGreaterThan(saved)
    await typeHere('，然后')
    await saveAndCheck(ids.a, '然后')
    expect(fileBody(ids.a)).toContain('先存了')
  })

  it('back from the full page to the peek shows what was typed on the full page', async () => {
    await openListing()
    await openBeside(ids.a)
    await click(byLabel(t.peek.expand))
    await fullPage(ids.a)
    await typeHere('，整页上写的')
    await click(document.querySelector('[data-testid="back"]'))
    await settle(() => locationText() === `/s/default/f/Peek?peek=${ids.a}`, 'the peek again')
    await settle(() => shownText().includes('整页上写的'), 'the text typed on the full page')
    expect(lastAt('GET', pageGet(ids.a))).toBeGreaterThan(lastAt('POST', writes(ids.a)))
    await typeHere('，回到侧栏')
    await saveAndCheck(ids.a, '回到侧栏')
    expect(fileBody(ids.a)).toContain('整页上写的')
  })

  it('the same page peeked in another listing shows what was typed in the first', async () => {
    await openListing()
    await openBeside(ids.a)
    await typeHere('，第一个列表里写的')
    await click(document.querySelector('[data-testid="to-recent"]'))
    await settle(() => locationText() === `/s/default/recent?peek=${ids.a}`, 'the other listing')
    await settle(() => shownText().includes('第一个列表里写的'), 'the text typed in the first listing')
    expect(lastAt('GET', pageGet(ids.a))).toBeGreaterThan(lastAt('POST', writes(ids.a)))
    await typeHere('，第二个')
    await saveAndCheck(ids.a, '第二个')
    expect(fileBody(ids.a)).toContain('第一个列表里写的')
  })
})

describe('the keyboard', () => {
  it('takes the focus to the panel, Escape leaves the text and then closes, and the focus goes back', async () => {
    await openListing()
    const opener = besideOf(ids.b)
    await act(async () => opener.focus())
    await openBeside(ids.b)
    expect(document.activeElement).toBe(panel())
    // Into the text, then Escape: out of the text, to the panel.
    await intoText()
    await press(prose()!, 'Escape')
    expect(panel()).not.toBeNull()
    expect(document.activeElement).toBe(panel())
    await press(panel()!, 'Escape')
    await settle(() => panel() === null, 'the peek closed')
    expect(document.activeElement).toBe(opener)
  })

  it('Escape in the text goes to the panel even when frames come late', async () => {
    const restore = lateFrames()
    try {
      await openListing()
      await openBeside(ids.b)
      await intoText()
      await press(prose()!, 'Escape')
      expect(document.activeElement).toBe(panel())
    } finally {
      restore()
    }
  })

  it('without what opened it, the focus goes back to the row of the page', async () => {
    await openListing({ at: () => `/s/default/f/Peek?peek=${ids.c}` })
    await settle(() => shownText().includes('丙的正文'), 'the page in the peek')
    await press(panel()!, 'Escape')
    await settle(() => panel() === null, 'the peek closed')
    expect(document.activeElement).toBe(linkOf(ids.c))
  })

  it('↑ and ↓ (and K and J) step through the listing', async () => {
    await openListing()
    const [first, second, third] = order()
    await openBeside(first)
    await press(panel()!, 'ArrowDown')
    await settle(() => locationText().endsWith(`?peek=${second}`), 'the second page')
    await press(panel()!, 'j')
    await settle(() => locationText().endsWith(`?peek=${third}`), 'the third page')
    // The end of the list is the end.
    await press(panel()!, 'ArrowDown')
    expect(locationText()).toContain(`?peek=${third}`)
    await press(panel()!, 'k')
    await settle(() => locationText().endsWith(`?peek=${second}`), 'back to the second page')
  })
})

describe('stepping with the keyboard', () => {
  const scroller = () => panel()!.querySelector<HTMLElement>('[data-keyboard-scroller]')!
  // Presses `key` on `el` and tells whether the peek moved to another page.
  const steps = async (el: HTMLElement, key: string, init: KeyboardEventInit = {}) => {
    const before = locationText()
    await act(async () => el.focus())
    await press(el, key, init)
    return locationText() !== before
  }

  it('is from the panel itself and its bar, never from a control in the page or the edge', async () => {
    await openListing({ width: 1440 })
    const [first, second, third] = order()
    await openBeside(first)
    const toolbarButton = panel()!.querySelector<HTMLElement>('[role="toolbar"] button')!
    const edge = panel()!.querySelector<HTMLElement>('[role="separator"]')!
    const pageButton = [...scroller().querySelectorAll<HTMLElement>('button')].find(
      (b) => !b.closest('[role="toolbar"]'),
    )!
    for (const el of [toolbarButton, edge, pageButton])
      for (const key of ['ArrowDown', 'ArrowUp', 'j', 'k']) expect(await steps(el, key)).toBe(false)
    // A control of the panel's bar steps.
    expect(
      await steps(panel()!.querySelector<HTMLElement>(`header [aria-label="${t.editor.more}"]`)!, 'ArrowDown'),
    ).toBe(true)
    await settle(() => locationText().endsWith(`?peek=${second}`), 'the second page')
    await settle(() => shownText().length > 0, 'the second page shown')
    expect(await steps(panel()!.querySelector<HTMLElement>(`header [aria-label="${t.peek.close}"]`)!, 'j')).toBe(true)
    await settle(() => locationText().endsWith(`?peek=${third}`), 'the third page')
  })

  it('never with a modifier, and never from a field', async () => {
    await openListing({ width: 1440 })
    await openBeside(order()[0])
    for (const mod of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey'])
      expect(await steps(panel()!, 'ArrowDown', { [mod]: true })).toBe(false)
    const title = panel()!.querySelector<HTMLElement>('textarea, input')!
    expect(await steps(title, 'ArrowDown')).toBe(false)
    expect(await steps(title, 'j')).toBe(false)
  })

  it('the page scrolls by the keyboard: its scroll area takes the focus, where the arrows scroll and J and K step', async () => {
    await openListing({ width: 1440 })
    const [first, second] = order()
    await openBeside(first)
    expect(scroller().tabIndex).toBe(0)
    const arrow = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })
    await act(async () => scroller().focus())
    await act(async () => void scroller().dispatchEvent(arrow))
    // Left to the browser, which scrolls.
    expect(arrow.defaultPrevented).toBe(false)
    expect(locationText()).toContain(`?peek=${first}`)
    expect(await steps(scroller(), 'j')).toBe(true)
    await settle(() => locationText().endsWith(`?peek=${second}`), 'the second page')
  })
})

describe('the listing’s selection beside a peek', () => {
  it('is not deleted by Delete or Backspace pressed in the panel', async () => {
    await openListing({ width: 1440, cards: true })
    const [first, second] = order()
    await rowClick(linkOf(first), { metaKey: true })
    expect(rowOf(first).querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(true)
    await openBeside(second)
    const asked = () => document.querySelector('[role="alertdialog"]') !== null
    const scroller = panel()!.querySelector<HTMLElement>('[data-keyboard-scroller]')!
    const barButton = panel()!.querySelector<HTMLElement>(`header [aria-label="${t.peek.close}"]`)!
    for (const el of [panel()!, barButton, scroller])
      for (const key of ['Delete', 'Backspace']) {
        await act(async () => el.focus())
        await press(el, key)
        expect(asked()).toBe(false)
      }
    // The selection is still there, and the listing’s own keys still act on it.
    expect(rowOf(first).querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(true)
    await press(linkOf(first), 'Delete')
    await settle(asked, 'the question about the selection')
  })
})

describe('small things', () => {
  it('Escape in the tag field closes its list and nothing else; the next leaves the field', async () => {
    await openListing({
      width: 1440,
      seed: (fx) => void sender(fx)('POST', '/pages', { folder: 'Else', meta: { title: '别处', tags: ['红色'] } }),
    })
    await openBeside(ids.a)
    const field = panel()!.querySelector<HTMLInputElement>('input[role="combobox"]')!
    await act(async () => field.focus())
    await settle(() => field.getAttribute('aria-expanded') === 'true', 'the list of tags')
    await press(field, 'Escape')
    expect(field.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(field)
    expect(panel()).not.toBeNull()
    await press(field, 'Escape')
    expect(document.activeElement).toBe(panel())
  })

  it('the panel is named by the title as it is typed', async () => {
    await openListing({ width: 1440 })
    await openBeside(ids.a)
    expect(panel()!.getAttribute('aria-label')).toBe('甲')
    const title = panel()!.querySelector<HTMLTextAreaElement>('textarea')!
    await typeInto(title, '甲改了名')
    await settle(() => panel()!.getAttribute('aria-label') === '甲改了名', 'the new name')
  })

  it('a page put back from its draft keeps a sort chosen while it was being made', async () => {
    let user = 'local'
    await openListing({
      width: 1440,
      cards: true,
      at: () => '/s/default/f/Peek?peek=01NOPE',
      delay: (method, url) => (method === 'POST' && url.split('?')[0].endsWith('/pages') ? 300 : 0),
      seed: (fx) => {
        user = fx.data.auth.users[0]?.id ?? 'local'
        for (const who of new Set([user, 'local']))
          saveDraft(draftRef(who, 'default', '01NOPE'), {
            baseRev: '',
            fields: { title: '找回的页', subtitle: '', source: [], tags: [] },
            bodyText: '找回的正文',
            savedAt: Date.now(),
            token: 'tok-1',
          })
      },
    })
    const recover = () =>
      [...(panel()?.querySelectorAll('button') ?? [])].find((b) => b.textContent?.trim() === t.editor.recover)
    await settle(() => recover() !== undefined, 'the offer to put the text back')
    await click(recover())
    // While the page is being made, the listing is sorted by title.
    await typeInto(document.querySelector<HTMLSelectElement>(`select[aria-label="${t.list.sort}"]`)!, 'title')
    expect(locationText()).toContain('sort=title')
    await settle(() => shownText().includes('找回的正文'), 'the page put back, in the peek')
    expect(locationText()).toContain('sort=title')
    expect(locationText()).not.toContain('01NOPE')
  })

  it('a sort chosen in the listing keeps the peek’s entry, so Close still goes back', async () => {
    await openListing({ width: 1440, cards: true, at: () => '/s/default/f/Peek?x=1' })
    await openBeside(ids.a)
    await typeInto(document.querySelector<HTMLSelectElement>(`select[aria-label="${t.list.sort}"]`)!, 'title')
    expect(locationText()).toBe(`/s/default/f/Peek?x=1&peek=${ids.a}&sort=title`)
    expect(locationState()).toEqual({ peekPushed: true })
    await click(panel()!.querySelector<HTMLElement>(`header [aria-label="${t.peek.close}"]`))
    await settle(() => panel() === null, 'the peek closed')
    // Back to the entry the peek was opened from (the sort was chosen in the peek's own entry).
    expect(locationText()).toBe('/s/default/f/Peek?x=1')
  })
})

describe('the listing beside the panel', () => {
  // jsdom has no layout: the listing is as wide as the main column less a docked panel, and its watcher is told when
  // that changes, as a ResizeObserver would be.
  let watchers: (() => void)[] = []
  beforeEach(() => {
    watchers = []
    window.ResizeObserver = class {
      cb: () => void
      constructor(cb: () => void) {
        this.cb = cb
        watchers.push(() => this.cb())
      }
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
      if (this.getAttribute('data-slot') !== 'peek-listing') return 0
      const p = panel()
      return mainWidth.width - (p?.getAttribute('data-peek') === 'docked' ? parseInt(p.style.width) : 0)
    })
  })
  const resized = () => act(async () => watchers.forEach((w) => w()))

  it('drops to the narrow rows when the panel leaves it too little room, and back when it closes', async () => {
    await openListing({ width: 1100 })
    const wide = () => listing().querySelector('table') !== null
    expect(wide()).toBe(true)
    await openBeside(ids.a)
    await resized()
    // 1100 less the panel's 560: under 600, the narrow rows.
    expect(wide()).toBe(false)
    await press(panel()!, 'Escape')
    await settle(() => panel() === null, 'the peek closed')
    await resized()
    expect(wide()).toBe(true)
  })
})

describe('Escape while something in the panel has the keyboard', () => {
  it('closes the page menu, not the panel', async () => {
    await openListing({ width: 1440 })
    await openBeside(ids.a)
    await menuClick(panel()!.querySelector<HTMLElement>(`header [aria-label="${t.editor.more}"]`)!)
    const search = () => document.querySelector<HTMLInputElement>('[data-slot="action-menu"] input[role="combobox"]')
    await settle(() => search() !== null, 'the page menu')
    await press(search()!, 'Escape')
    await settle(() => search() === null, 'the menu closed')
    expect(panel()).not.toBeNull()
  })

  it('closes the slash list, not the panel, and the text keeps the focus', async () => {
    await openListing({ width: 1440 })
    await openBeside(ids.a)
    const editor = (prose() as unknown as { editor: Editor }).editor
    await act(async () => {
      editor.commands.focus('end')
      editor.commands.insertContent('\n/')
    })
    const slash = () => document.querySelector('[data-testid="slash-menu"]')
    await settle(() => slash() !== null, 'the slash list')
    // The editor takes the focus in the next animation frame (see intoText).
    await settle(() => prose()!.contains(document.activeElement), 'the focus in the text')
    await press(prose()!, 'Escape')
    await settle(() => slash() === null, 'the slash list closed')
    expect(panel()).not.toBeNull()
    expect(prose()!.contains(document.activeElement) || document.activeElement === prose()).toBe(true)
  })
})

describe('the other layouts', () => {
  const openLayout = async (layout: 'table' | 'read') => {
    localStorage.setItem(PEEK_CLICK_KEY, JSON.stringify('peek'))
    m = await mount(null, {
      fixtures: true,
      entries: (fx) => {
        const send = sender(fx)
        const make = (title: string) =>
          (send('POST', '/pages', { folder: 'Peek', meta: { title }, body: `${title}的正文` }).body as { id: string })
            .id
        ids.a = make('甲')
        ids.b = make('乙')
        putViews(send, { folder: 'Peek' }, [{ name: '视图', layout }])
        return ['/s/default/f/Peek']
      },
      routes: [
        {
          path: '/s/:space/f/*',
          element: (
            <SidebarProvider>
              <QuickCaptureProvider>
                <FileOpsProvider>
                  <FolderList />
                </FileOpsProvider>
              </QuickCaptureProvider>
            </SidebarProvider>
          ),
        },
      ],
    })
  }
  const linkTo = (id: string) => document.querySelector<HTMLAnchorElement>(`a[href$="/p/${id}"]`)

  it('a click on a title in the table opens the peek', async () => {
    await openLayout('table')
    await settle(() => linkTo(ids.b) !== null, 'the table')
    await rowClick(linkTo(ids.b)!)
    await settle(() => locationText() === `/s/default/f/Peek?peek=${ids.b}`, 'the peek')
    await settle(() => shownText().includes('乙的正文'), 'the page in the peek')
  })

  it('a click on a title in the reading view opens the peek', async () => {
    await openLayout('read')
    await settle(() => linkTo(ids.a) !== null, 'the reading view')
    await rowClick(linkTo(ids.a)!)
    await settle(() => locationText() === `/s/default/f/Peek?peek=${ids.a}`, 'the peek')
    await settle(() => shownText().includes('甲的正文'), 'the page in the peek')
  })
})

describe('a reader who cannot write', () => {
  it('opens the peek with a click, reads the page there and scrolls it by the keyboard', async () => {
    localStorage.setItem(PEEK_CLICK_KEY, JSON.stringify('peek'))
    let id = ''
    m = await mount(null, {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          const space = sharedSpace(d, 'viewer')
          id = addPage(space, '共享页', '共享的正文\n')
          space.pages.find((p) => p.id === id)!.folder = 'Peek'
        },
      },
      entries: ['/s/01FSHARE1/f/Peek'],
      routes: [
        {
          path: '/s/:space/f/*',
          element: (
            <SidebarProvider>
              <QuickCaptureProvider>
                <FileOpsProvider>
                  <FolderList />
                </FileOpsProvider>
              </QuickCaptureProvider>
            </SidebarProvider>
          ),
        },
      ],
    })
    const link = () => document.querySelector<HTMLAnchorElement>(`a[href$="/p/${id}"]`)
    await settle(() => link() !== null, 'the row')
    await rowClick(link()!)
    await settle(() => locationText() === `/s/01FSHARE1/f/Peek?peek=${id}`, 'the peek')
    await settle(() => shownText().includes('共享的正文'), 'the page in the peek')
    expect(prose()!.getAttribute('contenteditable')).toBe('false')
    expect(panel()!.querySelector<HTMLElement>('[data-keyboard-scroller]')!.tabIndex).toBe(0)
  })
})

describe('the width', () => {
  it('the edge moves with the arrow keys and a drag, and the width is kept, within its bounds', async () => {
    await openListing({ width: 1280 })
    await openBeside(ids.a)
    const edge = () => panel()!.querySelector<HTMLElement>('[role="separator"]')!
    expect(edge().getAttribute('aria-orientation')).toBe('vertical')
    expect(edge().getAttribute('aria-valuenow')).toBe('560')
    await press(edge(), 'ArrowLeft')
    expect(edge().getAttribute('aria-valuenow')).toBe('592')
    expect(localStorage.getItem(PEEK_WIDTH_KEY)).toBe('592')
    await press(edge(), 'ArrowRight')
    await press(edge(), 'ArrowRight')
    expect(localStorage.getItem(PEEK_WIDTH_KEY)).toBe('528')
    // Beside a main column of 1280 the listing keeps 360: the panel is at most 900.
    for (let i = 0; i < 20; i++) await press(edge(), 'ArrowLeft')
    expect(localStorage.getItem(PEEK_WIDTH_KEY)).toBe('900')
    for (let i = 0; i < 30; i++) await press(edge(), 'ArrowRight')
    expect(localStorage.getItem(PEEK_WIDTH_KEY)).toBe('400')
    // A drag of the edge 100 px to the left.
    await act(async () => {
      edge().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 800 }))
      edge().dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 700 }))
      edge().dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 700 }))
    })
    expect(localStorage.getItem(PEEK_WIDTH_KEY)).toBe('500')
    expect(panel()!.style.width).toBe('500px')
  })

  it('a canceled drag puts the width back as it was, and keeps nothing', async () => {
    await openListing({ width: 1280 })
    await openBeside(ids.a)
    const edge = () => panel()!.querySelector<HTMLElement>('[role="separator"]')!
    await act(async () => {
      edge().dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 800 }))
      edge().dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 700 }))
    })
    expect(panel()!.style.width).toBe('660px')
    await act(async () => {
      edge().dispatchEvent(new MouseEvent('pointercancel', { bubbles: true, clientX: 700 }))
    })
    expect(panel()!.style.width).toBe('560px')
    expect(edge().getAttribute('aria-valuenow')).toBe('560')
    expect(localStorage.getItem(PEEK_WIDTH_KEY)).toBeNull()
  })

  it('a width kept on a wider screen is clamped to the room there is', async () => {
    localStorage.setItem(PEEK_WIDTH_KEY, '880')
    await openListing({ width: 1100 })
    await openBeside(ids.a)
    expect(panel()!.style.width).toBe(`${1100 - 360}px`)
  })
})

describe('the click', () => {
  it('opens the page by default, and the row is a link to it', async () => {
    await openListing()
    expect(linkOf(ids.a).getAttribute('href')).toBe(`/s/default/p/${ids.a}`)
    await rowClick(linkOf(ids.a))
    await settle(() => locationText() === `/s/default/p/${ids.a}`, 'the full page')
  })

  it('with the choice made, a plain click opens the peek; ⌘ and Shift still select', async () => {
    await openListing({ peekClick: 'peek', cards: true })
    expect(linkOf(ids.a).getAttribute('href')).toBe(`/s/default/p/${ids.a}`)
    // The order shown depends on the times the pages were made: the range is from the first row to the last.
    const [first, , last] = order()
    await rowClick(linkOf(first), { metaKey: true })
    expect(panel()).toBeNull()
    expect(rowOf(first).querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(true)
    await rowClick(linkOf(last), { shiftKey: true })
    expect(rows().every((r) => r.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked)).toBe(true)
    expect(locationText()).toBe('/s/default/f/Peek')
    await rowClick(linkOf(ids.b))
    await settle(() => locationText() === `/s/default/f/Peek?peek=${ids.b}`, 'the peek')
    await settle(() => shownText().includes('乙的正文'), 'the page in the peek')
  })

  it('a middle click is left to the browser', async () => {
    await openListing({ peekClick: 'peek', cards: true })
    const middle = new MouseEvent('click', { bubbles: true, cancelable: true, button: 1 })
    await act(async () => void linkOf(ids.a).dispatchEvent(middle))
    expect(middle.defaultPrevented).toBe(false)
    expect(panel()).toBeNull()
  })

  it('the files table opens the peek on a plain click too', async () => {
    await openListing({ peekClick: 'peek' })
    await rowClick(linkOf(ids.c))
    await settle(() => locationText() === `/s/default/f/Peek?peek=${ids.c}`, 'the peek')
  })

  it('the row menu offers "Open beside"', async () => {
    await openListing()
    await act(async () => {
      rowOf(ids.a).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }))
    })
    const item = () =>
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
        (el) => el.textContent?.trim() === t.peek.openBeside,
      )
    await settle(() => item() !== undefined, 'the menu')
    await click(item())
    await settle(() => locationText() === `/s/default/f/Peek?peek=${ids.a}`, 'the peek')
  })

  it('a card of a board opens the peek with the choice made', async () => {
    localStorage.setItem(PEEK_CLICK_KEY, JSON.stringify('peek'))
    let work: ReturnType<typeof seedWork> | undefined
    m = await mount(null, {
      fixtures: true,
      entries: (fx) => {
        const send = sender(fx)
        work = seedWork(fx)
        putViews(send, { folder: 'Work' }, [{ name: '看板', layout: 'board', group: 'status' }])
        return ['/s/default/f/Work']
      },
      routes: [
        {
          path: '/s/:space/f/*',
          element: (
            <SidebarProvider>
              <QuickCaptureProvider>
                <FileOpsProvider>
                  <FolderList />
                </FileOpsProvider>
              </QuickCaptureProvider>
            </SidebarProvider>
          ),
        },
      ],
    })
    const cardLink = () =>
      document.querySelector<HTMLAnchorElement>(`[data-card="${work!.B.id}"] a[href$="/p/${work!.B.id}"]`)
    await settle(() => cardLink() !== null, 'the card')
    await rowClick(cardLink()!)
    await settle(() => locationText() === `/s/default/f/Work?peek=${work!.B.id}`, 'the peek')
  })
})

describe('the preference', () => {
  it('is kept per person, and read by the listing', async () => {
    const { PreferencesPanel } = await import('@/components/settings/PreferencesPanel')
    m = await mount(<PreferencesPanel />, { fixtures: true })
    const select = document.querySelector<HTMLSelectElement>('#pref-peek-click')!
    expect(select.value).toBe('page')
    const { type } = await import('@/testing/harness')
    await type(select, 'peek')
    expect(localStorage.getItem(PEEK_CLICK_KEY)).toBe(JSON.stringify('peek'))
  })
})

// The editor is a chunk of its own: when it does not arrive (the network dropped, a deploy replaced it), the panel says
// so in itself, the listing stays, and the panel can be closed or asked again.
describe('the editor that does not arrive', () => {
  const failed = () => new Error('Failed to fetch dynamically imported module: /src/components/editor/EditorHost.tsx')
  const reload = vi.fn()
  beforeEach(() => {
    retryEditorChunk()
    stale.resetStaleChunkForTests()
    reload.mockReset()
    vi.spyOn(stale.env, 'reload').mockImplementation(reload)
    // The page was reloaded for a missing chunk a moment ago (see staleChunk): the chunk really does not arrive.
    sessionStorage.setItem(stale.RELOAD_KEY, String(Date.now() - 2000))
  })
  afterEach(() => {
    retryEditorChunk()
    stale.resetStaleChunkForTests()
    sessionStorage.clear()
  })
  const notice = () => panel()?.querySelector<HTMLElement>('[data-slot="peek-error"]') ?? null
  const buttons = () => [...notice()!.querySelectorAll('button')].map((b) => b.textContent?.trim())

  it('the first failure reloads the page, as the app does for a chunk of an older build', async () => {
    sessionStorage.clear()
    vi.spyOn(editorChunk, 'load').mockRejectedValue(failed())
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await openListing({ at: () => `/s/default/f/Peek?peek=${ids.a}`, width: 1280 })
    await settle(() => reload.mock.calls.length === 1, 'the reload')
    expect(notice()).toBeNull()
    expect(rows()).toHaveLength(3)
  })

  it('a Retry that fails again reloads the page, which keeps the peek in its address', async () => {
    const load = vi.spyOn(editorChunk, 'load').mockRejectedValue(failed())
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await openListing({ at: () => `/s/default/f/Peek?peek=${ids.a}`, width: 1280 })
    await settle(() => notice() !== null, 'the notice in the panel')
    expect(reload).not.toHaveBeenCalled()
    await click([...notice()!.querySelectorAll('button')].find((b) => b.textContent?.trim() === t.list.retry))
    await settle(() => reload.mock.calls.length === 1, 'the reload')
    expect(load).toHaveBeenCalledTimes(2)
    expect(locationText()).toBe(`/s/default/f/Peek?peek=${ids.a}`)
  })

  it('a crash of the editor itself shows its error with Close, and no Retry or reload', async () => {
    const Broken = () => {
      throw new Error('编辑器坏了')
    }
    vi.spyOn(editorChunk, 'load').mockResolvedValue({ default: Broken as never })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    sessionStorage.clear()
    await openListing({ at: () => `/s/default/f/Peek?peek=${ids.a}`, width: 1280 })
    await settle(() => notice() !== null, 'the notice in the panel')
    expect(notice()!.textContent).toContain(t.fmt.labeled(t.errors.unknown, '编辑器坏了'))
    expect(notice()!.textContent).not.toContain(t.peek.loadFailed)
    expect(buttons()).toEqual([t.common.close])
    expect(reload).not.toHaveBeenCalled()
    expect(rows()).toHaveLength(3)
  })

  it('the panel says so, the listing stays, and Close goes back to it', async () => {
    vi.spyOn(editorChunk, 'load').mockRejectedValue(failed())
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await openListing({ at: () => `/s/default/f/Peek?peek=${ids.a}`, width: 1280 })
    await settle(() => notice() !== null, 'the notice in the panel')
    expect(notice()!.textContent).toContain(t.peek.loadFailed)
    expect(rows()).toHaveLength(3)
    const close = [...notice()!.querySelectorAll('button')].find((b) => b.textContent?.trim() === t.common.close)
    await click(close)
    await settle(() => panel() === null, 'the peek closed')
    expect(locationText()).toBe('/s/default/f/Peek')
    expect(rows()).toHaveLength(3)
  })

  it('the bar’s own close works too', async () => {
    vi.spyOn(editorChunk, 'load').mockRejectedValue(failed())
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await openListing({ at: () => `/s/default/f/Peek?peek=${ids.a}`, width: 1280 })
    await settle(() => notice() !== null, 'the notice in the panel')
    await click(byLabel(t.peek.close))
    await settle(() => panel() === null, 'the peek closed')
  })

  it('Retry asks for the chunk again, and the page opens', async () => {
    const load = vi.spyOn(editorChunk, 'load').mockRejectedValueOnce(failed())
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await openListing({ at: () => `/s/default/f/Peek?peek=${ids.a}`, width: 1280 })
    await settle(() => notice() !== null, 'the notice in the panel')
    const retry = [...notice()!.querySelectorAll('button')].find((b) => b.textContent?.trim() === t.list.retry)
    await click(retry)
    await settle(() => shownText().includes('甲的正文'), 'the page in the peek')
    expect(load).toHaveBeenCalledTimes(2)
    expect(notice()).toBeNull()
  })
})

// Each session starts from a read begun after it was asked for, and each costs one read of the page: the panel does
// not read the page for its own name while the editor's chunk is on its way (that read would be older than the
// session, which would then read again).
describe('reads of the page', () => {
  beforeEach(() => retryEditorChunk())
  const gets = (id: string) =>
    m!.requests.filter((r) => r.method === 'GET' && r.url.split('?')[0].endsWith(`/pages/${id}`)).length

  it('the first peek after the listing loads reads the page once', async () => {
    await openListing({ width: 1280 })
    expect(gets(ids.a)).toBe(0)
    await openBeside(ids.a)
    await settle(() => panel()!.getAttribute('aria-label') === '甲', 'the panel named')
    expect(gets(ids.a)).toBe(1)
  })

  it('a step to the next row, expand and back each read once', async () => {
    await openListing({ width: 1280 })
    const [first, second] = order()
    await openBeside(first)
    expect(gets(first)).toBe(1)
    await click(byLabel(t.peek.next))
    await settle(() => locationText().endsWith(`?peek=${second}`) && shownText().includes('的正文'), 'the next page')
    await settle(() => prose()?.textContent !== '' && gets(second) > 0, 'the next page read')
    expect(gets(second)).toBe(1)
    expect(gets(first)).toBe(1)
    await click(byLabel(t.peek.expand))
    await settle(() => locationText() === `/s/default/p/${second}`, 'the full page')
    await settle(() => panel() === null && document.querySelector('.pb-prose') !== null, 'the editor of the page')
    expect(gets(second)).toBe(2)
    await click(document.querySelector('[data-testid="back"]'))
    await settle(() => locationText() === `/s/default/f/Peek?peek=${second}`, 'the peek again')
    await settle(() => prose() !== null, 'the editor in the peek')
    expect(gets(second)).toBe(3)
  })

  it('the panel is named by the page once its editor is there, and neutrally before', async () => {
    await openListing({ width: 1280 })
    await click(besideOf(ids.b))
    expect([t.peek.label, '乙']).toContain(panel()!.getAttribute('aria-label'))
    await settle(() => panel()!.getAttribute('aria-label') === '乙', 'the panel named')
  })
})
