// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { seedOrgReports, seedSiteReports } from '@/api/fixtures/data/reports'
import { SidebarProvider } from '@/components/ui/sidebar'
import { asPhone, chooseChip, click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { addTenant } from '@/testing/adminScene'
import { tc } from '@/i18n/console'
import { tmo } from '@/i18n/moderation'
import { tra } from '@/i18n/reportsAdmin'
import { AdminGate } from './AdminGate'

// The console's Reports page (docs/api.md, "Reports and content rules"): the list, one report with its copies, closing
// one or several, holding and withdrawing, at the site and in an organization.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
let restore: (() => void) | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  restore?.()
  restore = undefined
})

const routes = (
  <SidebarProvider>
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
      <Route path="*" element={<div>elsewhere</div>} />
    </Routes>
  </SidebarProvider>
)

let tenant = ''
async function open(where: 'site' | 'org', scene?: (d: FixtureData) => void) {
  m = await mount(routes, {
    signIn: true,
    fixtures: {
      mode: 'accounts',
      empty: true,
      data: (d) => {
        d.features['features.tenancy'] = true
        const t = addTenant(d, 'acme', 'Acme')
        tenant = t.id
        d.admin.scopeTenants.push(tenant)
        seedSiteReports(d.admin.reports.items, Date.now())
        seedOrgReports(d.admin.reports.items, t, Date.now())
        scene?.(d)
      },
    },
    entries: () => [where === 'site' ? '/admin/reports' : `/admin/t/${tenant}/reports`],
  })
  await settle(
    () => document.querySelector('[data-slot="report-row"], [data-slot="reports-empty"]') !== null,
    'the list',
  )
}

const q = <E extends Element = HTMLElement>(s: string) => document.querySelector<E>(s)
const rowIds = () =>
  [...document.querySelectorAll<HTMLElement>('[data-slot="report-row"]')].map((r) => r.dataset.report)
const detail = () => q('[data-slot="report-detail"]:has([data-report-state])')
const closer = () => q('[data-slot="report-close"]')
const openItem = async (id: string) => {
  await click(q(`[data-slot="report-row"][data-report="${id}"] button:not([role="checkbox"])`))
  await settle(() => detail() !== null, 'the detail')
}
const inDetail = (label: string) => [...detail()!.querySelectorAll('button')].find((b) => b.textContent === label)
const startClose = async () => {
  await click(inDetail(tra.detail.close))
  await settle(() => closer()?.querySelector('form') != null, 'the close dialog')
}
const action = (a: string) => closer()!.querySelector<HTMLInputElement>(`input[data-action="${a}"]`)
const offered = () =>
  [...closer()!.querySelectorAll<HTMLInputElement>('input[data-action]')].map((i) => i.dataset.action)
const submit = () => click(closer()!.querySelector('button[type="submit"]'))
const posts = () => m!.requests.filter((r) => r.method === 'POST' && r.url.startsWith('/api/admin/reports/close'))
const stored = (id: string) => m!.fx.data.admin.reports.items.find((r) => r.id === id)!

describe('the Reports page of the site’s console', () => {
  it('is in the sidebar with the overdue count, and lists the open ones by due time', async () => {
    await open('site')
    expect(rowIds()).toEqual(['01RPSITE01', '01RPSITE02', '01RPSITE03'])
    expect(q('[data-slot="reports-overdue"]')!.textContent).toBe(tra.overdue(2, 100))
    expect(q('[data-slot="nav-badge"]')!.title).toBe(tc.overdueReports(2, 100))
    expect(q(`[data-slot="report-row"][data-report="01RPSITE01"]`)!.textContent).toContain(tra.badge.overdue)
  })

  it('shows the closed ones with the other filter, with their marks', async () => {
    await open('site')
    await chooseChip('state', tra.filter.closed)
    await settle(() => rowIds().includes('01RPSITE04'), 'the closed')
    const row = (id: string) => q(`[data-slot="report-row"][data-report="${id}"]`)!.textContent!
    expect(row('01RPSITE04')).toContain(tra.badge.held)
    expect(row('01RPSITE05')).toContain(tra.badge.noAction)
    expect(row('01RPSITE06')).toContain(tra.badge.overturned)
  })

  for (const phone of [false, true])
    it(`opens a report ${phone ? 'from a card on a phone' : 'from the table'}, a public page’s copy in a sandboxed frame`, async () => {
      if (phone) restore = asPhone()
      await open('site')
      expect(q('table') === null).toBe(phone)
      if (phone) await click(q('[data-slot="report-row"][data-report="01RPSITE01"] button'))
      else await openItem('01RPSITE01')
      await settle(() => detail() !== null, 'the detail')
      const frame = q<HTMLIFrameElement>('[data-slot="report-frame"]')!
      expect(frame.getAttribute('sandbox')).toBe('')
      // A page with dark colors of its own must not be drawn on the frame's white: with a scheme of its own on the
      // element, the browser paints the page's background whatever the page's scheme is.
      expect(frame.className).toContain('[color-scheme:light]')
      expect(frame.getAttribute('src')).toContain('/api/admin/reports/01RPSITE01/copies/2')
      expect(q('[data-slot="report-entries"]')!.textContent).toContain('Ada Lovelace')
    })

  it('loads no image of a copy until it is asked for, and says which file was not kept', async () => {
    await open('site')
    await openItem('01RPSITE02')
    expect(detail()!.querySelector('img')).toBeNull()
    expect(q('[data-slot="report-files"]')!.textContent).toContain(tra.detail.notKept)
    await click(inDetail(tra.detail.showImages))
    expect(q('[data-slot="report-images"]')!.querySelectorAll('img')).toHaveLength(1)
  })

  it('chooses the takedown for a public page, asks for a note, and closes', async () => {
    await open('site')
    await openItem('01RPSITE01')
    await startClose()
    expect(action('unpublish_space')!.checked).toBe(true)
    await submit()
    expect(closer()!.textContent).toContain(tra.close.noteRequired)
    expect(posts()).toHaveLength(0)
    await type(closer()!.querySelector('textarea')!, 'A false prize draw.')
    await submit()
    await settle(() => stored('01RPSITE01').state === 'closed', 'closed')
    expect(JSON.parse(posts()[0]!.body!)).toEqual({
      ids: ['01RPSITE01'],
      actions: ['unpublish_space'],
      note: 'A false prize draw.',
    })
    await settle(() => closer() === null, 'the dialog gone')
  })

  it('chooses nothing for a person, and says the new username when the profile is cleared', async () => {
    await open('site')
    await openItem('01RPSITE03')
    await startClose()
    expect(offered()).toEqual(['warn', 'clear_profile', 'disable_account'])
    expect(closer()!.querySelectorAll('input:checked')).toHaveLength(0)
    await click(action('clear_profile'))
    await type(closer()!.querySelector('textarea')!, 'An insulting name.')
    await submit()
    await settle(() => q('[data-slot="report-results"]') !== null, 'the result')
    expect(q('[data-slot="report-results"]')!.textContent).toMatch(/user-/)
  })

  it('asks who, for an action about a person on a report of a page or a space', async () => {
    await open('site')
    await openItem('01RPSITE02')
    await startClose()
    await click(action('disable_account'))
    await type(closer()!.querySelector('textarea')!, 'Note.')
    await submit()
    expect(closer()!.textContent).toContain(tra.close.personRequired)
    await type(closer()!.querySelector('select')!, 'user-grace')
    await submit()
    await settle(() => posts().length === 1, 'the close')
    expect(JSON.parse(posts()[0]!.body!).person).toBe('user-grace')
  })

  it('closes several at once, offering only what fits all of them', async () => {
    await open('site')
    for (const id of ['01RPSITE01', '01RPSITE03'])
      await click(q(`[data-slot="report-row"][data-report="${id}"] input[type="checkbox"]`))
    const bar = () => q('[data-slot="bulk-bar"]')!
    await click([...bar().querySelectorAll('button')].find((b) => b.textContent === tra.bulk.close))
    await settle(() => closer()?.querySelector('form') != null, 'the close dialog')
    expect(offered()).toEqual(['warn', 'clear_profile', 'disable_account'])
    await submit()
    await settle(() => stored('01RPSITE01').state === 'closed' && stored('01RPSITE03').state === 'closed', 'both')
    expect(stored('01RPSITE01').outcome!.actions).toEqual([])
  })

  it('lists what was refused, report by report, and leaves those open', async () => {
    await open('site')
    m!.fx.reply('POST', '/api/admin/reports/close', {
      results: [{ id: '01RPSITE03', error: 'forbidden', action: 'warn' }],
    })
    await openItem('01RPSITE03')
    await startClose()
    await click(action('warn'))
    await type(closer()!.querySelector('textarea')!, 'Note.')
    await submit()
    await settle(() => q('[data-failed="01RPSITE03"]') !== null, 'the refusal')
    expect(q('[data-failed]')!.textContent).toContain(
      tra.close.failedAction(tra.actions.warn, tra.close.errors.forbidden),
    )
  })

  it('holds and releases', async () => {
    await open('site')
    await openItem('01RPSITE01')
    await click(inDetail(tra.detail.hold))
    await settle(() => stored('01RPSITE01').held && inDetail(tra.detail.release) !== undefined, 'held')
    await click(inDetail(tra.detail.release))
    await settle(() => !stored('01RPSITE01').held, 'released')
  })

  it('withdraws a decision with an optional note', async () => {
    await open('site')
    await chooseChip('state', tra.filter.closed)
    await settle(() => rowIds().includes('01RPSITE04'), 'the closed')
    await openItem('01RPSITE04')
    expect(q('[data-slot="report-outcome"]')!.textContent).toContain(tra.actions.unpublish_space)
    await click(inDetail(tra.detail.withdraw))
    await settle(() => q('[data-slot="report-withdraw"]') !== null, 'the question')
    await click(
      [...q('[data-slot="report-withdraw"]')!.querySelectorAll('button')].find(
        (b) => b.textContent === tra.detail.withdrawConfirm,
      ),
    )
    await settle(() => stored('01RPSITE04').outcome!.overturned !== null, 'withdrawn')
  })

  it('says when there is nothing', async () => {
    await open('site', (d) => void (d.admin.reports.items = []))
    expect(q('[data-slot="reports-empty"]')!.textContent).toBe(tra.empty.open)
    expect(q('[data-slot="nav-badge"]')).toBeNull()
  })
})

describe('the Reports page of an organization', () => {
  it('lists only its own, and shows a page’s text as plain text', async () => {
    await open('org')
    expect(rowIds()).toHaveLength(2)
    await openItem(`${tenant}RP1`)
    await settle(() => q('[data-slot="report-text"]') !== null, 'the text')
    expect(q('[data-slot="report-text"]')!.textContent).toContain('<script>alert("xss")</script>')
    expect(q('[data-slot="report-text"]')!.querySelector('img, script')).toBeNull()
    expect(q('[data-slot="report-entries"]')!.textContent).toContain(tra.detail.noText)
    await startClose()
    expect(offered()).toContain('suspend_member')
    expect(offered()).not.toContain('disable_account')
    expect(detail()!.textContent).toContain(tmo.kinds.page)
  })
})
