// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { byLabel, click, installDomShims, locationText, mount, settle, type, type FxMounted } from '@/testing/harness'
import { listShell, putViews, sender, type Send } from '@/testing/listKit'
import type { FixtureServer } from '@/api/fixtures/server'
import { addDays, monthGrid, monthOfDay, todayDay, weekDays, weekStart } from '@/lib/dateViews'
import { t } from '@/i18n'
import { tcal } from '@/i18n/calendar'
import { apiErrorText } from '@/i18n/apiErrors'
import { ApiError } from '@/api/client'
import { Notes } from '@/components/calendar/DateViewKit'

// The calendar and the timeline of a folder's saved view against the fixture server: where the pages are, what is asked
// of the listing, the settings that choose the fields, a phone's layouts, and making a page on a day.

beforeAll(installDomShims)
beforeEach(() => {
  localStorage.clear()
  realMedia = window.matchMedia
})

let m: FxMounted | undefined
let realMedia: typeof window.matchMedia
afterEach(async () => {
  await m?.unmount()
  m = undefined
  window.matchMedia = realMedia
  vi.restoreAllMocks()
})

const PLAN = {
  title: '计划',
  fields: [
    { key: 'start', title: '开始', kind: 'date' },
    { key: 'end', title: '结束', kind: 'date' },
    { key: 'due', title: '截止', kind: 'date' },
    { key: 'note', title: '备注', kind: 'text' },
  ],
}

const today = todayDay()
const month = monthOfDay(today)
// A day that is on the month grid whatever today is, and the ones after it in the same month.
const base = `${month}-10`
const day = (n: number) => `${month}-${String(10 + n).padStart(2, '0')}`

async function open(
  views: Record<string, unknown>[],
  pages: Record<string, unknown>[],
  { phone = false, path = '/s/default/f/Work' }: { phone?: boolean; path?: string } = {},
) {
  if (phone)
    window.matchMedia = ((query: string) => ({
      matches: true,
      media: query,
      addEventListener() {},
      removeEventListener() {},
    })) as unknown as typeof window.matchMedia
  m = await mount(listShell, {
    fixtures: true,
    entries: (server) => {
      const send: Send = sender(server)
      send('PUT', '/types/plan', PLAN)
      send('POST', '/folders', { path: 'Work' })
      send('PUT', '/folders/type', { folder: 'Work', type: 'plan' })
      for (const meta of pages) send('POST', '/pages', { folder: 'Work', meta, body: `${meta.title}\n` })
      putViews(send, { folder: 'Work' }, views)
      return [path]
    },
  })
  return m
}

const listQueries = () =>
  m!.requests
    .filter((r) => r.method === 'GET' && /\/pages\?/.test(r.url))
    .map((r) => new URL(r.url, 'http://x').searchParams)
const filtersOf = (q: URLSearchParams) =>
  JSON.parse(q.get('filter') ?? '[]') as { key: string; op: string; values?: unknown[] }[]
const cell = (d: string) => document.querySelector<HTMLElement>(`[data-slot="month-grid"] [data-day="${d}"]`)
const titlesIn = (el: Element | null) =>
  [...(el?.querySelectorAll('[data-page]') ?? [])].map((a) => a.textContent ?? '')
const ready = (titles: string[]) =>
  settle(
    () => {
      const have = [...document.querySelectorAll('[data-page]')].map((a) => a.textContent ?? '')
      return titles.every((x) => have.some((h) => h.includes(x)))
    },
    `the pages ${titles.join(', ')}`,
  )

describe('the calendar', () => {
  const CAL = { name: '日历', layout: 'calendar', date: 'due' }
  const PAGES = [
    { title: 'P1', due: base },
    { title: 'P2', due: base },
    { title: 'P3', due: `${base}T09:30` },
    { title: 'P4', due: base },
    { title: 'P5', due: base },
    { title: 'Q', due: day(2) },
    { title: 'Far', due: '2019-01-01' },
    { title: 'Blank' },
  ]

  it('puts each page on the day of its field and leaves out the ones with none, or out of the weeks on screen', async () => {
    await open([CAL], PAGES)
    await ready(['Q'])
    expect(titlesIn(cell(base))).toEqual(expect.arrayContaining(['P1', 'P2']))
    expect(titlesIn(cell(day(2)))).toEqual(['Q'])
    const all = [...document.querySelectorAll('[data-slot="month-grid"] [data-page]')].map((a) => a.textContent)
    expect(all).not.toContain('Far')
    expect(all).not.toContain('Blank')
    // The weeks of the month start on Monday in Chinese, and the title says the month.
    const first = monthGrid(month, true)[0][0]
    expect(document.querySelector('[data-slot="month-grid"] [data-day]')!.getAttribute('data-day')).toBe(first)
    expect(document.querySelector('h2')!.textContent).toMatch(/\d{4}/)
  })

  it('asks the listing for the visible weeks only, by a range on the date field, with the properties', async () => {
    await open([CAL], PAGES)
    await ready(['Q'])
    const grid = monthGrid(month, true)
    const q = listQueries().find((x) => filtersOf(x).some((f) => f.op === 'range'))!
    expect(q.get('props')).toBe('1')
    expect(filtersOf(q)).toEqual([
      { key: 'due', op: 'range', values: [grid[0][0], addDays(grid[grid.length - 1][6], 1)] },
    ])
    expect(q.get('folder')).toBe('Work')
    // The next month is another window.
    const before = listQueries().length
    await click(byLabel(tcal.calendar.nextMonth))
    await settle(() => listQueries().length > before, 'the next month')
    const next = monthGrid(
      `${month.slice(0, 5)}${String(Number(month.slice(5)) + 1).padStart(2, '0')}`.replace('-13', '-01'),
      true,
    )
    expect(next.length).toBeGreaterThan(3)
    const last = listQueries()
      .filter((x) => filtersOf(x).some((f) => f.op === 'range'))
      .pop()!
    expect(filtersOf(last)[0].values![0]).not.toBe(grid[0][0])
  })

  it('lists three pages of a busy day and "+N more", which opens the whole day', async () => {
    await open([CAL], PAGES)
    await ready(['Q'])
    const busy = cell(base)!
    expect(titlesIn(busy)).toHaveLength(3)
    const more = [...busy.querySelectorAll('button')].find((b) => b.textContent === tcal.calendar.more(2))!
    expect(more).toBeTruthy()
    await click(more)
    const dialog = await settle(() => document.querySelector('[data-slot="calendar-day"]') !== null, 'the day').then(
      () => document.querySelector('[data-slot="calendar-day"]')!,
    )
    expect(titlesIn(dialog).sort()).toEqual(['P1', 'P2', 'P3', 'P4', 'P5'])
    // A click on a page opens it.
    await click(dialog.querySelector('[data-page]'))
    expect(locationText()).toMatch(/\/s\/default\/p\//)
  })

  it('has "today" and the days of other months dimmed', async () => {
    await open([CAL], PAGES)
    await ready(['Q'])
    expect(cell(today)?.getAttribute('data-today')).toBe('true')
    const outside = [...document.querySelectorAll('[data-slot="month-grid"] [data-outside]')]
    expect(outside.every((c) => !c.getAttribute('data-day')!.startsWith(month))).toBe(true)
  })

  it('places by the day a page was created when the view has no date field, and the settings choose another', async () => {
    await open([{ name: '日历', layout: 'calendar' }], [{ title: 'Old', created: base, due: day(3) }])
    await ready(['Old'])
    expect(titlesIn(cell(base))).toEqual(['Old'])
    const q = listQueries().find((x) => x.get('createdFrom'))!
    expect(q.get('createdFrom')).toBe(monthGrid(month, true)[0][0])
    expect(filtersOf(q)).toEqual([])
    // The settings offer the date properties of the type and the created day.
    await click(
      [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('视图设置'))!,
    )
    const select = await settle(() => document.querySelector('#view-date') !== null, 'the field choice').then(() =>
      document.querySelector<HTMLSelectElement>('#view-date')!,
    )
    expect([...select.options].map((o) => o.value)).toEqual(['start', 'end', 'due', 'created'])
    expect(select.value).toBe('created')
    await type(select, 'due')
    await settle(() => titlesIn(cell(day(3))).includes('Old'), 'the page on its due day')
    expect(titlesIn(cell(base))).toEqual([])
    // Not saved until the view is: the tab says it is modified.
    expect(document.querySelector('[data-slot="modified"]')).not.toBeNull()
    expect(filtersOf(listQueries().pop()!)[0]).toMatchObject({ key: 'due', op: 'range' })
  })

  it('makes a page on a day with that day in the date field', async () => {
    await open([CAL], PAGES)
    await ready(['Q'])
    const d = day(5)
    await click(byLabel(tcal.calendar.newOn(d)))
    await settle(() => /\/s\/default\/p\//.test(locationText()), 'the new page open')
    const made = (m!.fx as { data: FixtureServer['data'] }).data.spaces[0].pages.find((p) => p.meta.due === d)
    expect(made).toBeTruthy()
    expect(made!.folder).toBe('Work')
  })

  it('offers no new page on a day when the pages are placed by their creation', async () => {
    await open([{ name: '日历', layout: 'calendar' }], [{ title: 'Old', created: base }])
    await ready(['Old'])
    expect(byLabel(tcal.calendar.newOn(base))).toBeNull()
  })

  describe('on a phone', () => {
    it('is a strip of the week and the list of the chosen day, not a grid', async () => {
      await open([CAL], PAGES, { phone: true })
      await settle(() => document.querySelector('[data-slot="week-strip"]') !== null, 'the strip')
      expect(document.querySelector('[data-slot="month-grid"]')).toBeNull()
      const strip = [...document.querySelectorAll<HTMLElement>('[data-slot="week-strip"] button[data-day]')]
      const week = weekDays(weekStart(today, true))
      expect(strip.map((b) => b.getAttribute('data-day'))).toEqual(week)
      // Every button is 44 px or more: the class says so (a test has no layout).
      expect(strip.every((b) => b.className.includes('min-h-14'))).toBe(true)
      // Only that week is asked for.
      const q = listQueries().find((x) => filtersOf(x).some((f) => f.op === 'range'))!
      expect(filtersOf(q)[0].values).toEqual([week[0], addDays(week[6], 1)])
    })

    it('shows the pages of the day that is tapped', async () => {
      // The 10th may be in another week than today: go to its week by stepping, then tap it.
      await open(
        [CAL],
        [
          { title: 'Today', due: today },
          { title: 'Soon', due: addDays(today, 1) },
        ],
        { phone: true },
      )
      await ready(['Today'])
      const list = () => document.querySelector('[data-slot="day-list"]')!
      expect(titlesIn(list())).toEqual(['Today'])
      // The day's list fits the screen: its track may shrink below a long title, and the row cuts the title.
      expect(list().querySelector('ul')!.className).toContain('grid-cols-[minmax(0,1fr)]')
      expect(list().querySelector('li')!.className).toContain('min-w-0')
      const next = addDays(today, 1)
      if (weekStart(next, true) === weekStart(today, true)) {
        await click(document.querySelector(`[data-slot="week-strip"] button[data-day="${next}"]`))
        expect(titlesIn(list())).toEqual(['Soon'])
        expect(
          document.querySelector(`[data-slot="week-strip"] button[data-day="${next}"]`)!.getAttribute('aria-pressed'),
        ).toBe('true')
      }
      // The week buttons move a week.
      const before = listQueries().length
      await click(byLabel(tcal.calendar.nextWeek))
      await settle(() => listQueries().length > before, 'the next week')
      // The views are one button on a phone.
      expect(byLabel(t.view.label)).not.toBeNull()
    })
  })
})

describe('the timeline', () => {
  const TL = { name: '时间线', layout: 'timeline', start: 'start', end: 'end' }
  const d = (n: number) => addDays(today, n)
  const PAGES = [
    { title: 'T1', start: d(1), end: d(5) },
    { title: 'T2', start: d(3) },
    { title: 'T3', end: d(4) },
    { title: 'Past', start: d(-300), end: d(-290) },
    { title: 'T5', start: d(-3), end: d(2) },
    { title: 'Backwards', start: d(6), end: d(2) },
  ]
  const row = (title: string) =>
    [...document.querySelectorAll<HTMLElement>('[data-row]')].find((r) => r.textContent?.includes(title))!
  const bar = (title: string) => row(title)?.querySelector<HTMLElement>('[data-bar]')

  it('draws a bar from the start to the end, one day without an end, and counts the pages with no start', async () => {
    await open([TL], PAGES)
    await settle(() => document.querySelector('[data-row]') !== null, 'the rows')
    for (const title of ['T1', 'T2', 'T5', 'Backwards']) expect(row(title), title).toBeDefined()
    expect(row('T3')).toBeUndefined()
    expect(row('Past')).toBeUndefined()
    expect([bar('T1')!.dataset.from, bar('T1')!.dataset.to]).toEqual([d(1), d(5)])
    expect([bar('T2')!.dataset.from, bar('T2')!.dataset.to]).toEqual([d(3), d(3)])
    // An end before the start is one day.
    expect([bar('Backwards')!.dataset.from, bar('Backwards')!.dataset.to]).toEqual([d(6), d(6)])
    // Rows go by start.
    const order = [...document.querySelectorAll('[data-row]')].map((r) => r.getAttribute('data-row'))
    expect(order.indexOf(row('T5').getAttribute('data-row'))).toBeLessThan(
      order.indexOf(row('T1').getAttribute('data-row')),
    )
    // The page with no start is counted, once: not the one that is only out of the window.
    await settle(() => document.querySelector('[data-slot="no-start"]') !== null, 'the note')
    expect(document.querySelector('[data-slot="no-start"]')!.textContent).toBe(tcal.timeline.noStart(1))
    expect(document.querySelector('[data-slot="today-line"]')).not.toBeNull()
    // The bars are in an area of their own that scrolls sideways.
    expect(document.querySelector('[data-slot="timeline-area"]')!.className).toContain('overflow-x-auto')
  })

  it('asks for the weeks of the range by the start and the end, and for the pages with no end by themselves', async () => {
    await open([TL], PAGES)
    await settle(() => document.querySelector('[data-row]') !== null, 'the rows')
    const ranged = listQueries().filter((q) => filtersOf(q).some((f) => f.op === 'range'))
    const spanning = ranged.find((q) => filtersOf(q).length === 2 && filtersOf(q)[0].values![0] === null)!
    const from = addDays(weekStart(today, true), -7)
    const to = addDays(from, 8 * 7 - 1)
    expect(filtersOf(spanning)).toEqual([
      { key: 'start', op: 'range', values: [null, addDays(to, 1)] },
      { key: 'end', op: 'range', values: [from, null] },
    ])
    const noEnd = ranged.find((q) => filtersOf(q).some((f) => f.op === 'empty'))!
    expect(filtersOf(noEnd)).toEqual([
      { key: 'start', op: 'range', values: [from, addDays(to, 1)] },
      { key: 'end', op: 'empty' },
    ])
    expect(spanning.get('props')).toBe('1')
  })

  it('zooms to the month, which shows more weeks, and moves the range', async () => {
    await open([TL], PAGES)
    await settle(() => document.querySelector('[data-row]') !== null, 'the rows')
    expect(document.querySelectorAll('[data-tick]')).toHaveLength(56)
    await click(byLabel(tcal.timeline.zoomMonth))
    await settle(() => document.querySelectorAll('[data-tick]').length === 26, 'the month zoom')
    expect(byLabel(tcal.timeline.zoomMonth)!.getAttribute('aria-pressed')).toBe('true')
    const first = document.querySelector('[data-tick]')!.getAttribute('data-tick')!
    await click(byLabel(tcal.timeline.later))
    await settle(() => document.querySelector('[data-tick]')!.getAttribute('data-tick') !== first, 'the later weeks')
    await click(byLabel(tcal.timeline.today))
    await settle(() => document.querySelector('[data-tick]')!.getAttribute('data-tick') === first, 'back to today')
  })

  it('has one listing, and one-day bars, when the view has no end field', async () => {
    await open([{ ...TL, end: '' }], PAGES)
    await settle(() => document.querySelector('[data-row]') !== null, 'the rows')
    expect(bar('T1')!.dataset.to).toBe(d(1))
    const ranged = listQueries().filter((q) => filtersOf(q).some((f) => f.op === 'range'))
    expect(ranged.every((q) => filtersOf(q).length === 1 && filtersOf(q)[0].key === 'start')).toBe(true)
  })

  it('chooses the fields in the settings of the view', async () => {
    await open([{ ...TL, start: '', end: '' }], PAGES)
    await settle(() => document.querySelector('[data-row]') !== null, 'the rows')
    await click(
      [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('视图设置'))!,
    )
    await settle(() => document.querySelector('#view-start') !== null, 'the choices')
    const start = document.querySelector<HTMLSelectElement>('#view-start')!
    const end = document.querySelector<HTMLSelectElement>('#view-end')!
    // The type's first date is where it starts; the end is none until chosen.
    expect(start.value).toBe('start')
    expect([...end.options].map((o) => o.value)).toEqual(['', 'start', 'end', 'due', 'created'])
    expect(end.value).toBe('')
    await type(end, 'end')
    await settle(() => document.querySelector('[data-bar]') !== null && bar('T1')?.dataset.to === d(5), 'the end field')
    expect(document.querySelector('[data-slot="modified"]')).not.toBeNull()
  })

  describe('on a phone', () => {
    it('is a list grouped by week with the dates of each page, not bars', async () => {
      await open([TL], PAGES, { phone: true })
      await settle(() => document.querySelector('[data-slot="week-list"]') !== null, 'the list')
      expect(document.querySelector('[data-slot="timeline-area"]')).toBeNull()
      expect(document.querySelector('[data-bar]')).toBeNull()
      const weeks = [...document.querySelectorAll<HTMLElement>('[data-week]')]
      expect(weeks.length).toBeGreaterThan(0)
      // Each page is in the week it starts in; its dates are under its title.
      const t1 = [...document.querySelectorAll('[data-page]')].find((a) => a.textContent?.startsWith('T1'))!
      expect(t1.closest('[data-week]')!.getAttribute('data-week')).toBe(weekStart(d(1), true))
      expect(t1.textContent).toMatch(/–/)
      expect(t1.className).toContain('min-h-11')
      // The list fits the screen: its tracks may shrink below their content (a long title would otherwise make the
      // week 889 px wide on a 375 px screen), and the title wraps rather than being cut off.
      expect(document.querySelector('[data-slot="week-list"]')!.className).toContain('grid-cols-[minmax(0,1fr)]')
      expect(t1.closest('li')!.className).toContain('min-w-0')
      expect(t1.querySelector('.break-words')!.textContent).toBe('T1')
      // No zoom on a phone; the buttons are the ones that move.
      expect(byLabel(tcal.timeline.zoomWeek)).toBeNull()
      expect(byLabel(tcal.timeline.later)).not.toBeNull()
    })
  })
})

describe('a tag', () => {
  it('has the calendar and the timeline, and the settings take the name of the property', async () => {
    m = await mount(listShell, {
      fixtures: true,
      entries: (server) => {
        const send = sender(server)
        send('POST', '/pages', { folder: '', meta: { title: 'Tagged', tags: ['栀子'], due: base }, body: 'x\n' })
        putViews(send, { tag: '栀子' }, [{ name: '日历', layout: 'calendar', date: 'due' }])
        return ['/s/default/t/栀子']
      },
    })
    await ready(['Tagged'])
    expect(titlesIn(cell(base))).toEqual(['Tagged'])
    const q = listQueries().find((x) => filtersOf(x).some((f) => f.op === 'range'))!
    expect(q.getAll('tag')).toEqual(['栀子'])
    expect(byLabel(t.view.timeline)).not.toBeNull()
    await click(
      [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes('视图设置'))!,
    )
    await settle(() => document.querySelector('input#view-date') !== null, 'the key field')
    expect(document.querySelector<HTMLInputElement>('input#view-date')!.value).toBe('due')
  })
})

it('offers no other try of what a newer version of the app made', async () => {
  const notes = (code: 'newer' | 'internal') => (
    <Notes
      loading={false}
      error={new ApiError(503, code, 'x')}
      capped={false}
      cap={0}
      loadingText=""
      failedText="failed"
      cappedText={String}
      retryText="again"
      onRetry={() => undefined}
    />
  )
  m = await mount(notes('internal'), { fixtures: true })
  expect(document.querySelector('[role="alert"]')!.textContent).toBe('failedagain')
  await m.unmount()
  m = await mount(notes('newer'), { fixtures: true })
  expect(document.querySelector('[role="alert"]')!.textContent).toBe(apiErrorText('newer', {}))
})
