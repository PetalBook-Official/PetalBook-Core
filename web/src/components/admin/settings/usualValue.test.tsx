// @vitest-environment jsdom
// Pressing a usual value, typing another or "no limit" sends what the field sent before; opening a line sends nothing,
// whatever is stored.
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tt } from '@/i18n/tenants'
import { addTenant, setSite, tenancyOn } from '@/testing/adminScene'
import { click, installDomShims, mount, type, type FxMounted } from '@/testing/harness'
import { customValue, openSetting, saveBar, savePage, settingAddress } from '@/testing/settingsPage'
import { AdminGate } from '../AdminGate'
import { UNITS, USUAL } from './units'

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
    </Routes>
  </SidebarProvider>
)

let row: HTMLElement
async function open(key: string, value: unknown, org?: string) {
  await m?.unmount()
  m = await mount(routes, {
    signIn: true,
    fixtures: {
      mode: 'accounts',
      data: (d: FixtureData) => {
        tenancyOn(d)
        addTenant(d, 'ours', 'Ours')
        setSite(d, key, value)
      },
    },
    entries: () => [settingAddress(key, org)],
  })
  row = await openSetting(key, org)
}
const radios = () => [...row.querySelectorAll<HTMLButtonElement>('[data-slot="usual-value"] [role="radio"]')]
const chosen = () => radios().find((r) => r.getAttribute('aria-checked') === 'true')?.dataset.value
const press = (value: string) => click(radios().find((r) => r.dataset.value === value))
const number = () => row.querySelector<HTMLInputElement>('input[type="number"]')
const sent = () =>
  m!.requests.filter((r) => r.method === 'PUT').map((r) => [r.url.split('/').pop(), JSON.parse(r.body!)])

describe('a number with usual values', () => {
  it('shows a stored number that is none of them as the custom one, and writes nothing by being opened', async () => {
    await open('sessions.idleDays', 45)
    expect(radios().map((r) => r.textContent)).toEqual([...[7, 14, 30, 90].map(ts.amounts.days), ts.values.custom])
    expect(chosen()).toBe('custom')
    expect(number()!.value).toBe('45')
    expect(row.querySelector('[data-slot="unit"]')!.textContent).toBe(ts.unitWords.days)
    expect(saveBar()).toBeNull()
    expect(sent()).toEqual([])
  })

  it('sends a pressed value as the number, and a typed one too', async () => {
    await open('sessions.idleDays', 30)
    expect(chosen()).toBe('30')
    expect(number()).toBeNull()
    // The one already chosen is no change.
    await press('30')
    expect(saveBar()).toBeNull()
    await press('14')
    await savePage()
    expect(sent()).toEqual([['sessions.idleDays', { value: 14 }]])
    // Saved, the line is drawn anew.
    row = await openSetting('sessions.idleDays')
    await customValue(row)
    await type(number()!, '45')
    await savePage()
    expect(sent().at(-1)).toEqual(['sessions.idleDays', { value: 45 }])
  })

  it('says "no limit" as the key does: nothing, or zero', async () => {
    await open('quota.bytesPerPerson', 5 * 1024 ** 3)
    await press('null')
    await savePage()
    expect(sent()).toEqual([['quota.bytesPerPerson', { value: null }]])
    await open('quota.spacesPerPerson', 3)
    await press('0')
    await savePage()
    expect(sent()).toEqual([['quota.spacesPerPerson', { value: 0 }]])
  })

  it('leaves a stored value it does not know as it is', async () => {
    await open('sharing.maxOpen', 'somethingNew')
    expect(saveBar()).toBeNull()
    expect(sent()).toEqual([])
  })

  it('does not offer an organization "no limit" where the site has a number', async () => {
    await open('quota.bytesPerPerson', 5 * 1024 ** 3, '01TNOURSXX')
    expect(radios().map((r) => r.dataset.value)).not.toContain('null')
    expect(sent()).toEqual([])
  })

  it('keeps every usual value inside what its unit can say', () => {
    for (const [key, values] of Object.entries(USUAL)) {
      for (const n of values) expect(n === null || Number.isInteger(n), `${key}: ${n}`).toBe(true)
      expect(new Set(values).size, key).toBe(values.length)
    }
    expect(UNITS['sessions.idleDays']).toBe('days')
  })
})
