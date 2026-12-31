// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes, useLocation } from 'react-router'
import { SidebarProvider } from '@/components/ui/sidebar'
import { t } from '@/i18n'
import { tc } from '@/i18n/console'
import { tsec } from '@/i18n/security'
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

  // Every act on an account is refused to whoever does not hold its key across the site.
  it('offers an administrator of the default organization alone no act on an account, but a new one', async () => {
    await open(() => '/admin/users/all', asTenantAdmin)
    await settle(() => account() !== null, 'the account')
    expect(button(tc.users.create)).toBeDefined()
    expect(account()!.querySelector('input[type="checkbox"]')).toBeNull()
    expect(account()!.querySelector(`button[aria-label*="${tc.table.more}"]`)).toBeNull()
    // When someone was last active and how they sign in are not told to this administrator: no column says "never".
    const headers = [...document.querySelectorAll('thead th')].map((x) => x.textContent)
    expect(headers.join()).toContain(tc.users.cols.role)
    expect(headers.join()).not.toContain(tc.users.cols.lastActive)
    expect(headers.join()).not.toContain(tc.users.cols.signIn)
    expect(account()!.textContent).not.toContain(tc.users.never)
  })

  it('asks that administrator’s list by no last activity, whatever the address says', async () => {
    await open(() => '/admin/users/all?active=inactive&sort=lastActive&state=enabled', asTenantAdmin)
    await settle(() => account() !== null, 'the account')
    const asked = m!.requests.filter((r) => r.url.startsWith('/api/users?')).map((r) => r.url)
    expect(asked.length).toBeGreaterThan(0)
    for (const url of asked) {
      expect(url).not.toMatch(/activeDays|inactiveDays|lastActive/i)
      expect(url).toContain('state=enabled')
    }
    expect(document.querySelector('[data-slot="list-toolbar"], [role="toolbar"], main')!.textContent).not.toContain(
      tc.users.active,
    )
  })

  it('shows them no last activity on a phone either', async () => {
    const real = window.matchMedia
    window.matchMedia = ((query: string) => ({
      ...real(query),
      matches: query.includes('max-width: 639px'),
    })) as typeof window.matchMedia
    try {
      await open(() => '/admin/users/all', asTenantAdmin)
      await settle(() => account() !== null, 'the account')
      expect(document.querySelector('table')).toBeNull()
      expect(account()!.textContent).toContain(t.roles.member)
      expect(account()!.textContent).not.toContain(tc.users.never)
    } finally {
      window.matchMedia = real
    }
  })

  it('shows that administrator what a person’s page may read, and an export, with nothing to change', async () => {
    await open(() => `/admin/user/${person}`, asTenantAdmin)
    const page = () => document.querySelector('[data-slot="person-page"]')
    await settle(() => page() !== null, 'the page')
    expect(
      [...document.querySelectorAll(`nav[aria-label="${tc.person.tabsLabel}"] a`)].map((a) => a.textContent),
    ).not.toEqual(expect.arrayContaining([tc.person.tabs.security]))
    expect(page()!.querySelectorAll('[role="switch"], select, input')).toHaveLength(0)
    const values = page()!.querySelector('[data-slot="person-values"]')!.textContent
    expect(values).toContain(t.roles.member)
    expect(values).toContain(tsec.users.emailVerified)
    const labels = [...page()!.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? b.textContent)
    expect(labels).toEqual([t.fmt.labeled(tc.person.more, '名 bob')])
    await click(page()!.querySelector(`button[aria-label*="${tc.person.more}"]`))
    await settle(() => items().length > 0, 'the menu')
    expect(items()).toEqual([tc.users.copyUsername, tc.person.export])
  })

  it('leads that administrator from an address of a tab the server refuses to the person', async () => {
    await open(() => `/admin/user/${person}/security`, asTenantAdmin)
    await settle(() => document.querySelector('[data-slot="person-page"]') !== null, 'the page')
    expect(at()).toBe(`/admin/user/${person}`)
  })

  it('offers that administrator no act on an account in storage', async () => {
    await open(() => '/admin/storage/manage', asTenantAdmin)
    const held = () => document.querySelector(`[data-person="${person}"]`)
    await settle(() => held() !== null, 'the person')
    expect(held()!.querySelectorAll('button, input')).toHaveLength(0)
  })
})
