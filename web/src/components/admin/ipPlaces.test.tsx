// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { toast } from 'sonner'
import type { FixtureData } from '@/api/fixtures/data/model'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tc } from '@/i18n/console'
import { tip } from '@/i18n/ipPlaces'
import { tsec } from '@/i18n/security'
import { placeParts } from '@/lib/ipPlace'
import { addTenant, asOrgAdmin, setSite, tenancyOn } from '@/testing/adminScene'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { saveBar, savePage } from '@/testing/settingsPage'
import { AdminGate } from './AdminGate'

// The places of addresses (docs/api.md, "Places of addresses"): in the log and the drawer, the details asked with a
// button, and the settings of both.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  toast.dismiss()
  await m?.unmount()
  m = undefined
})

const routes = (
  <SidebarProvider>
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
    </Routes>
  </SidebarProvider>
)
const q = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector<T>(sel)
const text = () => document.body.textContent ?? ''
const button = (label: string, root: ParentNode = document) =>
  [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label)
const sent = (method: string, url: string) => m!.requests.filter((r) => r.method === method && r.url.startsWith(url))

async function open(path: string, scene: (d: FixtureData) => void, ready: () => boolean) {
  m = await mount(routes, { signIn: true, entries: [path], fixtures: { mode: 'accounts', data: (d) => scene(d) } })
  await settle(ready, path)
}

const row = (id: string, ip: string): FixtureData['admin']['audit'][number] => ({
  id,
  at: '2026-12-26T09:00:00Z',
  kind: 'login',
  category: 'signins',
  capacity: null,
  actor: null,
  user: null,
  username: '',
  ip,
  sensitive: false,
  detail: {},
})
const rows = (d: FixtureData) => {
  d.admin.audit = [row('ROWPUBLIC', '203.0.113.7'), row('ROWLITE', '198.51.100.20'), row('ROWPRIVATE', '192.168.1.20')]
}
const openRow = async (id: string) => {
  await click(q(`tr[data-audit="${id}"] button`))
  await settle(() => q('[data-slot="audit-drawer"]') !== null, 'the drawer')
}
const drawer = () => q('[data-slot="audit-drawer"]')!
const viewButton = () => button(tip.details.view, drawer())
const log = () => q('[data-slot="audit-rows"]')!

describe('the log', () => {
  it('shows the place of each address and the line its source asks for', async () => {
    await open('/admin/audit/audit', rows, () => q('[data-slot="audit-rows"]') !== null)
    expect(log().textContent).toContain('日本 东京 千代田')
    expect(log().textContent).toContain(tip.privateNetwork)
    expect(q('[data-slot="audit-log"] [data-slot="place-source"]')!.textContent).toBe('IP Geolocation by DB-IP')
  })

  it('keeps the country out of what is cut', async () => {
    expect(placeParts({ country: 'GB', region: 'Northern Ireland', city: 'Newtownabbey' }, 'en-US')).toEqual({
      head: 'Newtownabbey, Northern Ireland',
      country: 'United Kingdom',
    })
    expect(placeParts({ country: 'JP', region: '东京', city: '千代田' }, 'zh-CN')).toEqual({
      head: '日本 东京 千代田',
      country: '',
    })
  })

  it('shows neither, and no error, without a database', async () => {
    const none = (d: FixtureData) => {
      rows(d)
      d.admin.ipPlaces.database = null
    }
    await open('/admin/audit/audit', none, () => q('[data-slot="audit-rows"]') !== null)
    expect(log().querySelector('[data-slot="address-place"]')!.textContent).toBe('203.0.113.7')
    expect(q('[data-slot="place-source"]')).toBeNull()
    expect(q('[role="alert"]')).toBeNull()
  })
})

describe('the details of an address', () => {
  const on = (d: FixtureData) => {
    rows(d)
    setSite(d, 'audit.places.online', true)
  }

  it('are asked only by the button, show only what came, and another row starts without them', async () => {
    await open('/admin/audit/audit', on, () => q('[data-slot="audit-rows"]') !== null)
    await openRow('ROWPUBLIC')
    expect(sent('POST', '/api/admin/audit/')).toEqual([])
    await click(viewButton())
    await settle(() => q('[data-slot="address-details"] dl') !== null, 'the answer')
    expect(drawer().textContent).toContain('Example Networks (AS64500)')
    expect(drawer().textContent).toContain('Example VPN')
    expect(viewButton()).toBeUndefined()

    await click(button(tsec.audit.drawer.onlyActor) ?? q('[data-slot="sheet-close"]'))
    await settle(() => q('[data-slot="audit-drawer"]') === null, 'closed')
    await openRow('ROWLITE')
    expect(q('[data-slot="address-details"] dl')).toBeNull()
    await click(viewButton())
    await settle(() => q('[data-slot="address-details"] dl') !== null, 'the lite answer')
    expect(drawer().textContent).not.toContain(tip.details.coordinates)
    expect(drawer().textContent).not.toContain(tip.details.hostname)
  })

  it('have no button for a private address', async () => {
    await open('/admin/audit/audit', on, () => q('[data-slot="audit-rows"]') !== null)
    await openRow('ROWPRIVATE')
    expect(viewButton()).toBeUndefined()
  })

  it('have no button for an organization’s administrator', async () => {
    const org = (d: FixtureData) => {
      on(d)
      tenancyOn(d)
      asOrgAdmin(d, addTenant(d, 'acme', 'Acme'))
    }
    await open('/admin/audit/audit', org, () => q('[data-slot="audit-rows"]') !== null)
    await openRow('ROWPUBLIC')
    expect(viewButton()).toBeUndefined()
  })

  it('say why when the provider did not answer, and can be tried again', async () => {
    await open('/admin/audit/audit', on, () => q('[data-slot="audit-rows"]') !== null)
    m!.fx.fail('POST', '/api/admin/audit/:id/ip-details', 409, { code: 'ip_details_token' })
    await openRow('ROWPUBLIC')
    await click(viewButton())
    await settle(() => q('[data-slot="address-details"] [role="alert"]') !== null, 'the error')
    expect(q('[data-slot="address-details"] a')!.getAttribute('href')).toBe('/admin/audit/places')
    expect(viewButton()).toBeDefined()
  })
})

describe('the settings of the places', () => {
  const panel = () => q('[data-slot="ip-places"]')!
  const select = () => q<HTMLSelectElement>('[data-slot="ip-places"] select')!
  const field = (name: string) => q<HTMLInputElement>(`[data-slot="ip-places"] input[name="${name}"]`)
  const ready = () => q('[data-slot="ip-places"] select') !== null

  it('is a second tab of the audit log for the site, and not for an organization', async () => {
    await open(
      '/admin/audit/audit',
      () => {},
      () => text().includes(tc.tabs.audit.places),
    )
    await m!.unmount()
    await open(
      '/admin/audit/audit',
      (d) => {
        tenancyOn(d)
        asOrgAdmin(d, addTenant(d, 'acme', 'Acme'))
      },
      () => q('[data-slot="audit-log"]') !== null,
    )
    expect(text()).not.toContain(tc.tabs.audit.places)
  })

  it('asks for what the chosen source needs, and saves the key before the source', async () => {
    await open('/admin/audit/places', () => {}, ready)
    expect(field('maxmindAccount')).toBeNull()
    expect(field('token')).not.toBeNull() // the optional one of the details online
    await type(select(), 'maxmind-city')
    await type(field('maxmindAccount')!, '123456')
    await type(field('licenseKey')!, 'key-1')
    await savePage()
    const writes = m!.requests.filter((r) => r.method === 'PUT').map((r) => r.url)
    expect(writes).toEqual([
      '/api/admin/secrets/maxmind.licenseKey',
      '/api/admin/settings/audit.places.maxmindAccount',
      '/api/admin/settings/audit.places.source',
    ])
    expect(saveBar()).toBeNull()
    expect(field('licenseKey')).toBeNull()
    expect(panel().textContent).toContain(tip.panel.set)
    expect(panel().innerHTML).not.toContain('key-1')
  })

  it('saves nothing of a source that is not chosen any more', async () => {
    await open('/admin/audit/places', () => {}, ready)
    await type(select(), 'maxmind-city')
    await type(field('maxmindAccount')!, 'abc')
    await type(field('licenseKey')!, 'key-1')
    await type(select(), 'dbip-city')
    await click(q('[data-slot="ip-places"] [role="switch"]'))
    await savePage()
    expect(m!.requests.filter((r) => r.method === 'PUT').map((r) => r.url)).toEqual([
      '/api/admin/settings/audit.places.update',
    ])
    expect(saveBar()).toBeNull()
  })

  it('says what a missing token means only while none is set', async () => {
    await open('/admin/audit/places', () => {}, ready)
    expect(panel().textContent).toContain(tip.panel.tokenOptional)
    await type(field('token')!, 'token-1')
    await savePage()
    await settle(() => !panel().textContent!.includes(tip.panel.tokenOptional), 'the help gone')
  })

  it('stops at the first refusal, and says which one it was', async () => {
    await open('/admin/audit/places', () => {}, ready)
    m!.fx.fail('PUT', '/api/admin/secrets/:name', 500, { code: 'internal' })
    await type(select(), 'ipinfo-lite')
    await type(field('token')!, 'token-1')
    await savePage()
    expect(sent('PUT', '/api/admin/settings/')).toEqual([])
    expect(panel().textContent).toContain(tip.panel.saveFailed(tip.panel.token, '').replace(/[:：]\s*$/, ''))
    expect(saveBar()).not.toBeNull()
  })

  it('shows an update until it is done, and an update that failed', async () => {
    await open('/admin/audit/places', () => {}, ready)
    // Its words are followed by what a screen reader hears while it waits.
    const update = () => q<HTMLButtonElement>('[data-slot="places-database"] button')!
    await click(update())
    await settle(() => update().getAttribute('aria-busy') === 'true', 'busy')
    await settle(() => update().getAttribute('aria-busy') !== 'true', 'done')
    await settle(() => text().includes(tip.panel.updated), 'the message')

    m!.fx.data.admin.ipPlaces.updateError = 'refused'
    await click(update())
    await settle(() => panel().textContent!.includes(tip.panel.errors.refused), 'the failure')
  }, 15_000)
})
