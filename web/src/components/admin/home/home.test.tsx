// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { homeClean, homeWithProblems } from '@/api/fixtures/data/home'
import { ADMIN_MAX } from '@/components/layout/frames'
import { SidebarProvider } from '@/components/ui/sidebar'
import type { Dashboard, DashboardItem, DashboardKind } from '@/api/types'
import { formatBytes } from '@/lib/bytes'
import { tc } from '@/i18n/console'
import { tov } from '@/i18n/usageOverview'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { addTenant, asTenantAdmin, tenancyOn } from '@/testing/adminScene'
import { AdminGate } from '../AdminGate'
import { absoluteDay, monthOf } from './format'
import { tiles } from './KeyNumbers'
import { marks } from './marks'
import { columns } from './tileColumns'
import { bySeverity, SEVERITIES, SEVERITY, SEVERITY_UI } from './severity'
import { resetChartChoice } from './TrendChart'

// The administration's home: its blocks follow the keys the caller holds, what needs attention is one list graded by
// severity (told in words with an icon), "View all" goes to the page that lists the same thing (inside the scope the page
// is in), a count that was cut shows as 99+, a row opens to its samples, and with nothing wrong the block says so and what
// it checked.

beforeAll(installDomShims)
beforeEach(() => {
  localStorage.clear()
  resetChartChoice()
})

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const routes = (
  <SidebarProvider>
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
      <Route path="*" element={<div>elsewhere</div>} />
    </Routes>
  </SidebarProvider>
)

let acme = ''
async function open(path: string | ((id: string) => string), scene: (d: FixtureData) => void = homeWithProblems) {
  m = await mount(routes, {
    signIn: true,
    fixtures: {
      mode: 'accounts',
      data: (d) => {
        tenancyOn(d)
        acme = addTenant(d, 'acme', 'Acme').id
        scene(d)
      },
    },
    entries: () => [typeof path === 'string' ? path : path(acme)],
  })
  await settle(() => document.querySelector('[data-slot="home"]') !== null, 'the home')
}
const q = (sel: string) => document.querySelector<HTMLElement>(sel)
const all = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)]
const checkedText = async () => {
  await act(async () => q('[data-slot="home-attention"] [data-slot="help-popover"]')!.click())
  await settle(() => q('[data-slot="attention-checked"]') !== null, 'what was checked')
  return q('[data-slot="attention-checked"]')!.textContent!
}
const cards = () => all('[data-slot="attention-item"]')
const kindsShown = () => cards().map((x) => x.getAttribute('data-kind'))
const card = (kind: string) => q(`[data-slot="attention-item"][data-kind="${kind}"]`)!
const toggle = (kind: string) => card(kind).querySelector<HTMLButtonElement>('[data-slot="attention-toggle"]')!
const open_ = async (kind: string) => {
  await act(async () => toggle(kind).click())
}
const blocks = () => all('[data-slot="home"] section[data-slot^="home-"]').map((s) => s.getAttribute('data-slot'))
const pairs = () => all('[data-slot="home-cards"] > section').map((s) => s.getAttribute('data-slot'))

describe("the site's home", () => {
  it('answers the questions in order: attention, key numbers, the days, then limits, sensitive actions and the server', async () => {
    await open('/admin')
    expect(blocks()).toEqual([
      'home-attention',
      'home-numbers',
      'home-trends',
      'home-limits',
      'home-sensitive',
      'home-server',
    ])
    expect(document.querySelector('h1')!.textContent).toBe(tc.sections.home)
    // The home is the marked item of the sidebar.
    expect(q('nav[aria-label] [aria-current="page"]')!.textContent).toBe(tc.sections.home)
    expect(pairs()).toEqual(['home-limits', 'home-sensitive', 'home-server'])
  })

  it('has its cards in two columns of equal width, equally high in a row, and no hole after an odd one', async () => {
    await open('/admin')
    const cls = q('[data-slot="home-cards"]')!.className
    expect(cls).toContain('@min-[57.5rem]:grid-cols-2')
    expect(cls).toContain('@min-[57.5rem]:[&>:last-child:nth-child(odd)]:col-span-2')
    expect(cls).not.toMatch(/items-start|auto-rows/)
  })

  it('has each figure once: no total of a tile among the limits, and no large number over the chart', async () => {
    await open('/admin', (d) => {
      homeWithProblems(d)
      d.admin.home.heldLimit = 7e9
    })
    const total = formatBytes(Math.round(2.1e9 + 29 * 0.07e9 + 4 * 0.01e9))
    expect(q('[data-slot="home"]')!.textContent!.split(total)).toHaveLength(2)
    expect(all('[data-mark]').map((x) => x.getAttribute('data-mark'))).toEqual([
      'heldBytes',
      '01FXMEMBR2:0000000000',
      '01FXMEMBR1:' + acme,
    ])
    expect(q('[data-slot="home-trends"] [data-slot="chart-latest"]')).toBeNull()
  })

  it('has as many sensitive actions as there are limits beside them, and a few at least', async () => {
    const many = (d: FixtureData) => {
      homeWithProblems(d)
      const [one] = d.admin.home.sensitive
      d.admin.home.sensitive = Array.from({ length: 8 }, (_, i) => ({ ...one, id: `S${i}` }))
    }
    await open('/admin', many)
    expect(all('[data-mark]')).toHaveLength(2)
    expect(all('[data-slot="sensitive-list"] li')).toHaveLength(3)
    await m!.unmount()
    await open('/admin', (d) => {
      many(d)
      d.admin.home.marked = []
    })
    expect(q('[data-slot="home-limits"]')).toBeNull()
    expect(all('[data-slot="sensitive-list"] li')).toHaveLength(5)
    expect(pairs()).toEqual(['home-sensitive', 'home-server'])
  })

  it('has the days of every series in one chart, with a switch, and none twice', async () => {
    await open('/admin')
    const chart = q('[data-slot="home-trends"]')!
    expect([...chart.querySelectorAll('[role="radio"]')].map((b) => b.getAttribute('data-value'))).toEqual([
      'activePeople',
      'edits',
      'people',
      'spaces',
      'bytes',
    ])
    expect(chart.querySelectorAll('[data-slot="chart-day"]')).toHaveLength(30)
    // The first week was not counted: shown as no record, never as 0. The totals have all their days.
    expect(chart.querySelectorAll('[data-slot="chart-missing"]')).toHaveLength(7)
    await act(async () => chart.querySelector<HTMLElement>('[data-value="bytes"]')!.click())
    expect(chart.querySelectorAll('[data-slot="chart-missing"]')).toHaveLength(0)
    expect(chart.textContent).toContain(tc.dashboard.trends.measured('').trim())
    // As a table, every series has its column.
    await act(async () => {
      ;[...chart.querySelectorAll('button')].find((b) => b.textContent === tc.dashboard.chart.showTable)!.click()
    })
    expect(chart.querySelectorAll('thead th')).toHaveLength(6)
    expect(chart.querySelector('tbody tr:last-child')!.textContent).toContain(tc.dashboard.chart.noValue)
  })

  it('leads to the statistics by their names, for whom may read them', async () => {
    await open('/admin')
    const links = () => all('[data-slot="statistics-links"] a').map((a) => [a.textContent, a.getAttribute('href')])
    expect(links()).toEqual([
      [tc.tabs.statistics.usage, '/admin/statistics/usage'],
      [tc.tabs.statistics.traffic, '/admin/statistics/traffic'],
    ])
    await m!.unmount()
    await open((id) => `/admin/t/${id}`)
    expect(links()).toEqual([[tc.tabs.statistics.traffic, `/admin/t/${acme}/statistics/traffic`]])
  })

  it('opens the page with the details from a tile, for whom may open it', async () => {
    await open('/admin')
    const to = () =>
      Object.fromEntries(
        all('[data-tile]').map((x) => [x.getAttribute('data-tile'), x.querySelector('a')?.getAttribute('href')]),
      )
    expect(to()).toEqual({
      people: '/admin/users/all',
      spaces: '/admin/spaces/all',
      storage: '/admin/storage/manage',
      active: '/admin/statistics/usage',
      edits: undefined,
      calls: '/admin/security/access',
    })
    await m!.unmount()
    await open('/admin', (d) => {
      homeWithProblems(d)
      d.auth.users[0].permissions = ['tenant.usage.read']
      d.auth.users[0].siteAdmin = false
    })
    expect(to()).toEqual({
      people: undefined,
      spaces: undefined,
      storage: '/admin/storage/usage',
      active: undefined,
      edits: undefined,
      calls: undefined,
    })
  })

  it('has the key numbers the dashboard already carries, across the top, in six columns where wide, three, then two', async () => {
    await open('/admin')
    expect(all('[data-slot="home-numbers"] [data-tile]').map((x) => x.getAttribute('data-tile'))).toEqual([
      'people',
      'spaces',
      'storage',
      'active',
      'edits',
      'calls',
    ])
    expect(q('[data-tile="storage"] dd')!.textContent).toContain(
      formatBytes(Math.round(2.1e9 + 29 * 0.07e9 + 4 * 0.01e9)),
    )
    // The server's open spaces are in its own card, not repeated here.
    expect(all('[data-slot="key-number"]')).toHaveLength(6)
    const grid = q('[data-slot="home-numbers"] dl')!.className
    expect(grid).toContain('grid-cols-2')
    expect(grid).toContain('@min-[40rem]:grid-cols-3')
    expect(grid).toContain('@min-[64rem]:grid-cols-6')
    // The explanation of "changes saved" is behind a ? on its tile.
    expect(q('[data-tile="edits"] [data-slot="help-popover"]')).not.toBeNull()
    // The calls are one number and their two parts.
    const calls = q('[data-tile="calls"]')!.textContent!
    expect(calls).toContain((2052).toLocaleString()) // 1840 + 212
    expect(calls).toContain(tc.dashboard.numbers.callsSplit((1840).toLocaleString(), '212'))
  })

  it('grades what needs attention: critical, then warning, then notice, each told by an icon and its word', async () => {
    await open('/admin')
    // The server's order inside a grade.
    expect(kindsShown()).toEqual([
      'syncFailed',
      'remoteOffline',
      'mailNotSent',
      'repoProviderFailing',
      'tenantsOver',
      'certificateExpiring',
      'tokenExpiring',
      'domainTrouble',
      'jobsFailed',
      'contentSetAside',
      'pastDeadline',
    ])
    const c = card('syncFailed')
    expect(c.getAttribute('data-severity')).toBe('critical')
    const badge = c.querySelector('[data-slot="severity"]')!
    expect(badge.textContent).toBe(tc.dashboard.attention.severity.critical)
    expect(badge.querySelector('svg')).not.toBeNull()
    expect(c.className).toContain('border-l-4')
    expect(c.className).toContain('border-l-danger')
    expect(card('tokenExpiring').className).toContain('border-l-warning')
    expect(card('pastDeadline').className).toContain('border-l-info')
    expect(card('tokenExpiring').querySelector('[data-slot="severity"]')!.textContent).toBe(
      tc.dashboard.attention.severity.warning,
    )
    expect(c.querySelector('[data-slot="attention-count"]')!.textContent).toBe('2')
    expect(c.textContent).toContain(tc.dashboard.attention.kinds.syncFailed)
    // The brand's rose and the destructive red mean neither.
    expect(q('[data-slot="home-attention"]')!.innerHTML).not.toMatch(
      /\b(text|bg|border-l)-(brand|destructive|red|amber)/,
    )
    // One muted line: the names of the samples, with the tenant's in the page of one sample.
    expect(c.querySelector('[data-slot="attention-line"]')!.textContent).toContain('Acme 手册')
    expect(card('remoteOffline').querySelector('[data-slot="attention-line"]')!.textContent).toContain(
      tc.dashboard.attention.in('Acme'),
    )
  })

  it('narrows the list with chips for each severity, with its count', async () => {
    await open('/admin')
    const chips = all('[data-slot="attention-filter"] button').map((b) => [
      b.getAttribute('data-filter'),
      b.textContent,
    ])
    const sev = tc.dashboard.attention.severity
    expect(chips).toEqual([
      ['all', `${tc.dashboard.attention.filterAll} 11`],
      ['critical', `${sev.critical} 5`],
      ['warning', `${sev.warning} 4`],
      ['info', `${sev.info} 2`],
    ])
    const chip = (f: string) => q(`[data-slot="attention-filter"] [data-filter="${f}"]`)!
    expect(chip('all').getAttribute('aria-pressed')).toBe('true')
    await act(async () => chip('warning').click())
    expect(chip('warning').getAttribute('aria-pressed')).toBe('true')
    expect(chip('all').getAttribute('aria-pressed')).toBe('false')
    expect(kindsShown()).toEqual(['certificateExpiring', 'tokenExpiring', 'domainTrouble', 'jobsFailed'])
    await act(async () => chip('info').click())
    expect(kindsShown()).toEqual(['contentSetAside', 'pastDeadline'])
    await act(async () => chip('all').click())
    expect(cards()).toHaveLength(11)
    // A chip is a small pill on a touch screen with a tap box of 44 px; a mouse on a narrow window has it 44 px tall.
    expect(chip('all').className).toContain('touch-hit-y')
    expect(chip('all').className).toContain('pointer-coarse:h-7')
    expect(chip('all').className).toContain('pointer-fine:min-h-11')
  })

  it('has no chips while only one severity is there', async () => {
    await open('/admin', (d) => {
      homeWithProblems(d)
      d.admin.home.problems = {
        syncFailed: d.admin.home.problems.syncFailed,
        remoteOffline: d.admin.home.problems.remoteOffline,
      }
    })
    expect(cards()).toHaveLength(2)
    expect(q('[data-slot="attention-filter"]')).toBeNull()
    // The list is the first thing under the card's header: no band of padding (nor a second rule) stands over it.
    const body = q('[data-slot="home-attention"] > div:last-child')!
    expect(body.firstElementChild).toBe(q('[data-slot="attention-list"]'))
    expect(body.className).not.toMatch(/(^|\s)p-4(\s|$)/)
    expect(q('[data-slot="attention-list"]')!.className).not.toContain('border-t')
  })

  it('puts the chips, then the list, when there are several severities', async () => {
    await open('/admin')
    const body = q('[data-slot="home-attention"] > div:last-child')!
    expect(body.firstElementChild).toBe(q('[data-slot="attention-chips"]'))
    // No line stands inside the lists.
    for (const l of ['attention-list', 'limits-list', 'sensitive-list'])
      expect(q(`[data-slot="${l}"]`)!.className).not.toMatch(/border|divide/)
  })

  it('has no empty block at the top of any card', async () => {
    await open('/admin')
    for (const c of all('[data-slot^="home-"]').filter(
      (e) => e.tagName === 'SECTION' || e.hasAttribute('aria-labelledby'),
    )) {
      const body = c.lastElementChild!
      const first = body.firstElementChild!
      expect(first, c.getAttribute('data-slot')!).not.toBeNull()
      expect(first.textContent!.trim() !== '' || first.querySelector('svg, canvas, [role="img"]') !== null).toBe(true)
    }
  })

  it('keeps what a row controls in the page, hidden while it is closed, and the summary line only while it is closed', async () => {
    await open('/admin')
    const t = toggle('syncFailed')
    const target = () => document.getElementById(t.getAttribute('aria-controls')!)!
    expect(target()).not.toBeNull()
    expect(target().hidden).toBe(true)
    expect(card('syncFailed').querySelector('[data-slot="attention-line"]')).not.toBeNull()
    await open_('syncFailed')
    expect(target().hidden).toBe(false)
    expect(card('syncFailed').querySelector('[data-slot="attention-line"]')).toBeNull()
  })

  it('puts the count straight after the last word of the title, and the link under the muted line on a narrow card', async () => {
    await open('/admin')
    const c = card('syncFailed')
    expect(c.querySelector('[data-slot="attention-toggle"]')!.textContent).toContain('\u00a0')
    const link = c.querySelector('[data-slot="view-all"]')!
    // After the line in the page, and at its right (the second column) only where the card is wide.
    const line = c.querySelector('[data-slot="attention-line"]')!
    expect(line.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(link.className).toContain('@min-[32rem]/body:col-start-2')
    expect(link.className).toContain('min-h-11')
  })

  it('opens a row to its samples, each a link to where it is, and keeps the dates and names', async () => {
    await open('/admin')
    // Closed: none of the sample rows are there, and the toggle says so.
    expect(card('syncFailed').querySelectorAll('[data-slot="attention-row"]')).toHaveLength(0)
    expect(toggle('syncFailed').getAttribute('aria-expanded')).toBe('false')
    await open_('syncFailed')
    expect(toggle('syncFailed').getAttribute('aria-expanded')).toBe('true')
    const rows = [...card('syncFailed').querySelectorAll<HTMLElement>('[data-slot="attention-row"]')]
    expect(rows.map((r) => r.tagName)).toEqual(['A', 'A'])
    expect(rows.map((r) => r.getAttribute('href'))).toEqual([
      '/admin/spaces/all?remote=error',
      '/admin/spaces/all?remote=error',
    ])
    // The sample names the space, with the tenant it is in across the site, what failed and when.
    expect(rows[1].textContent).toContain('Acme 手册')
    expect(rows[1].textContent).toContain(tc.dashboard.attention.in('Acme'))
    expect(rows[1].textContent).toContain(tc.dashboard.attention.detail.hostkey)
    // Collapse again.
    await open_('syncFailed')
    expect(card('syncFailed').querySelectorAll('[data-slot="attention-row"]')).toHaveLength(0)
    // A certificate or a token is told by the day it ends; the mail check's name is a key for which sender failed.
    await open_('certificateExpiring')
    expect(card('certificateExpiring').textContent).toContain(tc.dashboard.attention.endsOn(absoluteDay('2026-12-14')))
    await open_('tokenExpiring')
    expect(card('tokenExpiring').textContent).toContain(tc.dashboard.attention.endsOn(absoluteDay('2026-12-06')))
    expect(card('mailNotSent').querySelector('[data-slot="attention-line"]')!.textContent).toContain(
      tc.dashboard.attention.detail.site,
    )
    await open_('mailNotSent')
    expect(card('mailNotSent').textContent).toContain(tc.dashboard.attention.detail.sender)
    // A row without samples (a count only) has nothing to open.
    expect(card('pastDeadline').querySelector('[data-slot="attention-toggle"]')).toBeNull()
    expect(card('pastDeadline').querySelector('[data-slot="attention-count"]')!.textContent).toBe('3')
  })

  it('sends "View all" to the page of the same list, seeded with its filter', async () => {
    await open('/admin')
    const to = (kind: string) => card(kind).querySelector('a[data-slot="view-all"]')!.getAttribute('href')
    expect(to('syncFailed')).toBe('/admin/spaces/all?remote=error')
    expect(to('remoteOffline')).toBe('/admin/spaces/all?remote=offline')
    expect(to('contentSetAside')).toBe('/admin/spaces/all?remote=rescued')
    expect(to('pastDeadline')).toBe('/admin/spaces/all?filter=overdue')
    expect(to('mailNotSent')).toBe('/admin/mail/mail')
    expect(to('certificateExpiring')).toBe('/admin/security/providers')
    expect(to('repoProviderFailing')).toBe('/admin/storage/connections')
    expect(to('tokenExpiring')).toBe('/admin/security/access')
    expect(to('domainTrouble')).toBe('/admin/tenants/domains')
    expect(to('tenantsOver')).toBe('/admin/tenants/tenants')
    // The sensitive actions and the people near a limit have theirs.
    expect(q('[data-slot="home-sensitive"] a[data-slot="view-all"]')!.getAttribute('href')).toBe(
      '/admin/audit/audit?sensitive=1',
    )
    expect(q('[data-slot="home-limits"] a[data-slot="view-all"]')!.getAttribute('href')).toBe(
      '/admin/storage/usage?near=1',
    )
    // A tenant over a limit leads to its own page.
    await open_('tenantsOver')
    expect(card('tenantsOver').querySelector('a[data-slot="attention-row"]')!.getAttribute('href')).toBe(
      `/admin/tenants/${acme}`,
    )
  })

  it('shows a count that was cut as 99+', async () => {
    await open('/admin', (d) => {
      homeWithProblems(d)
      d.admin.home.problems.syncFailed = Array.from({ length: 130 }, (_, i) => ({
        tenant: 'default',
        id: `S${i}`,
        name: `Space ${i}`,
      }))
    })
    expect(card('syncFailed').querySelector('[data-slot="attention-count"]')!.textContent).toBe('99+')
    // Only a sample is listed, and what is left is said as a count that may have been cut too.
    expect(card('syncFailed').querySelector('[data-slot="attention-line"]')!.textContent).toBe(
      ['Space 0', 'Space 1', 'Space 2', tc.dashboard.attention.moreRows('96+')].join(' · '),
    )
    await open_('syncFailed')
    expect(card('syncFailed').querySelectorAll('[data-slot="attention-row"]')).toHaveLength(5)
    // More than the sample: the link reads "View all".
    expect(card('syncFailed').querySelector('[data-slot="view-all"]')!.textContent).toBe(tc.dashboard.attention.viewAll)
  })

  it('lists a total near its limit as used of limit with its state in words, and nothing that is within or has none', async () => {
    await open('/admin', (d) => {
      homeWithProblems(d)
      d.admin.home.heldLimit = 7e9 // 6.4 GB held is 91 %
    })
    const held = q('[data-mark="heldBytes"]')!
    expect(held.textContent).toContain(tc.dashboard.capacity.reading(formatBytes(6.4e9), formatBytes(7e9), 91))
    expect(held.querySelector('[data-slot="meter-state"]')!.textContent).toBe(tc.dashboard.capacity.near)
    expect(held.querySelector('[data-slot="meter-state"] svg')).not.toBeNull()
    expect(held.querySelector('a')!.getAttribute('href')).toBe('/admin/storage/usage?open=budget')
    expect(q('[data-mark="assetCache"]')).toBeNull()
    expect(q('[data-slot="home-server"]')!.textContent).toContain('fixture')
  })
})

describe('a scope and the keys', () => {
  it("has an organization's own problems only, with no server and no site-only kinds, inside its scope", async () => {
    await open((id) => `/admin/t/${id}`)
    expect(blocks()).toEqual(['home-attention', 'home-numbers', 'home-trends', 'home-limits', 'home-sensitive'])
    // No server, so none of its numbers either.
    expect(all('[data-slot="home-numbers"] [data-tile]').map((x) => x.getAttribute('data-tile'))).toEqual([
      'people',
      'spaces',
      'storage',
      'active',
      'edits',
      'calls',
    ])
    expect(q('[data-slot="home-server"]')).toBeNull()
    const kinds = kindsShown()
    expect(kinds).toContain('remoteOffline')
    expect(kinds).toContain('orgOver')
    // Its samples are the limits that are over, by key: shown by their names.
    const over = document.querySelector('[data-kind="orgOver"]')!.textContent
    expect(over).toContain(tc.dashboard.attention.detail.bytes)
    expect(over).not.toContain('bytes')
    expect(kinds).toContain('joinRequests')
    expect(kinds).not.toContain('tenantsOver')
    expect(kinds).not.toContain('tokenExpiring')
    expect(kinds).not.toContain('repoProviderFailing')
    // Another tenant's failing space is not here, and no row names its tenant.
    await open_('syncFailed')
    expect(q('[data-kind="syncFailed"]')!.textContent).toContain('Acme 手册')
    expect(q('[data-kind="syncFailed"]')!.textContent).not.toContain(tc.dashboard.attention.in('Acme'))
    // The links stay in the scope.
    expect(card('remoteOffline').querySelector('a[data-slot="view-all"]')!.getAttribute('href')).toBe(
      `/admin/t/${acme}/spaces/all?remote=offline`,
    )
    expect(card('mailNotSent').querySelector('a[data-slot="view-all"]')!.getAttribute('href')).toBe(
      `/admin/t/${acme}/settings/mail`,
    )
    expect(card('joinRequests').querySelector('a[data-slot="view-all"]')!.getAttribute('href')).toBe(
      `/admin/t/${acme}/users/all`,
    )
    // Sent with the scope header, like the rest of the console.
    expect(m!.requests.find((r) => r.url.startsWith('/api/admin/dashboard'))!.scope).toBe(`tenant:${acme}`)
    // The site's own sensitive row (a provider) is not an organization's to see.
    expect(all('[data-slot="home-sensitive"] li').map((x) => x.getAttribute('data-kind'))).toEqual(['member_changed'])
  })

  it('follows the keys: a role that holds only spaces.read sees the three remote checks and nothing else', async () => {
    await open('/admin', (d) => {
      homeWithProblems(d)
      d.auth.users[0].permissions = ['tenant.spaces.read']
      d.auth.users[0].siteAdmin = false
    })
    expect(blocks()).toEqual(['home-attention'])
    expect(q('[data-slot="attention-checked"]')).toBeNull() // something is wrong in the spaces: no quiet line
    expect(kindsShown()).toEqual(['syncFailed', 'contentSetAside'])
    // Nothing of capacity or activity is theirs to read, so there are no numbers.
    expect(q('[data-slot="home-numbers"]')).toBeNull()
  })

  it('has no sensitive block without the audit key, or while the audit is off for the organization', async () => {
    await open('/admin', (d) => {
      homeWithProblems(d)
      asTenantAdmin(d)
      d.features['features.tenantAudit'] = false
    })
    expect(blocks()).not.toContain('home-sensitive')
    // The one card that is left takes both columns (the last of an odd number).
    expect(pairs()).toHaveLength(1)
    await m!.unmount()
    await open('/admin', (d) => {
      homeWithProblems(d)
      asTenantAdmin(d)
      d.auth.users[0].permissions = d.auth.users[0].permissions!.filter((k) => k !== 'tenant.audit.read')
    })
    expect(blocks()).not.toContain('home-sensitive')
  })
})

describe('with nothing wrong', () => {
  it('says so in one quiet line, with what it checked behind the question mark, and has no empty card', async () => {
    await open('/admin', homeClean)
    expect(cards()).toHaveLength(0)
    // No chips either: there is nothing to narrow.
    expect(q('[data-slot="attention-filter"]')).toBeNull()
    const quiet = q('[data-slot="home-attention"]')!
    expect(quiet.hasAttribute('data-quiet')).toBe(true)
    expect(quiet.textContent).toContain(tc.dashboard.attention.nothing)
    expect(quiet.textContent).not.toContain(tc.dashboard.attention.kinds.syncFailed)
    // What was checked is what the caller may check: the site's kinds.
    const checked = await checkedText()
    expect(checked).toContain(tc.dashboard.attention.kinds.syncFailed)
    expect(checked).toContain(tc.dashboard.attention.kinds.tenantsOver)
    expect(checked).not.toContain(tc.dashboard.attention.kinds.joinRequests)
    expect(checked).toContain(tc.dashboard.capacity.nobody)
    expect(q('[data-slot="home-limits"]')).toBeNull()
    const sensitive = q('[data-slot="home-sensitive"]')!
    expect(sensitive.hasAttribute('data-quiet')).toBe(true)
    expect(sensitive.textContent).toContain(tc.dashboard.sensitive.empty)
    expect(sensitive.querySelector('a')!.getAttribute('href')).toBe('/admin/audit/audit')
    expect(sensitive.querySelector('a')!.textContent).toBe(tc.dashboard.sensitive.openLog)
    // The server's card is alone, across the page.
    expect(pairs()).toEqual(['home-server'])
    // Every limit is fine, and nothing is said to be near or over.
    expect(all('[data-slot="meter-state"]')).toHaveLength(0)
    expect(all('[data-state="attention"]')).toHaveLength(0)
  })

  it('does not claim to have checked what a role that holds one key cannot', async () => {
    await open('/admin', (d) => {
      homeClean(d)
      d.auth.users[0].permissions = ['tenant.spaces.read']
      d.auth.users[0].siteAdmin = false
    })
    const checked = await checkedText()
    expect(checked).toContain(tc.dashboard.attention.kinds.syncFailed)
    expect(checked).not.toContain(tc.dashboard.attention.kinds.mailNotSent)
  })

  it('says nothing is recorded before anything is counted, and a gap is never a zero', async () => {
    await open('/admin', (d) => {
      homeClean(d)
      const gap = d.admin.home.series.edits.map(() => null)
      d.admin.home.series.edits = gap
      d.admin.home.series.activePeople = gap
    })
    expect(q('[data-slot="home-trends"]')!.textContent).toContain(tov.chart.nothing(tc.dashboard.numbers.active))
    expect(q('[data-tile="active"] [data-slot="tile-value"]')!.textContent).toBe('—')
    expect(q('[data-tile="edits"] [data-slot="tile-value"]')!.textContent).toBe('—')
    expect(all('[data-slot="chart-day"]')).toHaveLength(0)
  })
})

describe('quiet days', () => {
  it('says 0 active yesterday when the counting has begun and nobody was active', async () => {
    await open('/admin', (d) => {
      homeClean(d)
      const zeros = d.admin.home.series.edits.map((_, i) => (i < 7 ? null : 0))
      d.admin.home.series.edits = zeros
      d.admin.home.series.activePeople = zeros
    })
    expect(q('[data-tile="active"] [data-slot="tile-value"]')!.textContent).toBe('0')
    expect(q('[data-tile="edits"] [data-slot="tile-value"]')!.textContent).toBe('0')
  })
})

describe('a row and the page it opens', () => {
  it('links "View all" only for whom holds the key of that page', async () => {
    // The count past the remote deadline is a storage counter; its list is the spaces'.
    await open('/admin', (d) => {
      homeWithProblems(d)
      d.auth.users[0].permissions = ['tenant.storage.read', 'tenant.usage.read']
      d.auth.users[0].siteAdmin = false
    })
    const past = card('pastDeadline')
    expect(past.querySelector('a')).toBeNull()
    expect(past.querySelector('[data-slot="view-all"]')).toBeNull()
    // The row itself and its count are still there.
    expect(past.querySelector('[data-slot="attention-count"]')!.textContent).toBe('3')
    // Its usage list is theirs: the people near a limit lead to it.
    expect(q('[data-slot="home-limits"] a[data-slot="view-all"]')).not.toBeNull()
    await m!.unmount()
    await open('/admin', (d) => {
      homeWithProblems(d)
      d.auth.users[0].permissions = ['tenant.storage.read', 'tenant.spaces.read']
      d.auth.users[0].siteAdmin = false
    })
    expect(card('pastDeadline').querySelector('a[data-slot="view-all"]')!.getAttribute('href')).toBe(
      '/admin/spaces/all?filter=overdue',
    )
    // Without the usage key there are no people near a limit.
    expect(q('[data-slot="home-limits"]')).toBeNull()
  })

  it("shows samples as plain text, not links, where the list is not the caller's to open", async () => {
    // An organization's mail check is done with the audit key too, but its list is the mail page's: a role that holds
    // only the audit key sees the row and its sample, and no link to a page it may not open.
    await open('/admin', (d) => {
      homeWithProblems(d)
      d.auth.users[0].permissions = ['tenant.audit.read', 'tenant.users.read']
      d.auth.users[0].siteAdmin = false
      d.admin.home.problems.mailNotSent = [
        { tenant: 'default', id: 'sender', name: 'sender', detail: 'authentication failed' },
      ]
    })
    expect(kindsShown()).toEqual(['mailNotSent'])
    expect(card('mailNotSent').querySelector('a')).toBeNull()
    await open_('mailNotSent')
    const rows = [...card('mailNotSent').querySelectorAll('[data-slot="attention-row"]')]
    expect(rows).toHaveLength(1)
    expect(rows[0].tagName).toBe('DIV')
    expect(rows[0].textContent).toContain(tc.dashboard.attention.detail.sender)
  })

  it('has a row and its controls at least 44 px tall on a phone, and a link that wraps beside the title', async () => {
    await open('/admin')
    const c = card('syncFailed')
    expect(toggle('syncFailed').className).toContain('min-h-11')
    expect(toggle('syncFailed').className).toContain('md:min-h-9')
    expect(c.querySelector('[data-slot="view-all"]')!.className).toContain('min-h-11')
    expect(c.querySelector('[data-slot="attention-line"]')!.className).toContain('break-words')
  })
})

describe('the severity of each kind', () => {
  it('grades every kind the dashboard can name, in the three severities', () => {
    const kinds = Object.keys(tc.dashboard.attention.kinds) as DashboardKind[]
    expect(kinds).toHaveLength(13)
    expect(Object.keys(SEVERITY).sort()).toEqual([...kinds].sort())
    for (const k of kinds) expect(SEVERITIES).toContain(SEVERITY[k])
    const of = (s: string) => kinds.filter((k) => SEVERITY[k] === s).sort()
    expect(of('critical')).toEqual(
      ['mailNotSent', 'orgOver', 'remoteOffline', 'repoProviderFailing', 'syncFailed', 'tenantsOver'].sort(),
    )
    expect(of('warning')).toEqual(['certificateExpiring', 'domainTrouble', 'jobsFailed', 'tokenExpiring'].sort())
    expect(of('info')).toEqual(['contentSetAside', 'joinRequests', 'pastDeadline'].sort())
    // Every grade has its color, an icon and its word.
    for (const s of SEVERITIES) {
      expect(SEVERITY_UI[s].icon).toBeDefined()
      expect(tc.dashboard.attention.severity[s]).not.toBe('')
    }
  })

  it('sorts critical before warning before notice, and keeps the server order inside a grade', () => {
    const it = (kind: DashboardKind): DashboardItem => ({ kind, count: 1, more: false, sample: [] })
    const sorted = bySeverity(
      ['joinRequests', 'tokenExpiring', 'syncFailed', 'orgOver', 'contentSetAside', 'mailNotSent'].map((k) =>
        it(k as DashboardKind),
      ),
    ).map((x) => x.kind)
    expect(sorted).toEqual(['syncFailed', 'orgOver', 'mailNotSent', 'tokenExpiring', 'joinRequests', 'contentSetAside'])
  })
})

describe('the key numbers', () => {
  const base = (): Dashboard => ({
    scope: 'tenant',
    at: '2026-12-01T00:00:00Z',
    attention: { checked: [], items: [] },
  })
  const series = (n: number) => [null, n - 1, n]

  it('are only those of a section the caller has: no capacity, no activity, no server, none', () => {
    expect(tiles(base())).toEqual([])
    const d = base()
    d.activity = {
      days: ['a', 'b', 'c'],
      activePeople: [null, 4, 5],
      edits: [null, 10, 20],
      apiRequests7d: 1,
      mcpRequests7d: 2,
    }
    expect(tiles(d).map((t) => t.slot)).toEqual(['active', 'edits', 'calls'])
    const e = base()
    e.capacity = { limits: [], projection: null, measuredAt: null }
    expect(tiles(e)).toEqual([])
    e.capacity.series = { days: ['a', 'b', 'c'], bytes: series(9e9), spaces: series(4), people: series(7) }
    expect(tiles(e).map((t) => [t.slot, t.value])).toEqual([
      ['people', '7'],
      ['spaces', '4'],
      ['storage', formatBytes(9e9)],
    ])
    // The server's numbers are in its own card: no tile for them, whatever the caller is.
    expect(tiles(e).map((t) => t.slot)).toEqual(['people', 'spaces', 'storage'])
  })

  it('lay out in columns that leave no hole: all in a row where wide, three or fewer on a tablet, two on a phone', () => {
    expect(columns(6)).toContain('@min-[64rem]:grid-cols-6')
    expect(columns(6)).toContain('@min-[40rem]:grid-cols-3')
    expect(columns(3)).toContain('@min-[64rem]:grid-cols-3')
    expect(columns(3)).toContain('@min-[40rem]:grid-cols-3')
    expect(columns(2)).toContain('@min-[64rem]:grid-cols-2')
    expect(columns(2)).toContain('@min-[40rem]:grid-cols-2')
    expect(columns(1)).toContain('@min-[64rem]:grid-cols-1')
    // An odd last tile takes the row on a phone.
    expect(columns(3)).toContain('[&>:last-child:nth-child(odd)]:col-span-2')
  })

  it('show storage against its limit with a bar that is the warning color near it and the critical one over it', () => {
    const d = base()
    d.capacity = {
      limits: [
        { key: 'bytes', used: 9.5e9, limit: 10e9, state: 'near' },
        { key: 'people', used: 12, limit: 10, state: 'over' },
        { key: 'spaces', used: 3, limit: null, state: 'ok' },
      ],
      projection: null,
      measuredAt: null,
    }
    const by = Object.fromEntries(tiles(d).map((t) => [t.slot, t]))
    expect(by.storage.value).toBe(formatBytes(9.5e9))
    expect(by.storage.notes).toEqual([tc.dashboard.numbers.ofLimit(formatBytes(10e9))])
    expect(by.spaces.notes).toEqual([])
    expect(by.storage.meter).toEqual({ pct: 95, state: 'near' })
    expect(by.people.meter).toEqual({ pct: 120, state: 'over' })
    expect(by.spaces.meter).toBeUndefined()
  })

  it('draw the state in words and a color on the page, and are the activity of the last week', async () => {
    await open(
      (id) => `/admin/t/${id}`,
      (d) => {
        homeWithProblems(d)
        const t = d.admin.tenants.find((x) => x.id === acme)!
        t.quota.bytes = 10e9
        t.usage.bytes = 9.4e9
      },
    )
    const tile = q('[data-tile="storage"]')!
    expect(tile.getAttribute('data-state')).toBe('near')
    expect(tile.querySelector('[data-slot="meter-state"]')!.textContent).toBe(tc.dashboard.capacity.near)
    expect(tile.querySelector('[role="meter"] > div')!.className).toContain('bg-warning')
    expect(q('[data-tile="edits"] dd')!.textContent).not.toBe('—')
  })
})

describe('the change of a tile', () => {
  const tn = tc.dashboard.numbers
  const at = (over: Partial<Dashboard>) =>
    Object.fromEntries(
      tiles({ scope: 'site', at: '', attention: { checked: [], items: [] }, ...over }).map((t) => [t.slot, t.notes]),
    )
  const days = Array.from({ length: 30 }, (_, i) => `2026-11-${String(i + 1).padStart(2, '0')}`)
  const none = days.map(() => null)

  it('is over the 30 days, or since the first day that was recorded, and nothing with one day', () => {
    const capacity = (people: (number | null)[]) => ({
      limits: [],
      projection: null,
      measuredAt: null,
      series: { days, people, spaces: none, bytes: none },
    })
    const people = (s: (number | null)[]) => at({ capacity: capacity(s) }).people
    expect(people(days.map((_, i) => 5 + i))).toEqual([tn.month('+29')])
    expect(people(days.map(() => 5))).toEqual([tn.monthSame])
    expect(people(days.map((_, i) => (i < 24 ? null : i < 27 ? 1 : 3)))).toEqual([
      tn.since(absoluteDay(days[24]), '+2'),
    ])
    expect(people(days.map((_, i) => (i < 24 ? null : 3)))).toEqual([tn.sinceSame(absoluteDay(days[24]))])
    expect(people(days.map((_, i) => (i < 29 ? null : 3)))).toEqual([])
  })

  it('of the use is from the same days a week before, only where they were counted', () => {
    const activity = (s: (number | null)[]) =>
      at({ activity: { days, activePeople: s, edits: s, apiRequests7d: 1, mcpRequests7d: 2 } })
    const up = activity(days.map((_, i) => i))
    expect(up.active).toEqual([`${tn.yesterday} · ${tn.sameDay('+7')}`])
    expect(up.edits).toEqual([`${tn.week} · ${tn.weekBefore('+49')}`])
    const young = activity(days.map((_, i) => (i < 25 ? null : i)))
    expect(young.active).toEqual([tn.yesterday])
    expect(young.edits).toEqual([tn.week])
  })

  it('has the month a limit would be reached in, and the pages of an organization with its spaces', () => {
    const notes = at({
      capacity: {
        limits: [
          { key: 'spaces', used: 8, limit: 10, state: 'near' },
          { key: 'pages', used: 1234, limit: null, state: 'ok' },
        ],
        projection: { key: 'spaces', reachOn: '2027-03-01', basisDays: 23 },
        measuredAt: null,
      },
    })
    expect(notes.spaces).toEqual([
      tn.pages((1234).toLocaleString()),
      `${tn.ofLimit('10')} · ${tn.full(monthOf('2027-03-01'))}`,
    ])
  })
})

describe('what is near or over a limit', () => {
  const of = (capacity: Partial<NonNullable<Dashboard['capacity']>>) =>
    marks({
      scope: 'tenant',
      at: '',
      attention: { checked: [], items: [] },
      capacity: { limits: [], projection: null, measuredAt: null, ...capacity },
    })

  it('is the totals without a tile, then the people, each told once', () => {
    const td = tc.dashboard.capacity
    const user = (id: string) => ({ id, username: id, name: '' })
    const got = of({
      limits: [
        { key: 'people', used: 12, limit: 10, state: 'over' },
        { key: 'pages', used: 95, limit: 100, state: 'near' },
      ],
      pinned: { used: 11e9, limit: 10e9 },
      people: {
        count: 2,
        more: false,
        sample: [
          { user: user('a'), tenant: 't', over: ['spaces'], near: ['bytes'] },
          { user: user('b'), tenant: 't', over: [], near: ['pages'] },
        ],
      },
    })
    expect(got.map((r) => [r.key, r.name, r.state])).toEqual([
      ['pages', td.meters.pages, 'near'],
      ['pinned', td.pinned, 'over'],
      ['a:t', 'a', 'over'],
      ['b:t', 'b', 'near'],
    ])
    expect(got[2].text).toBe(`${td.overFor(td.meters.spaces)} · ${td.nearFor(td.meters.bytes)}`)
    expect(got[3].text).toBe(td.meters.pages)
  })

  it('has nothing of what is within its limit or has none', () => {
    expect(
      of({
        limits: [
          { key: 'heldBytes', used: 5, limit: null, state: 'ok' },
          { key: 'assetCache', used: 5, limit: 100, state: 'ok' },
        ],
        pinned: { used: 1, limit: 10 },
        people: { count: 0, more: false, sample: [] },
      }),
    ).toEqual([])
  })
})

describe('the home is not offered', () => {
  it('to a person whose role holds only site keys (it would be empty)', async () => {
    m = await mount(routes, {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          d.auth.users[0].permissions = ['site.status.read', 'site.audit.purge', 'tenant.groups.read']
          d.auth.users[0].siteAdmin = false
        },
      },
      entries: ['/admin'],
    })
    await settle(() => document.querySelector('[data-slot="admin-layout"]') !== null, 'the console')
    expect(document.querySelector('[data-slot="home"]')).toBeNull()
    expect(m.requests.some((r) => r.url.startsWith('/api/admin/dashboard'))).toBe(false)
  })

  it('to a person who holds no key that opens it', async () => {
    m = await mount(routes, {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          d.auth.users[0].permissions = ['tenant.groups.read']
          d.auth.users[0].siteAdmin = false
        },
      },
      entries: ['/admin'],
    })
    await settle(() => document.querySelector('[data-slot="admin-layout"]') !== null, 'the console')
    expect(document.querySelector('[data-slot="home"]')).toBeNull()
    expect(m.requests.some((r) => r.url.startsWith('/api/admin/dashboard'))).toBe(false)
  })
})

describe('the home width', () => {
  it('is in the console column, so very wide windows use the room', async () => {
    await open('/admin')
    expect(document.querySelector('[data-slot="admin-main"]')!.className).toContain(ADMIN_MAX)
  })
})
