// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { Route, Routes } from 'react-router'
import { AppSidebar } from '@/components/layout/AppSidebar'
import { QuickCaptureProvider } from '@/components/layout/QuickCapture'
import { FileOpsProvider } from '@/components/files/FileOps'
import { SidebarProvider } from '@/components/ui/sidebar'
import { ROW_FOUND, ROW_ONE } from '@/lib/listRow'
import { t } from '@/i18n'
import {
  byLabel,
  click,
  installDomShims,
  locationText,
  mount,
  press,
  settle,
  type,
  type FxMounted,
} from '@/testing/harness'
import { addSpaces } from '@/api/fixtures/data/scenes'
import { SearchList } from '@/pages/Lists'
import { SearchDialogProvider } from './SearchDialog'
import { TIME_GROUPS } from './searchModel'
import { expectCompactHit } from '@/testing/touch'

// The dialog is built only when it opens, and every filter is a popover that is
// built only when it opens: each is opened here, and each request is read back.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  vi.restoreAllMocks()
  await m?.unmount()
  m = undefined
})

const app = (
  <SearchDialogProvider>
    <Routes>
      <Route path="/s/:space/*" element={<div data-testid="page">page</div>} />
    </Routes>
  </SearchDialogProvider>
)

const dialog = () => document.querySelector<HTMLElement>('[data-slot="search-dialog"]')
const input = () => dialog()!.querySelector<HTMLInputElement>('input[role="combobox"]')!
// The heights that the results have, by their classes.
const rowHeights = () => [
  ...new Set(options().map((o) => [ROW_ONE, ROW_FOUND].find((h) => o.className.includes(h)) ?? o.className)),
]
const options = () => [...(dialog()?.querySelectorAll<HTMLElement>('[role="option"][id^="search-option-"]') ?? [])]
const optionText = () => options().map((o) => o.querySelector('span.truncate')?.textContent)
const chip = (label: string) =>
  [...dialog()!.querySelectorAll<HTMLElement>('[aria-label="' + t.search.filters + '"] button')].find((b) =>
    b.textContent?.startsWith(label),
  )!
const listRequests = () =>
  m!.requests.filter((r) => r.method === 'GET' && /^\/api\/spaces\/default\/pages\?/.test(r.url))
const lastList = () => new URL(listRequests().at(-1)!.url, 'http://x').searchParams
const popover = () => document.querySelector<HTMLElement>('[data-slot="popover-content"]')

async function openSearch(entries = ['/s/default/recent']) {
  m = await mount(app, { entries, fixtures: { mode: 'single' } })
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true, cancelable: true }))
  })
  await settle(() => dialog() !== null && options().length > 0, 'dialog with results')
}

// Types, then waits out the debounce and the answer.
async function search(text: string) {
  const before = listRequests().length
  await type(input(), text)
  await settle(() => listRequests().length > before, 'request after typing')
  await settle(
    () => dialog()!.getAttribute('aria-busy') !== 'true' && !dialog()!.querySelector('[aria-busy="true"]'),
    'answered',
  )
}

describe('the search dialog', () => {
  it('opens with ⌘K and Ctrl+K and lists the recent pages grouped by time', async () => {
    await openSearch()
    expect(options().length).toBeGreaterThan(5)
    // Newest first, in groups from today back to older, with the groups in that order.
    const headings = [...dialog()!.querySelectorAll('[role="listbox"] > li > div[role="presentation"]')].map(
      (h) => h.textContent,
    )
    const order = TIME_GROUPS.map((g) => t.search.groups[g])
    expect(headings.length).toBeGreaterThan(0)
    expect(headings.map((h) => order.indexOf(h!))).toEqual(
      [...headings.map((h) => order.indexOf(h!))].sort((a, b) => a - b),
    )
    expect(headings.every((h) => order.includes(h!))).toBe(true)
    // Nothing was searched yet: a row is a title and a date, every row of one height.
    expect(dialog()!.querySelector('[data-slot="row-found"]')).toBeNull()
    expect(rowHeights()).toEqual([ROW_ONE])
    const row = options()[0]
    expect(row.textContent).toBeTruthy()
    expect(row.querySelector('svg')).not.toBeNull()
    // The recent request: no text, newest first, one page of 40.
    expect(lastList().get('sort')).toBe('-updated')
    expect(lastList().get('limit')).toBe('40')
    expect(lastList().has('q')).toBe(false)
    // Escape closes it; Ctrl+K opens it again.
    await press(dialog()!, 'Escape')
    await settle(() => dialog() === null, 'closed')
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }))
    })
    await settle(() => dialog() !== null, 'reopened')
  })

  it('does not open over another dialog', async () => {
    m = await mount(app, { entries: ['/s/default/recent'], fixtures: { mode: 'single' } })
    const other = document.createElement('div')
    other.setAttribute('role', 'dialog')
    document.body.appendChild(other)
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true, cancelable: true }))
    })
    expect(dialog()).toBeNull()
    other.remove()
  })

  it('searches as you type, by relevance, with the matches marked', async () => {
    await openSearch()
    await search('慢')
    await settle(() => rowHeights()[0] === ROW_FOUND, 'the rows of a search')
    expect(rowHeights()).toEqual([ROW_FOUND])
    expect(dialog()!.querySelector('[data-slot="row-found"]')).not.toBeNull()
    expect(dialog()!.querySelector('[role="option"] [data-box]')).toBeNull()
    expect(lastList().get('q')).toBe('慢')
    expect(lastList().has('sort')).toBe(false)
    expect(optionText()).toContain('关于慢')
    expect(dialog()!.querySelector('mark')?.textContent).toBe('慢')
    // By relevance there are no time groups, and the list says what it is.
    expect(dialog()!.querySelector('[role="listbox"] > li > div[role="presentation"]')!.textContent).toBe(
      t.search.results,
    )
    // Time order brings the groups back.
    await type(dialog()!.querySelector<HTMLSelectElement>(`select[aria-label="${t.search.sortLabel}"]`)!, 'updated')
    await settle(() => lastList().get('sort') === '-updated', 'sorted by time')
    await settle(() => TIME_GROUPS.some((g) => dialog()!.textContent!.includes(t.search.groups[g])), 'groups')
  })

  it('has a filter that is on as one chip, with its clear button in it', async () => {
    await openSearch()
    await click(chip(t.search.chips.tags))
    await settle(() => popover()?.querySelector('[role="option"]') != null, 'the tags')
    await click(popover()!.querySelector('[role="option"]'))
    const whole = () => dialog()!.querySelector<HTMLElement>('[data-slot="search-chip"][data-on]')
    await settle(() => whole() !== null, 'the chip')
    expect(whole()!.className).toMatch(/items-stretch.*bg-\(--bar-pill\)/)
    const [open, clear] = whole()!.querySelectorAll('button')
    expect(clear.getAttribute('aria-label')).toBe(t.search.clear(t.search.chips.tags))
    // The ground is the chip's: neither half has one, or a line, of its own.
    for (const half of [open, clear]) {
      expect(half.className).toContain('border-transparent')
      expect(half.className).not.toMatch(/(^| )bg-/)
    }
    await click(clear)
    await settle(() => whole() === null, 'cleared')
  })

  it('says its keys with a mouse, and on a wide touch screen only leads to all the results', async () => {
    await openSearch()
    expect(dialog()!.querySelector('[data-slot="search-keys"] kbd')).not.toBeNull()
    await m!.unmount()
    const real = window.matchMedia
    window.matchMedia = ((query: string) => ({
      matches: query === '(pointer: coarse)',
      media: query,
      addEventListener() {},
      removeEventListener() {},
    })) as unknown as typeof window.matchMedia
    try {
      await openSearch()
      expect(dialog()!.querySelector('kbd')).toBeNull()
      const all = () => [...dialog()!.querySelectorAll('button')].find((b) => b.textContent === t.search.seeAll)
      expect(all()).toBeUndefined()
      await search('a')
      await settle(() => all() !== undefined, 'the way to all of them')
    } finally {
      window.matchMedia = real
    }
  })

  it('says so when nothing matches, and offers the full results page', async () => {
    await openSearch()
    await search('这个词不会出现xyz')
    await settle(() => dialog()!.textContent!.includes(t.search.empty), 'empty text')
    expect(options()).toHaveLength(0)
  })

  it('arrows move, Enter opens the page, and the dialog closes', async () => {
    await openSearch()
    expect(options()[0].getAttribute('aria-selected')).toBe('true')
    await press(input(), 'ArrowDown')
    expect(options()[1].getAttribute('aria-selected')).toBe('true')
    expect(input().getAttribute('aria-activedescendant')).toBe(options()[1].id)
    await press(input(), 'ArrowUp')
    await press(input(), 'ArrowUp')
    // Wraps to the last one.
    expect(options().at(-1)!.getAttribute('aria-selected')).toBe('true')
    await press(input(), 'ArrowDown')
    const id = options()[0].id.replace('search-option-', '')
    await press(input(), 'Enter')
    await settle(() => dialog() === null, 'closed')
    expect(locationText()).toBe(`/s/default/p/${id}`)
  })

  it('⌘Enter and Ctrl+Enter open in a new tab and leave the dialog open', async () => {
    await openSearch()
    const open = vi.spyOn(window, 'open').mockImplementation(() => null)
    const id = options()[0].id.replace('search-option-', '')
    await press(input(), 'Enter', { metaKey: true })
    expect(open).toHaveBeenCalledWith(`/s/default/p/${id}`, '_blank', 'noopener')
    await press(input(), 'Enter', { ctrlKey: true })
    expect(open).toHaveBeenCalledTimes(2)
    expect(dialog()).not.toBeNull()
    expect(locationText()).toBe('/s/default/recent')
  })

  it('does not take Enter that confirms an IME candidate', async () => {
    await openSearch()
    await press(input(), 'Enter', { isComposing: true })
    expect(dialog()).not.toBeNull()
  })

  it('clicking a result opens it', async () => {
    await openSearch()
    const id = options()[2].id.replace('search-option-', '')
    await click(options()[2])
    await settle(() => dialog() === null, 'closed')
    expect(locationText()).toBe(`/s/default/p/${id}`)
  })

  it('shows a preview of the highlighted page from the listing it already has', async () => {
    await openSearch()
    const preview = dialog()!.querySelector<HTMLElement>(`aside[aria-label="${t.search.preview}"]`)!
    expect(preview.textContent).toContain(t.search.previewUpdated)
    const before = listRequests().length
    await press(input(), 'ArrowDown')
    const second = options()[1].querySelector('span.truncate')!.textContent
    expect(preview.querySelector('h3')!.textContent).toBe(second)
    // No request of its own.
    expect(listRequests().length).toBe(before)
    expect(m!.requests.some((r) => /\/pages\/[^/?]+$/.test(r.url))).toBe(false)
  })

  it('"see all results" goes to the results page with the text and the filters', async () => {
    await openSearch()
    await search('慢')
    await click(chip(t.search.chips.titleOnly))
    await click([...dialog()!.querySelectorAll('button')].find((b) => b.textContent === t.search.seeAll))
    await settle(() => dialog() === null, 'closed')
    expect(locationText()).toBe('/s/default/search?q=%E6%85%A2&in=title')
  })

  it('cancels a request that is still on its way when the text changes', async () => {
    m = await mount(app, {
      entries: ['/s/default/recent'],
      fixtures: { mode: 'single' },
      // The first search is held until it is canceled, so it is still pending when the text changes, however slow the machine.
      delay: (method, url) =>
        method === 'GET' && url.includes('q=%E6%85%A2') && !url.includes('%E8%B5%B0') ? Infinity : 0,
    })
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true, cancelable: true }))
    })
    await settle(() => options().length > 0, 'recent pages')
    await type(input(), '慢')
    await settle(() => listRequests().some((r) => r.url.includes('q=%E6%85%A2')), 'first search sent')
    const first = listRequests().find((r) => r.url.includes('q=%E6%85%A2'))!
    expect(first.signal?.aborted).toBe(false)
    await type(input(), '慢走')
    await settle(() => listRequests().some((r) => r.url.includes('q=%E6%85%A2%E8%B5%B0')), 'second search sent')
    await settle(() => first.signal?.aborted === true, 'first search aborted', 60)
    // What is shown is the answer to the last text.
    await settle(
      () => dialog()!.getAttribute('aria-busy') !== 'true' && !dialog()!.querySelector('[aria-busy="true"]'),
      'answered',
      80,
    )
  })

  it('a burst of typing makes one request, not one per key', async () => {
    await openSearch()
    const before = listRequests().length
    for (const text of ['慢', '慢走', '慢走一']) await type(input(), text)
    await settle(() => listRequests().length > before, 'request')
    await act(async () => {
      await new Promise((r) => setTimeout(r, 300))
    })
    expect(listRequests().length - before).toBe(1)
    expect(lastList().get('q')).toBe('慢走一')
  })
})

describe('the filters', () => {
  it('title only: a chip that toggles, sent as in=title with text', async () => {
    await openSearch()
    const titleOnly = chip(t.search.chips.titleOnly)
    expect(titleOnly.getAttribute('aria-pressed')).toBe('false')
    await search('慢')
    await click(titleOnly)
    expect(titleOnly.getAttribute('aria-pressed')).toBe('true')
    await settle(() => lastList().get('in') === 'title', 'in=title')
    // Off again: the same request as before, which is already known.
    await click(titleOnly)
    expect(titleOnly.getAttribute('aria-pressed')).toBe('false')
  })

  it('folder: pick one, subfolders included, and clear it', async () => {
    await openSearch()
    await click(chip(t.search.chips.folder))
    await settle(
      () => popover() !== null && popover()!.querySelectorAll('[role="option"]').length > 3,
      'folders listed',
    )
    const names = [...popover()!.querySelectorAll('[role="option"]')].map((o) => o.textContent)
    expect(names.some((n) => n?.startsWith('随笔'))).toBe(true)
    // Filtering narrows the list.
    await type(popover()!.querySelector('input')!, '随笔')
    await settle(() => popover()!.querySelectorAll('[role="option"]').length <= 3, 'filtered')
    await click([...popover()!.querySelectorAll('[role="option"]')].find((o) => o.textContent?.startsWith('随笔')))
    await settle(() => lastList().get('folder') === '随笔', 'folder sent')
    expect(lastList().get('recursive')).toBe('true')
    // The chip says which folder, and has its own clear button.
    await settle(() => chip(t.search.chips.folder).textContent!.includes('随笔'), 'chip value')
    await click(byLabel(t.search.clear(t.search.chips.folder)))
    // Back to the recent pages (already known, so asked for no more).
    await settle(() => !chip(t.search.chips.folder).textContent!.includes('随笔'), 'folder cleared')
    await settle(() => options().length > 10, 'all pages again')
  })

  it('tags: pick more than one, all must match', async () => {
    await openSearch()
    await click(chip(t.search.chips.tags))
    await settle(() => popover() !== null && popover()!.querySelectorAll('[role="option"]').length > 2, 'tags listed')
    const pick = (name: string) =>
      [...popover()!.querySelectorAll('[role="option"]')].find((o) => o.textContent?.startsWith(name))
    await click(pick('随笔'))
    await settle(() => lastList().getAll('tag').length === 1, 'first tag')
    await click(pick('日常'))
    await settle(() => lastList().getAll('tag').length === 2, 'second tag')
    expect(lastList().getAll('tag')).toEqual(['随笔', '日常'])
    expect(pick('随笔')!.getAttribute('aria-selected')).toBe('true')
    // Picking one again takes it off.
    await click(pick('随笔'))
    await settle(() => lastList().getAll('tag').length === 1, 'one tag')
    expect(lastList().getAll('tag')).toEqual(['日常'])
  })

  it('updated: a preset', async () => {
    await openSearch()
    await click(chip(t.search.chips.updated))
    await settle(() => popover() !== null, 'popover')
    expect([...popover()!.querySelectorAll('button[aria-pressed]')].map((b) => b.textContent)).toEqual([
      t.search.presets.today,
      t.search.presets.week,
      t.search.presets.month,
    ])
    await click([...popover()!.querySelectorAll('button')].find((b) => b.textContent === t.search.presets.week))
    await settle(() => lastList().has('updatedFrom'), 'updatedFrom sent')
    expect(lastList().get('updatedFrom')).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    const from = Date.parse(lastList().get('updatedFrom')!)
    expect(Math.round((Date.now() - from) / 86_400_000)).toBeGreaterThanOrEqual(7)
    expect(lastList().has('createdFrom')).toBe(false)
    await settle(() => chip(t.search.chips.updated).textContent!.includes(t.search.presets.week), 'chip value')
  })

  it('updated: a custom range sends both ends', async () => {
    await openSearch()
    await click(chip(t.search.chips.updated))
    await settle(() => popover() !== null, 'popover')
    const [from, to] = [...popover()!.querySelectorAll<HTMLInputElement>('input[type="date"]')]
    // Each on a line of its own, its name beside it; a phone draws nothing in an empty one, so it says what to do.
    expect(from.closest('label')!.textContent).toBe(t.search.from + t.search.pickDay)
    expect(to.closest('label')!.textContent).toBe(t.search.to + t.search.pickDay)
    const apply = [...popover()!.querySelectorAll('button')].find(
      (b) => b.textContent === t.search.apply,
    ) as HTMLButtonElement
    expect(apply.disabled).toBe(true)
    await type(from, '2026-11-01')
    await type(to, '2026-11-09')
    await click(apply)
    await settle(() => lastList().get('updatedFrom') === '2026-11-01', 'range sent')
    expect(lastList().get('updatedTo')).toBe('2026-11-09')
    await settle(() => chip(t.search.chips.updated).textContent!.includes('2026-11-01 – 2026-11-09'), 'chip value')
  })

  it('created: the same, with its own parameters', async () => {
    await openSearch()
    await click(chip(t.search.chips.created))
    await settle(() => popover() !== null, 'popover')
    await click([...popover()!.querySelectorAll('button')].find((b) => b.textContent === t.search.presets.month))
    await settle(() => lastList().has('createdFrom'), 'createdFrom')
    expect(lastList().has('updatedFrom')).toBe(false)
    await click(byLabel(t.search.clear(t.search.chips.created)))
    await settle(() => byLabel(t.search.clear(t.search.chips.created)) === null, 'cleared')
    await settle(() => options().length > 10, 'all pages again')
  })

  it('filters work without text, and several together', async () => {
    await openSearch()
    await click(chip(t.search.chips.tags))
    await settle(() => popover() !== null && popover()!.querySelectorAll('[role="option"]').length > 0, 'tags')
    await click([...popover()!.querySelectorAll('[role="option"]')].find((o) => o.textContent?.startsWith('随笔')))
    await settle(() => lastList().get('tag') === '随笔', 'tag sent')
    expect(lastList().has('q')).toBe(false)
    expect(lastList().get('sort')).toBe('-updated')
    // 随笔-tagged pages only.
    await settle(() => options().length > 0 && options().length < 10, 'filtered list')
  })
})

describe('where the dialog is opened from', () => {
  it('the sidebar search box opens it', async () => {
    m = await mount(
      <SearchDialogProvider>
        <SidebarProvider>
          <QuickCaptureProvider>
            <FileOpsProvider>
              <AppSidebar />
            </FileOpsProvider>
          </QuickCaptureProvider>
        </SidebarProvider>
      </SearchDialogProvider>,
      { entries: ['/s/default/recent'], fixtures: { mode: 'single' } },
    )
    await settle(() => byLabel(t.nav.search) !== null, 'sidebar')
    expect(dialog()).toBeNull()
    await click(byLabel(t.nav.search))
    await settle(() => dialog() !== null && options().length > 0, 'opened')
  })
})

describe('the scope switch: in this space, in all spaces', () => {
  const allRequests = () => m!.requests.filter((r) => r.method === 'GET' && r.url.startsWith('/api/search?'))
  const switchButton = (label: string) =>
    [...dialog()!.querySelectorAll<HTMLButtonElement>('[data-slot="search-scope"] button')].find(
      (b) => b.textContent === label,
    )!
  const groupNames = () => [...dialog()!.querySelectorAll('[data-slot="search-group-name"]')].map((n) => n.textContent)
  const footer = () => dialog()!.querySelector('[data-slot="search-all-footer"]')

  async function openMany(spaces = 24, more?: (d: Parameters<typeof addSpaces>[0]) => void) {
    m = await mount(app, {
      entries: ['/s/default/recent'],
      fixtures: {
        mode: 'accounts',
        signedIn: true,
        data: (d) => {
          addSpaces(d, spaces, { pages: true, visits: [5, null, 60], pinned: [1] })
          more?.(d)
        },
      },
    })
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true, cancelable: true }))
    })
    await settle(() => dialog() !== null && options().length > 0, 'dialog with results')
  }

  async function searchAll(text: string) {
    await click(switchButton(t.search.scope.all))
    await type(input(), text)
    await settle(() => allRequests().length > 0, 'the search over every space')
    await settle(() => dialog()!.querySelector('[data-slot="search-group"]') !== null || footer() !== null, 'answered')
  }

  it('is not offered to a person with one space', async () => {
    await openSearch()
    expect(dialog()!.querySelector('[data-slot="search-scope"]')).toBeNull()
  })

  it('starts in this space, asks nothing of the other spaces, and switches to all of them', async () => {
    await openMany()
    expect(switchButton(t.search.scope.here).getAttribute('aria-pressed')).toBe('true')
    expect(allRequests()).toHaveLength(0)
    await click(switchButton(t.search.scope.all))
    expect(switchButton(t.search.scope.all).getAttribute('aria-pressed')).toBe('true')
    // The filters are of one space: they are not there.
    expect(dialog()!.querySelector('[aria-label="' + t.search.filters + '"]')).toBeNull()
    // Nothing to ask for yet: no text.
    expect(allRequests()).toHaveLength(0)
    expect(dialog()!.textContent).toContain(t.search.all.prompt)
  })

  it('shows the groups of the spaces with their names, five results at most, and the next step', async () => {
    await openMany()
    await searchAll('notes')
    const [first] = [...dialog()!.querySelectorAll('[data-slot="search-group"]')]
    expect(groupNames().length).toBeGreaterThan(1)
    expect(first.querySelectorAll('[role="option"]').length).toBeLessThanOrEqual(5)
    // The request is the text alone, with no cursor, and every result carries the usual excerpt.
    expect(new URL(allRequests()[0].url, 'http://x').searchParams.get('q')).toBe('notes')
    expect(new URL(allRequests()[0].url, 'http://x').searchParams.has('cursor')).toBe(false)
    expect(dialog()!.textContent).toMatch(/notes/i)
    expect(footer()!.textContent).toContain(t.search.all.progress(12, 25))
  })

  it('links a space that has more to its own search with the same text', async () => {
    await openMany()
    await searchAll('notes')
    const more = [...dialog()!.querySelectorAll<HTMLAnchorElement>('a')].filter((a) =>
      a.textContent?.includes(t.search.all.moreInSpaceCount),
    )
    expect(more.length).toBeGreaterThan(0)
    expect(more[0].getAttribute('href')).toMatch(/^\/s\/[^/]+\/search\?q=notes$/)
    // A space with five or fewer matches has no such link: one link for each group that was cut.
    const cut = [...dialog()!.querySelectorAll('[data-slot="search-group"]')].filter((g) =>
      g.querySelector('a')?.textContent?.includes(t.search.all.moreInSpaceCount),
    )
    expect(cut.length).toBe(more.length)
    await click(more[0])
    await settle(() => dialog() === null, 'the dialog closes')
    expect(locationText()).toContain('/search')
  })

  it('searches more spaces with the cursor while there are some left, and the groups pile up', async () => {
    await openMany()
    await searchAll('notes')
    const before = groupNames()
    const button = () =>
      [...footer()!.querySelectorAll('button')].find((b) => b.textContent === t.search.all.searchMore)!
    await click(button())
    await settle(() => groupNames().length > before.length, 'more groups')
    expect(groupNames().slice(0, before.length)).toEqual(before)
    expect(allRequests()).toHaveLength(2)
    expect(new URL(allRequests()[1].url, 'http://x').searchParams.get('cursor')).toBeTruthy()
    expect(footer()!.textContent).toContain(t.search.all.progress(24, 25))
    await click(button())
    await settle(() => footer()!.textContent!.includes(t.search.all.progress(25, 25)), 'all searched')
    // Nothing left: no button.
    expect([...footer()!.querySelectorAll('button')].some((b) => b.textContent === t.search.all.searchMore)).toBe(false)
  })

  it('says so when no space has a match', async () => {
    await openMany(3)
    await searchAll('zzzzqqqq')
    expect(dialog()!.querySelector('[data-slot="search-group"]')).toBeNull()
    expect(dialog()!.textContent).toContain(t.search.all.none)
  })

  it('opens a result in its own space', async () => {
    await openMany(3)
    await searchAll('notes')
    const row = dialog()!.querySelector<HTMLElement>('[data-slot="search-group"] [role="option"]')!
    const group = row.closest('[data-slot="search-group"]')!
    expect(group.getAttribute('aria-label')).toBeTruthy()
    await click(row)
    await settle(() => dialog() === null, 'closed')
    expect(locationText()).toMatch(/\/s\/01FMANY\d+\/p\//)
  })

  it('goes back to this space with the switch', async () => {
    // This space has one page that says "notes". Until its own answer comes, the list it showed before (its recent
    // pages) stays in place, busy: the wait is for that answer, not for any list at all.
    await openMany(24, (d) => {
      const here = d.spaces.find((s) => s.info.id === 'default')!
      here.pages.push({
        id: '01FHERENOTES',
        folder: '',
        file: 'Here.md',
        meta: { id: '01FHERENOTES', title: 'Here: notes', created: '2026-11-20' },
        body: 'Notes of this space.\n',
        updated: Date.now(),
      })
    })
    await searchAll('notes')
    const asked = m!.requests.length
    await click(switchButton(t.search.scope.here))
    const hereAsked = () =>
      m!.requests
        .slice(asked)
        .some(
          (r) =>
            r.method === 'GET' &&
            r.url.startsWith('/api/spaces/default/pages?') &&
            new URL(r.url, 'http://x').searchParams.get('q') === 'notes',
        )
    const busy = () => dialog()!.querySelector('[aria-busy="true"]') !== null
    await settle(() => hereAsked() && !busy(), "this space's answer")
    expect(dialog()!.querySelector('[data-slot="search-group"]')).toBeNull()
    expect(options().map((o) => o.textContent)).toEqual([expect.stringContaining('Here: notes')])
    expect(dialog()!.querySelector('[aria-label="' + t.search.filters + '"]')).not.toBeNull()
  })

  it('keeps the switch and the buttons at a 44px tap area on a phone', async () => {
    await openMany()
    await searchAll('notes')
    const sheet = document.querySelector('[data-slot="search-dialog"]')!.outerHTML
    expect(sheet).toContain('touch-hit-y')
    expectCompactHit(footer()!.querySelector('button'))
  })
})

describe('the results page', () => {
  const page = (
    <SidebarProvider>
      <QuickCaptureProvider>
        <FileOpsProvider>
          <Routes>
            <Route path="/s/:space/search" element={<SearchList />} />
          </Routes>
        </FileOpsProvider>
      </QuickCaptureProvider>
    </SidebarProvider>
  )
  const fixtures = {
    mode: 'accounts' as const,
    signedIn: true,
    data: (d: Parameters<typeof addSpaces>[0]) => addSpaces(d, 14, { pages: true }),
  }
  const groups = () => [...document.querySelectorAll('[data-slot="search-group"]')]
  const scopeButton = (label: string) =>
    [...document.querySelectorAll<HTMLButtonElement>('[data-slot="search-scope"] button')].find(
      (b) => b.textContent === label,
    )!

  it('with scope=all lists the groups, each result a link to its page, and searches on', async () => {
    m = await mount(page, { entries: ['/s/default/search?q=notes&scope=all'], fixtures })
    await settle(() => groups().length > 0, 'groups')
    expect(scopeButton(t.search.scope.all).getAttribute('aria-pressed')).toBe('true')
    const link = groups()[0].querySelector<HTMLAnchorElement>('ul a')!
    expect(link.getAttribute('href')).toMatch(/^\/s\/[^/]+\/p\//)
    const more = [...document.querySelectorAll<HTMLButtonElement>('[data-slot="search-all-footer"] button')].find(
      (b) => b.textContent === t.search.all.searchMore,
    )!
    const before = groups().length
    await click(more)
    await settle(() => groups().length > before, 'more groups')
  })

  it('switches between this space and all spaces, in the address', async () => {
    m = await mount(page, { entries: ['/s/default/search?q=notes'], fixtures })
    await settle(() => scopeButton(t.search.scope.all) !== undefined, 'switch')
    expect(scopeButton(t.search.scope.here).getAttribute('aria-pressed')).toBe('true')
    await click(scopeButton(t.search.scope.all))
    await settle(() => groups().length > 0, 'groups')
    expect(locationText()).toContain('scope=all')
    await click(scopeButton(t.search.scope.here))
    await settle(() => groups().length === 0 && !locationText().includes('scope=all'), 'back')
  })
})

describe('the own drafts that alone match', () => {
  type Data = Parameters<typeof addSpaces>[0]
  // A word that no page of the fixtures has.
  const WORD = 'quetzal'
  const addPage = (d: Data, space: string, id: string, title: string, body: string, drafted?: string) => {
    const s = d.spaces.find((x) => x.info.id === space)!
    const meta = { id, title, created: '2026-11-20' }
    s.pages.push({ id, folder: '', file: `${title}.md`, meta, body: `${body}\n`, updated: Date.now() })
    if (drafted !== undefined)
      s.drafts[id] = {
        version: 'v1',
        baseRev: 'r1',
        meta,
        body: `${drafted}\n`,
        updated: Date.now(),
        first: Date.now(),
      }
  }
  const marks = () => options().map((o) => o.querySelector('[data-slot="draft-mark"]')?.textContent ?? '')

  async function open(data: (d: Data) => void, mode: 'single' | 'accounts' = 'single') {
    m = await mount(app, {
      entries: ['/s/default/recent'],
      fixtures: mode === 'single' ? { mode, data } : { mode, signedIn: true, data },
    })
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true, cancelable: true }))
    })
    await settle(() => dialog() !== null && options().length > 0, 'dialog with results')
  }

  it('lists a page whose text is only in the draft, marked, with the draft’s text, and opens it', async () => {
    await open((d) => addPage(d, 'default', '01FDRAFTONE', 'Trip', 'Nothing yet.', `A ${WORD} in the garden.`))
    await search(WORD)
    await settle(() => options().length === 1, 'the draft')
    expect(dialog()!.textContent).not.toContain(t.search.empty)
    expect(marks()).toEqual([t.search.draft])
    expect(options()[0].querySelector('mark')?.textContent).toBe(WORD)
    expect(dialog()!.querySelector(`aside[aria-label="${t.search.preview}"]`)!.textContent).toContain(
      `A ${WORD} in the garden.`,
    )
    expect(options()[0].getAttribute('aria-selected')).toBe('true')
    await press(input(), 'Enter')
    await settle(() => dialog() === null, 'closed')
    expect(locationText()).toBe('/s/default/p/01FDRAFTONE')
  })

  it('stands after the pages that match, a page in both once, and the arrows go through both', async () => {
    await open((d) => {
      addPage(d, 'default', '01FDRAFTBOTH', 'Both', `The ${WORD}.`, `The ${WORD}, again.`)
      addPage(d, 'default', '01FDRAFTONLY', 'Only', 'Nothing yet.', `The ${WORD}.`)
    })
    await search(WORD)
    await settle(() => options().length === 2, 'both')
    expect(options().map((o) => o.id)).toEqual(['search-option-01FDRAFTBOTH', 'search-option-01FDRAFTONLY'])
    expect(marks()).toEqual(['', t.search.draft])
    await press(input(), 'ArrowUp')
    expect(options()[1].getAttribute('aria-selected')).toBe('true')
    await press(input(), 'ArrowDown')
    expect(options()[0].getAttribute('aria-selected')).toBe('true')
    await press(input(), 'ArrowDown')
    await press(input(), 'Enter')
    await settle(() => dialog() === null, 'closed')
    expect(locationText()).toBe('/s/default/p/01FDRAFTONLY')
  })

  it('has a heading of its own where the pages are grouped by time', async () => {
    await open((d) => {
      addPage(d, 'default', '01FDRAFTBOTH', 'Both', `The ${WORD}.`)
      addPage(d, 'default', '01FDRAFTONLY', 'Only', 'Nothing yet.', `The ${WORD}.`)
    })
    await search(WORD)
    await type(dialog()!.querySelector<HTMLSelectElement>(`select[aria-label="${t.search.sortLabel}"]`)!, 'updated')
    await settle(() => lastList().get('sort') === '-updated' && options().length === 2, 'by time')
    const headings = [...dialog()!.querySelectorAll('[role="listbox"] > li > div[role="presentation"]')]
    expect(headings.map((h) => h.textContent)).toEqual([t.search.groups.today, t.search.groups.drafts])
  })

  it('over every space: a space where only a draft matches lists it, and it opens there', async () => {
    let other = ''
    await open((d) => {
      addSpaces(d, 2, { pages: true })
      other = d.spaces.at(-1)!.info.id
      addPage(d, other, '01FDRAFTFAR', 'Far', 'Nothing yet.', `The ${WORD}.`)
    }, 'accounts')
    await click(
      [...dialog()!.querySelectorAll<HTMLButtonElement>('[data-slot="search-scope"] button')].find(
        (b) => b.textContent === t.search.scope.all,
      )!,
    )
    await type(input(), WORD)
    await settle(() => options().length === 1, 'the draft')
    expect(dialog()!.textContent).not.toContain(t.search.all.none)
    expect(marks()).toEqual([t.search.draft])
    await press(input(), 'Enter')
    await settle(() => dialog() === null, 'closed')
    expect(locationText()).toBe(`/s/${other}/p/01FDRAFTFAR`)
  })

  const resultsPage = (
    <SidebarProvider>
      <QuickCaptureProvider>
        <FileOpsProvider>
          <Routes>
            <Route path="/s/:space/search" element={<SearchList />} />
          </Routes>
        </FileOpsProvider>
      </QuickCaptureProvider>
    </SidebarProvider>
  )
  const main = () => document.body
  const links = () =>
    [...main().querySelectorAll<HTMLAnchorElement>('a[href*="/p/01F"]')].map((a) => a.getAttribute('href')!)

  async function results(data: (d: Data) => void, query: string) {
    m = await mount(resultsPage, {
      entries: [`/s/default/search?${query}`],
      fixtures: { mode: 'accounts', signedIn: true, data },
    })
  }

  it('the results page lists it, and does not say that nothing matches', async () => {
    await results((d) => addPage(d, 'default', '01FDRAFTONE', 'Trip', 'Nothing yet.', `A ${WORD}.`), `q=${WORD}`)
    await settle(() => links().length === 1, 'the draft')
    expect(links()).toEqual(['/s/default/p/01FDRAFTONE'])
    expect(main().querySelector('[data-slot="draft-mark"]')?.textContent).toBe(t.search.draft)
    expect(main().textContent).not.toContain(t.list.emptySearch(WORD))
    expect(main().textContent).toContain(t.list.allLoaded(1))
  })

  it('the results page keeps it last while more pages are loaded, and counts it', async () => {
    await results((d) => {
      for (let i = 0; i < 60; i++) addPage(d, 'default', `01FMANYQ${100 + i}`, `Note ${i}`, `The ${WORD}.`)
      addPage(d, 'default', '01FDRAFTONLY', 'Only', 'Nothing yet.', `The ${WORD}.`)
    }, `q=${WORD}`)
    await settle(() => links().length === 51, 'the first page')
    expect(links().at(-1)).toBe('/s/default/p/01FDRAFTONLY')
    expect(main().textContent).toContain(t.list.loaded(51))
    await click([...main().querySelectorAll('button')].find((b) => b.textContent === t.list.loadMore)!)
    await settle(() => links().length === 61, 'the rest')
    expect(links().at(-1)).toBe('/s/default/p/01FDRAFTONLY')
    expect(new Set(links()).size).toBe(61)
    expect(main().textContent).toContain(t.list.allLoaded(61))
  })

  it('the results page over every space lists it under its space', async () => {
    await results((d) => {
      addSpaces(d, 2, { pages: true })
      addPage(d, 'default', '01FDRAFTONE', 'Trip', 'Nothing yet.', `A ${WORD}.`)
    }, `q=${WORD}&scope=all`)
    await settle(() => links().length === 1, 'the draft')
    expect(main().querySelector('[data-slot="search-group"] [data-slot="draft-mark"]')).not.toBeNull()
    expect(main().textContent).not.toContain(t.search.all.none)
  })
})

describe('on a phone', () => {
  let real: typeof window.matchMedia | undefined
  afterEach(() => {
    if (real) window.matchMedia = real
    real = undefined
  })

  // Narrower than the dialog's md breakpoint.
  function narrow() {
    real = window.matchMedia
    window.matchMedia = ((query: string) => ({
      matches: query.includes('max-width: 767px'),
      media: query,
      addEventListener() {},
      removeEventListener() {},
    })) as unknown as typeof window.matchMedia
  }

  async function openPhone(pages = 0, delay?: (method: string, url: string) => number | Promise<unknown>) {
    narrow()
    m = await mount(app, {
      delay,
      fixtures: { mode: 'single' },
      entries: (fx) => {
        for (let i = 0; i < pages; i++)
          fx.on('default')('POST', '/pages', { folder: 'Notes', meta: { title: `many ${i}` }, body: 'many' })
        return ['/s/default/recent']
      },
    })
    await act(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, bubbles: true, cancelable: true }))
    })
    await settle(() => dialog() !== null && options().length > 0, 'dialog with results')
  }

  const chipRow = () => dialog()!.querySelector<HTMLElement>('[data-slot="search-chips"]')!
  const sortSelect = () => dialog()!.querySelector<HTMLSelectElement>(`select[aria-label="${t.search.sortLabel}"]`)
  const seeAllButton = () => [...dialog()!.querySelectorAll('button')].find((b) => b.textContent === t.search.seeAll)

  it('has the chips in one row that scrolls, compact and still 44px to a finger', async () => {
    await openPhone()
    expect(chipRow().className).toContain('overflow-x-auto')
    const group = chipRow().querySelector(`[aria-label="${t.search.filters}"]`)!
    expect(group.className).not.toContain('flex-wrap')
    for (const b of group.querySelectorAll('button')) {
      expectCompactHit(b)
      expect(b.className).toMatch(/(^| )h-8( |$)/)
    }
  })

  it('has the field as a capsule and beside it a round button that closes, with no lines under them', async () => {
    await openPhone()
    const field = dialog()!.querySelector<HTMLElement>('[data-slot="search-field"]')!
    expect(field.className).toMatch(/rounded-full/)
    expect(field.contains(input())).toBe(true)
    expect(document.activeElement).toBe(input())
    const lines = [field.parentElement!, field.parentElement!.nextElementSibling!]
    for (const el of lines) expect(el.className).not.toMatch(/(^| )border-b( |$)/)
    for (const b of chipRow().querySelectorAll('button')) expect(b.className).toContain('border-transparent')
    const close = field.nextElementSibling as HTMLElement
    expect(close.textContent).toBe(t.common.close)
    expect(close.className).toContain('rounded-full')
    await click(close)
    await settle(() => dialog() === null, 'closed')
  })

  it('has a ground of the dialog’s own under the capsules, and the pill of the bars under a filter that is on', async () => {
    await openPhone()
    expect(dialog()!.querySelector('[data-slot="search-field"]')!.className).toContain('bg-(--dialog-capsule)')
    const title = chip(t.search.chips.titleOnly)
    expect(title.className).toContain('bg-(--dialog-capsule)')
    await click(title)
    expect(chip(t.search.chips.titleOnly).className).toContain('bg-(--bar-pill)')
    expect(chip(t.search.chips.titleOnly).className).not.toContain('bg-(--dialog-capsule)')
    expect(chip(t.search.chips.titleOnly).className).toContain('forced-colors:bg-[Highlight]')
  })

  it('keeps no room for the sort, which joins the end of the row once there are words', async () => {
    await openPhone()
    expect(dialog()!.querySelector('[data-slot="sort-room"]')).toBeNull()
    expect(sortSelect()).toBeNull()
    await search('慢')
    expect(sortSelect()).not.toBeNull()
    expect(chipRow().lastElementChild!.contains(sortSelect())).toBe(true)
  })

  it('has a chip with a value and its clear button in the row', async () => {
    await openPhone()
    await click(chip(t.search.chips.updated))
    await click([...popover()!.querySelectorAll('button')].find((b) => b.textContent === t.search.presets.week))
    const clear = chipRow().querySelector<HTMLElement>(`[aria-label="${t.search.clear(t.search.chips.updated)}"]`)
    expectCompactHit(clear)
    await click(clear)
    expect(chip(t.search.chips.updated).textContent).toBe(t.search.chips.updated)
  })

  it('has no bar at the bottom, and no "see all" while every result is shown', async () => {
    await openPhone()
    await search('慢')
    expect(seeAllButton()).toBeUndefined()
    expect(dialog()!.querySelector('kbd')).toBeNull()
  })

  it('says nothing of more while the answer on screen is to other words', async () => {
    let release = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    await openPhone(45, (_, url) => (url.includes('q=') ? held : 0))
    const before = listRequests().length
    // The recent pages stay on screen, and there are more of them than are shown.
    await type(input(), '慢')
    expect(seeAllButton()).toBeUndefined()
    await settle(() => listRequests().length > before, 'request after typing')
    expect(options()).toHaveLength(40)
    expect(seeAllButton()).toBeUndefined()
    release()
    await settle(() => options().length < 40, 'the answer')
    expect(seeAllButton()).toBeUndefined()
  })

  it('ends a list of more than 40 results with "see all", outside the options', async () => {
    await openPhone(45)
    // The recent pages are no search.
    expect(seeAllButton()).toBeUndefined()
    await search('many')
    await settle(() => options().length === 40 && seeAllButton() !== undefined, '40 results and the way to the rest')
    const list = dialog()!.querySelector('[role="listbox"]#search-results')!
    expect(list.contains(seeAllButton()!)).toBe(false)
    expect(list.parentElement!.contains(seeAllButton()!)).toBe(true)
    expectCompactHit(seeAllButton())
    // The arrows go round the options alone.
    await press(input(), 'ArrowUp')
    expect(options().at(-1)!.getAttribute('aria-selected')).toBe('true')
    await press(input(), 'ArrowDown')
    expect(options()[0].getAttribute('aria-selected')).toBe('true')
    await click(seeAllButton())
    await settle(() => dialog() === null, 'closed')
    expect(locationText()).toBe('/s/default/search?q=many')
  })
})
