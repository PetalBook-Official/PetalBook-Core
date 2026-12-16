// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tt } from '@/i18n/tenants'
import { tenantsEn } from '@/i18n/tenants/en'
import { tenantsZhCN } from '@/i18n/tenants/zh-CN'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { openGroup, ruleModes, ruleRadios } from '@/testing/settingsPage'
import { setSite } from '@/testing/adminScene'
import { AdminGate } from './AdminGate'

// The words of the rule for the layers below: what the columns are called at the site's layer and at a tenant's, what
// each mode says it does (and says it again as a tooltip and as a description for a screen reader), and which modes a
// kind of setting offers.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const ts = tt.settings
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
const heads = () => [...document.querySelectorAll<HTMLElement>('[data-slot="column-header"]')]

async function open(scene?: (d: FixtureData) => unknown) {
  m = await mount(routes, {
    signIn: true,
    fixtures: { mode: 'accounts', data: (d) => void scene?.(d) },
    entries: () => ['/admin/settings/people'],
  })
  await settle(() => rows('registration.perHour').length === 2, 'both layers')
}

describe('the columns', () => {
  it('say at the site that the value is the default and the rule is whether lower levels may change it', async () => {
    await open()
    expect(tenantsZhCN.settings.defaultValue).toBe('默认值')
    expect(tenantsZhCN.settings.canChange).toBe('下级能否更改')
    expect(tenantsEn.settings.defaultValue).toBe('Default')
    expect(tenantsEn.settings.canChange).toBe('Can lower levels change it')
    const site = document.getElementById('settings-site-heading')!.closest('section')!
    const head = site.querySelector('[data-slot="column-header"]')!
    expect(head.textContent).toBe(`${ts.colSetting}${ts.defaultValue}${ts.canChange}`)
    // The row's own labels, for a narrow screen, say the same.
    const labels = [...rows('registration.perHour')[0].querySelectorAll('span[aria-hidden="true"]')].map(
      (s) => s.textContent,
    )
    expect(labels).toContain(ts.defaultValue)
    expect(labels).toContain(ts.canChange)
    const group = rows('registration.perHour')[0].querySelector('[role="radiogroup"]')!
    expect(group.getAttribute('aria-label')).toContain(ts.canChange)
  })

  it('say at a tenant that the value is its own and the rule is for spaces and people', async () => {
    await open()
    const tenant = document.getElementById('settings-tenant-heading')!.closest('section')!
    const head = tenant.querySelector('[data-slot="column-header"]')!
    expect(head.textContent).toBe(`${ts.colSetting}${ts.tenantValue}${ts.tenantCanChange}`)
    expect(tenantsZhCN.settings.tenantValue).toBe('本组织的值')
    expect(tenantsZhCN.settings.tenantCanChange).toBe('空间和个人能否更改')
    expect(heads().length).toBeGreaterThan(1)
  })

  it('names the section of the site as its defaults, with the help that says what they do', async () => {
    await open()
    expect(tenantsZhCN.settings.siteLayer).toBe('全站默认设置')
    expect(tenantsEn.settings.siteLayer).toBe('Site defaults')
    const section = document.getElementById('settings-site-heading')!.closest('section')!
    expect(section.textContent).toContain(ts.siteLayer)
    expect(section.textContent).toContain(ts.siteHelp)
    expect(tenantsZhCN.settings.siteHelp).toBe(
      '此处的值是全站的默认值，适用于所有组织、空间和成员。右侧选项决定组织等下级能否更改该值。',
    )
  })
})

describe('the modes', () => {
  it('are called what they do, each with a tooltip and a description of one sentence', async () => {
    await open()
    expect(tenantsZhCN.settings.modes).toMatchObject({
      allow: '允许更改',
      tighten: '只能更严',
      restrict: '仅限指定值',
      lock: '不允许更改',
    })
    expect(tenantsEn.settings.modes).toMatchObject({
      allow: 'Allowed',
      tighten: 'Stricter only',
      restrict: 'Listed values only',
      lock: 'Not allowed',
    })
    // A choice with an order offers all four.
    await openGroup('storage', () => rows('storage.partial.unsupported').length === 2)
    const [site] = rows('storage.partial.unsupported')
    const radios = ruleRadios(site)
    expect(radios.map((r) => r.textContent)).toEqual([
      ts.modes.allow,
      ts.modes.tighten,
      ts.modes.restrict,
      ts.modes.lock,
    ])
    for (const r of radios) {
      const how = ts.modeHelp[r.dataset.value as 'allow']
      expect(how).toBeTruthy()
      expect(r.getAttribute('title')).toBe(how)
      const ids = r.getAttribute('aria-describedby')!
      expect(document.getElementById(ids)!.textContent).toBe(how)
    }
  })

  it('offer a boolean only what means something: allow, turn off only, not allowed', async () => {
    await open()
    // registration.approval is a boolean with an order; "stricter only" is the lock or the allowing again.
    const [site] = rows('registration.approval')
    expect(ruleModes(site)).toEqual(['allow', 'restrict', 'lock'])
    expect(ruleRadios(site).map((r) => r.textContent)).toEqual([ts.modes.allow, ts.modes.restrictOff, ts.modes.lock])
  })

  it('still show a boolean that a saved rule holds to the mode the page no longer offers', async () => {
    await open((d) => setSite(d, 'registration.approval', true, { mode: 'tighten' }))
    const [site] = rows('registration.approval')
    expect(ruleModes(site)).toEqual(['allow', 'tighten', 'restrict', 'lock'])
    const kept = ruleRadios(site).find((r) => r.dataset.value === 'tighten')!
    expect(kept.getAttribute('aria-checked')).toBe('true')
    expect(kept.hasAttribute('disabled')).toBe(true)
    expect(kept.textContent).toBe(ts.modes.tighten)
  })

  it('name a number by its maximum and a boolean by what it may still do', async () => {
    await open()
    const [limit] = rows('registration.perHour')
    expect(ruleRadios(limit).find((r) => r.dataset.value === 'restrict')!.textContent).toBe(ts.modes.restrictMax)
  })
})

describe('the Chinese words of the settings', () => {
  it('are formal: no "你", "这一层", "吧" or "一下"', () => {
    const words: string[] = []
    const walk = (v: unknown) => {
      if (typeof v === 'string') words.push(v)
      else if (typeof v === 'function') walk((v as (...a: unknown[]) => unknown)('甲', 1, 2))
      else if (v && typeof v === 'object') Object.values(v).forEach(walk)
    }
    walk(tenantsZhCN.settings)
    expect(words.length).toBeGreaterThan(50)
    for (const w of words) for (const casual of ['你', '这一层', '吧', '一下']) expect(w).not.toContain(casual)
  })
})
