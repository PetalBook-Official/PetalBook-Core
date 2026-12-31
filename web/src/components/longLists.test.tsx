// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { useState } from 'react'
import type { ApiToken } from '@/api/types'
import { addPerson } from '@/api/fixtures/data/scenes'
import { FieldControl } from '@/components/props/PropControls'
import { TokenItem } from '@/components/tokens/TokenItem'
import { Popover, PopoverContent } from '@/components/ui/popover'
import { SidebarProvider } from '@/components/ui/sidebar'
import { t } from '@/i18n'
import { tra } from '@/i18n/reportsAdmin'
import { tsec } from '@/i18n/security'
import { tsh } from '@/i18n/sharing'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { AdminGate } from './admin/AdminGate'
import SettingsRoute from './settings/SettingsRoute'

// Lists as long as the data makes them, with a hundred entries of long names.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const LONG = '一个非常长的名称'.repeat(8)
const named = (i: number) => `${LONG}-${String(i).padStart(3, '0')}`
const all = <T extends Element = HTMLElement>(sel: string) => [...document.querySelectorAll<T>(sel)]
const button = (label: string) => all<HTMLButtonElement>('button').find((b) => b.textContent?.trim() === label)
const search = (label: string) => document.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!

describe('a list of a hundred', () => {
  it('draws a few members, all of them on request in a box that scrolls, and finds any of them by name', async () => {
    m = await mount(
      <Routes>
        <Route path="/settings/:section?" element={<SettingsRoute />} />
      </Routes>,
      {
        signIn: true,
        fixtures: { mode: 'accounts' },
        entries: (fx) => {
          const space = (fx.call('POST', '/api/spaces', { name: 'Team' }).body as { id: string }).id
          for (let i = 0; i < 100; i++) {
            const p = addPerson(fx.data, `person${i}`, { name: named(i) })
            ;(fx.data.area.members[space] ??= [{ userId: fx.data.auth.users[0].id, role: 'owner' }]).push({
              userId: p.id,
              role: 'viewer',
            })
          }
          localStorage.setItem('pb.space', space)
          return ['/settings/members']
        },
      },
    )
    const rows = () => all('[data-slot="settings-dialog"] [data-slot="members-list"] li')
    await settle(() => rows().length > 0, 'the members')
    expect(rows()).toHaveLength(6)
    await click(button(tsh.showAll(101)))
    expect(rows()).toHaveLength(101)
    // They scroll inside their box, not the page.
    expect(document.querySelector('[data-slot="share-people-box"]')!.className).toContain('overflow-y-auto')
    await type(search(t.longList.members), '-099')
    expect(rows()).toHaveLength(1)
    expect(rows()[0].textContent).toContain(named(99))
  })

  it('keeps choices in a box that scrolls, searched, their names cut', async () => {
    const options = Array.from({ length: 100 }, (_, i) => named(i))
    function Held() {
      const [value, setValue] = useState<unknown>(undefined)
      return <FieldControl field={{ kind: 'multiselect', options }} value={value} onChange={setValue} label="k" />
    }
    m = await mount(<Held />, { fixtures: { mode: 'accounts' } })
    const group = () => document.querySelector<HTMLElement>('[role="group"]')!
    expect(group().className).toContain('max-h-40')
    expect(group().querySelector('button > span')!.className).toContain('truncate')
    await type(search(t.longList.options), '-042')
    expect(group().querySelectorAll('button')).toHaveLength(1)
    await click(group().querySelector('button'))
    await type(search(t.longList.options), '')
    expect(group().querySelectorAll('button[aria-pressed="true"]')).toHaveLength(1)
  })

  it('names the first few spaces of a token, and opens the rest', async () => {
    const token: ApiToken = {
      id: 't',
      name: 'n',
      prefix: 'pbk_',
      access: 'read',
      state: 'active',
      tenant: '',
      revoked: null,
      spaces: Array.from({ length: 100 }, (_, i) => ({ id: `s${i}`, name: named(i) })),
      created: '2026-11-01T00:00:00Z',
      expires: null,
      lastUsed: null,
      needsRemake: false,
    }
    m = await mount(
      <ul>
        <TokenItem token={token} />
      </ul>,
      { fixtures: { mode: 'accounts' } },
    )
    const names = () => all('li li').filter((li) => li.textContent?.startsWith(LONG))
    expect(names()).toHaveLength(3)
    await click(button('+97'))
    expect(names()).toHaveLength(100)
    await click(button(t.longList.showLess))
    expect(names()).toHaveLength(3)
  })

  it('loads organizations in steps, and filters the audit log by one found by name', async () => {
    const open = async (path: string) => {
      m = await mount(
        <SidebarProvider>
          <Routes>
            <Route path="/admin/*" element={<AdminGate />} />
          </Routes>
        </SidebarProvider>,
        {
          entries: [path],
          signIn: true,
          fixtures: {
            mode: 'accounts',
            data: (d) => {
              d.features['features.tenancy'] = true
              for (let i = 0; i < 100; i++)
                d.admin.tenants.push({
                  ...d.admin.tenants[0],
                  id: `01ORG${i}`,
                  slug: `org${i}`,
                  name: named(i),
                  default: false,
                })
            },
          },
        },
      )
    }
    await open('/admin/tenants')
    const orgs = () => new Set(all('[data-slot="tenant-list"] [data-tenant]').map((e) => e.dataset.tenant)).size
    await settle(() => orgs() > 0, 'the organizations')
    expect(orgs()).toBe(50)
    await click(button(tra.more))
    expect(orgs()).toBe(100)
    await m!.unmount()

    await open('/admin/audit/audit')
    const picker = () => document.querySelector<HTMLInputElement>('#audit-tenant-pick')!
    await settle(() => picker() !== null, 'the picker')
    expect(picker().value).toBe(tsec.audit.allTenants)
    await click(picker())
    await type(picker(), 'org42')
    const found = () => all('#audit-tenant-pick-list [role="option"]')
    await settle(() => found().length === 1, 'the organization')
    await click(found()[0])
    await settle(
      () => m!.requests.some((r) => r.url.startsWith('/api/admin/audit?') && r.url.includes('tenant=01ORG42')),
      'the filtered log',
    )
  })

  it('never lets a popover grow past the room beside it', async () => {
    m = await mount(
      <Popover open>
        <PopoverContent>x</PopoverContent>
      </Popover>,
      { fixtures: { mode: 'accounts' } },
    )
    const content = document.querySelector('[data-slot="popover-content"]')!
    expect(content.className).toContain('max-h-(--available-height)')
    expect(content.className).toContain('overflow-y-auto')
  })
})
