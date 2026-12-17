// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tt } from '@/i18n/tenants'
import { HOME_TENANT } from '@/lib/currentTenant'
import { addTenant, asTenantAdmin, tenancyOn } from '@/testing/adminScene'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { AdminGate } from './AdminGate'

// The default organisation has no settings layer of its own: it follows the site's (docs/api.md, "Settings by layer").
// No page offers to write its layer, each place it could be is a note instead, and the mock server refuses the writes
// as the server does (409 default_follows_site).

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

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

async function open(path: string, scene?: (d: FixtureData) => void) {
  m = await mount(routes, {
    signIn: true,
    fixtures: {
      mode: 'accounts',
      data: (d) => {
        tenancyOn(d)
        addTenant(d, 'acme', 'Acme')
        scene?.(d)
      },
    },
    entries: () => [path],
  })
}

const note = () => document.querySelector<HTMLElement>('[data-slot="default-settings"]')
const layers = () => document.querySelectorAll('[data-slot="setting-layer"]')
const writesOfLayer = () =>
  m!.requests.filter(
    (r) =>
      r.method !== 'GET' && r.url.startsWith(`/api/admin/tenants/${HOME_TENANT}/`) && /\/(settings|plan)/.test(r.url),
  )

describe('the default organisation follows the site', () => {
  it("is refused by the mock server as by the server: its layer's values, rules, locks and plan", async () => {
    await open('/admin/settings/people')
    for (const [url, body] of [
      [`/api/admin/tenants/${HOME_TENANT}/settings/quota.spaces`, { value: 3 }],
      [`/api/admin/tenants/${HOME_TENANT}/settings/quota.spaces`, { siteRule: { value: 3 } }],
      [`/api/admin/tenants/${HOME_TENANT}/settings/features.domains`, { siteLock: true, value: false }],
      [`/api/admin/tenants/${HOME_TENANT}/plan`, { plan: null }],
    ] as const) {
      const r = m!.fx.call('PUT', url, body)
      expect([r.status, r.body.error]).toEqual([409, 'default_follows_site'])
    }
    // Read, it is the site's values with no layer of its own.
    const got = m!.fx.call('GET', `/api/admin/tenants/${HOME_TENANT}/settings`).body.settings as {
      tenant: unknown
      effective: unknown
      site: { value: unknown }
    }[]
    expect(got.length).toBeGreaterThan(0)
    for (const s of got) expect([s.tenant, s.effective]).toEqual([null, s.site.value])
    // An organisation's are written as before.
    expect(m!.fx.call('PUT', '/api/admin/tenants/01TNACMEXX/settings/quota.spaces', { value: 3 }).status).toBe(200)
  })

  it("is not a layer of the site's settings page: the site administrator's own organisation shows the site's alone", async () => {
    await open('/admin/settings/people')
    await settle(() => layers().length >= 1, "the site's layer")
    // The site's layer settles first; the organisation's would follow it.
    await settle(() => m!.requests.some((r) => r.url.startsWith('/api/admin/settings')), 'read')
    expect(layers()).toHaveLength(1)
    expect(m!.requests.some((r) => r.url.startsWith(`/api/admin/tenants/${HOME_TENANT}/settings`))).toBe(false)
    expect(note()).toBeNull()
  })

  it('is not offered by the picker of the settings page, and named in the address it is the note', async () => {
    await open('/admin/settings/people')
    const pick = () => document.querySelector<HTMLInputElement>('#settings-tenant-pick')!
    await settle(() => document.querySelector('#settings-tenant-pick') !== null, 'the picker')
    await click(pick())
    const options = () => [...document.querySelectorAll<HTMLElement>('#settings-tenant-pick-list [role="option"]')]
    await settle(() => options().some((o) => o.textContent?.includes('Acme')), 'the list')
    expect(options().some((o) => o.textContent?.includes('Default'))).toBe(false)
    await m!.unmount()
    await open(`/admin/settings/people?tenant=${HOME_TENANT}`)
    await settle(() => note() !== null, 'the note')
    await settle(() => layers().length === 1, "the site's layer")
    expect(note()!.querySelector('a')).toBeNull()
  })

  it("is a note on the site's page of the organisation, in place of its settings, plan and rules", async () => {
    await open(`/admin/tenants/${HOME_TENANT}/settings`)
    await settle(() => note() !== null, 'the note')
    expect(note()!.textContent).toContain(tt.scope.defaultSettings.body)
    const link = note()!.querySelector<HTMLAnchorElement>('a')!
    expect(link.textContent).toBe(tt.scope.defaultSettings.link)
    expect(link.getAttribute('href')!.startsWith('/admin/settings/')).toBe(true)
    expect(layers()).toHaveLength(0)
    const tab = [...document.querySelectorAll<HTMLAnchorElement>('nav[aria-label] a')].find(
      (a) => a.getAttribute('href') === `/admin/tenants/${HOME_TENANT}/plan`,
    )
    await click(tab)
    await settle(() => document.querySelector('[data-slot="tenant-usage-block"]') !== null, 'the usage')
    expect(note()).not.toBeNull()
    expect(document.querySelector('[data-slot="tenant-plan"]')).toBeNull()
    expect(document.querySelector('[data-slot="tenant-rules"]')).toBeNull()
    expect(writesOfLayer()).toEqual([])
  })

  it("is a note in its own administrator's console, with no way to the site's they cannot open", async () => {
    await open('/admin/settings/people', (d) => asTenantAdmin(d))
    await settle(() => note() !== null, 'the note')
    expect(note()!.textContent).toContain(tt.scope.defaultSettings.title)
    expect(note()!.querySelector('a')).toBeNull()
    expect(layers()).toHaveLength(0)
    expect(m!.requests.some((r) => r.url.startsWith(`/api/admin/tenants/${HOME_TENANT}/settings`))).toBe(false)
  })
})
