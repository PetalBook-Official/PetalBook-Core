// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes, useNavigate } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { addSite, seedTraffic, type DayInit, type SiteInit } from '@/api/fixtures/data/traffic'
import { createFixtureServer } from '@/api/fixtures/server'
import type { PublishSiteTraffic, PublishTraffic } from '@/api/types'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tc } from '@/i18n/console'
import { tp } from '@/i18n/publish'
import { onButton } from '@/i18n/menuWords'
import { formatBytes } from '@/lib/bytes'
import {
  asPhone,
  byLabel,
  byText,
  click,
  installDomShims,
  locationText,
  menuOf,
  mount,
  pickFromMenu,
  settle,
  type,
  type FxMounted,
} from '@/testing/harness'
import { addTenant, asOrgAdmin, asTenantAdmin, tenancyOn } from '@/testing/adminScene'
import { AdminGate } from './AdminGate'
import { resetChartChoice } from './home/TrendChart'
import { gridOf } from '@/components/stats/grid'

// The traffic of public sites (docs/api.md, "Traffic of public sites"): the fixture routes, and the page of the spaces
// that shows it: figures, a chart, the list and one site's drawer.

beforeAll(installDomShims)
// The page's own chunk is loaded before the first test, which would otherwise wait for it within its own time.
beforeAll(async () => void (await import('./TrafficPanel')), 30_000)
beforeEach(() => {
  localStorage.clear()
  resetChartChoice()
})

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  vi.restoreAllMocks()
})

const words = tp.traffic
const MB = 1024 ** 2

// The browser's Back.
function Back() {
  const navigate = useNavigate()
  return <button type="button" data-testid="back" onClick={() => void navigate(-1)} />
}
const routes = (
  <SidebarProvider>
    <Back />
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
      <Route path="*" element={<div>elsewhere</div>} />
    </Routes>
  </SidebarProvider>
)

async function open(scene: (d: FixtureData) => unknown = (d) => seedTraffic(d), path = '/admin/statistics/traffic') {
  m = await mount(routes, {
    signIn: true,
    fixtures: { mode: 'accounts', empty: true, data: (d) => void scene(d) },
    entries: [path],
  })
}
const $ = <T extends Element = HTMLElement>(q: string) => document.querySelector<T>(q)!
const $$ = <T extends Element = HTMLElement>(q: string) => [...document.querySelectorAll<T>(q)]
const rows = () => $$('[data-row]')
const names = () => rows().map((r) => r.getAttribute('data-row'))
const row = (id: string) => $(`[data-row="${id}"]`)
const listed = () => settle(() => rows().length > 0, 'the sites')
const queries = () =>
  m!.requests
    .filter((r) => r.url.split('?')[0] === '/api/admin/publishing/traffic')
    .map((r) => new URLSearchParams(r.url.split('?')[1]))
const asked = (key: string, value: string) => queries().some((q) => q.get(key) === value)
const tile = (metric: string) => $(`[data-slot="traffic-tile"][data-metric="${metric}"]`)
const radio = (group: string, label: string) =>
  [...$(`[role="radiogroup"][aria-label="${group}"]`).querySelectorAll('button')].find((b) => b.textContent === label)!
const columns = () => $$('[data-slot="traffic-chart"] [data-slot="chart-day"]')
const key = async (el: Element, k: string) => {
  await act(async () => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }))
  })
}
const only = (keys: string[]) => (d: FixtureData) => {
  seedTraffic(d)
  asTenantAdmin(d)
  d.auth.users[0].permissions = keys as never
}
const one =
  (on: Record<number, DayInit>, patch: Partial<SiteInit> = {}) =>
  (d: FixtureData) =>
    addSite(d, { id: 'A', name: 'Alpha', slug: 'alpha', on, ...patch })

describe('the fixture route', () => {
  const server = (scene: (d: FixtureData) => unknown) => {
    const fx = createFixtureServer({ mode: 'accounts', signedIn: true, empty: true, data: (d) => void scene(d) })
    const get = (query = '') => fx.call('GET', `/api/admin/publishing/traffic${query}`)
    const list = (query = '') => get(query).body as PublishTraffic
    return { fx, get, list }
  }
  const ids = (b: PublishTraffic) => b.sites.map((s) => s.space)
  const abc = (d: FixtureData) => {
    // Sent, pictures, downloads (MB) and pages opened, by days ago.
    addSite(d, { id: 'A', name: 'alpha', slug: 'first', on: { 0: [1, 1, 0, 9], 1: [4], 9: [2] } })
    addSite(d, { id: 'B', name: 'Beta', slug: 'second', on: { 0: [3, 0, 2, 1], 8: [9] } })
    addSite(d, { id: 'C', name: 'gamma', slug: '', on: { 3: [2, 2, 0, 5] } })
    addSite(d, { id: 'D', name: 'delta', slug: 'fourth', down: 'site', on: { 20: [7] } })
    addSite(d, { id: 'E', name: 'never', slug: 'never' })
  }

  it('gives the period and the same days before it, with nothing before 30 days', () => {
    const { list } = server(abc)
    const today = list()
    const a = today.sites.find((s) => s.space === 'A')!
    expect([today.period, a.now.sent, a.before!.sent, a.now.views]).toEqual(['today', MB, 4 * MB, 9])
    expect(today.total.now.sent).toBe(4 * MB)
    expect(today.total.before!.sent).toBe(4 * MB)
    expect(today.total.sites).toBe(2)
    const week = list('?period=days7')
    expect(week.total.now.sent).toBe(10 * MB)
    expect(week.total.before!.sent).toBe(11 * MB)
    expect(week.total.sites).toBe(3)
    const month = list('?period=days30')
    expect([month.total.before, month.sites[0].before]).toEqual([null, null])
    expect(month.total.now.sent).toBe(28 * MB)
  })

  it('gives 30 days that add up to the totals, whatever is searched for', () => {
    const { list } = server(abc)
    const got = list('?period=days30&q=beta&state=up')
    expect(ids(got)).toEqual(['B'])
    expect([got.count, got.total.sites]).toEqual([1, 4])
    expect(got.series).toHaveLength(30)
    expect(got.series.at(-1)!.day).toBe(got.day)
    expect(got.series.reduce((n, d) => n + d.sent, 0)).toBe(got.total.now.sent)
    expect(got.sites[0].days).toHaveLength(30)
    expect(got.sites[0].days.reduce((n, v) => n + v, 0)).toBe(got.sites[0].now.sent)
  })

  it('sorts by each number and by name, both ways, ties by the 30 days', () => {
    const { list } = server(abc)
    expect(ids(list())).toEqual(['B', 'A', 'D', 'C'])
    expect(ids(list('?order=asc'))).toEqual(['D', 'C', 'A', 'B'])
    expect(ids(list('?sort=views'))).toEqual(['A', 'B', 'D', 'C'])
    expect(ids(list('?sort=pictures'))[0]).toBe('A')
    expect(ids(list('?sort=downloads'))[0]).toBe('B')
    expect(ids(list('?sort=name'))).toEqual(['A', 'B', 'D', 'C'])
    expect(ids(list('?sort=name&order=desc'))).toEqual(['C', 'D', 'B', 'A'])
  })

  it('finds by name or public name, and keeps a state', () => {
    const { list } = server(abc)
    expect(ids(list('?q=ALPH'))).toEqual(['A'])
    expect(ids(list('?q=fourth'))).toEqual(['D'])
    expect(ids(list('?state=up'))).toEqual(['B', 'A'])
    expect(ids(list('?state=down'))).toEqual(['D'])
    expect(ids(list('?state=none'))).toEqual(['C'])
  })

  it('gives a name only to what is public under one now, and to what was taken down', () => {
    const { list } = server((d) => {
      addSite(d, { id: 'OFF', name: 'off', slug: 'off', on: { 0: [1] } }).publishing.section.site = false
      addSite(d, { id: 'DIS', name: 'disabled', slug: 'dis', on: { 0: [2] } }).info.disabled = true
      addSite(d, { id: 'DOWN', name: 'down', slug: 'gone', down: 'site', on: { 0: [3] } })
      addSite(d, { id: 'ABOVE', name: 'above', slug: 'above', on: { 0: [4] } }).publishing.targets.site = false
    })
    const got = list().sites.map((s) => [s.space, s.slug, s.url === ''])
    expect(got).toEqual([
      ['ABOVE', 'above', false],
      ['DOWN', 'gone', false],
      ['DIS', '', true],
      ['OFF', '', true],
    ])
    expect(ids(list('?state=none')).sort()).toEqual(['DIS', 'OFF'])
    expect(ids(list('?state=up'))).toEqual(['ABOVE'])
  })

  it('pages by cursor, and refuses what is out of range', () => {
    const { list, get } = server(abc)
    const first = list('?limit=3')
    expect([ids(first), first.count]).toEqual([['B', 'A', 'D'], 4])
    const second = list(`?limit=3&cursor=${encodeURIComponent(first.next!)}`)
    expect([ids(second), second.next]).toEqual([['C'], null])
    for (const bad of ['limit=0', 'limit=201', 'limit=x', 'sort=today', 'order=up', 'period=week', 'state=on'])
      expect(get(`?${bad}`).status, bad).toBe(400)
  })

  it('answers one site, zeros for one that never sent, 404 for one out of reach', () => {
    const { fx } = server((d) => {
      abc(d)
      d.admin.traffic.push({ space: '01SPGONE01', days: [] })
    })
    const get = (id: string) => fx.call('GET', `/api/admin/publishing/traffic/${id}`)
    const a = get('A').body as PublishSiteTraffic
    expect([a.today.sent, a.yesterday.sent, a.days7.sent, a.days30.sent]).toEqual([MB, 4 * MB, 5 * MB, 7 * MB])
    expect([a.slug, a.icon, a.series.length]).toEqual(['first', null, 30])
    expect((get('E').body as PublishSiteTraffic).days30).toEqual({ sent: 0, pictures: 0, downloads: 0, views: 0 })
    expect(get('01SPGONE01').status).toBe(404)
  })

  it('needs tenant.spaces.read, and shows an organization its own sites and totals only', () => {
    expect(server(only(['tenant.users.read'])).get().status).toBe(403)
    const { list, fx } = server((d) => {
      const acme = addTenant(d, 'acme', 'Acme')
      seedTraffic(d, acme.id)
      asOrgAdmin(d, acme)
    })
    const got = list('?period=days30')
    expect(ids(got).sort()).toEqual(['01SPSITE02', '01SPSITE04', '01SPSITE07'])
    expect(got.total.now.sent).toBe(got.sites.reduce((n, s) => n + s.now.sent, 0))
    expect(fx.call('GET', '/api/admin/publishing/traffic/01SPSITE01').status).toBe(404)
  })

  it('gives whoever administers an organization by a role in it the keys its scope lists', () => {
    let tenant = ''
    const { fx } = server((d) => {
      tenant = addTenant(d, 'acme', 'Acme').id
      addSite(d, { id: 'S', name: 'Shop', slug: 'shop', tenant, on: { 0: [1] } })
      asTenantAdmin(d)
      d.auth.users[0].permissions = ['tenant.spaces.create']
      d.admin.scopeTenants.push(tenant)
    })
    const headers = new Headers({ 'petalbook-scope': `tenant:${tenant}` })
    expect(fx.handle('GET', '/api/admin/publishing/traffic', undefined, headers).status).toBe(200)
  })
})

describe('the figures', () => {
  it('shows the four figures of the period with the change from the period before, in words', async () => {
    await open((d) => {
      one({ 0: [112, 50, 25, 30], 1: [100, 100, 0, 30] })(d)
    })
    await listed()
    expect(tile('sent').textContent).toContain(formatBytes(112 * MB))
    expect(tile('sent').textContent).toContain(words.more('12%', words.than.today))
    expect(tile('pictures').textContent).toContain(words.less('50%', words.than.today))
    expect(tile('views').textContent).toContain(words.same(words.than.today))
    expect(tile('downloads').textContent).toContain(words.nothingBefore.today)
    expect(tile('downloads').textContent).not.toContain('%')
    for (const metric of ['sent', 'views', 'pictures', 'downloads']) {
      expect(tile(metric).querySelector('svg'), metric).not.toBeNull()
      expect(tile(metric).innerHTML, metric).not.toMatch(/text-(success|danger|warning|green|red)/)
    }
    expect($('[data-slot="traffic-summary"]').textContent).toContain(words.todayNote)
    expect($('[data-slot="traffic-sites"]').textContent).toBe(words.sites.today(1))
  })

  it('follows the period, keeping the old numbers dimmed until the new ones are there', async () => {
    let let_ = () => {}
    const held = new Promise<void>((r) => (let_ = r))
    m = await mount(routes, {
      signIn: true,
      fixtures: { mode: 'accounts', empty: true, data: one({ 0: [1], 3: [2], 10: [8] }) },
      entries: ['/admin/statistics/traffic'],
      delay: (_method, url) => (url.includes('period=days7') ? held : 0),
    })
    await listed()
    await click(radio(words.period, words.periods.days7))
    await settle(() => asked('period', 'days7'), 'the next period asked')
    expect(tile('sent').textContent).toContain(formatBytes(MB))
    expect($('[data-slot="traffic-summary"]').getAttribute('aria-busy')).toBe('true')
    await act(async () => let_())
    await settle(() => tile('sent').textContent!.includes(formatBytes(3 * MB)), 'the 7 days')
    expect($('[data-slot="traffic-summary"]').getAttribute('aria-busy')).toBeNull()
    expect($('[data-slot="traffic-summary"]').textContent).not.toContain(words.todayNote)
    await click(radio(words.period, words.periods.days30))
    await settle(() => tile('sent').textContent!.includes(formatBytes(11 * MB)), 'the 30 days')
    expect($$('[data-slot="tile-compare"]')).toEqual([])
  })

  it('takes every figure from one answer of the list', async () => {
    await open()
    await listed()
    expect(queries()).toHaveLength(1)
    await type($<HTMLInputElement>(`input[aria-label="${words.search}"]`), 'zzz')
    await settle(() => document.body.textContent!.includes(words.noMatch), 'no match')
    expect(queries()).toHaveLength(2)
    await click(byLabel(words.refresh))
    await settle(() => queries().length === 3, 'read again')
  })

  const retries = () => $$('button').filter((b) => b.textContent === tc.table.retry)

  it('keeps the numbers when a refresh fails, says so, and offers one retry', async () => {
    await open(one({ 0: [5] }))
    await listed()
    m!.fx.fail('GET', '/api/admin/publishing/traffic', 500, { code: 'internal' }, { times: 1 })
    await click(byLabel(words.refresh))
    await settle(() => document.body.textContent!.includes(words.loadFailed), 'said')
    expect(tile('sent').textContent).toContain(formatBytes(5 * MB))
    expect(columns()).toHaveLength(30)
    expect(names()).toEqual(['A'])
    expect(retries()).toHaveLength(1)
    await click(retries()[0])
    await settle(() => !document.body.textContent!.includes(words.loadFailed), 'read')
    expect(names()).toEqual(['A'])
  })

  it('keeps the numbers of the period before when the next one cannot be read', async () => {
    await open(one({ 0: [5], 3: [2] }))
    await listed()
    m!.fx.fail('GET', '/api/admin/publishing/traffic', 500, { code: 'internal' }, { times: 1 })
    await click(radio(words.period, words.periods.days7))
    await settle(() => document.body.textContent!.includes(words.loadFailed), 'said')
    expect(tile('sent').textContent).toContain(formatBytes(5 * MB))
    expect($('[data-slot="traffic-summary"]').textContent).toContain(words.todayNote)
    expect(names()).toEqual(['A'])
    // They are the last ones read, and said to be; nothing is on its way, so nothing is busy.
    expect(document.body.textContent).toContain(words.refreshFailed)
    expect($$('[aria-busy="true"]')).toEqual([])
    expect(retries()).toHaveLength(1)
    await click(retries()[0])
    await settle(() => tile('sent').textContent!.includes(formatBytes(7 * MB)), 'the 7 days')
    expect(document.body.textContent).not.toContain(words.loadFailed)
  })

  it('shows terabytes and zero', async () => {
    await open(one({ 0: [3 * 1024 ** 2], 1: [1024] }))
    await listed()
    expect(tile('sent').textContent).toContain('3 TB')
    expect(tile('pictures').textContent).toContain('0 B')
  })
})

describe('the chart', () => {
  it('never has a step of its axis read as a thousand of a unit', () => {
    for (let max = 1; max < 4 * 1024 ** 4; max = Math.ceil(max * 1.07)) {
      const grid = gridOf(max, true)
      expect(grid.at(-1)!).toBeGreaterThanOrEqual(max)
      for (const v of grid) expect(formatBytes(v), `${max}`).not.toMatch(/^1\d{3} /)
    }
    expect(gridOf(900 * MB, true).map(formatBytes)).toEqual(['512 MB', '1 GB'])
  })

  it('tells its parts apart without color, the legend and the tooltip alike', async () => {
    await open(one({ 0: [10, 3, 2, 5] }))
    await listed()
    const marks = (els: Element[]) => els.map((el) => (el as HTMLElement).style.backgroundImage)
    const bar = marks([...columns()[29].querySelectorAll('[data-part]')])
    expect(bar[0]).toBe('')
    expect(bar[1]).toContain('linear-gradient')
    expect(bar[2]).toContain('radial-gradient')
    expect(marks($$('[data-slot="chart-legend"] [data-slot="swatch"]'))).toEqual(bar)
    await click(columns()[29])
    expect(marks($$('[data-slot="chart-tooltip"] [data-slot="swatch"]'))).toEqual(bar)
  })

  it('has a column a day, its parts stacked, days outside the period dimmed, and says the days are UTC', async () => {
    await open(one({ 0: [10, 3, 2, 5], 1: [1, 1, 1, 1] }))
    await listed()
    const c = columns()
    expect(c).toHaveLength(30)
    const parts = (el: Element) => [...el.querySelectorAll('[data-part]')].map((p) => p.getAttribute('data-part'))
    expect(parts(c[29])).toEqual(['pictures', 'downloads', 'other'])
    // Never below nothing: pictures and downloads that are more than what was sent leave no "other".
    expect(parts(c[28])).toEqual(['pictures', 'downloads'])
    expect(parts(c[27])).toEqual([])
    expect(c.filter((el) => el.hasAttribute('data-dimmed'))).toHaveLength(29)
    const card = $('[data-slot="traffic-chart"]')
    for (const word of [words.pictures, words.downloads, words.other, words.chart.utc])
      expect(card.textContent).toContain(word)
    const grid = card.querySelectorAll('[data-slot="chart-grid"]')
    expect(grid.length === 2 || grid.length === 3).toBe(true)
    expect(card.querySelectorAll('[data-slot="chart-date"]')).toHaveLength(3)
    await click(radio(words.period, words.periods.days7))
    await settle(() => columns().filter((el) => el.hasAttribute('data-dimmed')).length === 23, 'seven days lit')
  })

  it('shows a day on hover, tap and arrow keys', async () => {
    await open(one({ 0: [10, 3, 2, 5], 1: [4, 0, 0, 7] }))
    await listed()
    const tip = () => document.querySelector('[data-slot="traffic-chart"] [data-slot="chart-tooltip"]')
    expect(tip()).toBeNull()
    await act(async () => {
      columns()[29].dispatchEvent(new MouseEvent('pointerover', { bubbles: true }))
    })
    for (const text of [formatBytes(3 * MB), formatBytes(2 * MB), formatBytes(5 * MB), formatBytes(10 * MB)])
      expect(tip()!.textContent).toContain(text)
    expect(tip()!.textContent).toContain(`${words.views}5`)
    const plot = $('[data-slot="traffic-chart"] [data-slot="chart-plot"]')
    expect(plot.getAttribute('tabindex')).toBe('0')
    await key(plot, 'ArrowLeft')
    expect(tip()!.textContent).toContain(`${words.views}7`)
    await key(plot, 'Home')
    expect(tip()!.textContent).toContain(`${words.views}0`)
    await key(plot, 'End')
    expect(tip()!.textContent).toContain(`${words.views}5`)
    await key(plot, 'Escape')
    expect(tip()).toBeNull()
    await click(columns()[28])
    expect(tip()!.textContent).toContain(`${words.views}7`)
  })

  it('switches to pages opened, as bars of one color', async () => {
    await open(one({ 0: [10, 3, 2, 5] }))
    await listed()
    await click(radio(words.chart.metric, words.chart.views))
    const parts = columns()[29].querySelectorAll('[data-part]')
    expect([...parts].map((p) => p.getAttribute('data-part'))).toEqual(['views'])
    expect($('[data-slot="traffic-chart"] [data-slot="chart-legend"]')).toBeNull()
  })

  it('shows as a table, by the choice the other charts keep', async () => {
    await open(one({ 0: [10, 3, 2, 5] }))
    await listed()
    await click(byText('[data-slot="traffic-chart"] button', tc.dashboard.chart.showTable))
    const table = $('[data-slot="traffic-chart"] [data-slot="chart-table"]')
    expect(table.querySelectorAll('tbody tr')).toHaveLength(30)
    const first = table.querySelector('tbody tr')!.textContent!
    for (const n of [10, 3, 2, 5]) expect(first).toContain(formatBytes(n * MB))
    expect(columns()).toHaveLength(0)
    expect(localStorage.getItem('pb.admin.chartsAsTable')).toBe('1')
  })
})

describe('the list', () => {
  it('has a row a site with its icon, marks, figures, share, change and sparkline', async () => {
    await open((d) => {
      addSite(d, {
        id: 'A',
        name: 'Alpha',
        slug: 'alpha',
        icon: { emoji: '📷' },
        on: { 0: [30, 12, 6, 21], 1: [20] },
      })
      addSite(d, { id: 'B', name: 'Beta', slug: '', on: { 0: [10] } })
    })
    await listed()
    expect(names()).toEqual(['A', 'B'])
    const a = row('A')
    expect(a.querySelector('[data-slot="space-icon"]')!.textContent).toBe('📷')
    for (const text of [formatBytes(30 * MB), formatBytes(12 * MB), formatBytes(6 * MB), '21', '50%'])
      expect(a.textContent).toContain(text)
    expect(a.querySelector('[data-slot="share-bar"]')!.textContent).toContain(words.share('75%'))
    const spark = a.querySelector('[data-slot="spark"]')!
    expect(spark.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true')
    expect(spark.textContent).toContain(formatBytes(30 * MB))
    expect(row('B').textContent).toContain(words.noAddress)
    expect(row('B').textContent).toContain(words.nothingBefore.today)
    expect(document.body.textContent).toContain(tc.pageHelp['statistics/traffic'])
  })

  it('says in the change what the tiles say for zero and for nothing before', async () => {
    await open((d) => {
      addSite(d, { id: 'A', name: 'Alpha', slug: 'alpha', on: { 0: [1], 1: [1] } })
      addSite(d, { id: 'B', name: 'Beta', slug: 'beta', on: { 0: [1] } })
    })
    await listed()
    expect(row('A').textContent).toContain(words.same(words.than.today))
    expect(row('B').textContent).toContain(words.nothingBefore.today)
    expect(row('B').textContent).not.toContain('—')
  })

  it('says how many sites match, searched for or not', async () => {
    await open()
    await listed()
    const counted = () => $('[data-slot="traffic-count"]').textContent
    expect(counted()).toContain(words.count(7))
    await type($<HTMLInputElement>(`input[aria-label="${words.search}"]`), 'handbook')
    await settle(() => names().length === 1, 'the one')
    expect(counted()).toContain(words.count(1))
  })

  it('has the whole name of a site in its title', async () => {
    const name = 'A rather long name that will not fit on two lines of the column'
    await open(one({ 0: [1] }, { name }))
    await listed()
    expect(row('A').querySelector('button[title]')!.getAttribute('title')).toBe(name)
  })

  it('shows a globe for an icon whose image cannot be loaded, in the list and the drawer', async () => {
    await open(one({ 0: [1] }, { icon: { url: '/api/spaces/A/icon' } }))
    await listed()
    const broken = async (within: string) => {
      await act(async () => {
        $(`${within} img[data-slot="space-icon"]`).dispatchEvent(new Event('error'))
      })
      expect($(within).querySelector('svg.lucide-globe'), within).not.toBeNull()
    }
    await broken('[data-row="A"]')
    await click(byText('[data-row="A"] button', 'Alpha'))
    await settle(() => document.querySelector('[data-slot="traffic-drawer"] img') !== null, 'the drawer')
    await broken('[data-slot="traffic-drawer"] [data-slot="sheet-header"]')
  })

  it('sorts every number column and the name through the server, both ways', async () => {
    await open()
    await listed()
    const th = (id: string) => $(`thead th[data-column="${id}"]`)
    expect(th('sent').getAttribute('aria-sort')).toBe('descending')
    for (const id of ['pictures', 'downloads', 'views']) {
      await click(th(id).querySelector('button'))
      await settle(() => asked('sort', id), id)
      expect(th(id).getAttribute('aria-sort')).toBe('descending')
    }
    await click(th('name').querySelector('button'))
    await settle(() => asked('sort', 'name'), 'by name')
    expect(queries().at(-1)!.get('order')).toBe('asc')
    await click(th('name').querySelector('button'))
    await settle(() => queries().at(-1)!.get('order') === 'desc', 'the other way')
  })

  it('searches and keeps a state, and offers to clear a search that finds nothing', async () => {
    await open()
    await listed()
    const search = $<HTMLInputElement>(`input[aria-label="${words.search}"]`)
    await type(search, 'zzz')
    await settle(() => document.body.textContent!.includes(words.noMatch), 'no match')
    expect(asked('q', 'zzz')).toBe(true)
    // The figures and the chart are of every site, searched for or not.
    expect(tile('sent')).not.toBeNull()
    expect(columns()).toHaveLength(30)
    await click(byText('button', words.clear))
    await listed()
    expect(search.value).toBe('')
    await click($('[data-chip="state"] button'))
    await settle(() => byText('[role="menuitemradio"]', words.states.down) !== null, 'the states')
    await click(byText('[role="menuitemradio"]', words.states.down))
    await settle(() => names().length === 2, 'the two taken down')
    expect(asked('state', 'down')).toBe(true)
  })

  it('pages as the other tables do', async () => {
    await open((d) => {
      for (let i = 0; i < 51; i++) addSite(d, { id: `S${i}`, name: `s${i}`, slug: `s${i}`, on: { 0: [1] } })
    })
    await listed()
    expect(rows()).toHaveLength(50)
    await click(byText('button', tc.table.next))
    await settle(() => rows().length === 1, 'the second page')
    expect(queries().at(-1)!.get('cursor')).not.toBeNull()
  })

  it('exports every site that matches, through the pages of the list', async () => {
    const made: Blob[] = []
    const files: string[] = []
    URL.createObjectURL = vi.fn((b: Blob) => (made.push(b), 'blob:x'))
    URL.revokeObjectURL = vi.fn()
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      files.push(this.download)
    })
    await open((d) => {
      for (let i = 0; i < 201; i++) addSite(d, { id: `S${i}`, name: `s${i}`, slug: `s${i}`, on: { 0: [1] } })
    })
    await listed()
    await click(byText('button', words.export))
    await settle(() => made.length > 0, 'the file')
    const text = await made[0].text()
    expect(text.trim().split('\r\n')).toHaveLength(202)
    expect(files[0]).toMatch(/^public-traffic-today-\d{4}-\d{2}-\d{2}\.csv$/)
    expect(queries().filter((q) => q.get('limit') === '200')).toHaveLength(2)
  })

  it('reads again on refresh and says when it was read', async () => {
    await open()
    await listed()
    expect($('[data-slot="traffic-read-at"]').textContent).toMatch(/\d/)
    const before = queries().length
    await click(byLabel(words.refresh))
    await settle(() => queries().length > before, 'read again')
  })

  it('offers details, the site, its address and the takedown in the row menu, with icons', async () => {
    await open()
    await listed()
    expect(await menuOf(row('01SPSITE01'))).toEqual([words.details, words.open, words.copy, tp.admin.action])
    await click(row('01SPSITE01').querySelector('button[aria-haspopup="menu"]'))
    await settle(() => $$('[role="menuitem"]').length === 4, 'the menu')
    for (const item of $$('[role="menuitem"]')) expect(item.querySelector('svg'), item.textContent!).not.toBeNull()
    const opened = vi.spyOn(window, 'open').mockReturnValue(null)
    await click(byText('[role="menuitem"]', words.open))
    expect(opened).toHaveBeenCalledWith('https://notes.example.test/p/handbook/', '_blank', 'noopener,noreferrer')
    const written = vi.fn(() => Promise.resolve())
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: written }, configurable: true })
    await pickFromMenu(row('01SPSITE01'), words.copy)
    expect(written).toHaveBeenCalledWith('https://notes.example.test/p/handbook/')
    expect(await menuOf(row('01SPSITE05'))).toEqual([words.details])
  })

  it('takes a site down from its row with the existing dialog, and lifts it, the list following', async () => {
    await open()
    await listed()
    await pickFromMenu(row('01SPSITE01'), tp.admin.action)
    await settle(() => $$('[role="dialog"] input').length > 0, 'the dialog')
    await type($<HTMLInputElement>('[role="dialog"] input'), 'spam')
    await click(byText('[role="dialog"] button', tp.admin.confirm))
    await settle(() => row('01SPSITE01').textContent!.includes(tp.admin.badgeBySite), 'the mark')
    const post = m!.requests.find((r) => r.method === 'POST' && r.url.endsWith('/01SPSITE01/publishing/takedown'))!
    expect(JSON.parse(post.body!)).toEqual({ reason: 'spam' })
    await pickFromMenu(row('01SPSITE01'), tp.admin.lift)
    await settle(() => !row('01SPSITE01').textContent!.includes(tp.admin.badgeBySite), 'the mark gone')
  })

  const shop = (d: FixtureData, down: 'site' | 'organisation') => {
    const acme = addTenant(d, 'acme', 'Acme')
    addSite(d, { id: 'S', name: 'Shop', slug: 'shop', tenant: acme.id, on: { 0: [1] }, down })
    asOrgAdmin(d, acme)
  }

  it('does not offer an organization the lift of what the site took down, and says why', async () => {
    await open((d) => shop(d, 'site'))
    await listed()
    await click(row('S').querySelector('button[aria-haspopup="menu"]'))
    await settle(() => $$('[role="menuitem"]').length > 0, 'the menu')
    const lift = byText('[role="menuitem"]', tp.admin.liftBySite)!
    expect(lift.getAttribute('aria-disabled')).toBe('true')
  })

  it('says in plain words that the site got there first, when a lift loses that race', async () => {
    await open((d) => shop(d, 'organisation'))
    await listed()
    m!.fx.fail('DELETE', '/api/admin/spaces/S/publishing/takedown', 409, { code: 'site_decision' })
    const before = queries().length
    await pickFromMenu(row('S'), tp.admin.lift)
    await settle(() => document.body.textContent!.includes(tp.admin.liftBySite), 'the refusal')
    await settle(() => queries().length > before, 'the list read again')
  })

  it('names the organization where the site has several', async () => {
    await open((d) => {
      tenancyOn(d)
      seedTraffic(d, addTenant(d, 'acme', 'Acme').id)
    })
    await listed()
    await settle(() => row('01SPSITE02').textContent!.includes('Acme'), 'the organization')
  })

  it('offers no takedown without tenant.spaces.manage, and no page without tenant.spaces.read', async () => {
    await open(only(['tenant.spaces.read']))
    await listed()
    expect(await menuOf(row('01SPSITE01'))).toEqual([words.details, words.open, words.copy])
    await m!.unmount()
    await open(only(['tenant.users.read']))
    await settle(() => document.querySelector('h1') !== null, 'another page')
    // Its section has no other page for them, so it is not offered either.
    expect(byText('a', tc.tabs.statistics.traffic)).toBeNull()
    expect(byText('nav a', tc.sections.statistics)).toBeNull()
    expect(queries()).toEqual([])
  })

  it('is the only page of the statistics in an organization’s console, with no strip of tabs', async () => {
    await open(only(['tenant.spaces.read']), '/admin/statistics')
    await listed()
    expect($$(`nav[aria-label="${tc.tabsLabel}"] a`)).toEqual([])
    expect(byText('nav a', tc.sections.statistics)!.getAttribute('aria-current')).toBe('page')
    expect(document.body.textContent).not.toContain(tc.tabs.statistics.usage)
  })

  it('says when nothing was sent', async () => {
    await open(() => undefined)
    await settle(() => document.body.textContent!.includes(words.empty), 'the empty page')
    expect($$('[data-slot="chart-tooltip"]')).toEqual([])
  })

  it('has skeletons while it reads, then says why it could not, and tries again', async () => {
    let let_ = () => {}
    const held = new Promise<void>((r) => (let_ = r))
    m = await mount(routes, {
      signIn: true,
      fixtures: { mode: 'accounts', empty: true, data: seedTraffic },
      entries: (fx) => {
        fx.fail('GET', '/api/admin/publishing/traffic', 500, { code: 'internal' }, { times: 1 })
        return ['/admin/statistics/traffic']
      },
      delay: (_method, url) => (url.startsWith('/api/admin/publishing/traffic') ? held : 0),
    })
    await settle(() => $$('[data-slot="traffic-skeleton"]').length === 2, 'the skeletons')
    await act(async () => let_())
    await settle(() => document.body.textContent!.includes(words.loadFailed), 'the error')
    await click(byText('[data-slot="traffic-summary-error"] button', tc.table.retry))
    await listed()
    expect(tile('sent')).not.toBeNull()
  })

  it('is stacked cards on a phone, a tap opening the site', async () => {
    const back = asPhone()
    try {
      await open()
      await settle(() => document.querySelector('[data-slot="data-cards"] li[data-row]') !== null, 'the cards')
      expect(document.querySelector('table')).toBeNull()
      const card = row('01SPSITE01')
      expect(card.textContent).toContain('Team handbook')
      expect(card.textContent).toContain(words.views)
      expect(card.querySelector('[data-slot="spark"]')).not.toBeNull()
      expect(byLabel(words.actions('Team handbook'))).not.toBeNull()
    } finally {
      back()
    }
  })
})

describe('one site', () => {
  const drawer = () => document.querySelector<HTMLElement>('[data-slot="traffic-drawer"]')
  const opened = () => settle(() => drawer()?.querySelector('[data-slot="site-figures"]') != null, 'the site')

  it('opens in a drawer the address keeps, and Back closes it', async () => {
    await open()
    await listed()
    await click(byText('[data-row="01SPSITE01"] button', 'Team handbook'))
    await opened()
    expect(locationText()).toBe('/admin/statistics/traffic?site=01SPSITE01')
    await click($('[data-testid="back"]'))
    await settle(() => drawer() === null, 'closed')
    expect(locationText()).toBe('/admin/statistics/traffic')
  })

  it('goes back once when closed twice before the address has changed', async () => {
    m = await mount(routes, {
      signIn: true,
      fixtures: { mode: 'accounts', empty: true, data: seedTraffic },
      entries: ['/elsewhere', '/admin/statistics/traffic'],
    })
    await listed()
    await click(byText('[data-row="01SPSITE01"] button', 'Team handbook'))
    await opened()
    const x = drawer()!.querySelector<HTMLElement>('[data-slot="sheet-close"]')!
    await act(async () => {
      x.click()
      x.click()
    })
    await settle(() => drawer() === null, 'closed')
    expect(locationText()).toBe('/admin/statistics/traffic')
  })

  it('closes with its button, the address following', async () => {
    await open(undefined, '/admin/statistics/traffic?site=01SPSITE01')
    await opened()
    await click(drawer()!.querySelector('[data-slot="sheet-close"]'))
    await settle(() => drawer() === null, 'closed')
    expect(locationText()).toBe('/admin/statistics/traffic')
  })

  it('shows its name, state, address, figures, chart and actions', async () => {
    await open(
      one({ 0: [1, 0, 0, 2], 1: [4], 5: [8], 20: [16] }, { icon: { emoji: '📷' } }),
      '/admin/statistics/traffic?site=A',
    )
    await opened()
    const d = drawer()!
    expect(d.textContent).toContain('Alpha')
    expect(d.textContent).toContain(words.drawer.publicNow)
    expect(d.textContent).toContain('https://notes.example.test/p/alpha/')
    expect(d.querySelector('a[href="https://notes.example.test/p/alpha/"]')).not.toBeNull()
    for (const [period, mb] of [
      ['today', 1],
      ['yesterday', 4],
      ['days7', 13],
      ['days30', 29],
    ] as const) {
      const block = d.querySelector(`[data-period="${period}"]`)!
      expect(block.textContent).toContain(words.drawer.periods[period])
      expect(block.textContent).toContain(formatBytes(mb * MB))
    }
    expect(d.querySelectorAll('[data-slot="chart-day"]')).toHaveLength(30)
    expect(d.querySelector('a[href="/admin/spaces/all?q=Alpha"]')!.textContent).toContain(words.drawer.allSpaces)
    await click(byText('[data-slot="traffic-drawer"] button', onButton(tp.admin.action)))
    await settle(() => $$('[role="dialog"] input').length > 0, 'the dialog')
    await type($<HTMLInputElement>('[role="dialog"] input'), 'spam')
    await click(byText('[role="dialog"] button', tp.admin.confirm))
    await settle(() => drawer()!.textContent!.includes(tp.admin.badgeBySite), 'who took it down')
    await click(byText('[data-slot="traffic-drawer"] button', tp.admin.lift))
    await settle(() => drawer()!.textContent!.includes(words.drawer.publicNow), 'public again')
  })

  it('says so for one that is not there', async () => {
    await open(undefined, '/admin/statistics/traffic?site=NOPE')
    await settle(() => drawer()?.textContent?.includes(words.drawer.notFound) === true, 'not found')
  })

  it('says why it could not be read, and tries again', async () => {
    m = await mount(routes, {
      signIn: true,
      fixtures: { mode: 'accounts', empty: true, data: seedTraffic },
      entries: (fx) => {
        fx.fail('GET', '/api/admin/publishing/traffic/01SPSITE01', 500, { code: 'internal' }, { times: 1 })
        return ['/admin/statistics/traffic?site=01SPSITE01']
      },
    })
    await settle(() => drawer()?.textContent?.includes(words.drawer.loadFailed) === true, 'the error')
    await click(byText('[data-slot="traffic-drawer"] button', tc.table.retry))
    await opened()
  })

  it('opens All spaces on the search it was given', async () => {
    await open(seedTraffic, '/admin/spaces/all?q=handbook')
    await settle(
      () => m!.requests.some((r) => r.url.startsWith('/api/admin/spaces?') && r.url.includes('q=handbook')),
      'the search',
    )
  })
})
