import { describe, expect, it } from 'vitest'
import type { PageSummary } from '@/api/types'
import {
  addDays,
  addMonths,
  allOf,
  barsByWeek,
  barsIn,
  dayOfValue,
  daysBetween,
  fieldDay,
  monthGrid,
  placeByDay,
  rangeParams,
  spanOf,
  timelineRanges,
  weekdayOf,
  weekStart,
} from './dateViews.ts'

const page = (id: string, over: Partial<PageSummary> = {}): PageSummary =>
  ({ id, label: id, title: id, props: {}, ...over }) as PageSummary

describe('days', () => {
  it('counts across months, leap years and the end of the year', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDays('2027-03-01', -1)).toBe('2027-02-28')
    expect(daysBetween('2026-12-01', '2026-12-25')).toBe(24)
    expect(addMonths('2026-12', 1)).toBe('2027-01')
    expect(addMonths('2027-01', -1)).toBe('2026-12')
    expect(addMonths('2026-03', -15)).toBe('2024-12')
  })

  it('reads a day from what a header holds, and nothing from what is not one', () => {
    expect(dayOfValue('2026-11-05')).toBe('2026-11-05')
    expect(dayOfValue(' 2026-11-05T10:30:00Z')).toBe('2026-11-05')
    expect(dayOfValue(['x', '2026-11-06', '2026-11-07'])).toBe('2026-11-06')
    for (const bad of ['2026-02-30', '2026-13-01', '11/05/2026', '2026-11-051', '', 20261105, null, undefined, {}])
      expect(dayOfValue(bad)).toBeNull()
  })

  it('knows the weekday, and where a week starts for each language', () => {
    expect(weekdayOf('2026-12-06')).toBe(0) // a Sunday
    expect(weekdayOf('2026-12-07')).toBe(1)
    expect(weekStart('2026-12-09', true)).toBe('2026-12-07')
    expect(weekStart('2026-12-09', false)).toBe('2026-12-06')
    expect(weekStart('2026-12-06', true)).toBe('2026-11-30')
    expect(weekStart('2026-12-06', false)).toBe('2026-12-06')
  })
})

describe('the month grid', () => {
  it('has the weeks that touch the month, from Monday for Chinese', () => {
    const g = monthGrid('2026-12', true)
    expect(g).toHaveLength(5)
    expect(g[0][0]).toBe('2026-11-30')
    expect(g[4][6]).toBe('2027-01-03')
    expect(g.every((w) => w.length === 7)).toBe(true)
  })

  it('from Sunday for English, and a month of four weeks has four', () => {
    expect(monthGrid('2026-12', false)[0][0]).toBe('2026-11-29')
    const feb = monthGrid('2026-02', false)
    expect(feb).toHaveLength(4)
    expect(feb[0][0]).toBe('2026-02-01')
    expect(monthGrid('2026-08', false)).toHaveLength(6)
  })
})

describe('where a page is', () => {
  it('is on the day of its property, or of its creation', () => {
    const p = page('a', { created: '2026-11-01', props: { due: '2026-11-20' } })
    expect(fieldDay(p, 'due')).toBe('2026-11-20')
    expect(fieldDay(p, 'created')).toBe('2026-11-01')
    expect(fieldDay(p, '')).toBe('2026-11-01')
    expect(fieldDay(p, 'missing')).toBeNull()
  })

  it('puts pages on their days and counts the ones with none', () => {
    const pages = [
      page('a', { props: { due: '2026-11-20' } }),
      page('b', { props: { due: '2026-11-20T09:00' } }),
      page('c', { props: { due: 'soon' } }),
      page('d', {}),
      page('e', { props: { due: '2026-11-21' } }),
    ]
    const { byDay, without } = placeByDay(pages, 'due')
    expect([...byDay.keys()]).toEqual(['2026-11-20', '2026-11-21'])
    expect(byDay.get('2026-11-20')!.map((p) => p.id)).toEqual(['a', 'b'])
    expect(without).toBe(2)
  })
})

describe('what a timeline draws', () => {
  it('runs from the start to the end, one day without an end, and an end before the start is one day', () => {
    expect(spanOf(page('a', { props: { s: '2026-11-02', e: '2026-11-05' } }), 's', 'e')).toEqual({
      start: '2026-11-02',
      end: '2026-11-05',
    })
    expect(spanOf(page('a', { props: { s: '2026-11-02' } }), 's', 'e')).toEqual({
      start: '2026-11-02',
      end: '2026-11-02',
    })
    expect(spanOf(page('a', { props: { s: '2026-11-02', e: '2026-11-01' } }), 's', 'e')).toEqual({
      start: '2026-11-02',
      end: '2026-11-02',
    })
    expect(spanOf(page('a', { props: { s: '2026-11-02', e: '2026-11-09' } }), 's', '')).toEqual({
      start: '2026-11-02',
      end: '2026-11-02',
    })
  })

  it('leaves out a page with no start', () => {
    expect(spanOf(page('a', { props: { e: '2026-11-05' } }), 's', 'e')).toBeNull()
    expect(barsIn([page('a', { props: { e: '2026-11-05' } })], 's', 'e', '2026-11-01', '2026-11-30')).toEqual([])
  })

  it('keeps the bars that touch the window, earliest first, each page once', () => {
    const mk = (id: string, s: string, e?: string) => page(id, { props: { s, ...(e ? { e } : {}) } })
    const pages = [
      mk('late', '2026-11-20', '2026-11-22'),
      mk('before', '2026-10-01', '2026-10-31'),
      mk('over', '2026-10-25', '2026-11-03'),
      mk('long', '2026-11-05', '2026-11-12'),
      mk('short', '2026-11-05'),
      mk('after', '2026-12-01'),
      mk('late', '2026-11-20', '2026-11-22'),
    ]
    expect(barsIn(pages, 's', 'e', '2026-11-01', '2026-11-30').map((b) => b.page.id)).toEqual([
      'over',
      'long',
      'short',
      'late',
    ])
  })

  it('groups the bars by the week they start in; one that began earlier is in the first week', () => {
    const mk = (id: string, s: string) => ({ page: page(id), span: { start: s, end: s } })
    const g = barsByWeek(
      [mk('a', '2026-11-25'), mk('b', '2026-12-01'), mk('c', '2026-12-02'), mk('d', '2026-12-14')],
      '2026-11-30',
      true,
    )
    expect(g.map((x) => [x.week, x.bars.map((b) => b.page.id)])).toEqual([
      ['2026-11-30', ['a', 'b', 'c']],
      ['2026-12-14', ['d']],
    ])
  })
})

describe('the conditions that ask the listing for a window', () => {
  it('uses the created parameters for `created` and a range filter for a property', () => {
    expect(rangeParams('created', '2026-12-01', '2027-01-03')).toEqual({
      createdFrom: '2026-12-01',
      createdTo: '2027-01-03',
    })
    expect(rangeParams('', '2026-12-01', null)).toEqual({ createdFrom: '2026-12-01' })
    // The end of a property's range is the day after, so a value with a time on the last day is kept.
    expect(rangeParams('due', '2026-12-01', '2027-01-03')).toEqual({
      filter: [{ key: 'due', op: 'range', values: ['2026-12-01', '2027-01-04'] }],
    })
    expect(rangeParams('due', null, '2027-01-03').filter![0].values).toEqual([null, '2027-01-04'])
  })

  it('adds filters up and narrows the bounds of `created`', () => {
    const r = allOf(
      rangeParams('a', '2026-01-01', null),
      rangeParams('created', '2026-02-01', '2026-06-01'),
      rangeParams('created', '2026-03-01', '2026-09-01'),
    )
    expect(r).toEqual({
      filter: [{ key: 'a', op: 'range', values: ['2026-01-01', null] }],
      createdFrom: '2026-03-01',
      createdTo: '2026-06-01',
    })
  })

  it('asks for a timeline by its start and its end, and for the pages that have no end by themselves', () => {
    const t = timelineRanges('start', 'end', '2026-12-01', '2027-01-25')
    expect(t.spanning.filter).toEqual([
      { key: 'start', op: 'range', values: [null, '2027-01-26'] },
      { key: 'end', op: 'range', values: ['2026-12-01', null] },
    ])
    expect(t.open!.filter).toEqual([
      { key: 'start', op: 'range', values: ['2026-12-01', '2027-01-26'] },
      { key: 'end', op: 'empty' },
    ])
    // No end field: a page is a day, which must start inside the window; no second listing.
    const one = timelineRanges('start', '', '2026-12-01', '2027-01-25')
    expect(one.open).toBeNull()
    expect(one.spanning.filter).toEqual([{ key: 'start', op: 'range', values: ['2026-12-01', '2027-01-26'] }])
    // Created on both sides: every page has one, so one listing.
    const c = timelineRanges('created', 'created', '2026-12-01', '2027-01-25')
    expect(c.open).toBeNull()
    expect(c.spanning).toEqual({ createdFrom: '2026-12-01', createdTo: '2027-01-25' })
  })
})
