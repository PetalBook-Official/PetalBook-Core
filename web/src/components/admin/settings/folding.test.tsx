// @vitest-environment jsdom
// How every settings tab the console really draws is folded: up to ten lines nothing; else at most three groups, each of
// four or more, and none that only says there is more. For an organization's administrator what is hidden from them does
// not count.
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { SETTING_DEFS } from '@/api/fixtures/data/settingDefs'
import type { FixtureData } from '@/api/fixtures/data/model'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tt } from '@/i18n/tenants'
import { addTenant, asOrgAdmin, tenancyOn } from '@/testing/adminScene'
import { installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { AdminGate } from '../AdminGate'
import { ALL_SHOWN, GROUP_LEAST, orgPlace, SITE_TABS, type SettingPlace } from './places'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const sitePages = Object.keys(SITE_TABS).map((section) => `${section}/settings`)
const orgPages = [
  ...new Set(
    SETTING_DEFS.filter((s) => s.layers.includes('tenant'))
      .map((s) => orgPlace(s.key))
      .filter((p): p is SettingPlace => p?.group !== undefined)
      .map((p) => `${p.section}/${p.tab}`),
  ),
]

async function check(page: string, data?: (d: FixtureData) => void) {
  m = await mount(
    <SidebarProvider>
      <Routes>
        <Route path="/admin/*" element={<AdminGate />} />
      </Routes>
    </SidebarProvider>,
    { signIn: true, entries: [`/admin/${page}`], fixtures: { mode: 'accounts', data } },
  )
  await settle(() => document.querySelector('[data-slot="setting-row"]') !== null, `the lines of ${page}`, 750)
  // Everything the page reads is in.
  await settle(() => document.querySelector('[aria-busy="true"]') === null, 'the rest', 750)
  const folds = [...document.querySelectorAll<HTMLElement>('[data-slot="fold"][data-keys]')]
    // A form's own block on the storage page is folded too, and is no group of lines.
    .filter((f) => !['activity', 'advanced'].includes(f.dataset.fold!))
  const inGroups = folds.map((f) => f.dataset.keys!.split(' ').length)
  const open = [...document.querySelectorAll('[data-slot="setting-row"]')].filter(
    (r) => !r.closest('[data-slot="fold"]'),
  ).length
  const total = open + inGroups.reduce((a, n) => a + n, 0)
  expect(folds.length, page).toBeLessThanOrEqual(total <= ALL_SHOWN ? 0 : 3)
  for (const [i, n] of inGroups.entries())
    expect(n, `${page} ${folds[i]!.dataset.fold}`).toBeGreaterThanOrEqual(GROUP_LEAST)
  for (const f of folds) expect(Object.values(tt.settings.folds)).toContain(f.querySelector('button')!.textContent)
  expect(Object.values(tt.settings.folds).join()).not.toMatch(/更多|More/)
}

describe('the folding of the site’s tabs', () => {
  it.each(sitePages)('%s', (page) => check(page, (d) => void tenancyOn(d)))
})

describe('the folding of an organization’s tabs, for its own administrator', () => {
  it.each(orgPages)('%s', (page) =>
    check(page, (d) => {
      tenancyOn(d)
      asOrgAdmin(d, addTenant(d, 'acme', 'Acme'))
    }),
  )
})
