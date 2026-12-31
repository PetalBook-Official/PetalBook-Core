// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { act } from 'react'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { seedOrgReports, seedSiteReports } from '@/api/fixtures/data/reports'
import { SidebarProvider } from '@/components/ui/sidebar'
import {
  asPhone,
  chooseChip,
  click,
  installDomShims,
  mount,
  settle,
  type,
  type FxMounted,
  press,
} from '@/testing/harness'
import { hold } from '@/testing/reopen'
import { addPerson } from '@/api/fixtures/data/scenes'
import { addTenant } from '@/testing/adminScene'
import { tc } from '@/i18n/console'
import { adoptCurrentTenantId } from '@/lib/currentTenant'
import { tfl } from '@/i18n/filter'
import { tmo } from '@/i18n/moderation'
import { tra } from '@/i18n/reportsAdmin'
import { reportsAdminEn } from '@/i18n/reportsAdmin/en-US'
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
async function open(
  where: 'site' | 'org',
  scene?: (d: FixtureData) => void,
  delay?: (method: string, url: string) => number | Promise<unknown>,
) {
  m = await mount(routes, {
    signIn: true,
    delay,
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

  const note = () => closer()!.querySelector('textarea')!
  const escapeClose = async () => {
    await press(note(), 'Escape')
    await settle(() => closer() === null, 'the dialog gone')
  }
  const cancelClose = async () => {
    await click([...closer()!.querySelectorAll('button')].find((b) => b.textContent === tra.close.cancel))
    await settle(() => closer() === null, 'the dialog gone')
  }

  it('keeps the note and the actions of a close that was left, and drops them on Cancel', async () => {
    await open('site')
    await openItem('01RPSITE01')
    await startClose()
    await type(note(), 'Half a note')
    await click(action('unpublish_space'))
    await escapeClose()
    await startClose()
    expect(note().value).toBe('Half a note')
    expect(action('unpublish_space')!.checked).toBe(false)
    await cancelClose()
    await startClose()
    expect(note().value).toBe('')
    expect(action('unpublish_space')!.checked).toBe(true)
  })

  it('keeps the note of a withdrawal that was left, and drops it on Cancel or once withdrawn', async () => {
    await open('site')
    await chooseChip('state', tra.filter.closed)
    await settle(() => rowIds().includes('01RPSITE04'), 'the closed')
    await openItem('01RPSITE04')
    const box = () => q('[data-slot="report-withdraw"]')
    const start = async () => {
      await click(inDetail(tra.detail.withdraw))
      await settle(() => box() !== null, 'the question')
    }
    const press1 = async (label: string) => {
      await click([...box()!.querySelectorAll('button')].find((b) => b.textContent === label))
      await settle(() => box() === null, 'the question gone')
    }
    const text = () => box()!.querySelector('textarea')!
    await start()
    await type(text(), 'Wrong call')
    await press(text(), 'Escape')
    await settle(() => box() === null, 'the question gone')
    await start()
    expect(text().value).toBe('Wrong call')
    await press1(tra.close.cancel)
    await start()
    expect(text().value).toBe('')
    await type(text(), 'Wrong call')
    await press1(tra.detail.withdrawConfirm)
    await settle(() => stored('01RPSITE04').outcome!.overturned !== null, 'withdrawn')
  })

  it('does not close while a close is on its way', async () => {
    const held = hold('POST', /reports\/close/)
    await open('site', undefined, held.delay)
    await openItem('01RPSITE01')
    await startClose()
    await type(note(), 'A false prize draw.')
    await submit()
    const cancel = () => [...closer()!.querySelectorAll('button')].find((b) => b.textContent === tra.close.cancel)!
    await settle(() => cancel().disabled, 'on its way')
    await press(note(), 'Escape')
    expect(closer()).not.toBeNull()
    await held.release()
    await settle(() => closer() === null, 'closed once done')
  })

  it('does not close while a withdrawal is on its way, and drops its note once withdrawn', async () => {
    const held = hold('PATCH', /reports\//)
    await open('site', undefined, held.delay)
    await chooseChip('state', tra.filter.closed)
    await settle(() => rowIds().includes('01RPSITE04'), 'the closed')
    await openItem('01RPSITE04')
    const outcome = structuredClone(stored('01RPSITE04').outcome!)
    const box = () => q('[data-slot="report-withdraw"]')
    const inBox = (label: string) => [...box()!.querySelectorAll('button')].find((b) => b.textContent === label)!
    const text = () => box()!.querySelector('textarea')!
    await click(inDetail(tra.detail.withdraw))
    await settle(() => box() !== null, 'the question')
    await type(text(), 'Wrong call')
    await click(inBox(tra.detail.withdrawConfirm))
    await settle(() => inBox(tra.close.cancel).disabled, 'on its way')
    await press(text(), 'Escape')
    expect(box()).not.toBeNull()
    await held.release()
    await settle(() => box() === null, 'withdrawn')
    // The decision stands again, so that the question can be asked a second time.
    stored('01RPSITE04').outcome = outcome
    await act(async () => void (await m!.qc.invalidateQueries()))
    await settle(() => inDetail(tra.detail.withdraw) !== undefined, 'the button again')
    await click(inDetail(tra.detail.withdraw))
    await settle(() => box() !== null, 'the question')
    expect(text().value).toBe('')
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

  it('keeps the selection when the dialog is left, and what is still open after closing', async () => {
    await open('site')
    const box = (id: string) =>
      q<HTMLInputElement>(`[data-slot="report-row"][data-report="${id}"] input[type="checkbox"]`)
    for (const id of ['01RPSITE01', '01RPSITE03']) await click(box(id))
    const start = async () => {
      await click(
        [...q('[data-slot="bulk-bar"]')!.querySelectorAll('button')].find((b) => b.textContent === tra.bulk.close),
      )
      await settle(() => closer()?.querySelector('form') != null, 'the close dialog')
    }
    await start()
    await click([...closer()!.querySelectorAll('button')].find((b) => b.textContent === tra.close.cancel))
    await settle(() => closer() === null, 'the dialog gone')
    expect(box('01RPSITE01')!.checked && box('01RPSITE03')!.checked).toBe(true)
    m!.fx.reply('POST', '/api/admin/reports/close', {
      results: [{ id: '01RPSITE01' }, { id: '01RPSITE03', error: 'forbidden', action: 'warn' }],
    })
    await start()
    await submit()
    await settle(() => q('[data-failed="01RPSITE03"]') !== null, 'the refusal')
    await click([...closer()!.querySelectorAll('button')].find((b) => b.textContent === tra.close.dismiss))
    await settle(() => closer() === null, 'the dialog gone')
    expect(box('01RPSITE03')!.checked).toBe(true)
    expect(q('[data-slot="bulk-bar"]')!.textContent).toContain(tra.bulk.selected(1))
  })

  it('does not read the reports again that it has just closed', async () => {
    await open('site')
    for (const id of ['01RPSITE01', '01RPSITE03'])
      await click(q(`[data-slot="report-row"][data-report="${id}"] input[type="checkbox"]`))
    await click(
      [...q('[data-slot="bulk-bar"]')!.querySelectorAll('button')].find((b) => b.textContent === tra.bulk.close),
    )
    await settle(() => closer()?.querySelector('form') != null, 'the close dialog')
    await submit()
    await settle(() => closer() === null, 'the dialog gone')
    const reads = m!.requests.filter((r) => r.method === 'GET' && /\/reports\/01RPSITE0\d$/.test(r.url))
    expect(reads).toHaveLength(2)
  })

  it('names a person by username where the report gives nobody to choose', async () => {
    await open('site', (d) => {
      const r = d.admin.reports.items.find((x) => x.id === '01RPSITE02')!
      r.owners = []
      addPerson(d, 'tang2')
      addPerson(d, 'tang')
    })
    await openItem('01RPSITE02')
    await startClose()
    await click(action('disable_account'))
    await type(closer()!.querySelector('textarea')!, 'Note.')
    const field = () => closer()!.querySelector<HTMLInputElement>('input[type="text"]')!
    await submit()
    expect(closer()!.textContent).toContain(tra.close.usernameRequired)
    await type(field(), 'tan')
    await submit()
    await settle(() => closer()!.textContent!.includes(tra.close.usernameUnknown), 'no such account')
    expect(posts()).toHaveLength(0)
    await type(field(), ' Tang ')
    await submit()
    await settle(() => posts().length === 1, 'the close')
    expect(JSON.parse(posts()[0]!.body!).person).toBe(m!.fx.data.auth.users.find((u) => u.username === 'tang')!.id)
  })

  it('sends a confirmed close for the organization it was confirmed in, however the tab moves meanwhile', async () => {
    restore = () => adoptCurrentTenantId(null)
    await open('site', (d) => void addPerson(d, 'tang'))
    await openItem('01RPSITE02')
    await startClose()
    await click(action('disable_account'))
    await type(closer()!.querySelector('textarea')!, 'Note.')
    await type(closer()!.querySelector('select')!, 'other')
    await type(closer()!.querySelector<HTMLInputElement>('input[type="text"]')!, 'tang')
    adoptCurrentTenantId('T1')
    const real = globalThis.fetch
    const asked: (string | null)[] = []
    globalThis.fetch = async (input, init) => {
      const url = String(input)
      if (url.startsWith('/api/users?') || url.startsWith('/api/admin/reports/close'))
        asked.push(new Headers(init?.headers).get('x-petalbook-tenant'))
      // The tab moves to another organization while the name is looked up.
      if (url.startsWith('/api/users?')) adoptCurrentTenantId('T2')
      return real(input, init)
    }
    await submit()
    await settle(() => asked.length === 2, 'the close')
    globalThis.fetch = real
    expect(asked).toEqual(['T1', 'T1'])
  })

  it('offers somebody else than the owners too', async () => {
    await open('site', (d) => void addPerson(d, 'tang'))
    await openItem('01RPSITE02')
    await startClose()
    await click(action('disable_account'))
    await type(closer()!.querySelector('textarea')!, 'Note.')
    await type(closer()!.querySelector('select')!, 'other')
    await type(closer()!.querySelector<HTMLInputElement>('input[type="text"]')!, 'tang')
    await submit()
    await settle(() => posts().length === 1, 'the close')
    expect(JSON.parse(posts()[0]!.body!).person).toBe(m!.fx.data.auth.users.find((u) => u.username === 'tang')!.id)
  })

  it('does not take an action about one person on the reports of another', async () => {
    const mixed = async (two: boolean) => {
      await open('site', (d) => {
        const items = d.admin.reports.items
        const person = items.find((r) => r.id === '01RPSITE03')!
        if (two)
          items.push({ ...person, id: '01RPSITE09', person: { id: 'user-other', username: 'other', name: 'Other' } })
      })
      for (const id of ['01RPSITE01', '01RPSITE03', ...(two ? ['01RPSITE09'] : [])])
        await click(q(`[data-slot="report-row"][data-report="${id}"] input[type="checkbox"]`))
      await click(
        [...q('[data-slot="bulk-bar"]')!.querySelectorAll('button')].find((b) => b.textContent === tra.bulk.close),
      )
      await settle(() => closer()?.querySelector('form') != null, 'the close dialog')
    }
    await mixed(true)
    expect(offered()).toEqual(['warn'])
    expect(closer()!.textContent).toContain(tra.close.mixedPeople)
    await m!.unmount()
    // One person: nobody else can be chosen.
    await mixed(false)
    await click(action('disable_account'))
    const options = [...closer()!.querySelectorAll('select option')].map((o) => (o as HTMLOptionElement).value)
    expect(options).toEqual([stored('01RPSITE03').person!.id])
  })

  for (const phone of [false, true])
    it(`says ${phone ? 'on a card' : 'in the table'} where a thing is, and shows all reports of one space`, async () => {
      if (phone) restore = asPhone()
      await open('site', (d) => {
        const items = d.admin.reports.items
        const spam = items.find((r) => r.id === '01RPSITE01')!
        items.push({ ...spam, id: '01RPSITE08', title: 'Win a car', url: '/p/daily-deals/win-a-car' })
      })
      const row = (id: string) => q(`[data-slot="report-row"][data-report="${id}"]`)!
      expect(row('01RPSITE01').textContent).toContain('/p/daily-deals/win-a-phone-today')
      expect(row('01RPSITE02').textContent).toContain('夏令营志愿者')
      expect(row('01RPSITE03').textContent).toContain('victor88')
      await click(row('01RPSITE01').querySelector(phone ? 'button' : 'button:not([role="checkbox"])'))
      await settle(() => detail() !== null, 'the detail')
      await click(inDetail(tra.detail.allOfSpace))
      await settle(() => rowIds().length === 2, 'the space’s')
      expect(rowIds().sort()).toEqual(['01RPSITE01', '01RPSITE08'])
      expect(m!.requests.some((r) => r.url.includes('space=01SPDEALS1'))).toBe(true)
      const only = q('[data-slot="reports-only"]')!
      expect(only.textContent).toContain('/p/daily-deals/')
      await click(only.querySelector('button'))
      await settle(() => rowIds().length === 4, 'all again')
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

  it('does not call a report open that somebody else has closed', async () => {
    expect(reportsAdminEn.close.refused).not.toMatch(/open/)
    await open('site')
    m!.fx.reply('POST', '/api/admin/reports/close', { results: [{ id: '01RPSITE03', error: 'conflict' }] })
    await openItem('01RPSITE03')
    await startClose()
    await submit()
    await settle(() => q('[data-failed="01RPSITE03"]') !== null, 'the refusal')
    expect(q('[data-slot="report-results"]')!.textContent).toContain('无法处理以下举报')
  })

  it('has a title to tap that nothing clips', async () => {
    await open('site')
    const title = q('[data-slot="report-row"][data-report="01RPSITE01"] button:not([role="checkbox"])')!
    // The cell clips what reaches out of it, so the button itself is as high as a finger needs.
    expect(title.classList.contains('pointer-coarse:min-h-11')).toBe(true)
    expect(title.classList.contains('truncate')).toBe(false)
    expect(title.querySelector('.truncate')?.textContent).toBe(stored('01RPSITE01').title)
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

  it('shows the icon a space had', async () => {
    await open('org')
    await openItem(`${tenant}RP2`)
    await settle(() => q('[data-slot="report-facts"]') !== null, 'the facts')
    expect(q('[data-slot="report-facts"]')!.textContent).toContain(tra.detail.icon)
    expect(q('[data-slot="report-facts"]')!.textContent).toContain('gift')
  })
})

describe('a report the word filter opened', () => {
  it('says the filter made it', async () => {
    await open('site', (d) => {
      const one = structuredClone(d.admin.reports.items.find((x) => x.id === '01RPSITE01')!)
      one.entries = [{ user: null, category: 'other', filter: true, text: 'zzflag', at: Date.now() }]
      d.admin.reports.items.splice(0, d.admin.reports.items.length, one)
    })
    await openItem('01RPSITE01')
    expect(q('[data-slot="report-entries"]')!.textContent).toContain(tfl.words.reporter)
    expect(q('[data-slot="report-entries"]')!.textContent).toContain('zzflag')
  })
})
