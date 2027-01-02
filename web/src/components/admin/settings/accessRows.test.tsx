// @vitest-environment jsdom
// Who has no settings tab sees and changes how far apps and tokens may go on the page of that name; who has one is led
// there.
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { PermissionKey } from '@/api/types'
import { SidebarProvider } from '@/components/ui/sidebar'
import { ttp } from '@/i18n/thirdParty'
import { HOME_TENANT } from '@/lib/currentTenant'
import { addTenant, asOrgAdmin, tenancyOn } from '@/testing/adminScene'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { AdminGate } from '../AdminGate'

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
    </Routes>
  </SidebarProvider>
)

async function open(keys: PermissionKey[] | undefined, own: 'organization' | 'default' = 'organization') {
  m = await mount(routes, {
    signIn: true,
    entries: [own === 'default' ? `/admin/t/${HOME_TENANT}/security/access` : '/admin/security/access'],
    fixtures: {
      mode: 'accounts',
      data: (d) => {
        tenancyOn(d)
        if (own === 'organization') asOrgAdmin(d, addTenant(d, 'acme', 'Acme'))
        if (keys) d.auth.users[0]!.permissions = [...keys, 'tenant.spaces.create']
      },
    },
  })
  await settle(() => document.querySelector('[data-slot="third-party-access"]') !== null, 'the page', 500)
}
const link = () => document.querySelector('[data-slot="third-party-rules"]')
const level = (label: string) => document.querySelector(`[role="radiogroup"][aria-label="${label}"]`)
const days = (label: string) => document.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`)

describe('the page of third-party apps and tokens', () => {
  it('has the four rows for who has no settings tab, who can change them with the key to write', async () => {
    await open(['tenant.tokens.read', 'tenant.settings.write'])
    expect(link()).toBeNull()
    for (const label of [ttp.admin.level, ttp.tokens.level]) expect(level(label), label).not.toBeNull()
    for (const label of [ttp.admin.duration, ttp.tokens.age]) expect(days(label)!.disabled, label).toBe(false)
    await click(level(ttp.tokens.level)!.querySelector('[role="radio"][data-value="read"]'))
    await settle(
      () => m!.requests.some((r) => r.method === 'PUT' && r.url.endsWith('/settings/tokens.access')),
      'the write',
    )
  })

  it('leads who has the settings tab to it, without the rows', async () => {
    await open(undefined)
    expect(link()).not.toBeNull()
    expect(level(ttp.admin.level)).toBeNull()
    expect(days(ttp.admin.duration)).toBeNull()
  })

  // (One who is not told what the site holds has no row with nothing to choose, as before: a site administrator is.)
  it('shows the values in the default organization’s console, which nobody changes there', async () => {
    await open(undefined, 'default')
    expect(link()).toBeNull()
    expect(days(ttp.admin.duration)).not.toBeNull()
    expect(days(ttp.tokens.age)).not.toBeNull()
    for (const r of level(ttp.admin.level)!.querySelectorAll<HTMLButtonElement>('[role="radio"]'))
      expect(r.disabled || r.getAttribute('aria-disabled') === 'true').toBe(true)
  })
})
