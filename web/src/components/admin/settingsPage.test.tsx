// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Link, Route, Routes, useNavigate } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { newDomain } from '@/api/fixtures/routes/admin'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tdom } from '@/i18n/domains'
import { tc } from '@/i18n/console'
import { tt } from '@/i18n/tenants'
import { click, installDomShims, locationText, mount, settle, type, type FxMounted } from '@/testing/harness'
import { answer, question } from '@/testing/question'
import { addTenant, setSite, setting, tenancyOn } from '@/testing/adminScene'
import { openGroup, pickRule, pressSave, ruleRadios, saveBar, savePage, openRows } from '@/testing/settingsPage'
import { AdminGate } from './AdminGate'
import type { TenantSetting } from '@/api/types'
import { nothingToChoose } from './SettingsPanel'
import { GROUP_IDS, type SettingGroupId, groupOfCategory, groupOfKey } from './settings/categories'

// The Settings page saves as one: a changed row is marked and can be undone, one bar at the bottom counts the changes
// and saves them all (a request for each, no batch), a row the server refuses keeps what was typed, and leaving with
// changes asks first. The groups are a directory beside the rows.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  vi.restoreAllMocks()
  await m?.unmount()
  m = undefined
})

const ts = tt.settings
const LEAVE = { title: ts.leaveUnsaved.title(1) }
function BackButton() {
  const go = useNavigate()
  return (
    <button data-slot="back" onClick={() => void go(-1)}>
      back
    </button>
  )
}
const names = ts.names
const routes = (
  <SidebarProvider>
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
      <Route path="*" element={<div>elsewhere</div>} />
    </Routes>
  </SidebarProvider>
)
const row = (key: string, layer = 0) =>
  document.querySelectorAll<HTMLElement>(`[data-slot="setting-row"][data-key="${key}"]`)[layer]
const approvalSwitch = () => row('registration.approval').querySelector<HTMLElement>('[role="switch"]')!
const perHour = () =>
  row('registration.perHour').querySelector<HTMLInputElement>(`input[aria-label="${names['registration.perHour']}"]`)!
const tenantPuts = () =>
  m!.requests.filter(
    (r) => r.method === 'PUT' && r.url.startsWith('/api/admin/tenants/') && r.url.includes('/settings/'),
  )
// The server's settings change under the page (another administrator, another tab), and the page reads them again.
async function changedOnServer(change: (d: FixtureData) => void) {
  change(m!.fx.data)
  await act(async () => {
    await m!.qc.invalidateQueries({ queryKey: ['admin', 'settings'] })
  })
}
const puts = () => m!.requests.filter((r) => r.method === 'PUT' && r.url.startsWith('/api/admin/settings/'))

// The organization whose layer the page shows under the site's: the default organization, the signed-in
// administrator's own, has none (it follows the site's), so one is picked.
const ORG = '01TNOURSXX'
async function open(
  scene?: (d: FixtureData) => void,
  delay?: (method: string, url: string) => number,
  path = '/admin/settings/people',
) {
  m = await mount(routes, {
    signIn: true,
    fixtures: {
      mode: 'accounts',
      data: (d) => {
        addTenant(d, 'ours', 'Ours')
        scene?.(d)
      },
    },
    entries: () => [`${path}${path.includes('?') ? '&' : '?'}tenant=${ORG}`],
    delay,
  })
  await settle(() => document.querySelectorAll('[data-slot="setting-layer"]').length >= 2, 'both layers')
  await openRows()
}

describe('a page that saves as one', () => {
  it('shows no save bar until a row is changed, then marks the row and counts it', async () => {
    await open()
    expect(saveBar()).toBeNull()
    expect(row('registration.approval').hasAttribute('data-changed')).toBe(false)
    await click(approvalSwitch())
    expect(saveBar()!.textContent).toContain(ts.unsaved(1))
    const changed = row('registration.approval')
    expect(changed.hasAttribute('data-changed')).toBe(true)
    // Said in words, not by color alone.
    expect(changed.querySelector('[data-slot="changed-mark"]')!.textContent).toBe(ts.changed)
    // A row has no Save button of its own on this page.
    expect([...changed.querySelectorAll('button')].some((b) => b.textContent?.trim() === ts.save)).toBe(false)
    await type(perHour(), '40')
    expect(saveBar()!.textContent).toContain(ts.unsaved(2))
    expect(document.documentElement.hasAttribute('data-floating-bar')).toBe(true)
    // The count is said once: by the status, not again as the name of the bar.
    expect(saveBar()!.hasAttribute('aria-label')).toBe(false)
    expect(saveBar()!.querySelectorAll('[role="status"]')).toHaveLength(1)
  })

  it('undoes one row, or every row with Discard, and the bar goes away', async () => {
    await open()
    await click(approvalSwitch())
    await type(perHour(), '40')
    await click(row('registration.approval').querySelector(`[aria-label="${ts.undo(names['registration.approval'])}"]`))
    expect(approvalSwitch().getAttribute('aria-checked')).toBe('false')
    expect(saveBar()!.textContent).toContain(ts.unsaved(1))
    await type(perHour(), '41')
    await click(saveBar()!.querySelector('[data-slot="save-bar-discard"]'))
    expect(saveBar()).toBeNull()
    expect(perHour().value).toBe('50')
    expect(document.documentElement.hasAttribute('data-floating-bar')).toBe(false)
    expect(puts()).toHaveLength(0)
  })

  it('sends one request for each changed row, only for those, and shows a summary', async () => {
    await open()
    await click(approvalSwitch())
    await type(perHour(), '40')
    await savePage()
    expect(saveBar()).toBeNull()
    expect(puts().map((r) => [r.url.slice('/api/admin/settings/'.length), JSON.parse(r.body!)])).toEqual([
      ['registration.perHour', { value: 40 }],
      ['registration.approval', { value: true }],
    ])
    await settle(() => document.body.textContent!.includes(ts.savedCount(2)), 'the summary')
  })

  it('keeps a row the server refuses as it was typed, with its error, and saves the others', async () => {
    await open()
    m!.fx.fail('PUT', '/api/admin/settings/registration.perHour', 400, { code: 'invalid' })
    await click(approvalSwitch())
    await type(perHour(), '80')
    await savePage()
    // The refused row stays changed with what was typed and says why; the other went through.
    expect(saveBar()!.textContent).toContain(ts.unsaved(1))
    expect(perHour().value).toBe('80')
    expect(row('registration.perHour').textContent).toContain(ts.errors.invalid)
    expect(row('registration.perHour').hasAttribute('data-changed')).toBe(true)
    expect(row('registration.approval').hasAttribute('data-changed')).toBe(false)
    expect(puts()).toHaveLength(2)
    await settle(() => document.body.textContent!.includes(ts.savedSome(1, 1)), 'the summary')
    // The first row that needs attention takes the focus.
    await settle(() => document.activeElement === row('registration.perHour'), 'the focus')
    await openRows()
  })

  it('asks for the confirmation of a feature in use after the others are saved, and keeps the row when it is declined', async () => {
    await open(
      (d) => {
        tenancyOn(d)
        d.admin.siteHost = 'notes.example.test'
        const id = addTenant(d, 'acme', 'Acme').id
        d.admin.domains[id] = [{ ...newDomain('acme.example', 'x', 'x'), state: 'verified', verifiedAt: 'x' }]
      },
      undefined,
      '/admin/settings/features',
    )
    await click(row('features.domains').querySelector('[role="switch"]'))
    await click(row('features.feedback').querySelector('[role="switch"]'))
    await pressSave()
    const dlg = () => document.querySelector<HTMLElement>('[role="dialog"]')
    await settle(() => dlg()?.querySelector('[data-slot="plan-line"]') != null, 'the preview')
    // The row without a question was sent first.
    expect(puts().map((r) => r.url.slice('/api/admin/settings/'.length))).toContain('features.feedback')
    const cancel = [...dlg()!.querySelectorAll('button')].find((b) => b.textContent === tdom.capability.cancel)!
    await click(cancel)
    await settle(() => !saveBar()?.querySelector<HTMLButtonElement>('[data-slot="save-bar-save"]')!.disabled, 'saved')
    expect(saveBar()!.textContent).toContain(ts.unsaved(1))
    expect(row('features.domains').hasAttribute('data-changed')).toBe(true)
  })
})

describe('a change kept by the page, not by the row', () => {
  it('sends what each row had when Save was pressed, even when a row is drawn anew by an earlier request', async () => {
    // The site's requests change what the tenant's rows show, so the tenant's row is drawn again before its turn.
    await open(undefined, (method, url) =>
      method === 'PUT' && url === '/api/admin/settings/registration.approval' ? 100 : 0,
    )
    await type(perHour(), '40')
    await click(approvalSwitch())
    const tenantRow = row('registration.perHour', 1)
    await click(tenantRow.querySelector(`[role="switch"][aria-label="${names['registration.perHour']}: ${ts.follow}"]`))
    await type(
      row('registration.perHour', 1).querySelector<HTMLInputElement>(
        `input[aria-label="${names['registration.perHour']}"]`,
      )!,
      '33',
    )
    expect(saveBar()!.textContent).toContain(ts.unsaved(3))
    await savePage()
    expect(puts().map((r) => JSON.parse(r.body!))).toEqual([{ value: 40 }, { value: true }])
    expect(tenantPuts().map((r) => JSON.parse(r.body!))).toEqual([{ value: 33 }])
    expect(saveBar()).toBeNull()
    await settle(() => document.body.textContent!.includes(ts.savedCount(3)), 'the summary')
  })

  it('keeps an unsaved change when the server value of the row changes under it', async () => {
    await open()
    await type(perHour(), '40')
    await changedOnServer((d) => setSite(d, 'registration.perHour', 45))
    // The tenant's layer shows the site's new value: the page has read the settings again.
    await settle(() => row('registration.perHour', 1).textContent!.length > 0 && perHour() !== null, 'read again')
    await openRows()
    await settle(() => m!.requests.filter((r) => r.url === '/api/admin/settings').length >= 2, 'the refetch')
    expect(perHour().value).toBe('40')
    expect(row('registration.perHour').hasAttribute('data-changed')).toBe(true)
    expect(saveBar()!.textContent).toContain(ts.unsaved(1))
    await savePage()
    expect(puts().map((r) => JSON.parse(r.body!))).toEqual([{ value: 40 }])
  })

  it('drops a change the server has come to, so that it does not come back once the server moves on', async () => {
    await open()
    await type(perHour(), '40')
    // Another administrator saves the same value: the row is no longer changed.
    await changedOnServer((d) => setSite(d, 'registration.perHour', 40))
    await settle(() => !row('registration.perHour').hasAttribute('data-changed'), 'the row clean')
    await openRows()
    // Then someone saves another: the row shows it, with nothing to send.
    await changedOnServer((d) => setSite(d, 'registration.perHour', 55))
    await settle(() => perHour().value === '55', 'the new value')
    expect(row('registration.perHour').hasAttribute('data-changed')).toBe(false)
    expect(saveBar()).toBeNull()
  })

  it('does not let a row be undone while the page saves', async () => {
    await open(undefined, (method, url) =>
      method === 'PUT' && url === '/api/admin/settings/registration.perHour' ? 100 : 0,
    )
    await type(perHour(), '40')
    await click(approvalSwitch())
    await pressSave()
    const undo = row('registration.approval').querySelector<HTMLButtonElement>('[data-slot="undo-row"]')!
    expect(undo.disabled).toBe(true)
    await settle(() => saveBar() === null, 'saved')
  })

  it('keeps the confirmation of a feature in use open when its row is drawn anew, and ends the save on cancel', async () => {
    await open(
      (d) => {
        tenancyOn(d)
        d.admin.siteHost = 'notes.example.test'
        const id = addTenant(d, 'acme', 'Acme').id
        d.admin.domains[id] = [{ ...newDomain('acme.example', 'x', 'x'), state: 'verified', verifiedAt: 'x' }]
      },
      undefined,
      '/admin/settings/features',
    )
    await click(row('features.domains').querySelector('[role="switch"]'))
    await pressSave()
    const dlg = () => document.querySelector<HTMLElement>('[role="dialog"]')
    await settle(() => dlg()?.querySelector('[data-slot="plan-line"]') != null, 'the preview')
    // Its rule changes on the server while the question is open: the row is drawn again.
    await changedOnServer((d) => {
      setting(d, 'features.domains').site.lower = { mode: 'lock' }
    })
    await settle(
      () =>
        ruleRadios(row('features.domains'))
          .find((r) => r.dataset.value === 'lock')
          ?.getAttribute('aria-checked') === 'true',
      'the row drawn anew',
    )
    await openRows()
    expect(dlg()).not.toBeNull()
    const cancel = [...dlg()!.querySelectorAll('button')].find((b) => b.textContent === tdom.capability.cancel)!
    await click(cancel)
    await settle(() => !saveBar()?.querySelector<HTMLButtonElement>('[data-slot="save-bar-save"]')!.disabled, 'saved')
    expect(saveBar()!.querySelector<HTMLButtonElement>('[data-slot="save-bar-discard"]')!.disabled).toBe(false)
    expect(row('features.domains').hasAttribute('data-changed')).toBe(true)
  })
})

describe('leaving with changes', () => {
  async function openRouted() {
    m = await mount(null, {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: ['/admin/settings/people'],
      routes: [
        {
          path: '/admin/*',
          element: (
            <SidebarProvider>
              <AdminGate />
              <Link to="/elsewhere">leave</Link>
            </SidebarProvider>
          ),
        },
        { path: '/elsewhere', element: <div>elsewhere</div> },
      ],
    })
    // The site's layer alone: the default organization, the administrator's own, has none (it follows the site's).
    await settle(() => row('registration.perHour') !== undefined, "the site's layer")
    await openRows()
  }
  const leave = () => [...document.querySelectorAll('a')].find((a) => a.textContent === 'leave')!

  it('asks before going elsewhere in the app, and stays if the answer is no', async () => {
    await openRouted()
    await click(approvalSwitch())
    await click(leave())
    await answer(LEAVE, 'keep')
    expect(locationText()).toBe('/admin/settings/people')
    expect(saveBar()).not.toBeNull()
    await click(leave())
    await answer(LEAVE, 'discard')
    await settle(() => locationText() === '/elsewhere', 'gone')
  })

  it('asks before another tab of the settings, and stays if the answer is no; with nothing changed it just goes', async () => {
    await openRouted()
    const to = (id: string) =>
      [...document.querySelectorAll<HTMLAnchorElement>('nav[aria-label] a')].find(
        (a) => a.getAttribute('href') === `/admin/settings/${id}`,
      )!
    await click(approvalSwitch())
    await click(to('limits'))
    await answer(LEAVE, 'keep')
    expect(locationText()).toBe('/admin/settings/people')
    expect(saveBar()).not.toBeNull()
    await click(to('limits'))
    await answer(LEAVE, 'discard')
    await settle(() => locationText() === '/admin/settings/limits', 'the limits tab')
    expect(saveBar()).toBeNull()
  })

  it('does not ask when nothing is changed', async () => {
    await openRouted()
    await click(leave())
    await settle(() => locationText() === '/elsewhere', 'gone')
    expect(question()).toBeNull()
  })

  it('asks the browser before the tab is closed, only while something is changed', async () => {
    await open()
    const closing = () => {
      const e = new Event('beforeunload', { cancelable: true })
      window.dispatchEvent(e)
      return e.defaultPrevented
    }
    expect(closing()).toBe(false)
    await click(approvalSwitch())
    expect(closing()).toBe(true)
  })
})

describe('the groups', () => {
  const tabLinks = () => [...document.querySelectorAll<HTMLAnchorElement>('[data-slot="admin-page"] nav[aria-label] a')]
  const sections = (layer = 0) =>
    [
      ...document
        .querySelectorAll<HTMLElement>('[data-slot="setting-layer"]')
        [layer].querySelectorAll<HTMLElement>('[data-slot="setting-group"]'),
    ].map((g) => g.dataset.group)
  const withCategory = async (path: string) => {
    await m?.unmount()
    m = await mount(routes, { signIn: true, fixtures: { mode: 'accounts' }, entries: () => [path] })
    await settle(() => document.querySelectorAll('[data-slot="setting-layer"]').length >= 1, "the site's layer")
    await openRows()
  }

  it('is a tab for each group, named by the group, with no tab called Settings and one heading', async () => {
    await open()
    expect(
      tabLinks()
        .map((a) => a.textContent)
        .slice(0, GROUP_IDS.length),
    ).toEqual(GROUP_IDS.map((id) => ts.groupTabs[id]))
    expect(tabLinks().map((a) => a.textContent)).not.toContain(tc.sections.settings)
    expect(document.querySelectorAll('h1')).toHaveLength(1)
    expect(tabLinks().find((a) => a.getAttribute('aria-current') === 'page')!.textContent).toBe(ts.groupTabs.people)
  })

  it('shows only the sections of its group, each with a heading, and none of another group', async () => {
    await open()
    for (const layer of [0, 1]) {
      expect(sections(layer)).toContain('registration')
      for (const id of sections(layer)) expect(groupOfCategory(id!)).toBe('people')
    }
    expect(row('features.feedback')).toBeUndefined()
    for (const g of document.querySelectorAll<HTMLElement>('[data-slot="setting-group"]'))
      expect(g.querySelector('h4')!.textContent).toBe(ts.groups[g.dataset.group!])
  })

  it('puts every category on a page in the group that holds it', async () => {
    await open(undefined, undefined, '/admin/settings/storage')
    expect(sections(0)).toContain('storage')
    expect(sections(0)).toContain('attachments')
    for (const r of document.querySelectorAll<HTMLElement>('[data-slot="setting-row"]'))
      expect(groupOfKey(r.dataset.key!)).toBe('storage')
  })

  it("has no rule for the layers below where the value is the site's alone", async () => {
    await open(undefined, undefined, '/admin/settings/login')
    for (const key of ['apps.minVersion.desktop', 'apps.minVersion.ios', 'apps.minVersion.android']) {
      expect(ruleRadios(row(key)), key).toHaveLength(0)
      expect(row(key).textContent, key).not.toContain(ts.canChange)
      // An organization has no such row at all.
      expect(row(key, 1), key).toBeUndefined()
    }
    expect(ruleRadios(row('apps.maxDays')).length).toBeGreaterThan(0)
    await type(row('apps.minVersion.ios').querySelector('input')!, '2.0.0')
    await savePage()
    expect(JSON.parse(puts()[0].body!)).toEqual({ value: '2.0.0' })
    // A rule that was stored for one holds its value, and can be taken away.
    await changedOnServer((d) => setSite(d, 'apps.minVersion.ios', '2.0.0', { mode: 'lock' }))
    await settle(() => ruleRadios(row('apps.minVersion.ios')).length > 0, 'the rule')
    await openRows()
  })

  it('opens the group of a category in the address, and the first group for the old address of the page', async () => {
    await withCategory('/admin/settings?category=signin')
    expect(locationText()).toBe('/admin/settings/login?category=signin')
    expect(sections(0)).toContain('signin')
    await withCategory('/admin/settings/settings?category=quota')
    expect(locationText()).toBe('/admin/settings/limits?category=quota')
    await withCategory('/admin/settings?tenantCategory=storage')
    expect(locationText()).toBe('/admin/settings/storage?tenantCategory=storage')
    await withCategory('/admin/settings/settings')
    expect(locationText()).toBe('/admin/settings/features')
    // The welcome pages are a tab of their own, not a category of the list.
    await m?.unmount()
    m = await mount(routes, {
      signIn: true,
      fixtures: { mode: 'accounts' },
      entries: () => ['/admin/settings?category=welcome'],
    })
    await settle(() => locationText() === '/admin/settings/welcome?category=welcome', 'the welcome pages')
    await withCategory('/admin/settings')
    expect(sections(0)).toContain('features')
  })

  it('keeps the organization that is picked when the tab changes', async () => {
    await open((d) => {
      tenancyOn(d)
      addTenant(d, 'acme', 'Acme')
      addTenant(d, 'beta', 'Beta')
    })
    const pick = () => document.querySelector<HTMLInputElement>('#settings-tenant-pick')!
    await settle(() => document.querySelector('#settings-tenant-pick') !== null, 'the picker')
    await click(pick())
    await settle(() => document.querySelectorAll('#settings-tenant-pick-list [role="option"]').length > 2, 'the list')
    const beta = [...document.querySelectorAll<HTMLElement>('#settings-tenant-pick-list [role="option"]')].find((o) =>
      o.textContent?.includes('Beta'),
    )!
    await click(beta)
    await click(tabLinks().find((a) => a.getAttribute('href')!.startsWith('/admin/settings/limits')))
    await settle(() => locationText().startsWith('/admin/settings/limits'), 'the limits tab')
    expect(locationText()).toContain('tenant=01TNBETAXX')
    expect(pick().value).toBe('Beta')
  })
})

describe("the settings on a tenant's own page", () => {
  let id = ''
  const strip = () => document.querySelector<HTMLElement>(`nav[aria-label="${ts.groupsLabel}"]`)!
  const stripLink = (g: SettingGroupId) =>
    [...strip().querySelectorAll('a')].find((a) => a.textContent === ts.groupTabs[g])!
  const here = (path: string, before?: string) =>
    mount(null, {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          tenancyOn(d)
          id = addTenant(d, 'acme', 'Acme').id
        },
      },
      entries: () => [...(before ? [before.replace('@', id)] : []), path.replace('@', id)],
      index: before ? 1 : 0,
      routes: [
        {
          path: '/admin/*',
          element: (
            <SidebarProvider>
              <AdminGate />
              <BackButton />
            </SidebarProvider>
          ),
        },
      ],
    })
  const ready = async (key: string) => {
    await settle(() => row(key) !== undefined, key)
    await openRows()
  }
  const followSwitch = () =>
    row('registration.approval').querySelector<HTMLElement>(`[role="switch"][aria-label$="${ts.follow}"]`)!

  it('shows the same groups as a strip, one at a time, and the group in the address', async () => {
    m = await here('/admin/tenants/@/settings')
    await ready('features.feedback')
    expect([...strip().querySelectorAll('a')].map((a) => a.textContent)).toEqual(GROUP_IDS.map((g) => ts.groupTabs[g]))
    expect(row('registration.approval')).toBeUndefined()
    await click(stripLink('people'))
    await ready('registration.approval')
    expect(locationText()).toContain('group=people')
    expect(row('features.feedback')).toBeUndefined()
  })

  it('asks before another group with a change, stays on no, goes on yes, and nothing changed just goes', async () => {
    m = await here('/admin/tenants/@/settings?group=people')
    await ready('registration.approval')
    await click(stripLink('features'))
    await ready('features.feedback')
    await click(stripLink('people'))
    await ready('registration.approval')
    await click(followSwitch())
    expect(saveBar()!.textContent).toContain(ts.unsaved(1))
    await click(stripLink('features'))
    await answer(LEAVE, 'keep')
    expect(locationText()).toContain('group=people')
    expect(saveBar()).not.toBeNull()
    await click(stripLink('features'))
    await answer(LEAVE, 'discard')
    await ready('features.feedback')
    expect(locationText()).toContain('group=features')
    // What was changed is given up, not kept out of sight.
    expect(saveBar()).toBeNull()
    await click(stripLink('people'))
    await ready('registration.approval')
    expect(row('registration.approval').hasAttribute('data-changed')).toBe(false)
  })

  it('asks before Back with a change, and the strip makes no history entry of its own', async () => {
    m = await here('/admin/tenants/@/settings?group=people', '/admin/tenants/@/settings?group=features')
    await ready('registration.approval')
    await click(stripLink('features'))
    await ready('features.feedback')
    await click(stripLink('limits'))
    await settle(() => locationText().includes('group=limits'), 'the limits group')
    await click(stripLink('people'))
    await ready('registration.approval')
    await click(followSwitch())
    // Back is the one entry before the page (the strip replaced, it did not add): it asks, and stays on no.
    await click(document.querySelector('[data-slot="back"]'))
    await answer(LEAVE, 'keep')
    expect(locationText()).toContain('group=people')
    expect(saveBar()).not.toBeNull()
    // Yes: back is the entry before the page, not one of the strip's clicks.
    await click(document.querySelector('[data-slot="back"]'))
    await answer(LEAVE, 'discard')
    await settle(() => locationText().includes('group=features'), 'the entry before')
  })

  it('opens the group of the category in an old address, and brings its section into view', async () => {
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView')
    m = await here('/admin/tenants/@/settings?tenantCategory=storage')
    await settle(() => row('storage.assets') !== undefined, 'the storage group')
    await openRows()
    expect(stripLink('storage').getAttribute('aria-current')).toBe('page')
    await settle(
      () => scroll.mock.contexts.some((c) => (c as HTMLElement).dataset?.group === 'storage'),
      'the section scrolled into view',
    )
    scroll.mockRestore()
  })

  it('has the secrets and the logo only in their own groups', async () => {
    m = await here('/admin/tenants/@/settings?group=people')
    await ready('registration.approval')
    expect(document.querySelector('[data-slot="tenant-logo"]')).not.toBeNull()
    expect(document.querySelector('[data-slot="secrets"]')).toBeNull()
    await click(stripLink('records'))
    await settle(() => document.querySelector('[data-slot="secrets"]') !== null, 'the secrets')
    expect(document.querySelector('[data-slot="tenant-logo"]')).toBeNull()
    await click(stripLink('features'))
    await ready('features.feedback')
    expect(document.querySelector('[data-slot="secrets"]')).toBeNull()
    expect(document.querySelector('[data-slot="tenant-logo"]')).toBeNull()
  })

  it('says the one level an organization may set in words, and sends it, with no list to choose from', async () => {
    const key = 'storage.remotes.scope'
    m = await here('/admin/tenants/@/settings?group=storage')
    await ready(key)
    const org = () => [...document.querySelectorAll<HTMLElement>(`[data-key="${key}"]`)].at(-1)!
    const toggle = () => org().querySelector<HTMLElement>(`[role="switch"][aria-label="${names[key]}: ${ts.follow}"]`)!
    const said = () => org().querySelector('[data-slot="only-value"]')!.textContent
    const choices = () => org().querySelector(`select[aria-label="${names[key]}"]`)
    expect(said()).toBe(ts.choices[key].suggest)
    expect(choices()).toBeNull()
    await click(toggle())
    expect(said()).toBe(ts.onlyOwn[key]!.name + ts.onlyOwn[key]!.help)
    expect(choices()).toBeNull()
    expect(org().querySelector('[data-slot="rule-floor"]')).toBeNull()
    // Followed again, nothing is left to save.
    await click(toggle())
    expect(said()).toBe(ts.choices[key].suggest)
    expect(saveBar()).toBeNull()
    await click(toggle())
    await savePage()
    await settle(() => tenantPuts().length > 0, 'saved')
    expect(tenantPuts().map((r) => [r.url.split('/').pop(), JSON.parse(r.body!)])).toEqual([[key, { value: 'all' }]])
    // Back to the site's: the row says what that is before it is saved, and nothing is kept of its own.
    await settle(() => saveBar() === null, 'the bar gone')
    expect(toggle().getAttribute('aria-checked')).toBe('false')
    await click(toggle())
    expect(said()).toBe(ts.choices[key].suggest)
    await click(toggle())
    expect(said()).toBe(ts.onlyOwn[key]!.name + ts.onlyOwn[key]!.help)
    expect(saveBar()).toBeNull()
    await click(toggle())
    await savePage()
    await settle(() => tenantPuts().length > 1, 'saved again')
    expect(JSON.parse(tenantPuts()[1]!.body!)).toEqual({ value: null })
  })

  it('says the force switch once, under the heading of the tenant layer, and keeps the label of each row short', async () => {
    m = await here('/admin/tenants/@/settings?group=people')
    await ready('registration.approval')
    const all = document.body.textContent!
    expect(all.split(ts.siteLockHelp)).toHaveLength(2)
    expect(document.getElementById('settings-tenant-heading')!.closest('section')!.textContent).toContain(
      ts.siteLockHelp,
    )
    const lock = row('registration.approval').querySelector('[data-slot="site-lock"]')!
    expect(lock.textContent).toBe(ts.siteLock)
  })
})

describe('the row of a tenant', () => {
  const follow = (key: string) =>
    row(key, 1).querySelector<HTMLElement>(`[role="switch"][aria-label="${names[key]}: ${ts.follow}"]`)!

  it('shows an inherited value as it is, grayed out and not to be edited, with the words that it follows', async () => {
    await open()
    const r = row('registration.perHour', 1)
    const input = r.querySelector<HTMLInputElement>(`input[aria-label="${names['registration.perHour']}"]`)!
    expect(follow('registration.perHour').getAttribute('aria-checked')).toBe('true')
    expect(r.textContent).toContain(ts.follow)
    expect(input.disabled).toBe(true)
    expect(input.value).toBe('50')
    expect(r.querySelector('[data-slot="value-editor"]')!.hasAttribute('data-inherited')).toBe(true)
    // Its own value: the control is there to edit.
    await click(follow('registration.perHour'))
    expect(input.disabled).toBe(false)
    expect(r.querySelector('[data-slot="value-editor"]')!.hasAttribute('data-inherited')).toBe(false)
  })

  it('keeps the switch of the site lock tight against its words, on one line', async () => {
    await open()
    const lock = row('registration.perHour', 1).querySelector<HTMLElement>('[data-slot="site-lock"]')!
    const label = lock.querySelector('label')!
    expect(
      [...label.children].filter((c) => c.tagName !== 'INPUT').map((c) => c.getAttribute('data-slot') ?? c.tagName),
    ).toEqual(['switch', 'SPAN'])
    expect(label.className).toContain('gap-2')
    expect(label.className).toContain('w-fit')
    expect(label.textContent).toBe(ts.siteLock)
    expect(lock.querySelector('p')).toBeNull()
  })
})

describe('the rule for the layers below', () => {
  it('is a radio group of only the modes the key allows, moved with the arrow keys', async () => {
    await open(undefined, undefined, '/admin/settings/storage')
    expect(ruleRadios(row('storage.partial.unsupported')).map((r) => r.dataset.value)).toEqual([
      'allow',
      'tighten',
      'restrict',
      'lock',
    ])
    await openGroup('records', () => row('daily.own', 1) !== undefined)
    // A boolean: allow, restrict, lock. A key with an order adds the minimum; a free text has no restriction.
    const radios = () => ruleRadios(row('daily.own'))
    expect(radios().map((r) => r.dataset.value)).toEqual(['allow', 'restrict', 'lock'])
    expect(radios().map((r) => r.textContent)).toEqual([ts.modes.allow, ts.modes.restrictOff, ts.modes.lock])
    expect(ruleRadios(row('legal.termsUrl')).map((r) => r.dataset.value)).toEqual(['allow', 'lock'])
    const group = row('daily.own').querySelector<HTMLElement>('[role="radiogroup"]')!
    expect(group.getAttribute('aria-label')).toBe(`${names['daily.own']}: ${ts.canChange}`)
    expect(radios().map((r) => r.getAttribute('aria-checked'))).toEqual(['true', 'false', 'false'])
    // One stop for Tab, on the chosen one.
    expect(radios().map((r) => r.tabIndex)).toEqual([0, -1, -1])
    radios()[0].focus()
    radios()[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }))
    await settle(() => radios()[1].getAttribute('aria-checked') === 'true', 'restrict')
    radios()[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }))
    await settle(() => radios()[2].getAttribute('aria-checked') === 'true', 'lock')
    expect(saveBar()!.textContent).toContain(ts.unsaved(1))
    await pickRule(row('daily.own'), 'allow')
    // Back to what is stored: nothing is changed.
    expect(saveBar()).toBeNull()
  })

  it('keeps the details of a restriction below the control, and sends them with the rule', async () => {
    await open()
    await pickRule(row('registration.perHour'), 'lock')
    await pickRule(row('registration.perHour'), 'restrict')
    const max = row('registration.perHour').querySelector<HTMLInputElement>(
      `input[aria-label="${names['registration.perHour']}: ${ts.canChange}: ${ts.maxLabel}"]`,
    )!
    await type(max, '20')
    await savePage()
    expect(JSON.parse(puts()[0].body!)).toEqual({ lower: { mode: 'restrict', max: 20 } })
  })

  it('keeps the details of a restriction while the mode moves past it, and back to the stored rule is no change', async () => {
    await open((d) => setSite(d, 'registration.perHour', 50, { mode: 'restrict', max: 20, note: 'why' }))
    const r = () => row('registration.perHour')
    const radio = (mode: string) => ruleRadios(r()).find((x) => x.dataset.value === mode)!
    const max = () =>
      r().querySelector<HTMLInputElement>(
        `input[aria-label="${names['registration.perHour']}: ${ts.canChange}: ${ts.maxLabel}"]`,
      )
    const key = (el: HTMLElement, k: string) =>
      act(async () => {
        el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
      })
    expect(max()!.value).toBe('20')
    // Through the lock and back: the stored rule again, so nothing is changed.
    await key(radio('restrict'), 'ArrowRight')
    await settle(() => radio('lock').getAttribute('aria-checked') === 'true', 'lock')
    await key(radio('lock'), 'ArrowLeft')
    await settle(() => radio('restrict').getAttribute('aria-checked') === 'true', 'restrict')
    expect(max()!.value).toBe('20')
    expect(saveBar()).toBeNull()
    // Through allowing everything (which has no note) and back: the note too.
    await pickRule(r(), 'allow')
    await pickRule(r(), 'restrict')
    expect(max()!.value).toBe('20')
    expect(saveBar()).toBeNull()
    // A maximum typed is kept while the mode moves past.
    await type(max()!, '30')
    await pickRule(r(), 'lock')
    await pickRule(r(), 'restrict')
    expect(max()!.value).toBe('30')
    await savePage()
    expect(JSON.parse(puts()[0].body!)).toEqual({ lower: { mode: 'restrict', max: 30, note: 'why' } })
  })
})

describe('what the site above says', () => {
  it('replaces the controls of a locked value by a line that says who locked it and to what', async () => {
    await open((d) => {
      setSite(d, 'registration.approval', true, { mode: 'lock' })
    })
    const tenantRow = row('registration.approval', 1)
    const line = tenantRow.querySelector('[data-slot="above-rule"][data-mode="lock"]')!
    expect(line.textContent).toBe(ts.lockedValue(ts.on))
    expect(line.querySelector('svg')).not.toBeNull()
    // Nothing to try: no follow switch, no value control; the tenant's own rule for the layers below is still its own.
    expect(tenantRow.querySelector(`[role="switch"][aria-label$="${ts.follow}"]`)).toBeNull()
    expect(tenantRow.querySelector(`[role="switch"][aria-label="${names['registration.approval']}"]`)).toBeNull()
    expect(ruleRadios(tenantRow).length).toBeGreaterThan(0)
  })

  it('says a restriction and a minimum in a sentence with an icon', async () => {
    await open((d) => {
      setSite(d, 'registration.perHour', 20, { mode: 'tighten' })
      setSite(d, 'groups.adminsAppoint', false, { mode: 'restrict', options: [false] })
    })
    const restricted = async () => {
      await openGroup('features', () => row('groups.adminsAppoint', 1) !== undefined)
      return row('groups.adminsAppoint', 1).querySelector('[data-slot="above-rule"]')!
    }
    const minimum = row('registration.perHour', 1).querySelector('[data-slot="above-rule"]')!
    expect(minimum.textContent).toBe(ts.tightenedBy)
    expect(minimum.querySelector('svg')).not.toBeNull()
    expect((await restricted()).textContent).toBe(ts.restrictedBy(ts.onlyOff))
  })
})

describe('a line', () => {
  const line = (key: string, layer = 0) => row(key, layer).querySelector<HTMLElement>('[data-slot="setting-line"]')!
  const panel = (key: string) => row(key).querySelector('[data-slot="setting-panel"]')
  // The page as it is first drawn: nothing opened.
  const fresh = async (scene?: (d: FixtureData) => void, group = 'people') => {
    m = await mount(routes, {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          addTenant(d, 'ours', 'Ours')
          scene?.(d)
        },
      },
      entries: () => [`/admin/settings/${group}?tenant=${ORG}`],
    })
    await settle(() => document.querySelectorAll('[data-slot="setting-layer"]').length >= 2, 'both layers')
  }

  it('says what a setting is now, and has its help, its control and its rule only once it is opened', async () => {
    await fresh()
    const key = 'registration.perHour'
    expect(line(key).textContent).toBe(`${names[key]}${ts.modes.restrictMax}50`)
    expect(document.querySelector('[data-slot="setting-panel"], [role="radiogroup"]')).toBeNull()
    await click(line(key).querySelector('[data-slot="open-row"]'))
    expect(panel(key)!.textContent).toContain(ts.helps[key])
    expect(perHour().value).toBe('50')
    expect(ruleRadios(row(key)).length).toBeGreaterThan(0)
    await click(line(key))
    await settle(() => panel(key) === null, 'closed again')
  })

  it('has the switch of a boolean on it, which opens nothing', async () => {
    await fresh()
    await click(line('registration.approval').querySelector('[role="switch"]'))
    expect(panel('registration.approval')).toBeNull()
    expect(saveBar()!.textContent).toContain(ts.unsaved(1))
  })

  it('says the rule only where it is not the usual one', async () => {
    await fresh((d) => setSite(d, 'registration.perHour', 50, { mode: 'lock' }))
    expect(line('registration.perHour').querySelector('[data-slot="rule-word"]')!.textContent).toBe(ts.modes.lock)
    expect(line('registration.mode').querySelector('[data-slot="rule-word"]')).toBeNull()
  })

  it('opens by itself when the server refuses it', async () => {
    await fresh()
    m!.fx.fail('PUT', '/api/admin/settings/registration.perHour', 400, { code: 'setting_above_max' })
    await click(line('registration.perHour'))
    await type(perHour(), '80')
    await click(line('registration.perHour'))
    await settle(() => panel('registration.perHour') === null, 'closed')
    await savePage()
    await settle(() => panel('registration.perHour') !== null, 'opened')
    expect(row('registration.perHour').textContent).toContain(ts.errors.setting_above_max)
  })

  it('does not call an empty number "no limit" where it means something else', async () => {
    await fresh(undefined, 'records')
    expect(line('audit.keepDays.reads').textContent).toContain(ts.emptyValues['audit.keepDays.reads']!.none)
    expect(line('audit.keepDays.reads').textContent).not.toContain(ts.none)
  })
})

describe('what the site holds, for an administrator of the organization alone', () => {
  const held = (over: object) => ({
    key: 'k',
    kind: 'boolean',
    layers: ['tenant'],
    effective: false,
    site: { value: false, lower: { mode: 'allow' } },
    ...over,
  })
  const nothing = (over: object) => nothingToChoose(held(over) as unknown as TenantSetting)

  it('is nothing to choose when it is locked, or when only what it is already is left', () => {
    expect(nothing({})).toBe(false)
    expect(nothing({ reason: { mode: 'lock' } })).toBe(true)
    expect(nothing({ tenant: { siteLocked: true } })).toBe(true)
    expect(nothing({ reason: { mode: 'restrict', options: [false] } })).toBe(true)
    // It is on, and may be turned off.
    expect(nothing({ effective: true, reason: { mode: 'restrict', options: [false] } })).toBe(false)
    const choice = { kind: 'choice', choices: ['a', 'b', 'c'], effective: 'a' }
    expect(nothing({ ...choice, reason: { mode: 'restrict', options: ['a'] } })).toBe(true)
    expect(nothing({ ...choice, reason: { mode: 'restrict', options: ['a', 'b'] } })).toBe(false)
    // A number can always be lower.
    expect(nothing({ kind: 'limit', effective: 5, reason: { mode: 'restrict', max: 5 } })).toBe(false)
  })
})

describe('the words of a row', () => {
  it('has one line under the heading of the layer, and its longer explanation behind a "?"', async () => {
    await open()
    const heading = document.getElementById('settings-site-heading')!
    const section = heading.closest('section')!
    expect(section.textContent).toContain(ts.siteHelp)
    expect(section.textContent).not.toContain(ts.help)
    await click(section.querySelector('[data-slot="help-popover"]'))
    await settle(() => document.body.textContent!.includes(ts.help), 'the explanation')
  })
})
