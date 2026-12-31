// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { activeTenantClient } from '@/lib/tenantClient'
import { githubApp, githubInstallations, githubProvider } from '@/api/fixtures/data/connections'
import type { FixtureData } from '@/api/fixtures/data/model'
import { AdminGate } from '@/components/admin/AdminGate'
import { AdminViewGate } from '@/components/layout/AdminView'
import { TenantProvider } from '@/components/layout/TenantProvider'
import { UserMenu } from '@/components/layout/UserMenu'
import SettingsRoute from '@/components/settings/SettingsRoute'
import { SidebarProvider } from '@/components/ui/sidebar'
import type { SpaceInfo } from '@/api/types'
import { ta } from '@/i18n/admin'
import { tc } from '@/i18n/console'
import { tsec } from '@/i18n/security'
import { tfb } from '@/i18n/feedback'
import { tg } from '@/i18n/github'
import { tg as tm } from '@/i18n/manage'
import { addPerson, addSpace, addTenant, asTenantAdmin } from '@/testing/adminScene'
import {
  byLabel,
  click,
  installDomShims,
  locationText,
  mount,
  settle,
  type FxMounted,
  openSubmenu,
} from '@/testing/harness'

// The rule for what an administrator may have switched off: unknown while the answer is on its way is not shown;
// known off is not shown; and an answer that cannot be read (500, 403) is shown, and the server decides. Nothing
// waits for ever.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const features = (url: string) => url.startsWith('/api/settings')
// Opens with the features held back, makes the read fail, then lets it go.
async function openFailing(
  ui: Parameters<typeof mount>[0],
  options: Omit<Parameters<typeof mount>[1], 'delay'>,
  fail: { path: string; status: number } | null = { path: '/api/settings', status: 500 },
  hold: (url: string) => boolean = features,
) {
  let release: () => void = () => undefined
  const gate = new Promise<void>((r) => (release = r))
  m = await mount(ui, { ...options, delay: (_method, url) => (hold(url) ? gate : 0) })
  if (fail) m.fx.fail('GET', fail.path, fail.status, { code: 'internal' }, { times: 20 })
  return release
}
// (In the cache of the organization, where the page is in one.)
const readFailed = () =>
  (activeTenantClient() ?? m!.qc)
    .getQueryCache()
    .getAll()
    .some((q) => q.queryKey[1] === 'features' && q.state.error)
// Closes a menu and opens it again.
async function again(trigger: Element | null) {
  await click(trigger)
  await settle(() => document.querySelector('[role="menuitem"]') === null, 'the menu to close')
  await click(trigger)
}
const idle = () => act(async () => void (await new Promise((r) => setTimeout(r, 50))))

describe('the administration, when the features cannot be read', () => {
  const routes = (
    <SidebarProvider>
      <Routes>
        <Route path="/admin/*" element={<AdminGate />} />
        <Route path="*" element={<div>elsewhere</div>} />
      </Routes>
    </SidebarProvider>
  )
  const links = () =>
    [...document.querySelectorAll(`nav[aria-label="${tc.nav}"] a`)].map((a) => a.textContent?.trim() ?? '')
  const tenantAdmin = (d: FixtureData) => {
    addPerson(d, 'second', { role: 'admin', siteAdmin: true })
    asTenantAdmin(d)
  }

  it('/admin/audit still opens, and is listed, when /api/settings answers 500', async () => {
    const release = await openFailing(routes, {
      entries: ['/admin/audit'],
      signIn: true,
      fixtures: { mode: 'accounts', data: tenantAdmin },
    })
    release()
    await settle(() => links().includes(tc.sections.audit), 'the audit section')
    expect(locationText()).toBe('/admin/audit')
    expect(document.querySelector('[data-chip="kind"]')).not.toBeNull()
  })

  it('the audit log of another organization opens when its settings are refused (403)', async () => {
    let tenant = ''
    const release = await openFailing(
      routes,
      {
        entries: () => [`/admin/t/${tenant}/audit`],
        signIn: true,
        fixtures: { mode: 'accounts', data: (d) => void (tenant = addTenant(d, 'acme', 'Acme').id) },
      },
      null,
      (url) => url.endsWith('/settings'),
    )
    m!.fx.fail('GET', `/api/admin/tenants/${tenant}/settings`, 403, { code: 'forbidden' }, { times: 20 })
    release()
    await settle(() => links().includes(tc.sections.audit), 'the audit section')
    expect(locationText()).toBe(`/admin/t/${tenant}/audit`)
  })

  it('the audit download is offered when the features cannot be read', async () => {
    const release = await openFailing(routes, {
      entries: ['/admin/audit'],
      signIn: true,
      fixtures: { mode: 'accounts', data: (d) => void (d.features['features.auditDownload'] = false) },
    })
    await settle(() => document.querySelector('[data-chip="kind"]') !== null, 'the audit log')
    // The CSV is an item of the toolbar's "..." menu: not there while the features are unknown, there once they are.
    await click(document.querySelector(`button[aria-label="${tsec.audit.moreActions}"]`))
    await settle(() => document.querySelector('[role="menu"] [role="menuitem"]') !== null, 'the menu')
    expect(document.querySelector('[data-slot="audit-download"]')).toBeNull()
    release()
    // Nothing comes into a menu that is open.
    await settle(() => readFailed(), 'the refusal')
    await idle()
    expect(document.querySelector('[data-slot="audit-download"]')).toBeNull()
    await again(document.querySelector(`button[aria-label="${tsec.audit.moreActions}"]`))
    await settle(() => document.querySelector('[data-slot="audit-download"]') !== null, 'the download')
  })

  it('the audited view is offered in the list of spaces when the features cannot be read, not while unknown', async () => {
    const release = await openFailing(routes, {
      entries: ['/admin/spaces'],
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          tenantAdmin(d)
          addSpace(d, '别人的空间', { owner: addPerson(d, 'frank'), outside: true })
        },
      },
    })
    const items = () => [...document.querySelectorAll('[role="menuitem"]')].map((e) => e.textContent?.trim())
    await settle(() => byLabel(ta.spaces.moreFor('别人的空间')) !== null, 'the row')
    await click(byLabel(ta.spaces.moreFor('别人的空间')))
    await settle(() => items().length > 0, 'the actions')
    expect(items()).toContain(tm.spaces.export)
    expect(items()).not.toContain(tm.spaces.view)
    release()
    await settle(() => readFailed(), 'the refusal')
    await idle()
    expect(items()).not.toContain(tm.spaces.view)
    await again(byLabel(ta.spaces.moreFor('别人的空间')))
    await settle(() => items().includes(tm.spaces.view), 'the view action')
  })

  it('the audit tab of a person is listed when the features cannot be read', async () => {
    let id = ''
    const release = await openFailing(routes, {
      entries: () => [`/admin/user/${id}`],
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          tenantAdmin(d)
          id = addPerson(d, 'frank').id
        },
      },
    })
    release()
    await settle(
      () =>
        [...document.querySelectorAll(`nav[aria-label="${tc.person.tabsLabel}"] a`)].some(
          (a) => a.textContent === tc.person.tabs.audit,
        ),
      'the audit tab',
    )
  })
})

describe('the account menu, when the features cannot be read', () => {
  it('offers sending feedback', async () => {
    const release = await openFailing(
      <TenantProvider>
        <UserMenu />
        <Routes>
          <Route path="*" element={<div>page</div>} />
        </Routes>
      </TenantProvider>,
      {
        entries: ['/s/default/recent'],
        signIn: true,
        fixtures: { mode: 'accounts', empty: true, data: (d) => void (d.features['features.feedback'] = true) },
      },
    )
    release()
    await settle(readFailed, 'the refusal')
    await idle()
    await click(document.querySelector('[aria-haspopup="menu"]'))
    await settle(() => document.querySelectorAll('[role="menuitem"]').length > 0, 'the items')
    await openSubmenu(document.querySelector('[data-slot="dropdown-menu-sub-trigger"]'))
    await settle(
      () => [...document.querySelectorAll('[role="menuitem"]')].some((e) => e.textContent?.trim() === tfb.menu),
      'the feedback in the help',
    )
  })
})

describe('the GitHub installations, when the features cannot be read', () => {
  it('offer the install form', async () => {
    const release = await openFailing(
      <Routes>
        <Route path="/settings/:section?" element={<SettingsRoute />} />
      </Routes>,
      {
        signIn: true,
        fixtures: {
          mode: 'accounts',
          data: (d) => {
            githubProvider(d, 'connected')
            githubApp(d)
            githubInstallations(d)
          },
        },
        entries: ['/settings/connections'],
      },
    )
    release()
    await settle(
      () => [...document.querySelectorAll('button')].some((b) => b.textContent?.trim() === tg.installs.install),
      'the install button',
    )
  })
})

describe('the gate of an audited view, by what is known of the feature', () => {
  const space = { id: 's1', name: '别人的空间' } as SpaceInfo
  const gate = (
    <SidebarProvider>
      <AdminViewGate space={space} />
    </SidebarProvider>
  )
  const asAdminOfTenant = (d: FixtureData) => {
    addPerson(d, 'second', { role: 'admin', siteAdmin: true })
    asTenantAdmin(d)
  }
  const form = () => document.querySelector('[data-slot="view-form"], form')

  it('shows neither the form nor a sentence while it is not known, then the form when off cannot be told', async () => {
    let release: () => void = () => undefined
    const gateOpen = new Promise<void>((r) => (release = r))
    m = await mount(gate, {
      signIn: true,
      fixtures: { mode: 'accounts', data: asAdminOfTenant },
      delay: (_m, url) => (features(url) ? gateOpen : 0),
    })
    m.fx.fail('GET', '/api/settings', 500, { code: 'internal' }, { times: 20 })
    await settle(() => document.querySelector('[data-slot="admin-view-gate"]') !== null, 'the gate')
    expect(form()).toBeNull()
    expect(document.body.textContent).not.toContain(tm.view.gateHelp)
    expect(document.body.textContent).not.toContain(tm.view.gateOff)
    release()
    await settle(() => form() !== null, 'the form, once the read has failed')
    expect(document.body.textContent).toContain(tm.view.gateHelp)
  })

  it('says it is off, and shows no form, when it is known to be off', async () => {
    m = await mount(gate, {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => (asAdminOfTenant(d), void (d.features['features.adminView'] = false)),
      },
    })
    await settle(() => document.body.textContent!.includes(tm.view.gateOff), 'the sentence')
    expect(form()).toBeNull()
  })
})
