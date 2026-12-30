// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes, useLocation } from 'react-router'
import { SidebarProvider } from '@/components/ui/sidebar'
import { t } from '@/i18n'
import { tc } from '@/i18n/console'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { addPerson, addTenant, asOrgAdmin, asTenantAdmin, tenancyOn } from '@/testing/adminScene'
import type { FixtureData } from '@/api/fixtures/data/model'
import { AdminGate } from '../AdminGate'

// Whom the users page lists: an organization's console its members, whose memberships it manages, whether the address
// names the organization or it is the administrator's own; the whole site's the accounts.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
})

const at = () => document.querySelector('[data-where]')?.getAttribute('data-where')
function Where() {
  return <i data-where={useLocation().pathname} />
}

let person = ''
let organization = ''
async function open(entry: () => string, who: (d: FixtureData, tenant: ReturnType<typeof addTenant>) => void) {
  m = await mount(
    <SidebarProvider>
      <Where />
      <Routes>
        <Route path="/admin/*" element={<AdminGate />} />
      </Routes>
    </SidebarProvider>,
    {
      signIn: true,
      fixtures: {
        mode: 'accounts',
        empty: true,
        data: (d) => {
          tenancyOn(d)
          const tenant = addTenant(d, 'acme', 'Acme')
          organization = tenant.id
          person = addPerson(d, 'bob').id
          d.admin.people[person] = { sessions: [], links: [], passkeys: [], held: 1024 ** 3 }
          d.admin.members[tenant.id] = [
            {
              userId: person,
              role: 'member',
              via: 'invite',
              state: 'active',
              emergency: false,
              joined: '2026-01-01T00:00:00Z',
            },
          ]
          who(d, tenant)
        },
      },
      entries: () => [entry()],
    },
  )
}
const member = () => document.querySelector(`[data-member="${person}"]`)
const account = () => document.querySelector(`[data-user="${person}"]`)
const items = () => [...document.querySelectorAll('[role="menuitem"]')].map((x) => x.textContent)
const button = (name: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === name)

describe('the users page', () => {
  it('lists the members of the administrator’s own organization, with what a membership holds', async () => {
    await open(() => '/admin/users/all', asOrgAdmin)
    await settle(() => member() !== null, 'the member')
    expect(account()).toBeNull()
    expect(member()!.querySelector('select')?.value).toBe('member')
    await click(member()!.querySelector(`button[aria-label*="${tc.members.more}"]`))
    await settle(() => items().includes(tc.members.suspend), 'the menu')
    expect(items()).toContain(tc.members.remove)
    expect(items()).not.toContain(tc.users.disable)
    expect(items()).not.toContain(tc.users.delete)
    await click([...document.querySelectorAll('[role="menuitem"]')].find((x) => x.textContent === tc.members.suspend)!)
    await settle(() => member()!.textContent!.includes(tc.members.stateSuspended), 'the suspension')
  })

  it('still offers that administrator to make an account, which joins the organization shown', async () => {
    await open(() => '/admin/users/all', asOrgAdmin)
    await settle(() => member() !== null, 'the member')
    await click(button(tc.users.create)!)
    await settle(() => document.querySelector('[role="dialog"]') !== null, 'the dialog')
    const dialog = document.querySelector('[role="dialog"]')!
    await type(dialog.querySelector<HTMLInputElement>('input')!, 'Erin')
    await click(dialog.querySelector('button[type="submit"]')!)
    const made = () => m!.requests.find((r) => r.method === 'POST' && r.url === '/api/admin/users')
    await settle(() => made() !== undefined, 'the request')
    expect(JSON.parse(made()!.body ?? '{}')).toMatchObject({ name: 'Erin', tenant: organization })
  })

  it('offers a site administrator in the organization’s scope no account to make', async () => {
    await open(
      () => `/admin/t/${organization}/users/all`,
      () => undefined,
    )
    await settle(() => member() !== null, 'the member')
    expect(button(tc.users.create)).toBeUndefined()
    expect(account()).toBeNull()
  })

  it('has no page of an account in an organization’s console', async () => {
    await open(() => `/admin/user/${person}`, asOrgAdmin)
    await settle(() => member() !== null, 'the members')
    expect(at()).toBe('/admin/users')
  })

  it('lists what the members hold in storage, with no act on an account and no way to its page', async () => {
    await open(() => '/admin/storage/manage', asOrgAdmin)
    const held = () => document.querySelector(`[data-person="${person}"]`)
    await settle(() => held() !== null, 'the person')
    expect(held()!.querySelectorAll('a, button, input')).toHaveLength(0)
    const bar = () => document.querySelector('[data-slot="top-people"] [data-slot="bar-item"]')
    await settle(() => bar() !== null, 'the chart')
    expect(bar()!.closest('a')).toBeNull()
  })

  it('lists the accounts to a site administrator, and to the administrator of a site without organizations', async () => {
    await open(
      () => '/admin/users/all',
      () => undefined,
    )
    await settle(() => account() !== null, 'the account')
    expect(member()).toBeNull()
    await m!.unmount()
    await open(() => '/admin/users/all', asTenantAdmin)
    await settle(() => account() !== null, 'the account')
    expect(member()).toBeNull()
    expect(document.body.textContent).toContain(t.roles.member)
  })
})
