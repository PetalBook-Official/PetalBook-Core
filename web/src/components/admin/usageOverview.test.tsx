// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes, useNavigate } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { seedUsage, stateRow, usageRow } from '@/api/fixtures/data/usage'
import { createFixtureServer } from '@/api/fixtures/server'
import type { UsageClient, UsageOverview } from '@/api/types'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tc } from '@/i18n/console'
import { tov } from '@/i18n/usageOverview'
import { asTenantAdmin, setSite } from '@/testing/adminScene'
import {
  asPhone,
  byText,
  click,
  installDomShims,
  locationText,
  mount,
  settle,
  type,
  type FxMounted,
} from '@/testing/harness'
import { AdminGate } from './AdminGate'
import { resetChartChoice } from './home/TrendChart'
import { usageCsv } from './usage/csv'
import { isApp, isBrowser } from './usage/words'

beforeAll(installDomShims)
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

// Two browsers and one app in two versions, the older one gone for a week.
const small = (d: FixtureData) => {
  d.admin.usage.since = 59
  d.admin.usage.rows.push(
    usageRow('web.chrome', '', 40, { weekend: 1 }),
    usageRow('web.firefox', '', 10, { weekend: 1 }),
    usageRow('desktop.windows', '1.2.0', 20, { first: 3, weekend: 1 }),
    usageRow('desktop.windows', '1.0.0', 5, { weekend: 1, shape: (a) => (a < 8 ? 0 : 1) }),
  )
  d.admin.usage.versions.push(
    stateRow('desktop.windows', '1.2.0', [59, 20]),
    stateRow('desktop.windows', '1.0.0', [59, 5]),
  )
}

async function open(scene: (d: FixtureData) => unknown = small, path = '/admin/statistics/usage') {
  m = await mount(routes, {
    signIn: true,
    fixtures: { mode: 'accounts', empty: true, data: (d) => void scene(d) },
    entries: [path],
  })
}

const $ = <T extends Element = HTMLElement>(q: string) => document.querySelector<T>(q)!
const $$ = <T extends Element = HTMLElement>(q: string) => [...document.querySelectorAll<T>(q)]
const names = () => $$('[data-row]').map((r) => r.getAttribute('data-row'))
const listed = () => settle(() => names().length > 0, 'the clients')
const tile = (metric: string) => $(`[data-slot="usage-tile"][data-metric="${metric}"]`)
const radio = (group: string, label: string) =>
  [...$(`[role="radiogroup"][aria-label="${group}"]`).querySelectorAll('button')].find((b) => b.textContent === label)!
const asked = () =>
  m!.requests
    .filter((r) => r.url.split('?')[0] === '/api/admin/usage/clients')
    .map((r) => new URLSearchParams(r.url.split('?')[1]).get('period'))

const answer = (scene = small) => {
  const fx = createFixtureServer({ mode: 'accounts', signedIn: true, empty: true, data: (d) => void scene(d) })
  return fx.call('GET', '/api/admin/usage/clients').body as Extract<UsageOverview, { enabled: true }>
}

describe('the usage overview', () => {
  it('shows the four figures with the change from the period before, and follows the period', async () => {
    await open()
    await listed()
    for (const k of ['people', 'devices', 'appPeople', 'browserPeople'] as const) {
      expect(tile(k).textContent).toContain(tov.tiles[k])
      expect(tile(k).querySelector('[data-slot="tile-compare"]')).not.toBeNull()
    }
    expect(tile('people').querySelector('[data-slot="tile-value"]')!.textContent).toBe(
      answer().total.now.people.toLocaleString(),
    )
    await click(radio(tov.period, tov.periods.days7))
    await settle(() => asked().includes('days7'), 'the week')
    await settle(() => tile('people').textContent!.includes(tov.than.days7), 'compared with the week before')
  })

  it('turns the chart of days into a table', async () => {
    await open()
    await listed()
    expect($$('[data-slot="usage-chart"] [data-slot="chart-day"]')).toHaveLength(30)
    await click(byText('button', tc.dashboard.chart.showTable))
    expect($$('[data-slot="usage-chart"] tbody tr')).toHaveLength(30)
  })

  it('lists platforms or versions, sorted by people, searched and filtered', async () => {
    await open()
    await listed()
    expect(names()).toEqual(['web.chrome', 'desktop.windows', 'web.firefox'])
    await type($<HTMLInputElement>(`input[aria-label="${tov.search}"]`), 'fire')
    await settle(() => names().length === 1, 'the search')
    expect(names()).toEqual(['web.firefox'])
    await type($<HTMLInputElement>(`input[aria-label="${tov.search}"]`), '')
    await click(radio(tov.view, tov.views.versions))
    await settle(() => names().includes('desktop.windows@1.2.0'), 'the versions')
    expect(names()).toEqual(['desktop.windows@1.2.0', 'desktop.windows@1.0.0'])
    const row = (id: string) => $(`[data-row="${id}"]`).textContent
    expect(row('desktop.windows@1.2.0')).toContain(tov.states.new)
    expect(row('desktop.windows@1.0.0')).toContain(tov.states.leaving)
  })

  it('counts an unknown client as neither an app nor a browser, and draws its devices as a part of their own', async () => {
    const scene = (d: FixtureData) => {
      small(d)
      d.admin.usage.rows.push(usageRow('unknown', '', 4, { weekend: 1 }))
    }
    expect(isApp({ client: 'unknown' } as UsageClient)).toBe(false)
    expect(isBrowser({ client: 'unknown' } as UsageClient)).toBe(false)
    await open(scene)
    await listed()
    expect(names()).toContain('unknown')

    const chart = '[data-slot="usage-chart"]'
    await click(radio(tov.chart.metric, tov.chart.devices))
    await settle(() => $(`${chart} [data-slot="chart-legend"]`) !== null, 'the legend')
    expect($(`${chart} [data-slot="chart-legend"]`).textContent).toContain(tov.chart.inUnknown)
    expect($$(`${chart} [data-part="unknown"]`).length).toBeGreaterThan(0)
    await click(byText('button', tc.dashboard.chart.showTable))
    expect($(`${chart} thead`).textContent).toContain(tov.chart.unknownDevices)
  })

  it('has no part for unknown clients where there is none', async () => {
    await open()
    await listed()
    await click(radio(tov.chart.metric, tov.chart.devices))
    await settle(() => $('[data-slot="usage-chart"] [data-slot="chart-legend"]') !== null, 'the legend')
    expect($('[data-slot="usage-chart"] [data-slot="chart-legend"]').textContent).not.toContain(tov.chart.inUnknown)
  })

  it('compares today with nothing where yesterday was not counted', async () => {
    const today = (d: FixtureData) => {
      d.admin.usage.since = 1
      d.admin.usage.rows.push(usageRow('web.chrome', '', 40, { first: 0, weekend: 1 }))
    }
    expect(answer(today).total.before).toBeNull()
    expect(answer(today).clients[0].before).toBeNull()
    await open(today)
    await listed()
    expect(tile('people')).not.toBeNull()
    expect(document.querySelector('[data-slot="tile-compare"]')).toBeNull()
  })

  it('writes a CSV that no spreadsheet reads as a formula', () => {
    const data = answer()
    const csv = usageCsv([{ ...data.versions[0], version: '=1+1' }], data.series, 'versions')
    expect(csv.startsWith('﻿')).toBe(true)
    expect(csv).toContain("'=1+1")
    expect(csv.split('\r\n')[0]).toContain(tov.firstSeen)
  })

  it('opens one client from the address and Back closes it', async () => {
    await open()
    await listed()
    await click(byText('[data-row] button', 'PetalBook for Windows'))
    await settle(() => document.querySelector('[data-slot="usage-drawer"]') !== null, 'the drawer')
    const drawer = $('[data-slot="usage-drawer"]')
    await settle(() => drawer.querySelector('[data-slot="usage-spread-list"]') !== null, 'its versions')
    expect(drawer.textContent).toContain('1.2.0')
    expect(drawer.textContent).toContain('1.0.0')
    await click($('[data-testid="back"]'))
    await settle(() => document.querySelector('[data-slot="usage-drawer"]') === null, 'closed')
    expect(locationText()).toContain('/admin/statistics/usage')
  })

  it('says that nothing has been counted yet', async () => {
    await open(() => {})
    await settle(() => document.body.textContent!.includes(tov.empty.title), 'the empty page')
    expect(document.querySelector('[data-slot="usage-tile"]')).toBeNull()
  })

  it('says that counting is off, with the way to the setting', async () => {
    await open((d) => {
      small(d)
      setSite(d, 'usage.overview', false)
    })
    await settle(() => document.body.textContent!.includes(tov.off.title), 'off')
    const link = byText('a', tov.off.link)!
    expect(link.getAttribute('href')).toBe('/admin/statistics/settings?setting=usage.overview')
  })

  it('has no tab for an organization’s console or its administrator', async () => {
    await open((d) => {
      seedUsage(d.admin.usage)
      asTenantAdmin(d)
    }, '/admin/users/all')
    await settle(() => document.body.textContent!.includes(tc.tabs.users.all), 'the users')
    expect(document.body.textContent).not.toContain(tc.tabs.statistics.usage)
  })

  it('draws cards on a phone', async () => {
    const restore = asPhone()
    await open()
    await settle(() => document.body.textContent!.includes('PetalBook for Windows'), 'the cards')
    expect(document.querySelector('table')).toBeNull()
    restore()
  })
})
