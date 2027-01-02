// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tt } from '@/i18n/tenants'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { addTenant, setSite, tenancyOn } from '@/testing/adminScene'
import { openSetting, pickRule, saveBar, savePage, settingAddress, customValue } from '@/testing/settingsPage'
import { AdminGate } from './AdminGate'

// A size is a number and a unit (KB, MB, GB, TB, base 1024), never raw bytes; what is saved is still the bytes.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  vi.restoreAllMocks()
  await m?.unmount()
  m = undefined
})

const ts = tt.settings
const routes = (
  <SidebarProvider>
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
    </Routes>
  </SidebarProvider>
)
const row = (key: string) => document.querySelector<HTMLElement>(`[data-slot="setting-row"][data-key="${key}"]`)!
const num = (key: string) => row(key).querySelector<HTMLInputElement>(`input[aria-label="${ts.names[key]}"]`)!
const unit = (key: string) =>
  row(key).querySelector<HTMLSelectElement>(`select[aria-label="${ts.sizeUnit(ts.names[key])}"]`)!
const puts = () => m!.requests.filter((r) => r.method === 'PUT' && r.url.startsWith('/api/admin/settings/'))
const body = (i: number) => JSON.parse(puts()[i].body!)

// The line of `key`, on the site's page or on the organization's.
async function open(scene?: (d: FixtureData) => void, key = 'drop.maxBytes', org?: string) {
  m = await mount(routes, {
    signIn: true,
    fixtures: { mode: 'accounts', data: (d) => void scene?.(d) },
    entries: () => [settingAddress(key, org)],
  })
  await openSetting(key, org)
  await customValue(document.querySelector(`[data-slot="setting-row"][data-key="${key}"]`))
}

const SIZE_KEYS = [
  'quota.bytesPerPerson',
  'files.maxBytes',
  'drop.maxBytes',
  'drop.maxFileBytes',
  'storage.pinnedBytes',
  'quota.bytes',
  'storage.localSpaces.maxBytes',
  'storage.siteBudget',
  'exports.maxBytes',
  'exports.bytesPerPerson',
]

describe('the names of the sizes', () => {
  it('do not say bytes, in either language', async () => {
    const { tenantsEn: en } = await import('@/i18n/tenants/en-US')
    for (const k of SIZE_KEYS) {
      expect(ts.names[k], k).toBeTruthy()
      expect(ts.names[k], k).not.toMatch(/字节|bytes/i)
      const named = en.settings.names[k]
      expect(named, k).toBeTruthy()
      expect(named, k).not.toMatch(/bytes/i)
    }
  })
})

describe('a size in the settings page', () => {
  it('shows 1073741824 as 1 GB, and saves 2147483648 for 2 GB', async () => {
    await open()
    expect(num('drop.maxBytes').value).toBe('1')
    expect(unit('drop.maxBytes').value).toBe('GB')
    expect(row('drop.maxBytes').querySelector('input[inputmode="numeric"]')).toBeNull()
    await type(num('drop.maxBytes'), '2')
    expect(row('drop.maxBytes').hasAttribute('data-changed')).toBe(true)
    await savePage()
    expect(saveBar()).toBeNull()
    expect(puts()).toHaveLength(1)
    expect(m!.requests.find((r) => r.url.endsWith('/settings/drop.maxBytes') && r.method === 'PUT')).toBeTruthy()
    expect(body(0)).toEqual({ value: 2147483648 })
  })

  it('saves the size of a unit changed with the number kept', async () => {
    await open(undefined, 'drop.maxFileBytes')
    await type(unit('drop.maxFileBytes'), 'GB')
    await savePage()
    // 100 MB was shown as 100 MB; the unit moved to GB, so it is 100 GB.
    expect(body(0)).toEqual({ value: 100 * 1024 ** 3 })
  })

  it('shows a value that is not whole with one decimal, and keeps its bytes until it is changed', async () => {
    await open((d) => {
      setSite(d, 'drop.maxBytes', 1610612736)
      setSite(d, 'drop.maxFileBytes', 1500000000)
    })
    expect(num('drop.maxBytes').value).toBe('1.5')
    expect(unit('drop.maxBytes').value).toBe('GB')
    await openSetting('drop.maxFileBytes')
    await customValue(row('drop.maxFileBytes'))
    expect(num('drop.maxFileBytes').value).toBe('1.4')
    expect(row('drop.maxFileBytes').hasAttribute('data-changed')).toBe(false)
    expect(saveBar()).toBeNull()
  })

  it('is empty for no value, and a cleared one is saved as none', async () => {
    await open()
    await type(num('drop.maxBytes'), '')
    await savePage()
    expect(body(0)).toEqual({ value: null })
    await customValue(row('drop.maxBytes'))
    await settle(() => num('drop.maxBytes').value === '', 'the cleared size')
    expect(unit('drop.maxBytes').value).toBe('GB')
  })

  it('has the limit it caps as a size too: the maximum of a restriction is a number and a unit', async () => {
    await open(undefined, 'files.maxBytes')
    await pickRule(row('files.maxBytes'), 'restrict')
    const max = row('files.maxBytes').querySelector<HTMLInputElement>(
      `input[aria-label="${ts.names['files.maxBytes']}: ${ts.canChange}: ${ts.maxLabel}"]`,
    )!
    expect(max).not.toBeNull()
    const maxUnit = row('files.maxBytes').querySelector<HTMLSelectElement>(
      `select[aria-label="${ts.sizeUnit(`${ts.names['files.maxBytes']}: ${ts.canChange}: ${ts.maxLabel}`)}"]`,
    )!
    expect(maxUnit.value).toBe('GB')
    await type(max, '2')
    await savePage()
    expect(body(0)).toMatchObject({ lower: { mode: 'restrict', max: 2147483648 } })
  })

  it("shows a tenant's size the same way, and the site's limit over it in a unit", async () => {
    await open(
      (d) => {
        tenancyOn(d)
        addTenant(d, 'acme', 'Acme')
      },
      'files.maxBytes',
      '01TNACMEXX',
    )
    // Following the site, the value in effect is the one pressed, and none can be.
    const ten = row('files.maxBytes').querySelector<HTMLButtonElement>(
      `[role="radio"][data-value="${10 * 1024 ** 2}"]`,
    )!
    expect([ten.getAttribute('aria-checked'), ten.disabled, ten.textContent]).toEqual(['true', true, '10 MB'])
    expect(row('files.maxBytes').textContent).toContain(ts.atMost('10 MB'))
    await click(
      row('files.maxBytes').querySelector(`[role="switch"][aria-label="${ts.names['files.maxBytes']}: ${ts.follow}"]`),
    )
    await customValue(row('files.maxBytes'))
    await type(num('files.maxBytes'), '5')
    await savePage()
    const put = m!.requests.find((r) => r.method === 'PUT' && r.url.endsWith('/settings/files.maxBytes'))!
    expect(JSON.parse(put.body!)).toMatchObject({ value: 5 * 1024 ** 2 })
  })

  it('refuses to save a text that is no size, in the value, and says so', async () => {
    await open()
    for (const bad of ['1,5', 'abc', '-1']) {
      await type(num('drop.maxBytes'), bad)
      expect(num('drop.maxBytes').getAttribute('aria-invalid'), bad).toBe('true')
      await savePage()
      expect(puts(), bad).toHaveLength(0)
      expect(row('drop.maxBytes').textContent, bad).toContain(ts.invalidSize)
    }
    // Undoing the row shows the saved size again.
    await click(row('drop.maxBytes').querySelector('[data-slot="undo-row"]'))
    await customValue(row('drop.maxBytes'))
    expect(num('drop.maxBytes').value).toBe('1')
    expect(saveBar()).toBeNull()
  })

  it('refuses to save a text that is no size, in the maximum of a restriction', async () => {
    await open(undefined, 'files.maxBytes')
    await pickRule(row('files.maxBytes'), 'restrict')
    const max = () =>
      row('files.maxBytes').querySelector<HTMLInputElement>(
        `input[aria-label="${ts.names['files.maxBytes']}: ${ts.canChange}: ${ts.maxLabel}"]`,
      )!
    await type(max(), '1,5')
    expect(max().getAttribute('aria-invalid')).toBe('true')
    await savePage()
    expect(puts()).toHaveLength(0)
    expect(row('files.maxBytes').textContent).toContain(ts.invalidSize)
  })
})

describe('the wording of a choice', () => {
  it('names the roles of the domain join in words, not by their keys', async () => {
    await open((d) => tenancyOn(d), 'domains.joinRole')
    const options = [...row('domains.joinRole').querySelectorAll('select option')].map((o) => o.textContent)
    expect(options).toEqual(expect.arrayContaining([ts.choices['domains.joinRole'].member]))
    expect(options).not.toContain('member')
  })
})
