// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tt } from '@/i18n/tenants'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { openSetting, savePage, settingAddress, customValue } from '@/testing/settingsPage'
import { addTenant, setSite } from '@/testing/adminScene'
import { AdminGate } from './AdminGate'

// The three settings of 5.14 part 4 on the Settings page, at the site's layer and at a tenant's: when an administrator's
// view of a person is told or asked first, whether it needs a second administrator, and how long its audit rows stay.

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
async function open(scene?: (d: FixtureData) => void, org?: string, key = 'admin.viewAs.notify') {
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

describe('the settings of administrators’ views of people', () => {
  it('have a label and a help in both layers, under their own group', async () => {
    for (const key of ['admin.viewAs.notify', 'admin.viewAs.approval', 'audit.retentionDays']) {
      for (const org of [undefined, ORG]) {
        await open(undefined, org, key)
        expect(rows(key)).toHaveLength(1)
        const [row] = rows(key)
        expect(row.textContent).toContain(names[key])
        expect(row.textContent).toContain(tt.settings.helps[key])
      }
    }
    // The views of people stand together in the group about people.
    await open()
    for (const key of ['admin.viewAs.notify', 'admin.viewAs.approval'])
      expect(rows(key)[0].closest('[data-slot="fold"]')!.getAttribute('data-fold')).toBe('people')
  })

  it('save the notice as a choice of none, after and before', async () => {
    await open()
    const [site] = rows('admin.viewAs.notify')
    const select = site.querySelector<HTMLSelectElement>(`select[aria-label="${names['admin.viewAs.notify']}"]`)!
    expect([...select.options].map((o) => o.value)).toEqual(['none', 'after', 'before'])
    expect([...select.options].map((o) => o.textContent)).toEqual(
      ['none', 'after', 'before'].map((c) => tt.settings.choices['admin.viewAs.notify'][c]),
    )
    await click(select)
    select.value = 'before'
    select.dispatchEvent(new Event('change', { bubbles: true }))
    await savePage()
    await settle(() => putOf('admin.viewAs.notify').length === 1, 'the write')
    expect(JSON.parse(putOf('admin.viewAs.notify')[0].body!)).toEqual({ value: 'before' })
  })

  it('save the approval as a switch', async () => {
    await open(undefined, undefined, 'admin.viewAs.approval')
    const [site] = rows('admin.viewAs.approval')
    await click(site.querySelector('[role="switch"]'))
    await savePage()
    await settle(() => putOf('admin.viewAs.approval').length === 1, 'the write')
    expect(JSON.parse(putOf('admin.viewAs.approval')[0].body!)).toEqual({ value: true })
  })

  it('save the retention as a number of days', async () => {
    await open(undefined, undefined, 'audit.retentionDays')
    const [site] = rows('audit.retentionDays')
    await customValue(site)
    const field = site.querySelector<HTMLInputElement>(`input[aria-label="${names['audit.retentionDays']}"]`)!
    expect(field.value).toBe('0')
    expect(field.min).toBe('0')
    expect(field.max).toBe('3650')
    await type(field, '365')
    await savePage()
    await settle(() => putOf('audit.retentionDays').length === 1, 'the write')
    expect(JSON.parse(putOf('audit.retentionDays')[0].body!)).toEqual({ value: 365 })
  })

  it('let a tenant only tighten what the site sets: the looser choices and a shorter retention are refused', async () => {
    const scene = (d: FixtureData) => {
      setSite(d, 'admin.viewAs.notify', 'after')
      setSite(d, 'audit.retentionDays', 90)
      d.admin.tenantRules[ORG] = {
        'admin.viewAs.notify': { value: 'before', lower: null, inEffect: true, siteLocked: false },
        'audit.retentionDays': { value: 365, lower: null, inEffect: true, siteLocked: false },
      }
    }
    await open(scene, ORG)
    const [notify] = rows('admin.viewAs.notify')
    const select = notify.querySelector<HTMLSelectElement>(`select[aria-label="${names['admin.viewAs.notify']}"]`)!
    await settle(() => select.options.length === 3, 'the choices')
    expect([...select.options].map((o) => [o.value, o.disabled])).toEqual([
      ['none', true],
      ['after', false],
      ['before', false],
    ])
    await open(scene, ORG, 'audit.retentionDays')
    const [days] = rows('audit.retentionDays')
    await customValue(days)
    const field = days.querySelector<HTMLInputElement>(`input[aria-label="${names['audit.retentionDays']}"]`)!
    expect(field.min).toBe('90')
  })
})
