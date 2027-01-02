// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tt } from '@/i18n/tenants'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { openSetting, savePage, settingAddress } from '@/testing/settingsPage'
import { addPerson, addTenant, setSite } from '@/testing/adminScene'
import { AdminGate } from './AdminGate'

// The terms version and the approval of new members on the Settings page, at the site's layer and at a tenant's:
// the controls, the notice to everyone that is offered only when the version is being changed to a new one, and how
// many have agreed to the version in force.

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
const rows = (key: string) => [
  ...document.querySelectorAll<HTMLElement>(`[data-slot="setting-row"][data-key="${key}"]`),
]
const names = tt.settings.names
const notifyBox = (row: HTMLElement) => row.querySelector<HTMLInputElement>('[data-slot="terms-notify"] input')
const putOf = (key: string, tenant?: string) =>
  m!.requests.filter(
    (r) =>
      r.method === 'PUT' &&
      r.url === (tenant ? `/api/admin/tenants/${tenant}/settings/${key}` : `/api/admin/settings/${key}`),
  )

// The organization whose page the site is shown: the default organization has none (it follows the site's), so one is
// picked.
const ORG = '01TNOURSXX'
// The line of `key`, on the site's page or on the organization's.
async function open(scene?: (d: FixtureData) => void, org?: string, key = 'legal.version') {
  await m?.unmount()
  m = await mount(routes, {
    signIn: true,
    fixtures: {
      mode: 'accounts',
      data: (d) => {
        addTenant(d, 'ours', 'Ours')
        scene?.(d)
      },
    },
    entries: () => [settingAddress(key, org)],
  })
  await openSetting(key, org)
}
// The administrator alone has agreed to 2026-12, so far.
const agreedOnce = (d: FixtureData) => {
  setSite(d, 'legal.version', '2026-12')
  d.auth.termsAgreed[d.auth.users[0].id] = { site: '2026-12' }
}

describe('the terms version at the site layer', () => {
  it('takes at most 40 characters and shows how many have agreed to the version in force', async () => {
    await open(agreedOnce)
    const [site] = rows('legal.version')
    const field = site.querySelector<HTMLInputElement>(`input[aria-label="${names['legal.version']}"]`)!
    expect(field.value).toBe('2026-12')
    expect(field.maxLength).toBe(40)
    await settle(() => site.querySelector('[data-slot="terms-counts"]') !== null, 'the counts')
    expect(site.querySelector('[data-slot="terms-counts"]')!.textContent).toBe(tt.settings.termsCounts('2026-12', 1, 0))
    // The count is of the site's layer: no scope on its request.
    expect(m!.requests.find((r) => r.url === '/api/admin/terms')!.scope).toBeNull()
  })

  it('offers the notice only for a changed, non-empty version, and sends it as notify', async () => {
    await open(agreedOnce)
    const [site] = rows('legal.version')
    const field = site.querySelector<HTMLInputElement>(`input[aria-label="${names['legal.version']}"]`)!
    expect(notifyBox(site)).toBeNull()
    await type(field, '2027-01')
    await settle(() => notifyBox(site) !== null, 'the checkbox')
    expect(site.textContent).toContain(tt.settings.termsNotify)
    // Back to what is saved, and to nothing: no notice to offer.
    await type(field, '2026-12')
    expect(notifyBox(site)).toBeNull()
    await type(field, '')
    expect(notifyBox(site)).toBeNull()
    await type(field, '2027-01')
    await click(notifyBox(site))
    await savePage()
    await settle(() => putOf('legal.version').length === 1, 'the write')
    expect(JSON.parse(putOf('legal.version')[0].body!)).toEqual({ value: '2027-01', notify: true })
    // The fixture mailed everyone once.
    expect(m!.fx.sent.mail.filter((x) => x.kind === 'terms_notice')).toHaveLength(m!.fx.data.auth.users.length)
  })

  it('sends no notify without the box being ticked, and none for the other settings', async () => {
    await open(agreedOnce, undefined, 'registration.approval')
    const [approval] = rows('registration.approval')
    expect(notifyBox(approval)).toBeNull()
    await click(approval.querySelector('[role="switch"]'))
    await savePage()
    await settle(() => putOf('registration.approval').length === 1, 'the write')
    expect(JSON.parse(putOf('registration.approval')[0].body!)).toEqual({ value: true })
    // No mail so far; the version is on another page.
    expect(m!.fx.sent.mail.filter((x) => x.kind === 'terms_notice')).toHaveLength(0)
    await open(agreedOnce)
    const [site] = rows('legal.version')
    await type(site.querySelector<HTMLInputElement>(`input[aria-label="${names['legal.version']}"]`)!, '2027-01')
    await savePage()
    await settle(() => putOf('legal.version').length === 1, 'the write')
    expect(JSON.parse(putOf('legal.version')[0].body!)).toEqual({ value: '2027-01' })
    expect(m!.fx.sent.mail.filter((x) => x.kind === 'terms_notice')).toHaveLength(0)
  })

  it('shows no counts while the version is empty', async () => {
    await open()
    const [site] = rows('legal.version')
    await settle(() => m!.requests.some((r) => r.url === '/api/admin/terms'), 'the counts asked for')
    expect(site.querySelector('[data-slot="terms-counts"]')).toBeNull()
  })
})

describe("the terms version at a tenant's layer", () => {
  it("counts the tenant's own people, in the tenant's scope, and sends notify with its value", async () => {
    await open((d) => {
      agreedOnce(d)
      // The organization's own people are its members: one person, who has not agreed to its version.
      d.admin.members[ORG] = [
        {
          userId: addPerson(d, 'member').id,
          role: 'member',
          via: '',
          state: 'active',
          emergency: false,
          joined: '2026-11-20T08:00:00Z',
        },
      ]
      d.admin.tenantRules[ORG] = {
        'legal.version': { value: 'v1', lower: null, inEffect: true, siteLocked: false },
      }
    }, ORG)
    const [tenant] = rows('legal.version')
    await settle(() => tenant.querySelector('[data-slot="terms-counts"]') !== null, 'the counts')
    expect(tenant.querySelector('[data-slot="terms-counts"]')!.textContent).toBe(
      tt.settings.termsCounts('v1', 0, m!.fx.data.admin.members[ORG].length),
    )
    expect(m!.requests.some((r) => r.url === '/api/admin/terms' && r.scope === `tenant:${ORG}`)).toBe(true)
    const field = tenant.querySelector<HTMLInputElement>(`input[aria-label="${names['legal.version']}"]`)!
    await type(field, 'v2')
    await settle(() => notifyBox(tenant) !== null, 'the checkbox')
    await click(notifyBox(tenant))
    await savePage()
    await settle(() => putOf('legal.version', ORG).length === 1, 'the write')
    expect(JSON.parse(putOf('legal.version', ORG)[0].body!)).toEqual({ value: 'v2', notify: true })
  })

  it('offers no notice while the tenant follows the layer above', async () => {
    await open(undefined, ORG)
    const [tenant] = rows('legal.version')
    // The inherited value is shown, grayed out: there is nothing to type, so nothing to tell anyone about.
    expect(tenant.querySelector<HTMLInputElement>(`input[aria-label="${names['legal.version']}"]`)!.disabled).toBe(true)
    expect(notifyBox(tenant)).toBeNull()
  })

  it('has the approval of new members as a switch with its help, in both layers', async () => {
    for (const org of [undefined, ORG]) {
      await open(undefined, org, 'registration.approval')
      const [row] = rows('registration.approval')
      expect(row.textContent).toContain(names['registration.approval'])
      expect(row.textContent).toContain(tt.settings.helps['registration.approval'])
      if (org === undefined) expect(row.querySelector('[role="switch"]')).not.toBeNull()
    }
  })
})
