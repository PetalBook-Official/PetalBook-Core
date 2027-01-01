// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData } from '@/api/fixtures/data/model'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tt } from '@/i18n/tenants'
import { tenantsEn } from '@/i18n/tenants/en-US'
import { tenantsZhCN } from '@/i18n/tenants/zh-CN'
import { click, installDomShims, locationText, mount, settle, type, type FxMounted } from '@/testing/harness'
import { keepsHeight } from '@/testing/listShrinks'
import { addPerson, addTenant, asTenantAdmin, tenancyOn } from '@/testing/adminScene'
import { AdminGate } from './AdminGate'
import { UserMenu } from '@/components/layout/UserMenu'
import { t } from '@/i18n'
import { tc } from '@/i18n/console'
import { tr } from '@/i18n/roles'
import { RECENT_SCOPES_MAX } from './recentScopes'
import { MEMBER_PERMISSIONS } from '@/api/fixtures/data/people'

// The console's scope selector: the site and every tenant the person administers, chosen from the header. A choice is
// an address, so the scope survives a reload, and the requests of each scope carry their own header.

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

const ids: Record<string, string> = {}
const membership = (userId: string) => ({
  userId,
  role: 'member' as const,
  via: 'invite' as const,
  state: 'active' as const,
  emergency: false,
  joined: '2026-01-01T00:00:00Z',
})
// `member`: the person at the console is one of Acme's people (else their reach there is the scope list alone).
async function open(
  path: (id: Record<string, string>) => string,
  scene: (d: FixtureData) => void,
  member = true,
  delay?: (method: string, url: string) => number | Promise<unknown>,
) {
  await m?.unmount()
  m = await mount(routes, {
    signIn: true,
    delay,
    fixtures: {
      mode: 'accounts',
      empty: true,
      data: (d) => {
        tenancyOn(d)
        ids.acme = addTenant(d, 'acme', 'Acme').id
        ids.beta = addTenant(d, 'beta', 'Beta Labs').id
        scene(d)
        // Acme has someone to list besides the person at the console.
        if (!member && d.auth.users.length < 2) addPerson(d, 'ines')
        // An organization's people are its memberships (3.7); the person at the console is not one of them (their reach is the scope list).
        d.admin.members[ids.acme] = d.auth.users.slice(member ? 0 : 1, 2).map((u) => membership(u.id))
      },
    },
    entries: () => [path(ids)],
  })
}

// The selector as a person sees it: its button (or, with one place only, its name).
const trigger = () => document.querySelector<HTMLElement>('[data-slot="scope-side"] [data-slot="popover-trigger"]')
const card = () => document.querySelector<HTMLElement>('[data-slot="scope-side"]')
const items = () => [...document.querySelectorAll<HTMLElement>('[data-slot="scope-panel"] [role="option"]')]
const label = (el: Element) => el.querySelector('[data-slot="scope-name"]')?.textContent
const choose = async (name: string) => {
  await settle(() => trigger() !== null, 'the selector')
  await click(trigger())
  await settle(() => items().some((i) => label(i) === name), `the choice ${name}`)
  await click(items().find((i) => label(i) === name))
  await settle(() => items().length === 0, 'the menu closed')
}
const adminCalls = () =>
  m!.requests.filter(
    (r) =>
      r.url.startsWith('/api/users') ||
      r.url.startsWith('/api/invites') ||
      /^\/api\/admin\/tenants\/[^/]+\/members/.test(r.url),
  )

// A site administrator who administers two tenants of their own besides.
const dual = (d: FixtureData) => void d.admin.scopeTenants.push(ids.acme, ids.beta)

describe("the console's scope selector", () => {
  it('lists the site, the default organization, then the tenants the person administers by name; the current one is checked', async () => {
    await open(() => '/admin/users/all', dual)
    await settle(() => trigger() !== null, 'the selector')
    expect(trigger()!.getAttribute('aria-label')).toBe(tt.scope.selector.current(tt.scope.selector.site))
    await click(trigger())
    await settle(() => items().length === 4, 'the four choices')
    expect(items().map(label)).toEqual([tt.scope.selector.site, 'Default', 'Acme', 'Beta Labs'])
    expect(items().map((i) => i.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false', 'false'])
    // The default organization says what it is.
    expect(items()[1]!.textContent).toContain(tt.scope.selector.defaultSub)
    // Who is in it, in both languages.
    expect([tenantsZhCN.scope.selector.defaultSub, tenantsEn.scope.selector.defaultSub]).toEqual([
      '未加入其他组织的用户',
      'People not in another organization',
    ])
    expect(items()[1]!.textContent).toContain('未加入其他组织的用户')
  })

  it("switching changes the requests' scope header, and back leaves none", async () => {
    await open(() => '/admin/users/all', dual)
    await settle(() => adminCalls().length > 0, 'the people of the site')
    for (const r of adminCalls()) expect(r.scope).toBeFalsy()

    await choose('Acme')
    await settle(() => locationText() === `/admin/t/${ids.acme}/users`, 'in Acme')
    await settle(() => adminCalls().some((r) => r.scope === `tenant:${ids.acme}`), "Acme's people, in its scope")
    expect(trigger()!.getAttribute('aria-label')).toBe(tt.scope.selector.current('Acme'))

    await choose('Beta Labs')
    await settle(() => locationText() === `/admin/t/${ids.beta}/users`, 'in Beta')
    await settle(() => adminCalls().some((r) => r.scope === `tenant:${ids.beta}`), "Beta's people, in its scope")

    const before = m!.requests.length
    await choose(tt.scope.selector.site)
    await settle(() => locationText() === '/admin/users', 'back in the site')
    // The site's own cache is kept (fresh), and read again it carries no scope; the tenants' are not shown here.
    await act(() => m!.qc.refetchQueries({ type: 'all' }))
    expect(m!.requests.length).toBeGreaterThan(before)
    // Nothing read after the way back carries a scope, and the scope list itself never did.
    expect(m!.requests.slice(before).filter((r) => r.scope)).toEqual([])
    for (const r of m!.requests.filter((x) => x.url.startsWith('/api/admin/scopes'))) expect(r.scope).toBeFalsy()
  })

  it('reads an organization again when it is entered again, never from the one left', async () => {
    const lists = () => m!.requests.filter((r) => /^\/api\/admin\/spaces(\?|$)/.test(r.url)).map((r) => r.scope)
    const last = () => lists().at(-1)
    await open((id) => `/admin/t/${id.acme}/spaces`, dual)
    await settle(() => last() === `tenant:${ids.acme}`, "Acme's spaces")
    await choose('Beta Labs')
    await settle(() => last() === `tenant:${ids.beta}`, "Beta's spaces")
    await choose('Acme')
    await settle(() => last() === `tenant:${ids.acme}`, "Acme's spaces again")
  })

  it('keeps the scope in the address: a reload, or a shared link, opens the console in it', async () => {
    await open((id) => `/admin/t/${id.beta}/users/all`, dual)
    await settle(() => trigger()?.getAttribute('aria-label') === tt.scope.selector.current('Beta Labs'), 'Beta chosen')
    await settle(() => adminCalls().some((r) => r.scope === `tenant:${ids.beta}`), "Beta's people")
    expect(locationText()).toBe(`/admin/t/${ids.beta}/users/all`)
  })

  it("lets a tenant's administrator who holds a role in another tenant act there, and refuses any other", async () => {
    await open(
      (id) => `/admin/t/${id.acme}/users/all`,
      (d) => {
        asTenantAdmin(d)
        d.admin.scopeTenants.push(ids.acme)
      },
      false,
    )
    await settle(() => adminCalls().some((r) => r.scope === `tenant:${ids.acme}`), "Acme's people")
    expect(locationText()).toBe(`/admin/t/${ids.acme}/users/all`)
    await click(trigger())
    await settle(() => items().length === 2, 'the choices')
    expect(items().map(label)).toEqual(['Default', 'Acme'])

    // A tenant they hold nothing in is not theirs to enter: the address goes to their own console.
    await open(
      (id) => `/admin/t/${id.beta}/users/all`,
      (d) => {
        asTenantAdmin(d)
        d.admin.scopeTenants.push(ids.acme)
      },
      false,
    )
    await settle(() => locationText() === '/admin/users/all', 'sent to their own console')
    expect(adminCalls().filter((r) => r.scope)).toEqual([])
    // Their own tenant is the console without a scope.
    await choose('Acme')
    await settle(() => locationText() === `/admin/t/${ids.acme}/users`, 'in Acme')
    await choose('Default')
    await settle(() => locationText() === '/admin/users', 'in their own')
  })

  it('shows the one tenant a tenant administrator has as its name, without a menu', async () => {
    await open(() => '/admin/users/all', asTenantAdmin)
    await settle(() => card() !== null, 'the card')
    expect(card()!.querySelector('[data-slot="scope-current"]')!.textContent).toBe('Default')
    expect(card()!.textContent).toContain(tt.scope.selector.tenantSub)
    expect(trigger()).toBeNull()
    expect(card()!.querySelector('[role="group"]')?.getAttribute('aria-label')).toBe(tt.scope.selector.label)
  })

  it('shows a site administrator who administers no tenant of their own the whole site, the default organization and the first organizations, with a search for the rest', async () => {
    await open(
      () => '/admin/users/all',
      () => {},
    )
    await settle(() => trigger() !== null, 'the switcher')
    expect(trigger()!.getAttribute('aria-label')).toBe(tt.scope.selector.current(tt.scope.selector.site))
    await click(trigger())
    // Shown without typing anything.
    await settle(() => items().length === 4, 'the places')
    expect(items().map(label)).toEqual([tt.scope.selector.site, 'Default', 'Acme', 'Beta Labs'])
    expect(document.querySelector('[data-slot="scope-panel"] [role="combobox"]')).not.toBeNull()
    // In a low window the list gets shorter, and the field stays.
    expect(keepsHeight(document.querySelector('[data-slot="scope-list"]')!)).toEqual([])
    expect(document.querySelector('[data-slot="scope-hint"]')?.textContent).toBe(tt.scope.selector.searchHint)
    await click(document.body)
    // Entered from a tenant's page: the way back is in the menu.
    await open(
      (id) => `/admin/t/${id.acme}/users/all`,
      () => {},
    )
    await settle(() => trigger()?.getAttribute('aria-label') === tt.scope.selector.current('Acme'), 'Acme chosen')
    await click(trigger())
    await settle(() => items().length === 4, 'the choices')
    // Acme, entered now, is the first of the remembered places.
    expect(items().map(label)).toEqual([tt.scope.selector.site, 'Default', 'Acme', 'Beta Labs'])
    expect(
      items()
        .find((i) => label(i) === 'Acme')!
        .getAttribute('aria-selected'),
    ).toBe('true')
  })

  it("reads the list again when a person's role changes, rather than waiting out its freshness", async () => {
    await open(() => '/admin/users/all', dual)
    const asked = () => m!.requests.filter((r) => r.url === '/api/admin/scopes').length
    await settle(() => asked() === 1 && document.querySelectorAll('[data-user]').length > 0, 'the list and the people')
    const row = document.querySelector('[data-user]')!
    await click(row.querySelector(`button[aria-label*="${tc.table.more}"]`))
    await settle(
      () => [...document.querySelectorAll('[role="menuitem"]')].some((i) => i.textContent === tc.users.disable),
      'menu',
    )
    await click([...document.querySelectorAll('[role="menuitem"]')].find((i) => i.textContent === tc.users.disable))
    await settle(() => asked() === 2, 'the list asked again')
  })

  it('truncates a long name instead of widening the page, and keeps it whole in the title', async () => {
    const long = 'An organization with a very long name that would not fit in any header'
    await open(
      () => '/admin/users/all',
      (d) => {
        d.admin.tenants.find((t) => t.id === ids.acme)!.name = long
        dual(d)
      },
    )
    await settle(() => trigger() !== null, 'the selector')
    await choose(long)
    await settle(() => trigger()?.getAttribute('aria-label') === tt.scope.selector.current(long), 'chosen')
    expect(trigger()!.title).toBe(long)
    expect(trigger()!.querySelector('[data-slot="scope-current"]')!.className).toContain('truncate')
  })

  it('is the card under the brand in the sidebar: the scope, what the person is there, and a menu to change it', async () => {
    await open(() => '/admin/users/all', dual)
    await settle(() => trigger() !== null, 'the selector')
    const aside = document.querySelector('aside')!
    expect(aside.contains(trigger())).toBe(true)
    // After the brand row, before the sections.
    const brand = aside.querySelector('[data-slot="admin-brand"]')!
    const nav = aside.querySelector('nav')!
    expect(brand.compareDocumentPosition(card()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(card()!.compareDocumentPosition(nav) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(trigger()!.querySelector('[data-slot="scope-current"]')!.textContent).toBe(tt.scope.selector.site)
    expect(trigger()!.textContent).toContain(tt.scope.selector.siteSub)
    // No strip above the page any more.
    expect(document.querySelector('[data-slot="scope-bar"]')).toBeNull()
    // A real button, in the tab order, so the keyboard opens it.
    expect(trigger()!.tagName).toBe('BUTTON')
    expect(trigger()!.tabIndex).toBeGreaterThanOrEqual(0)
    await click(trigger())
    await settle(() => items().length === 4, 'the menu')
  })

  it('shows the mark alone on the folded rail, named by its tooltip and label, and still opens the menu', async () => {
    await open(() => '/admin/users/all', dual)
    await settle(() => trigger() !== null, 'the selector')
    await click(document.querySelector(`aside button[aria-label="${tc.collapse}"]`))
    expect(document.querySelector('aside')!.getAttribute('data-collapsed')).toBe('true')
    expect(trigger()!.getAttribute('aria-label')).toBe(tt.scope.selector.current(tt.scope.selector.site))
    expect(trigger()!.title).toBe(tt.scope.selector.site)
    expect(trigger()!.querySelector('[data-slot="scope-current"]')).toBeNull()
    await click(trigger())
    await settle(() => items().length === 4, 'the menu')
    await click(items().find((i) => label(i) === 'Acme'))
    await settle(() => locationText() === `/admin/t/${ids.acme}/users`, 'in Acme')
    await settle(() => trigger()?.getAttribute('aria-label') === tt.scope.selector.current('Acme'), 'Acme chosen')
    // The control the person used is drawn anew for the scope, and has the focus again.
    await settle(() => document.activeElement === trigger(), 'the focus on the selector')
    // One place only: the mark, named, no menu.
    await open(() => '/admin/users/all', asTenantAdmin)
    await settle(() => card() !== null, 'the card')
    await click(document.querySelector(`aside button[aria-label="${tc.collapse}"]`))
    expect(card()!.querySelector('[role="group"]')!.getAttribute('aria-label')).toContain('Default')
    expect(card()!.querySelector('[role="group"]')!.getAttribute('title')).toBe('Default')
    expect(trigger()).toBeNull()
  })

  it('is the same card at the top of the phone menu, which closes when a scope is chosen', async () => {
    await open(() => '/admin/users/all', dual)
    await settle(() => trigger() !== null, 'the selector')
    await click(document.querySelector(`button[aria-label="${tc.menu}"]`))
    await settle(() => document.querySelector('[data-slot="scope-drawer"]') !== null, 'the drawer')
    const inDrawer = () =>
      document.querySelector<HTMLElement>('[data-slot="scope-drawer"] [data-slot="popover-trigger"]')!
    expect(inDrawer().querySelector('[data-slot="scope-current"]')!.textContent).toBe(tt.scope.selector.site)
    await click(inDrawer())
    await settle(() => items().length === 4, 'the menu')
    await click(items().find((i) => label(i) === 'Beta Labs'))
    await settle(() => locationText() === `/admin/t/${ids.beta}/users`, 'in Beta')
    await settle(() => document.querySelector('[data-slot="scope-drawer"]') === null, 'the drawer closed')
  })

  it('names the scope first in the trail along the top, and follows the choice', async () => {
    await open(() => '/admin/users/invites', dual)
    const crumb = (k: string) => document.querySelector(`[data-slot="admin-topbar"] [data-crumb="${k}"]`)
    await settle(() => crumb('scope') !== null, 'the trail')
    expect(crumb('scope')!.textContent).toBe(tt.scope.selector.site)
    // On a tablet too: the rail starts folded there, and the name is in the trail.
    expect(crumb('scope')!.className).not.toContain('hidden')
    expect(crumb('scope')!.querySelector('span')!.className).toContain('truncate')
    expect(crumb('scope')!.className).toContain('max-w-')
    await choose('Acme')
    await settle(() => crumb('scope')?.textContent === 'Acme', 'the trail follows')
    expect(crumb('scope')!.querySelector('span')!.title).toBe('Acme')
  })

  describe('for a member of one tenant who administers another', () => {
    // Only a member in their own tenant: no key of their own, a role in Acme.
    const memberOf = (d: FixtureData) => {
      const me = d.auth.users[0]
      me.siteAdmin = false
      me.role = 'member'
      me.permissions = MEMBER_PERMISSIONS
      // Of another organization too: with one alone the session's own keys say all there is.
      for (const id of [ids.acme, ids.beta]) d.admin.members[id] = [membership(me.id)]
    }
    const menu = (
      <SidebarProvider>
        <UserMenu />
        <Routes>
          <Route path="/admin/*" element={<AdminGate />} />
          <Route path="*" element={<div>elsewhere</div>} />
        </Routes>
      </SidebarProvider>
    )
    const adminItem = () =>
      [...document.querySelectorAll('[role="menuitem"]')].find((i) => i.textContent === t.userMenu.admin)
    const openMenu = async (to: string, scene: (d: FixtureData) => void) => {
      await m?.unmount()
      m = await mount(menu, {
        signIn: true,
        fixtures: {
          mode: 'accounts',
          empty: true,
          data: (d) => {
            tenancyOn(d)
            ids.acme = addTenant(d, 'acme', 'Acme').id
            ids.beta = addTenant(d, 'beta', 'Beta Labs').id
            scene(d)
          },
        },
        entries: () => [to],
      })
    }
    const userButton = () => document.querySelector<HTMLElement>('[data-slot="dropdown-menu-trigger"]')
    // The menu has the answer, not only the cache: the page is told of it a moment later, and an open menu takes nothing
    // in. What the menu was drawn with is what is remembered (lib/known).
    const consoleTold = (offered: boolean) =>
      settle(
        () =>
          Object.entries(localStorage).some(
            ([key, said]) =>
              key.startsWith('pb.known.') &&
              Object.values(JSON.parse(said as string) as Record<string, Record<string, boolean>>).some(
                (place) => place.console === offered,
              ),
          ),
        'the menu knows of the console',
      )

    it('opens the console in the first tenant they administer, and only that one', async () => {
      await open(
        () => '/admin/users',
        (d) => {
          memberOf(d)
          d.admin.scopeTenants.push(ids.acme)
        },
      )
      await settle(() => locationText() === `/admin/t/${ids.acme}/users`, 'in Acme')
      await settle(() => adminCalls().some((r) => r.scope === `tenant:${ids.acme}`), "Acme's people, in its scope")
      expect(card()!.querySelector('[data-slot="scope-current"]')!.textContent).toBe('Acme')
      expect(trigger()).toBeNull()
      // They are in their console, not a site administrator acting in a tenant's: no bar that leads to the site's page.
      expect(document.querySelector('[data-slot="scope-banner"]')).toBeNull()
      // Their own tenant and any other is not theirs to act in: the address goes to Acme.
      await open(
        (id) => `/admin/t/${id.beta}/users/all`,
        (d) => {
          memberOf(d)
          d.admin.scopeTenants.push(ids.acme)
        },
      )
      await settle(() => locationText().startsWith(`/admin/t/${ids.acme}/`), 'sent to Acme')
      expect(adminCalls().filter((r) => r.scope && r.scope !== `tenant:${ids.acme}`)).toEqual([])
    })

    const inviteButton = () => [...document.querySelectorAll('a')].find((a) => a.textContent === tc.users.invite)
    const rowMenus = () => document.querySelectorAll(`button[aria-label*="${tc.members.more}"]`)
    const checks = () => document.querySelectorAll('tbody input[type="checkbox"]')

    it("offers a person who administers only B all of B's controls, from the keys B gives them", async () => {
      await open(
        () => '/admin/users',
        (d) => {
          memberOf(d)
          d.admin.scopeTenants.push(ids.acme)
        },
      )
      await settle(() => document.querySelectorAll('[data-member]').length > 0, "Acme's people")
      expect(inviteButton()).toBeDefined()
      expect(rowMenus().length).toBeGreaterThan(0)
    })

    it('settles in the scope when the person is also one of its people: no redirect between the two addresses', async () => {
      // A member of Acme (their current organization) who administers Acme by the list of scopes: "/admin" leads
      // to "/admin/t/acme" and the scope's own address must not lead back (it did, without end).
      await open(
        () => '/admin/users',
        (d) => {
          memberOf(d)
          d.admin.scopeTenants.push(ids.acme)
        },
      )
      await settle(() => locationText() === `/admin/t/${ids.acme}/users`, 'in the scope')
      await settle(() => document.querySelectorAll('[data-member]').length > 0, "Acme's people")
      // Nothing keeps going once it has settled: a bounded number of requests in all, and none more after a pause.
      const count = () => m!.requests.length
      const at = count()
      await new Promise((r) => setTimeout(r, 400))
      expect(count()).toBe(at)
      expect(at).toBeLessThan(60)
      expect(locationText()).toBe(`/admin/t/${ids.acme}/users`)
    })

    it('offers a narrow role in B no write control, whatever their own tenant gives', async () => {
      await open(
        () => '/admin/users',
        (d) => {
          // An administrator of their own tenant, with only the keys to read in Acme.
          asTenantAdmin(d)
          d.admin.scopeTenants.push(ids.acme)
          d.admin.scopeKeys[ids.acme] = ['tenant.settings.read', 'tenant.users.read']
        },
        false, // their own tenant is the default one: they hold a role in Acme, they are not one of its people
      )
      await settle(() => locationText() === '/admin/users', 'in their own console')
      await settle(() => inviteButton() !== undefined, "their own tenant's invite")
      await open(
        (id) => `/admin/t/${id.acme}/users`,
        (d) => {
          asTenantAdmin(d)
          d.admin.scopeTenants.push(ids.acme)
          d.admin.scopeKeys[ids.acme] = ['tenant.settings.read', 'tenant.users.read']
        },
        false, // their own tenant is the default one: they hold a role in Acme, they are not one of its people
      )
      await settle(() => document.querySelectorAll('[data-member]').length > 0, "Acme's people")
      expect(inviteButton()).toBeUndefined()
      // Reading a person's roles is theirs (it needs the key to read people); every other action of the row is a write.
      await click(rowMenus()[0])
      await settle(() => document.querySelectorAll('[role="menuitem"]').length > 0, 'the menu')
      expect([...document.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent)).toEqual([tr.subject.manage])
      expect(checks().length).toBe(0)
    })

    it('asks nothing for a member of one organization, whose keys the session has said', async () => {
      await openMenu('/admin', (d) => {
        memberOf(d)
        delete d.admin.members[ids.beta]
      })
      await settle(() => userButton() !== null, 'the user menu')
      await click(userButton())
      await settle(() => document.querySelectorAll('[role="menuitem"]').length > 0, 'the menu')
      expect(adminItem()).toBeUndefined()
      expect(m!.requests.some((r) => r.url === '/api/admin/scopes')).toBe(false)
    })

    it('shows the way into the console in their menu; someone who administers nothing gets neither', async () => {
      await openMenu('/', (d) => {
        memberOf(d)
        d.admin.scopeTenants.push(ids.acme)
      })
      await settle(() => userButton() !== null, 'the user menu')
      await consoleTold(true)
      await click(userButton())
      await settle(() => adminItem() !== undefined, 'the console item')

      await openMenu('/admin', memberOf)
      await consoleTold(false)
      await settle(() => userButton() !== null, 'the user menu')
      await click(userButton())
      await settle(() => document.querySelectorAll('[role="menuitem"]').length > 0, 'the menu')
      expect(adminItem()).toBeUndefined()
      // And the address is one that does not exist.
      await settle(() => document.body.textContent?.includes('elsewhere') === false, 'no page')
      expect(locationText().startsWith('/admin/t/')).toBe(false)
    })
  })

  describe('the places offered before anything is typed', () => {
    const HOME = '0000000000'
    const fills = () => m!.requests.filter((r) => r.url === '/api/admin/tenants?limit=8')
    const remembered = (d: FixtureData) => `pb.admin.recentScopes.${d.auth.users[0]!.id}`
    let me = ''
    // Nine more organizations, after Acme and Beta by name.
    const many = (d: FixtureData) => {
      me = d.auth.users[0]!.id
      for (let i = 1; i <= 9; i++) ids[`zeta${i}`] = addTenant(d, `zeta${i}`, `Zeta ${i}`).id
    }
    const stored = () => JSON.parse(localStorage.getItem(`pb.admin.recentScopes.${me}`) ?? '[]') as string[]

    it('lists the remembered places after the listed ones, then fills up to eight organizations by name with one request', async () => {
      await open(
        () => '/admin/users/all',
        (d) => {
          many(d)
          localStorage.setItem(remembered(d), JSON.stringify([ids.zeta9, ids.zeta8, 'NOSUCHTNT0']))
        },
      )
      await settle(() => trigger() !== null, 'the selector')
      await click(trigger())
      await settle(() => items().length === 9, 'the places')
      expect(items().map(label)).toEqual([
        tt.scope.selector.site,
        'Default',
        'Zeta 9',
        'Zeta 8',
        'Acme',
        'Beta Labs',
        'Zeta 1',
        'Zeta 2',
        'Zeta 3',
      ])
      // No place twice, the current one marked.
      expect(new Set(items().map((i) => i.dataset.value)).size).toBe(items().length)
      expect(
        items()
          .filter((i) => i.getAttribute('aria-selected') === 'true')
          .map(label),
      ).toEqual([tt.scope.selector.site])
      // The one that no longer leads anywhere is taken out of the device's list.
      await settle(() => !stored().includes('NOSUCHTNT0'), 'the stale one forgotten')
      expect(stored()).toEqual([ids.zeta9, ids.zeta8])
      // One request for the first organizations, of the site's own client, however often the panel opens.
      await click(document.body)
      await settle(() => items().length === 0, 'closed')
      await click(trigger())
      await settle(() => items().length === 9, 'open again')
      expect(fills().length).toBe(1)
      expect(fills()[0]!.scope).toBeFalsy()
      expect(m!.requests.filter((r) => r.url.startsWith('/api/admin/tenants?')).length).toBe(1)
    })

    it('remembers the places entered, newest first, at most five', async () => {
      await open(() => '/admin/users/all', many)
      // The first ones are offered; Zeta 6 is past the eight, and is found by its name.
      for (const n of [1, 2, 3, 4, 5, 6, 2]) {
        if (n === 6) {
          await settle(() => trigger() !== null, 'the selector')
          await click(trigger())
          await settle(() => items().length > 0, 'the panel')
          const field = document.querySelector<HTMLInputElement>('[data-slot="scope-panel"] [role="combobox"]')!
          await type(field, 'Zeta 6')
          await settle(() => items().some((i) => label(i) === 'Zeta 6'), 'Zeta 6 found')
          await click(items().find((i) => label(i) === 'Zeta 6'))
          await settle(() => items().length === 0, 'the menu closed')
        } else await choose(`Zeta ${n}`)
        await settle(() => locationText() === `/admin/t/${ids[`zeta${n}`]}/users`, `in Zeta ${n}`)
      }
      // Stored once the organization has loaded.
      await settle(() => stored()[0] === ids.zeta2, 'Zeta 2 remembered')
      expect(stored()).toEqual([ids.zeta2, ids.zeta6, ids.zeta5, ids.zeta4, ids.zeta3])
      expect(stored().length).toBe(RECENT_SCOPES_MAX)
      await click(trigger())
      await settle(() => items().length > 0, 'the panel')
      expect(items().map(label).slice(0, 7)).toEqual([
        tt.scope.selector.site,
        'Default',
        'Zeta 2',
        'Zeta 6',
        'Zeta 5',
        'Zeta 4',
        'Zeta 3',
      ])
    })

    it('asks nothing more for someone who is not a site administrator: no search, no fill', async () => {
      await open(
        () => '/admin/users/all',
        (d) => {
          many(d)
          asTenantAdmin(d)
          d.admin.scopeTenants.push(ids.acme)
          // A place they once entered and no longer administer is not offered, and is forgotten.
          localStorage.setItem(remembered(d), JSON.stringify([ids.zeta1, ids.acme]))
        },
        false,
      )
      await settle(() => trigger() !== null, 'the selector')
      await click(trigger())
      await settle(() => items().length === 2, 'the places')
      expect(items().map(label)).toEqual(['Default', 'Acme'])
      expect(document.querySelector('[data-slot="scope-panel"] [role="combobox"]')).toBeNull()
      await settle(() => stored().length === 1, 'the other one forgotten')
      expect(stored()).toEqual([ids.acme])
      expect(
        m!.requests.filter((r) => r.url.startsWith('/api/admin/tenants?') || r.url.startsWith('/api/admin/tenants/')),
      ).toEqual([])
    })

    it('enters the default organization as an organization: its pages carry its scope, and its settings point to the site', async () => {
      await open(() => '/admin/users/all', many)
      await choose('Default')
      await settle(() => locationText() === `/admin/t/${HOME}/users`, 'in the default organization')
      // Its people are accounts (it has no memberships), listed in its scope.
      await settle(
        () => adminCalls().some((r) => r.url.startsWith('/api/users') && r.scope === `tenant:${HOME}`),
        'its people, in its scope',
      )
      await settle(() => document.querySelectorAll('[data-user]').length > 0, 'its people shown')
      expect(m!.requests.some((r) => r.url.startsWith(`/api/admin/tenants/${HOME}/members`))).toBe(false)
      // An account is acted on from the whole site: no write here, and each person's page is the site's.
      expect(document.querySelector(`button[aria-label*="${tc.table.more}"]`)).toBeNull()
      const person = document.querySelector<HTMLAnchorElement>('[data-user] a[href*="/admin/user/"]')
      expect(person?.getAttribute('href')?.startsWith('/admin/user/')).toBe(true)
      expect(trigger()!.getAttribute('aria-label')).toBe(tt.scope.selector.current('Default'))
      // A site administrator acting there by the site's keys: the bar says so.
      await settle(() => document.querySelector('[data-slot="scope-banner"]') !== null, 'the bar')
      // Its settings: none of its own, and the way to the site's.
      await open(() => `/admin/t/${HOME}/settings`, many)
      await settle(() => document.querySelector('[data-slot="default-settings"]') !== null, 'the note')
      const link = document.querySelector<HTMLAnchorElement>('[data-slot="default-settings"] a')!
      expect(link.textContent).toBe(tt.scope.defaultSettings.link)
      expect(link.getAttribute('href')!.startsWith('/admin/settings/')).toBe(true)
      // No layer of its own to edit.
      expect(document.getElementById('settings-tenant-heading')).toBeNull()
      expect(m!.requests.some((r) => r.method !== 'GET' && r.url.includes('/settings'))).toBe(false)
    })

    it('shows nothing and then takes it away while the rest is read: rows are only added, below the ones shown', async () => {
      let release = () => {}
      const held = new Promise<void>((r) => (release = r))
      await open(
        () => '/admin/users/all',
        (d) => {
          many(d)
          localStorage.setItem(remembered(d), JSON.stringify([ids.zeta9]))
        },
        true,
        (_m, url) => (url === '/api/admin/tenants?limit=8' ? held : 0),
      )
      await settle(() => trigger() !== null, 'the selector')
      await click(trigger())
      await settle(() => items().length === 2, 'the listed places')
      // Seen over time, each list of rows begins with the one before it.
      const seen: string[][] = [items().map((i) => i.dataset.value!)]
      const watch = new MutationObserver(() => {
        const now = items().map((i) => i.dataset.value!)
        if (now.join() !== seen[seen.length - 1]!.join()) seen.push(now)
      })
      watch.observe(document.body, { childList: true, subtree: true })
      expect(items().map(label)).toEqual([tt.scope.selector.site, 'Default'])
      // One line where the rest will be, a row's height.
      const loading = document.querySelector('[data-slot="scope-loading"]')!
      expect(loading.textContent).toBe(tt.scope.selector.loadingMore)
      expect(loading.className).toContain('min-h-12')
      release()
      await settle(() => items().length === 9, 'all of them')
      watch.disconnect()
      expect(document.querySelector('[data-slot="scope-loading"]')).toBeNull()
      expect(items().map(label).slice(0, 3)).toEqual([tt.scope.selector.site, 'Default', 'Zeta 9'])
      for (let i = 1; i < seen.length; i++) expect(seen[i]!.slice(0, seen[i - 1]!.length)).toEqual(seen[i - 1])
    })
  })
})
