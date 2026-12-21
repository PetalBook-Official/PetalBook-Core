// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tt } from '@/i18n/tenants'
import { click, installDomShims, locationText, mount, press, settle, type, type FxMounted } from '@/testing/harness'
import { addTenant, tenancyOn } from '@/testing/adminScene'
import { saveBar } from '@/testing/settingsPage'
import { AdminGate } from './AdminGate'

// The organization picker of the Settings page is a combobox with typeahead: the organizations are searched on the server
// (a few at a time), so that a site with very many of them is no long list.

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
const box = () => document.querySelector<HTMLInputElement>('#settings-tenant-pick')!
const options = () => [...document.querySelectorAll<HTMLElement>('#settings-tenant-pick-list [role="option"]')]
const labelOf = (o: HTMLElement) => o.querySelector('[data-slot="option-label"]')!.textContent
const names = () => options().map(labelOf)
const searches = () =>
  m!.requests.filter((r) => r.method === 'GET' && /^\/api\/admin\/tenants\?/.test(r.url) && r.url.includes('q='))
const approval = () =>
  document.querySelector<HTMLElement>('[data-key="registration.approval"] [role="switch"]') as HTMLElement

async function open(scene?: (d: FixtureData) => void, path = '/admin/settings/people') {
  m = await mount(routes, {
    signIn: true,
    fixtures: {
      mode: 'accounts',
      data: (d) => {
        tenancyOn(d)
        addTenant(d, 'acme', 'Acme')
        addTenant(d, 'beta', 'Beta')
        addTenant(d, 'northwind', 'Northwind')
        scene?.(d)
      },
    },
    entries: () => [path],
  })
  await settle(() => document.querySelector('#settings-tenant-pick') !== null, 'the picker')
}
const focus = () => act(async () => box().focus())
const write = (text: string) => type(box(), text)

describe('the organization picker', () => {
  it('is a combobox named Organization, whose label never wraps', async () => {
    await open()
    expect(box().getAttribute('role')).toBe('combobox')
    expect(box().getAttribute('aria-autocomplete')).toBe('list')
    expect(box().getAttribute('aria-expanded')).toBe('false')
    const label = document.querySelector<HTMLLabelElement>('label[for="settings-tenant-pick"]')!
    expect(label.textContent).toBe(ts.tenantPick)
    expect(label.className).toContain('whitespace-nowrap')
    expect(label.className).toContain('shrink-0')
    expect(box().labels![0]).toBe(label)
  })

  it('opens with the arrow key onto the whole site and the first organizations, and moves the active one', async () => {
    await open()
    await focus()
    await press(box(), 'ArrowDown')
    await settle(() => options().length > 1, 'the organizations')
    expect(box().getAttribute('aria-expanded')).toBe('true')
    expect(box().getAttribute('aria-controls')).toBe('settings-tenant-pick-list')
    expect(document.querySelector('#settings-tenant-pick-list')!.getAttribute('role')).toBe('listbox')
    expect(names()[0]).toBe(ts.siteWide)
    expect(names()).toEqual(expect.arrayContaining(['Acme', 'Beta']))
    const active = () => document.getElementById(box().getAttribute('aria-activedescendant') ?? '')
    const first = active()
    expect(first).not.toBeNull()
    await press(box(), 'ArrowDown')
    expect(active()).not.toBe(first)
    expect(active()!.getAttribute('role')).toBe('option')
    await press(box(), 'ArrowUp')
    expect(active()).toBe(first)
    // The focus stays in the field the whole time.
    expect(document.activeElement).toBe(box())
  })

  it('searches the server after a pause, once for what was typed, and shows what it found', async () => {
    await open()
    await focus()
    const before = searches().length
    await write('B')
    await write('Be')
    await write('Bet')
    expect(searches().length).toBe(before)
    await settle(() => searches().length > before, 'the search')
    expect(searches().length).toBe(before + 1)
    expect(searches().at(-1)!.url).toContain('q=Bet')
    expect(searches().at(-1)!.url).toContain('limit=')
    await settle(() => names().join() === 'Beta', 'the result')
    expect(document.querySelector('[data-slot="tenant-pick-status"]')!.textContent).toBe(ts.pickResults(1))
  })

  it('says so when nothing is found', async () => {
    await open()
    await focus()
    await write('zzz')
    await settle(() => document.querySelector('[data-slot="tenant-pick-none"]') !== null, 'the empty list')
    expect(document.querySelector('[data-slot="tenant-pick-none"]')!.textContent).toBe(ts.pickNone)
    expect(options()).toHaveLength(0)
  })

  it('takes the active organization with Enter, into the address, and shows its name', async () => {
    await open()
    await focus()
    await write('Bet')
    await settle(() => names().join() === 'Beta', 'the result')
    await press(box(), 'ArrowDown')
    await press(box(), 'Enter')
    expect(locationText()).toContain('tenant=01TNBETAXX')
    expect(box().value).toBe('Beta')
    expect(box().getAttribute('aria-expanded')).toBe('false')
    await settle(() => document.querySelector('#settings-tenant-heading') !== null, 'the layer')
    expect(document.querySelector('#settings-tenant-heading')!.textContent).toContain('Beta')
  })

  it('takes one by a click, and the whole site by its own entry', async () => {
    await open()
    await focus()
    await press(box(), 'ArrowDown')
    await settle(() => options().length > 1, 'the organizations')
    await click(options().find((o) => labelOf(o) === 'Acme'))
    expect(locationText()).toContain('tenant=01TNACMEXX')
    await focus()
    await press(box(), 'ArrowDown')
    await settle(() => options().length > 1, 'the organizations')
    await click(options()[0])
    expect(locationText()).toContain('tenant=')
    expect(locationText()).not.toContain('tenant=01TN')
    expect(box().value).toBe(ts.siteWide)
    await settle(() => document.querySelector('#settings-tenant-heading') === null, 'no organization layer')
  })

  it('closes with Escape and gives back the name it showed', async () => {
    await open()
    await focus()
    await press(box(), 'ArrowDown')
    const shown = box().value
    await write('qq')
    await press(box(), 'Escape')
    expect(box().getAttribute('aria-expanded')).toBe('false')
    expect(box().value).toBe(shown)
  })

  it('shows a few at a time, and says there are more', async () => {
    await open((d) => {
      for (let i = 0; i < 45; i++) addTenant(d, `org${String(i).padStart(2, '0')}`, `Org ${String(i).padStart(2, '0')}`)
    })
    await focus()
    await write('Org')
    await settle(() => options().length > 1, 'the results')
    expect(options().length).toBeLessThanOrEqual(21)
    expect(options().length).toBeGreaterThan(5)
    expect(document.querySelector('[data-slot="tenant-pick-more"]')!.textContent).toBe(ts.pickMore)
  })

  it('asks before another organization is picked when something is changed, and keeps the pick if the answer is no', async () => {
    await open()
    await settle(() => document.querySelector('[data-key="registration.approval"]') !== null, 'the rows')
    const first = locationText()
    await click(approval())
    expect(saveBar()).not.toBeNull()
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const shown = box().value
    await focus()
    await press(box(), 'ArrowDown')
    await settle(() => options().length > 1, 'the organizations')
    await click(options().find((o) => labelOf(o) === 'Beta'))
    expect(ask).toHaveBeenCalledWith(ts.leaveUnsaved(1))
    expect(locationText()).toBe(first)
    expect(box().value).toBe(shown)
  })

  it('does not take a stale entry when Enter comes before the search for what was typed', async () => {
    await open()
    await focus()
    await press(box(), 'ArrowDown')
    await settle(() => options().length > 1, 'the organizations')
    const first = locationText()
    await write('North')
    await press(box(), 'Enter')
    // Nothing was picked, and the list is still open.
    expect(locationText()).toBe(first)
    expect(box().getAttribute('aria-expanded')).toBe('true')
    await settle(() => names().join() === 'Northwind', 'the result')
    await press(box(), 'Enter')
    expect(locationText()).toContain('tenant=01TNNORTHW')
    expect(box().value).toBe('Northwind')
  })

  it('names the list, and gives the full name of the field and of each option as a title', async () => {
    await open()
    await focus()
    await press(box(), 'ArrowDown')
    await settle(() => options().length > 1, 'the organizations')
    expect(document.querySelector('#settings-tenant-pick-list')!.getAttribute('aria-label')).toBe(ts.tenantPick)
    for (const o of options()) expect(o.getAttribute('title'), o.textContent!).toContain(labelOf(o)!)
    await press(box(), 'Escape')
    expect(box().title).toBe(box().value)
  })
})
