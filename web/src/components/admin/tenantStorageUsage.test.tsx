// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { tc } from '@/i18n/console'
import { tp } from '@/i18n/pressure'
import { addTenant, asTenantAdmin, tenancyOn } from '@/testing/adminScene'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { SidebarProvider } from '@/components/ui/sidebar'
import { AdminGate } from './AdminGate'

// A tenant's "Usage and waits" on 存储与同步: its own figures, with no band and nothing of the site; and the notice of
// the site's budget page when reclaiming has slowed.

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
const text = () => document.body.textContent ?? ''
const slot = (s: string) => document.querySelector<HTMLElement>(`[data-slot="${s}"]`)
const GIB = 1024 ** 3

describe("a tenant's usage and waits", () => {
  let tenant = ''
  async function open(scene: (d: FixtureData, tenant: string) => void = () => {}, own = false) {
    m = await mount(routes, {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          tenancyOn(d)
          tenant = addTenant(d, 'acme', 'Acme').id
          if (own) {
            asTenantAdmin(d)
            d.auth.users[0].tenant = { id: tenant, slug: 'acme', name: 'Acme' }
          }
          scene(d, tenant)
        },
      },
      entries: () => [own ? '/admin/storage/waits' : `/admin/t/${tenant}/storage/waits`],
    })
    await settle(() => slot('tenant-storage-usage') !== null, 'the usage part')
  }

  it('shows the used figure against the allocation as a bar', async () => {
    await open((d, t) => {
      d.admin.tenantUsage = { [t]: { usedBytes: 2 * GIB, allocatedBytes: 8 * GIB } }
    })
    const root = slot('tenant-storage-usage')!
    expect(root.querySelector('[role="meter"]')!.getAttribute('aria-valuenow')).toBe('25')
    expect(root.textContent).toContain('2 GB')
    expect(slot('tenant-usage-over')).toBeNull()
    expect(slot('tenant-usage-nolimit')).toBeNull()
    expect(slot('storage-waits')).not.toBeNull()
    expect(slot('storage-next')).not.toBeNull()
    expect(root.textContent).toContain(tp.usage.nextTitle)
  })

  it('shows only the used figure and "No limit" without an allocation', async () => {
    await open()
    const root = slot('tenant-storage-usage')!
    expect(slot('tenant-usage-nolimit')!.textContent).toBe(tp.usage.noLimit)
    expect(root.querySelector('[role="meter"]')).toBeNull()
    expect(slot('tenant-usage-over')).toBeNull()
  })

  it('warns when the spaces hold more than the allocation', async () => {
    await open((d, t) => {
      d.admin.tenantUsage = { [t]: { usedBytes: 9 * GIB, allocatedBytes: 4 * GIB } }
    })
    expect(slot('tenant-usage-over')!.getAttribute('role')).toBe('status')
    expect(slot('tenant-usage-over')!.textContent).toContain('4')
  })

  it('says there is nothing to measure when nothing was opened', async () => {
    await open((d, t) => {
      d.admin.tenantUsage = {
        [t]: { usedBytes: GIB, allocatedBytes: null, waits: { restoreShare: 0, restoreP95Seconds: 0, opens: 0 } },
      }
    })
    expect(slot('storage-waits')).toBeNull()
    expect(slot('storage-waits-empty')!.textContent).toBe(tp.waits.none)
  })

  it('shows no band and no figure of the site, to a site administrator in the scope and to the tenant itself', async () => {
    for (const own of [false, true]) {
      await open(undefined, own)
      const root = slot('tenant-storage-usage')!
      expect(slot('storage-band')).toBeNull()
      expect(slot('storage-budget')).toBeNull()
      for (const w of [tp.facts.diskFree, tp.facts.reserve, tp.budget.allocated, tp.usedTitle, tp.budget.title])
        expect(root.textContent, w).not.toContain(w)
      expect(m!.requests.some((r) => r.url === '/api/admin/storage/pressure')).toBe(false)
      expect(m!.requests.some((r) => r.url === `/api/admin/tenants/${tenant}/storage/usage`)).toBe(true)
      expect(text()).toContain(tc.tabs.storage.usageWaits)
      await m!.unmount()
      m = undefined
    }
  })
})

describe('the slowed notice on the site budget page', () => {
  async function budget(slowed?: boolean) {
    m = await mount(routes, {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        data: (d) => {
          d.admin.pressureBand = 'elevated'
          if (slowed !== undefined) d.admin.pressureSlowed = slowed
        },
      },
      entries: ['/admin/storage/budget'],
    })
    await settle(() => slot('storage-budget') !== null, 'the budget part')
  }

  it('is an amber notice, not an alert, when reclaiming has slowed, and says raising the budget helps', async () => {
    await budget(true)
    const n = slot('storage-slowed')!
    expect(n.getAttribute('role')).toBe('status')
    expect(n.className).toContain('amber')
    expect(n.textContent).toBe(tp.slowed)
  })

  it('is not there when reclaiming has not slowed', async () => {
    await budget(false)
    expect(slot('storage-slowed')).toBeNull()
  })
})
