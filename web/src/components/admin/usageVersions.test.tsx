// @vitest-environment jsdom
// @ts-expect-error: a test runs in Node, whose types the app does not load
import { readFileSync } from 'node:fs'
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes, useNavigate } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { seedUsageVersions, stateRow, usageRow } from '@/api/fixtures/data/usage'
import type { UsageVersions } from '@/api/types'
import { absoluteDay } from '@/components/admin/home/format'
import { saveFile } from '@/components/stats/csv'
import { NAMED_MARKS, QUIET_MARKS } from '@/components/stats/marks'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tov } from '@/i18n/usageOverview'
import { setSite } from '@/testing/adminScene'
import {
  byText,
  click,
  installDomShims,
  locationText,
  mount,
  press,
  settle,
  type,
  type FxMounted,
} from '@/testing/harness'
import { AdminGate } from './AdminGate'
import { resetChartChoice } from './home/TrendChart'
import { OUTSIDE, rangeOf, REST, spreadOf, UNKNOWN, type Spread } from './usage/spread'

vi.mock('@/components/stats/csv', async (original) => ({
  ...(await original<typeof import('@/components/stats/csv')>()),
  saveFile: vi.fn(),
}))

const words = tov.spread

beforeAll(installDomShims)
beforeEach(() => {
  localStorage.clear()
  resetChartChoice()
})

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  vi.clearAllMocks()
})

function Back() {
  const navigate = useNavigate()
  return <button type="button" data-testid="back" onClick={() => void navigate(-1)} />
}
const routes = (
  <SidebarProvider>
    <Back />
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
    </Routes>
  </SidebarProvider>
)

const DAY = 86_400_000
const day = (ago: number) => new Date(Date.now() - ago * DAY).toISOString().slice(0, 10)

// Windows: 40 people on seven numbered versions, one unknown and one "other". Linux: one version. Android: nobody now.
const scene = (d: FixtureData) => {
  d.admin.usage.since = 59
  d.admin.usage.missed = [3]
  d.admin.usage.rows.push(
    usageRow('desktop.windows', '2.0.0', 40, { weekend: 1 }),
    usageRow('web.chrome', '', 20, { weekend: 1 }),
  )
  const counts: [string, number][] = [
    ['2.0.0', 10],
    ['1.9.0', 8],
    ['1.8.0', 6],
    ['1.7.0', 5],
    ['1.6.0', 4],
    ['1.5.0', 3],
    ['1.4.0', 2],
    ['unknown', 1],
    ['other', 1],
  ]
  for (const [version, n] of counts) d.admin.usage.versions.push(stateRow('desktop.windows', version, [59, n]))
  d.admin.usage.versions.push(
    stateRow('desktop.linux', '2.0.0', [59, 3]),
    stateRow('android', '1.0.0', [59, 2], [6, 2], [5, 0], [0, 0]),
  )
}

const PAGE = '/admin/statistics/usage'
const SPREAD = `${PAGE}?view=spread`

async function open(path = SPREAD, data: (d: FixtureData) => unknown = scene) {
  m = await mount(routes, {
    signIn: true,
    fixtures: { mode: 'accounts', empty: true, data: (d) => void data(d) },
    entries: [path],
  })
}

const $ = <T extends Element = HTMLElement>(q: string) => document.querySelector<T>(q)
const $$ = <T extends Element = HTMLElement>(q: string) => [...document.querySelectorAll<T>(q)]
const slot = (name: string) => $(`[data-slot="${name}"]`)
const drawn = () => settle(() => slot('usage-spread-ring') !== null, 'the ring')
const rows = () => $$('[data-slot="usage-spread-list"] button[data-version]')
const listed = () => rows().map((r) => r.dataset.version)
const slices = () => $$<SVGPathElement>('[data-slot="usage-spread-ring"] path[data-part]')
const address = () => new URL(locationText(), 'http://x').searchParams
const figure = (id: string) => $(`[data-figure="${id}"]`)?.textContent
const asked = () =>
  m!.requests.filter((r) => r.url.startsWith('/api/admin/usage/versions')).map((r) => r.url.split('?')[1] ?? '')
const radio = (group: string, label: string) =>
  [...$(`[role="radiogroup"][aria-label="${group}"]`)!.querySelectorAll('button')].find((b) => b.textContent === label)!

async function pickVersion(chip: 'since' | 'before', version: string) {
  await click($(`[data-chip="${chip}"] button`))
  await settle(() => $('[role="option"]') !== null, 'the versions to choose')
  await click(byText('[role="option"]', version))
}

const answer = () => m!.fx.call('GET', '/api/admin/usage/versions').body as Extract<UsageVersions, { enabled: true }>

describe('the parts of a version distribution', () => {
  const made = (counts: [string, number | null, number][]): Spread => ({
    enabled: true,
    client: 'ios',
    today: '2026-12-02',
    from: '2026-12-01',
    to: '2026-12-02',
    since: '2026-12-01',
    clients: [],
    versions: counts.map(([version, rank]) => ({ version, rank })),
    days: [
      { day: '2026-12-01', counted: false, people: [], devices: [] },
      { day: '2026-12-02', counted: true, people: counts.map((c) => c[2]), devices: counts.map((c) => c[2]) },
    ],
  })
  const data = made([
    ['7', 1, 1],
    ['6', 2, 9],
    ['5', 3, 8],
    ['4', 4, 7],
    ['3', 5, 6],
    ['2', 6, 5],
    ['1', 7, 4],
    ['odd', null, 2],
    ['other', null, 1],
    ['unknown', null, 3],
  ])
  const of = (since: string, before: string) => spreadOf(data, data.days, rangeOf(data, { since, before }), 'people')
  const colors = (s: ReturnType<typeof of>) => Object.fromEntries(s.parts.map((p) => [p.id, p.mark.color]))

  it('names the five with the most people, newest first, and gathers the rest', () => {
    const s = of('', '')
    expect(s.parts.map((p) => p.id)).toEqual(['6', '5', '4', '3', '2', REST, UNKNOWN])
    expect(s.days[1].values[REST]).toBe(1 + 4 + 2 + 1)
    expect(s.days[1].values[UNKNOWN]).toBe(3)
    expect(s.rows.map((r) => r.version)).toEqual(['7', '6', '5', '4', '3', '2', '1', 'odd', 'other', 'unknown'])
  })

  it('sets what is ranked outside a range aside, and what cannot be compared with the unknown', () => {
    const s = of('5', '')
    expect(s.parts.map((p) => p.id)).toEqual(['7', '6', '5', OUTSIDE, UNKNOWN])
    expect(s.figures).toEqual({ within: 18, outside: 22, unknown: 6, everybody: 46 })
    expect(s.rows.map((r) => `${r.version}:${r.where}`)).toEqual([
      '7:inside',
      '6:inside',
      '5:inside',
      '4:outside',
      '3:outside',
      '2:outside',
      '1:outside',
      'odd:unknown',
      'other:unknown',
      'unknown:unknown',
    ])
  })

  it('keeps the colors of a range among those named, and never gives a newer version a weaker one', () => {
    const all = colors(of('', ''))
    const some = colors(of('3', '6'))
    for (const id of ['5', '4', '3']) expect(some[id]).toBe(all[id])
    // One that is named only within a range takes a free place; where the order leaves none, the places are given anew.
    const order = NAMED_MARKS.map((mark) => mark.color)
    for (const [since, before] of [
      ['', '6'],
      ['5', ''],
      ['', '3'],
    ]) {
      const named = of(since, before).parts.filter((p) => !p.id.startsWith('~'))
      const places = named.map((p) => order.indexOf(p.mark.color))
      expect(places).toEqual([...places].sort((a, b) => a - b))
      expect(new Set(places).size).toBe(places.length)
    }
  })

  it('steps one blue ramp widely and evenly, light and dark, with the rest apart from its last step', () => {
    // Lightness, chroma and hue (OKLCH) of a "#rrggbb".
    const lch = (hex: string) => {
      const [r, g, b] = [1, 3, 5]
        .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
        .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
      const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
      const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
      const q = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
      const x = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * q
      const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * q
      return {
        l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * q,
        c: Math.hypot(x, y),
        h: (Math.atan2(y, x) * 180) / Math.PI,
      }
    }
    const fills = (color: string) => [...color.matchAll(/bg-\[(#[0-9a-f]{6})\]/g)].map((found) => lch(found[1]))
    for (const [theme, chartBlue] of [
      [0, '#0369a1'],
      [1, '#0284c7'],
    ] as const) {
      const steps = NAMED_MARKS.map((mark) => fills(mark.color)[theme])
      // Light: the newest is darkest; dark: lightest.
      const gaps = steps.slice(1).map((s, i) => (theme === 0 ? s.l - steps[i].l : steps[i].l - s.l))
      for (const step of steps) expect(Math.abs(step.h - lch(chartBlue).h)).toBeLessThan(4)
      for (const gap of gaps) expect(gap).toBeGreaterThanOrEqual(0.085)
      expect(Math.max(...gaps) - Math.min(...gaps)).toBeLessThan(0.03)
      expect(gaps[0]).toBeGreaterThanOrEqual(Math.max(...gaps) - 0.004)
      const rest = fills(QUIET_MARKS.rest.color)[theme]
      expect(rest.c).toBeLessThan(steps[4].c / 2)
      expect(Math.abs(rest.l - steps[4].l)).toBeGreaterThan(0.07)
    }
  })

  it('takes no range end that has no rank, and none that leaves nothing between', () => {
    expect(rangeOf(data, { since: 'odd', before: 'unknown' })).toEqual({ since: '', before: '' })
    expect(rangeOf(data, { since: '5', before: '5' })).toEqual({ since: '5', before: '' })
  })
})

describe('the version distribution', () => {
  it('is a page of its own behind a switch in the address, and leaves the overview as it was', async () => {
    await open(PAGE)
    await settle(() => slot('usage-tile') !== null, 'the overview')
    expect(slot('usage-spread')).toBeNull()
    expect(asked()).toEqual([])
    await click(radio(tov.page, tov.pages.spread))
    await drawn()
    expect(address().get('view')).toBe('spread')
    expect(slot('usage-tile')).toBeNull()
    expect($(`[role="radiogroup"][aria-label="${tov.period}"]`)).toBeNull()
    await click(radio(tov.page, tov.pages.overview))
    await settle(() => slot('usage-tile') !== null, 'the overview again')
    expect(address().has('view')).toBe(false)
  })

  it('says the same numbers and shares in the cards, the ring, the list and the table of days', async () => {
    await open(`${SPREAD}&since=1.8.0`)
    await drawn()
    expect(figure('inside')).toBe(`${words.onwards('1.8.0')}${words.ofPeople(24)}60%`)
    expect(figure('outside')).toBe(`${words.older('1.8.0')}${words.ofPeople(14)}35%`)
    expect(figure('unknown')).toBe(`${words.unknown}${words.ofPeople(2)}5%`)
    expect(slices().map((s) => s.getAttribute('aria-label'))).toEqual([
      words.part('2.0.0', words.ofPeople(10), '25%'),
      words.part('1.9.0', words.ofPeople(8), '20%'),
      words.part('1.8.0', words.ofPeople(6), '15%'),
      words.part(words.outside, words.ofPeople(14), '35%'),
      words.part(words.unknown, words.ofPeople(2), '5%'),
    ])
    expect(rows()[0].textContent).toBe('2.0.01025%')
    expect(rows()[3].textContent).toBe('1.7.0513%')
    expect(slot('usage-spread-outside')!.textContent).toBe(words.outside)
    await click(
      byText('[data-slot="usage-spread-chart"] button', '显示为表格') ??
        $('[data-slot="usage-spread-chart"] button[aria-pressed]'),
    )
    const today = $$('[data-slot="usage-spread-chart"] tbody tr')[0]
    expect([...today.querySelectorAll('td')].map((c) => c.textContent)).toEqual(['25%', '20%', '15%', '35%', '5%'])
  })

  it('shows a day that was not counted as that, never as 0', async () => {
    await open()
    await drawn()
    const chart = '[data-slot="usage-spread-chart"]'
    expect($(chart)!.textContent).toContain(`${words.utc} · ${words.missed(1)}`)
    const columns = () => $$(`${chart} [data-slot="chart-missing"]`)
    expect(columns()).toHaveLength(1)
    // The fourth day from the end is the missed one.
    const siblings = [...columns()[0].parentElement!.parentElement!.children]
    expect(siblings.indexOf(columns()[0].parentElement!)).toBe(siblings.length - 4)
    await click($(`${chart} button[aria-pressed]`))
    const cells = [...$$(`${chart} tbody tr`)[3].querySelectorAll('td')].map((c) => c.textContent)
    expect(cells).toEqual([words.notCounted, '—', '—', '—', '—', '—', '—'])
  })

  it('stands for the last counted day when the range ends on one that was not', async () => {
    await open(`${SPREAD}&range=custom&from=${day(8)}&to=${day(3)}`)
    await drawn()
    expect(slot('usage-spread-asof')!.textContent).toBe(words.asOf(absoluteDay(day(4))))
    expect(slot('usage-spread-middle')!.textContent).toBe(`40${words.people}`)
    expect(rows()[0].textContent).toBe('2.0.01025%')
    await click(byText('[data-slot="usage-spread-ring"] button', tov.export))
    const [name, text] = vi.mocked(saveFile).mock.calls[0]
    expect(name).toBe(`petalbook-version-distribution-desktop.windows-${day(4)}.csv`)
    expect(text.split('\r\n')[1]).toBe(`PetalBook for Windows,${day(4)},2.0.0,10,25%`)
  })

  it('heads what cannot be compared by itself, and names those who sent no version apart', async () => {
    await open(`${SPREAD}&since=1.8.0`)
    await drawn()
    const list = () =>
      $$('[data-slot="usage-spread-list"] li').flatMap((li) =>
        [...li.children].map((c) => (c as HTMLElement).dataset.version ?? c.textContent),
      )
    expect(list()).toEqual([
      '2.0.0',
      '1.9.0',
      '1.8.0',
      words.outside,
      '1.7.0',
      '1.6.0',
      '1.5.0',
      '1.4.0',
      words.unknown,
      'other',
      'unknown',
    ])
    expect(rows().at(-1)!.textContent).toBe(`${words.notSent}13%`)
    expect(rows().at(-1)!.getAttribute('aria-label')).toBe(words.part(words.notSent, words.ofPeople(1), '3%'))
    await click(byText('[data-slot="usage-spread-ring"] button', tov.export))
    const lines = vi.mocked(saveFile).mock.calls[0][1].trim().split('\r\n')
    expect(lines.at(-1)).toContain(`,${words.notSent},1,3%,${words.unknown}`)
    expect(figure('unknown')).toContain(words.ofPeople(2))
  })

  it('names the cards by the one end that is chosen, the newer first', async () => {
    await open(`${SPREAD}&before=1.8.0`)
    await drawn()
    expect($$('[data-figure]').map((c) => c.querySelector('dt')!.textContent)).toEqual([
      words.onwards('1.8.0'),
      words.older('1.8.0'),
      words.unknown,
    ])
    await pickVersion('since', '1.5.0')
    await settle(() => figure('inside')!.startsWith(words.inside), 'both ends')
    expect(figure('outside')).toContain(words.outside)
    expect(address().get('since')).toBe('1.5.0')
  })

  it('counts devices, and clears the end that would leave nothing', async () => {
    await open(`${SPREAD}&before=1.6.0`)
    await drawn()
    await click(radio(words.count, words.devices))
    await settle(() => address().get('count') === 'devices', 'devices')
    expect(rows()[0].getAttribute('aria-label')).toContain(words.ofDevices(3))
    expect(slot('usage-spread-middle')!.textContent).toContain(tov.spread.devices)
    await pickVersion('since', '1.8.0')
    await settle(() => address().get('since') === '1.8.0', 'the lowest version')
    expect(address().has('before')).toBe(false)
  })

  it('corrects what an address says and does not exist, and says so', async () => {
    await open(`${SPREAD}&platform=desktop.other&since=9.9.9&range=never&from=x&count=both`)
    await drawn()
    await settle(() => locationText().endsWith(SPREAD), 'the corrected address')
    expect(slot('usage-spread-corrected')!.textContent).toBe(words.corrected)
    expect($('[data-chip="platform"]')!.textContent).toContain('Windows')
    await click(radio(words.count, words.devices))
    await settle(() => slot('usage-spread-corrected') === null, 'the notice gone')
  })

  it('takes a day that does not exist for none, as the server refuses it', async () => {
    const year = Number(day(0).slice(0, 4)) - 1
    await open(`${SPREAD}&range=custom&from=${year}-02-30&to=${day(0)}`)
    await drawn()
    await settle(() => locationText().endsWith(SPREAD), 'the corrected address')
    expect(slot('usage-spread-corrected')!.textContent).toBe(words.corrected)
    expect(asked()).toEqual([''])
    const refused = m!.fx.call('GET', `/api/admin/usage/versions?from=${year}-02-30&to=${day(0)}`)
    expect(refused.status).toBe(400)
  })

  it('keeps the filters when the first read fails, so that something else can be chosen', async () => {
    await open(PAGE)
    await settle(() => slot('usage-tile') !== null, 'the overview')
    const real = globalThis.fetch
    globalThis.fetch = async (input, init) => {
      const url = String(input instanceof Request ? input.url : input)
      if (!url.includes('/usage/versions') || url.includes('from=')) return real(input, init)
      return new Response('{"error":"internal","message":"boom"}', { status: 500 })
    }
    await click(radio(tov.page, tov.pages.spread))
    await settle(() => slot('usage-spread-error') !== null, 'the failure')
    expect(slot('usage-spread-filters')).not.toBeNull()
    await click($('[data-chip="range"] button'))
    await settle(() => $('[role="menuitemradio"]') !== null, 'the times')
    await click(byText('[role="menuitemradio"]', words.custom))
    await drawn()
    expect(slot('usage-spread-error')).toBeNull()
    globalThis.fetch = real
  })

  it('asks once for custom days where less than 30 days are kept, and corrects nothing', async () => {
    await open(SPREAD, (d) => {
      scene(d)
      d.admin.usage.since = 5
    })
    await drawn()
    const before = asked().length
    await click($('[data-chip="range"] button'))
    await settle(() => $('[role="menuitemradio"]') !== null, 'the times')
    await click(byText('[role="menuitemradio"]', words.custom))
    await settle(() => address().get('from') !== null, 'the days')
    for (let i = 0; i < 5; i++) await act(async () => new Promise((r) => setTimeout(r, 10)))
    expect(slot('usage-spread-corrected')).toBeNull()
    expect(asked().slice(before)).toEqual([`from=${day(5)}&to=${day(0)}`])
  })

  it('says nothing about an address that is right', async () => {
    await open(`${SPREAD}&platform=desktop.linux&range=days7`)
    await drawn()
    expect(slot('usage-spread-corrected')).toBeNull()
    expect(locationText()).toContain('platform=desktop.linux&range=days7')
  })

  it('draws a whole ring for one version, without a seam', async () => {
    await open(`${SPREAD}&platform=desktop.linux`)
    await drawn()
    expect(slices()).toHaveLength(1)
    expect(slices()[0].getAttribute('d')!.match(/Z/g)).toHaveLength(2)
    expect(rows()[0].textContent).toBe('2.0.03100%')
  })

  it('says that nobody was on the platform that day', async () => {
    await open(`${SPREAD}&platform=android`)
    await settle(() => document.body.textContent!.includes(words.nobody('').slice(-8)), 'nobody')
    expect(slot('usage-spread-ring')).toBeNull()
    expect(slot('usage-spread-chart')).not.toBeNull()
  })

  it('says that nothing was counted on the chosen days', async () => {
    await open(`${SPREAD}&range=custom&from=${day(3)}&to=${day(3)}`)
    await settle(() => document.body.textContent!.includes(words.noCount), 'no count')
    expect(asked()).toContain(`from=${day(3)}&to=${day(3)}`)
  })

  const field = (name: 'from' | 'to') => $<HTMLInputElement>(`#spread-${name}`)!
  const days = () => [address().get('from'), address().get('to')]
  const custom = async () => {
    await open(`${SPREAD}&range=custom&from=${day(20)}&to=${day(2)}`)
    await drawn()
    await act(async () => field('to').focus())
  }

  it('lets a day be typed: what a date field reports after each digit stays in it', async () => {
    await custom()
    const year = day(10).slice(0, 4)
    const rest = day(10).slice(4)
    // The month and the day are typed over a whole date, then the year digit by digit.
    for (const value of [day(40), `0002${rest}`, `0020${rest}`, `0202${rest}`]) {
      await type(field('to'), value)
      expect(field('to').value).toBe(value)
      expect(days()).toEqual([day(20), day(2)])
    }
    await type(field('to'), `${year}${rest}`)
    await settle(() => address().get('to') === day(10), 'the day typed')
    expect(days()).toEqual([day(20), day(10)])
    expect(field('to').value).toBe(day(10))
  })

  it('moves the other end only when the field is left or Enter is pressed', async () => {
    await custom()
    await type(field('to'), day(30))
    expect(days()).toEqual([day(20), day(2)])
    await act(async () => field('to').blur())
    await settle(() => address().get('to') === day(30), 'both ends')
    expect(days()).toEqual([day(30), day(30)])
    expect(field('from').value).toBe(day(30))
  })

  it('brings a typed day into what is kept on Enter, and takes back an empty one', async () => {
    await custom()
    await type(field('to'), day(-3))
    expect(days()).toEqual([day(20), day(2)])
    await press(field('to'), 'Enter')
    await settle(() => address().get('to') === day(0), 'today')
    expect(field('to').value).toBe(day(0))
    await act(async () => field('from').focus())
    await type(field('from'), day(80))
    await press(field('from'), 'Enter')
    await settle(() => address().get('from') === day(59), 'the first day kept')
    await type(field('from'), '')
    await act(async () => field('from').blur())
    expect(field('from').value).toBe(day(59))
  })

  it('says that no app was ever used', async () => {
    await open(SPREAD, () => {})
    await settle(() => document.body.textContent!.includes(words.none), 'no app')
    expect(slot('usage-spread-filters')).toBeNull()
  })

  it('shows its own shape while it reads, and offers to read again after a failure', async () => {
    await open(PAGE)
    await settle(() => slot('usage-tile') !== null, 'the overview')
    const real = globalThis.fetch
    let fail = true
    let release = () => {}
    const held = new Promise<void>((r) => (release = r))
    globalThis.fetch = async (input, init) => {
      if (!String(input instanceof Request ? input.url : input).includes('/usage/versions') || !fail)
        return real(input, init)
      await held
      return new Response('{"error":"internal","message":"boom"}', { status: 500 })
    }
    await click(radio(tov.page, tov.pages.spread))
    expect(slot('usage-spread-skeleton')).not.toBeNull()
    await act(async () => release())
    await settle(() => slot('usage-spread-error') !== null, 'the failure')
    fail = false
    await click(slot('usage-spread-error')!.querySelector('button'))
    await drawn()
    globalThis.fetch = real
  })

  it('shows nothing of it while counting is off', async () => {
    await open(SPREAD, (d) => {
      scene(d)
      setSite(d, 'usage.overview', false)
    })
    await settle(() => document.body.textContent!.includes(tov.off.title), 'off')
    expect(slot('usage-spread')).toBeNull()
  })

  it('marks the ring from a row and the rows from the ring, and reads both by keys', async () => {
    await open()
    await drawn()
    const middle = () => slot('usage-spread-middle')!.textContent
    const marked = () =>
      rows()
        .filter((r) => r.hasAttribute('data-marked'))
        .map((r) => r.dataset.version)
    expect(slices().map((s) => s.tabIndex)).toEqual([0, -1, -1, -1, -1, -1, -1])
    await act(async () => slices()[0].focus())
    await press(slices()[0], 'ArrowRight')
    expect(document.activeElement).toBe(slices()[1])
    expect(marked()).toEqual(['1.9.0'])
    const rest = slices().find((s) => s.dataset.part === REST)!
    await act(async () => rest.focus())
    expect(marked()).toEqual(['1.5.0', '1.4.0', 'other'])
    expect(middle()).toContain(words.others)
    await press(rest, 'Escape')
    expect(marked()).toEqual([])
    expect(rows().map((r) => r.tabIndex)).toEqual([0, ...Array(rows().length - 1).fill(-1)])
    await act(async () => rows()[0].focus())
    await press(rows()[0], 'ArrowDown')
    expect(document.activeElement).toBe(rows()[1])
    expect(middle()).toBe(`20%${words.ofPeople(8)}1.9.0`)
    await press(rows()[1], 'End')
    expect((document.activeElement as HTMLElement).dataset.version).toBe('unknown')
  })

  it('writes the rows on show as CSV', async () => {
    await open(`${SPREAD}&since=1.8.0`)
    await drawn()
    await click(byText('[data-slot="usage-spread-ring"] button', tov.export))
    const [name, text] = vi.mocked(saveFile).mock.calls[0]
    expect(name).toBe(`petalbook-version-distribution-desktop.windows-${day(0)}.csv`)
    const lines = text.slice(1).trim().split('\r\n')
    expect(lines[0]).toBe(
      [words.platform, tov.chart.day, tov.version, words.people, words.share, words.range].join(','),
    )
    expect(lines[1]).toBe(`PetalBook for Windows,${day(0)},2.0.0,10,25%,${words.inside}`)
    expect(lines).toHaveLength(rows().length + 1)
    expect(lines.at(-1)).toBe(`PetalBook for Windows,${day(0)},${words.notSent},1,3%,${words.unknown}`)
  })

  it('lists a hundred versions in a box of its own, with a search that the CSV follows', async () => {
    await open(SPREAD, (d) => seedUsageVersions(d.admin.usage))
    await drawn()
    expect(rows()).toHaveLength(100)
    expect(slices().length).toBeLessThanOrEqual(6)
    expect(slot('usage-spread-box')!.className).toContain('overflow-y-auto')
    await type($<HTMLInputElement>(`input[aria-label="${words.searchVersions}"]`)!, '0.9.42')
    expect(listed()).toEqual(['0.9.42'])
    await click(byText('[data-slot="usage-spread-ring"] button', tov.export))
    expect(vi.mocked(saveFile).mock.calls[0][1].trim().split('\r\n')).toHaveLength(2)
    expect(answer().versions).toHaveLength(100)
  })

  it('draws no pattern unless more contrast or forced colors are asked for', async () => {
    await open()
    await drawn()
    expect($$('[data-slot="usage-spread"] [style*="gradient"]')).toEqual([])
    for (const p of $$('[data-slot="usage-spread-ring"] path[fill^="url("]'))
      expect(p.getAttribute('class')).toBe('pb-shape-overlay')
    const css = readFileSync('src/index.css', 'utf8')
    const gated = css.slice(css.indexOf('@media (prefers-contrast: more), (forced-colors: active)'))
    expect(css.slice(0, css.indexOf(gated))).not.toMatch(/\.pb-shape-(falling|rising|level|upright|dots|grid)/)
    expect(css).toMatch(/\.pb-shape-overlay \{\s*display: none;/)
  })

  it('draws the ring at once where less motion is asked for', () => {
    expect(readFileSync('src/motion.css', 'utf8')).toMatch(
      /prefers-reduced-motion: reduce\) \{\s*\.pb-sweep \{\s*animation: none;/,
    )
  })
})

describe('a platform’s drawer', () => {
  const inDrawer = () => settle(() => $('[data-slot="usage-drawer"] [data-slot="usage-spread-ring"]') !== null, 'it')

  it('has the parts of the distribution under names of its own, and Back closes it in one step', async () => {
    await open(PAGE)
    await settle(() => $('[data-row]') !== null, 'the list')
    await click(byText('[data-row] button', 'PetalBook for Windows'))
    await inDrawer()
    expect($('[data-slot="usage-drawer"] [data-chip="platform"]')).toBeNull()
    await pickVersion('since', '1.8.0')
    await settle(() => address().get('d.since') === '1.8.0', 'its filter')
    await click(radio(words.count, words.devices))
    await settle(() => address().get('d.count') === 'devices', 'its count')
    expect(address().has('since')).toBe(false)
    await click($('[data-testid="back"]'))
    await settle(() => slot('usage-drawer') === null, 'closed')
    expect(locationText()).toMatch(/\/admin\/statistics\/usage$/)
  })

  it('takes its filters out of the address when a linked one closes', async () => {
    await open(`${PAGE}?client=desktop.windows&d.since=1.8.0`)
    await inDrawer()
    expect($('[data-slot="usage-drawer"] [data-figure="inside"]')).not.toBeNull()
    await click($('[data-slot="usage-drawer"] [data-slot="sheet-close"]'))
    await settle(() => slot('usage-drawer') === null, 'closed')
    expect(locationText()).toMatch(/\/admin\/statistics\/usage$/)
  })

  it('has no distribution for a web client', async () => {
    await open(`${PAGE}?client=web.chrome`)
    await settle(() => slot('usage-drawer-chart') !== null, 'the drawer')
    expect(slot('usage-spread')).toBeNull()
  })

  it('says in a line that an app has no version counted', async () => {
    await open(`${PAGE}?client=ios`, (d) => {
      scene(d)
      d.admin.usage.rows.push(usageRow('ios', '2.0.0', 4, { weekend: 1 }))
    })
    await settle(() => slot('usage-spread-none') !== null, 'the line')
    expect(slot('usage-spread-none')!.textContent).toBe(words.noPlatform)
  })
})
