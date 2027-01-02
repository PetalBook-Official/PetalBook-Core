// @vitest-environment jsdom
// An organization's storage is divided as the site's is, and the former pages lead to where their parts stand.
import { useEffect } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes, useLocation } from 'react-router'
import type { PermissionKey } from '@/api/types'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tc } from '@/i18n/console'
import { addTenant, asOrgAdmin, tenancyOn } from '@/testing/adminScene'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { AdminGate } from '../AdminGate'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

let at = ''
function Where() {
  const { pathname, search } = useLocation()
  useEffect(() => void (at = pathname + search), [pathname, search])
  return null
}
const routes = (
  <SidebarProvider>
    <Where />
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
    </Routes>
  </SidebarProvider>
)

const t = tc.tabs.storage
const strip = () => [
  ...document.querySelectorAll<HTMLAnchorElement>(`nav[aria-label="${tc.tabsLabel}"] a[href*="/storage/"]`),
]

const ROLES: [string, PermissionKey[]][] = [
  ['storage only', ['tenant.storage.read']],
  ['usage only', ['tenant.usage.read']],
  ['settings, written', ['tenant.settings.read', 'tenant.settings.write', 'tenant.storage.read']],
]

const FORMER = [
  ['waits', 'usage'],
  ['moves', 'pending'],
  ['github', 'connections'],
  ['target', 'connections'],
]

async function open(address: string, keys: PermissionKey[]) {
  m = await mount(routes, {
    signIn: true,
    entries: [address],
    fixtures: {
      mode: 'accounts',
      data: (d) => {
        tenancyOn(d)
        asOrgAdmin(d, addTenant(d, 'acme', 'Acme'))
        d.auth.users[0]!.permissions = keys
      },
    },
  })
  await settle(() => strip().length > 0, 'the tabs')
}

describe.each(ROLES)("an organization's storage, for a role of %s", (_, keys) => {
  it('has the parts the site has, and no more', async () => {
    await open('/admin/storage/manage', keys)
    const wanted = [t.manage, t.usage, t.pending, t.connections]
    const names = strip().map((a) => a.textContent!.trim())
    expect(names.slice(0, 4)).toEqual(wanted)
    expect(names.slice(4).every((n) => n === tc.sections.settings)).toBe(true)
  })

  it.each(FORMER)('leads from the former %s to %s, keeping the query', async (from, to) => {
    await open(`/admin/storage/${from}?from=bookmark`, keys)
    await settle(() => at === `/admin/storage/${to}?from=bookmark`, `${from} to ${to}`)
  })
})
