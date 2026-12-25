// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { tc } from '@/i18n/console'
import { installDomShims } from '@/testing/harness'
import { absoluteDay } from './format'
import { placeDays, resetChartChoice, TrendChart, TrendRow, W } from './TrendChart'

// The chart is inline SVG across the full width of its card: a line and a faint area placed by date over the period, the
// latest value large with the change, lowest and highest as small text, a text summary for a reader who cannot see it,
// gaps for days without a value, a note instead of a drawing when there is no trend yet, and a switch to a table of the
// same days that is remembered.

beforeAll(installDomShims)
const days = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05']
let host: HTMLElement
let root: Root
beforeEach(() => {
  localStorage.clear()
  resetChartChoice()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
})
const draw = (values: (number | null)[], title = 'Changes') =>
  act(async () => {
    root.render(<TrendChart title={title} days={days} values={values} format={(n) => `${n} x`} slot="t" />)
  })
const svg = () => host.querySelector('svg')!
const sw = () => host.querySelector<HTMLButtonElement>('[data-slot="chart-switch"]')!

describe('the trend chart', () => {
  it('draws a line and a faint area without a chart library, and says what it shows in words', async () => {
    await draw([1, 3, 2, 5, 4])
    expect(svg().getAttribute('role')).toBe('img')
    expect(svg().getAttribute('preserveAspectRatio')).toBe('none')
    expect(svg().getAttribute('aria-label')).toBe(
      tc.dashboard.chart.summary('Changes', absoluteDay(days[0]), absoluteDay(days[4]), '1 x', '4 x'),
    )
    const paths = svg().querySelectorAll('path')
    expect(paths).toHaveLength(2)
    expect(paths[0].getAttribute('opacity')).toBe('0.12')
    expect(paths[1].getAttribute('stroke')).toBe('currentColor')
    expect(paths[1].getAttribute('vector-effect')).toBe('non-scaling-stroke')
    // The latest is large, with the change over the period; the lowest and highest are small text, not in the drawing.
    expect(svg().querySelector('text')).toBeNull()
    expect(host.querySelector('[data-slot="chart-latest"]')!.textContent).toBe('4 x')
    expect(host.querySelector('[data-slot="chart-change"]')!.textContent).toBe(tc.dashboard.chart.change('+3 x'))
    expect(host.querySelector('[data-slot="chart-range"]')!.textContent).toBe(
      `${tc.dashboard.chart.min}1 x${tc.dashboard.chart.max}5 x`,
    )
    expect(host.querySelector('figure figcaption')!.textContent).toBe('Changes')
    // The line is the info blue, not the brand's rose (which is for actions); the figure is not a card of its own.
    expect(svg().parentElement!.className).toContain('text-info')
    expect(host.querySelector('figure')!.className).not.toContain('border')
  })

  it('breaks the line at a day without a value: a gap is never a zero', async () => {
    await draw([2, 4, null, 3, 5])
    // Two stretches, each an area and a line.
    expect(svg().querySelectorAll('g')).toHaveLength(2)
    expect(svg().querySelectorAll('path')).toHaveLength(4)
    // A lone day is a dot, and nothing at all is said so.
    await draw([2, null, 4, null, 3])
    expect(svg().querySelectorAll('[data-slot="chart-dot"]')).toHaveLength(3)
    expect(svg().querySelectorAll('g')).toHaveLength(0)
  })

  it('draws no trend from fewer than two days of values: the value and a short note instead', async () => {
    await draw([null, null, null, 4, null])
    expect(host.querySelector('svg')).toBeNull()
    expect(host.querySelector('[data-slot="chart-note"]')!.textContent).toBe(tc.dashboard.chart.notEnough)
    expect(host.querySelector('[data-slot="chart-latest"]')!.textContent).toBe('4 x')
    expect(host.querySelector('[data-slot="chart-change"]')).toBeNull()
    expect(host.querySelector('[data-slot="chart-range"]')).toBeNull()
    // Nothing at all: no value to show, and the same note.
    await draw([null, null, null, null, null])
    expect(host.querySelector('svg')).toBeNull()
    expect(host.querySelector('[data-slot="chart-latest"]')!.textContent).toBe(tc.dashboard.chart.noValue)
    expect(host.querySelector('[data-slot="chart-note"]')!.textContent).toBe(tc.dashboard.chart.notEnough)
  })

  it('draws a flat series as a thin line without an area, in the middle of the drawing', async () => {
    await draw([3, 3, 3, 3, 3])
    expect(svg().querySelectorAll('g')).toHaveLength(1)
    const paths = svg().querySelectorAll('g path')
    expect(paths).toHaveLength(1)
    expect(paths[0].getAttribute('opacity')).toBeNull()
    expect(paths[0].getAttribute('stroke-width')).toBe('1.5')
    expect(paths[0].getAttribute('d')).toBe('M0,32 L75,32 L150,32 L225,32 L300,32')
    expect(host.querySelector('[data-slot="chart-change"]')!.textContent).toBe(tc.dashboard.chart.unchanged)
  })

  it('places each day by its date over the whole period, whatever is listed', () => {
    expect(placeDays(['2026-11-01', '2026-11-02', '2026-11-05'])).toEqual([0, W / 4, W])
    // Even steps for the days of a plain list; a lone day is in the middle; unreadable dates fall back to even steps.
    expect(placeDays(days)).toEqual([0, 75, 150, 225, 300])
    expect(placeDays(['2026-11-01'])).toEqual([W / 2])
    expect(placeDays(['a', 'b', 'c'])).toEqual([0, 150, 300])
  })

  it('keeps the last days of a thirty-day period at the right, and a dotted baseline across the rest', async () => {
    const month = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`)
    const sparse = month.map((_, i) => (i >= 27 ? i - 26 : null))
    await act(async () => {
      root.render(<TrendChart title="Changes" days={month} values={sparse} format={(n) => `${n}`} slot="t" />)
    })
    const line = svg().querySelectorAll('g path')[1].getAttribute('d')!
    const xs = line
      .replace('M', '')
      .split(' L')
      .map((p) => Number(p.split(',')[0]))
    expect(xs).toHaveLength(3)
    expect(xs[0]).toBeCloseTo((27 / 29) * W, 1)
    expect(xs[2]).toBe(W)
    const base = svg().querySelector('[data-slot="chart-baseline"]')!
    expect(base.getAttribute('x1')).toBe('0')
    expect(base.getAttribute('x2')).toBe(String(W))
  })

  it('is as wide as its card and 64 px tall, with no block of its own in a corner', async () => {
    await draw([1, 3, 2, 5, 4])
    const fig = host.querySelector('figure')!
    expect(fig.className).toContain('w-full')
    expect(fig.className).toContain('min-w-0')
    expect(svg().getAttribute('class')).toContain('w-full')
    expect(svg().getAttribute('class')).toContain('h-16')
    expect(svg().getAttribute('class')).toContain('block')
    // The title and the switch are one row; the value comes before the drawing.
    const kids = [...fig.children].map((c) => c.getAttribute('data-slot') ?? c.tagName)
    // The two views share one element, which takes the tile's other two rows (ui/motion, Swap).
    expect(kids).toEqual(['DIV', 'SPAN'])
    expect([...fig.children[1].children].map((c) => c.getAttribute('data-slot') ?? c.tagName)).toEqual([
      'chart-figures',
      'DIV',
    ])
    expect(fig.children[0].contains(host.querySelector('figcaption'))).toBe(true)
    expect(fig.children[0].contains(sw())).toBe(true)
  })

  it('turns into a table of the same days with a caption, says "no record" for a gap, and remembers the choice', async () => {
    await draw([2, null, 3, 5, 4])
    expect(sw().getAttribute('aria-pressed')).toBe('false')
    expect(sw().textContent).toBe(tc.dashboard.chart.showTable)
    await act(async () => sw().click())
    expect(sw().getAttribute('aria-pressed')).toBe('true')
    expect(sw().textContent).toBe(tc.dashboard.chart.showChart)
    const table = host.querySelector('table')!
    expect(table.querySelector('caption')!.textContent).toBe('Changes')
    const rows = [...table.querySelectorAll('tbody tr')].map((r) => [...r.children].map((c) => c.textContent))
    expect(rows).toEqual([
      [absoluteDay(days[0]), '2 x'],
      [absoluteDay(days[1]), tc.dashboard.chart.noValue],
      [absoluteDay(days[2]), '3 x'],
      [absoluteDay(days[3]), '5 x'],
      [absoluteDay(days[4]), '4 x'],
    ])
    expect(host.querySelector('svg')).toBeNull()
    expect(localStorage.getItem('pb.admin.chartsAsTable')).toBe('1')
    // A chart drawn later (another visit) starts as a table, and the switch goes back.
    await act(async () => root.unmount())
    resetChartChoice()
    root = createRoot(host)
    await draw([1, 2, 3, 4, 5])
    expect(host.querySelector('table')).not.toBeNull()
    await act(async () => sw().click())
    expect(host.querySelector('svg')).not.toBeNull()
    expect(localStorage.getItem('pb.admin.chartsAsTable')).toBe('0')
  })

  it('draws a quiet day as a zero, not a gap, and counts it as the lowest', async () => {
    await draw([3, 0, 0, 2, 0])
    // One stretch: an area and a line, unbroken.
    expect(svg().querySelectorAll('g')).toHaveLength(1)
    expect(svg().querySelectorAll('path')).toHaveLength(2)
    expect(host.querySelector('[data-slot="chart-range"]')!.textContent).toBe(
      `${tc.dashboard.chart.min}0 x${tc.dashboard.chart.max}3 x`,
    )
    expect(host.querySelector('[data-slot="chart-latest"]')!.textContent).toBe('0 x')
    // Before counting began is no record; after it, a quiet day is 0.
    await draw([null, null, 0, 0, 0])
    expect(svg().querySelectorAll('g')).toHaveLength(1)
    await act(async () => sw().click())
    const cells = [...host.querySelectorAll('tbody td')].map((c) => c.textContent)
    expect(cells).toEqual([tc.dashboard.chart.noValue, tc.dashboard.chart.noValue, '0 x', '0 x', '0 x'])
  })

  it('keeps the title on one line, truncated with the full text on hover, and the switch whole', async () => {
    await draw([1, 2, 3, 4, 5], 'A very long title of a chart that does not fit')
    const cap = host.querySelector('figcaption')!
    expect(cap.className).toContain('truncate')
    expect(cap.getAttribute('title')).toBe('A very long title of a chart that does not fit')
    expect(sw().className).toContain('shrink-0')
    expect(sw().className).toContain('whitespace-nowrap')
  })

  it('lays tiles in rows by the width of the card: one, two from 34 rem, three from 52 rem, each tile on three shared rows', async () => {
    await act(async () => {
      root.render(
        <TrendRow columns={3}>
          <TrendChart title="A" days={days} values={[1, 2, 3, 4, 5]} format={String} slot="a" />
          <TrendChart title="B" days={days} values={[1, 2, 3, 4, 5]} format={String} slot="b" />
        </TrendRow>,
      )
    })
    const row = host.querySelector('[data-slot="chart-row"]')!
    expect(row.className).toContain('grid-cols-1')
    expect(row.className).toContain('@min-[34rem]/body:grid-cols-2')
    expect(row.className).toContain('@min-[52rem]/body:grid-cols-3')
    expect(row.className).not.toMatch(/(^|\s)(sm|md|lg|xl):/)
    for (const f of row.querySelectorAll('figure')) {
      expect(f.className).toContain('row-span-3')
      expect(f.className).toContain('grid-rows-subgrid')
    }
    await act(async () => {
      root.render(
        <TrendRow columns={2}>
          <TrendChart title="A" days={days} values={[1, 2, 3, 4, 5]} format={String} slot="a" />
        </TrendRow>,
      )
    })
    expect(host.querySelector('[data-slot="chart-row"]')!.className).not.toContain('grid-cols-3')
  })

  it('has a switch that is at least 44 px tall on a phone', async () => {
    await draw([1, 2, 3, 4, 5])
    expect(sw().className).toContain('h-11')
  })
})
