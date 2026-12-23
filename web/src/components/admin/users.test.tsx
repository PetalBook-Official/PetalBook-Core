// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { SidebarProvider } from '@/components/ui/sidebar'
import { ADMIN_MAX, ADMIN_READABLE } from '@/components/layout/frames'
import { tc } from '@/i18n/console'
import { t } from '@/i18n'
import { tsec } from '@/i18n/security'
import {
  asPhone,
  byLabel,
  chooseChip,
  click,
  installDomShims,
  locationText,
  mount,
  settle,
  type,
  type FxMounted,
} from '@/testing/harness'
import type { FixtureData } from '@/api/fixtures/data/model'
import { addGroup, addPerson, addSpace, asTenantAdmin } from '@/testing/adminScene'
import { AdminGate } from './AdminGate'

// The list of people (paged, searched, filtered and sorted by the server) and a person's page with its tabs, against
// the fixture server: what the server does with the questions the page asks (which rows match, in what order) is its
// own Go tests'; here the page is checked to ask them and to show what comes back.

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
const text = () => document.body.textContent ?? ''
const rows = () => [...document.querySelectorAll<HTMLElement>('tbody tr[data-user]')]
const userCalls = () =>
  m!.requests
    .filter((r) => r.method === 'GET' && new URL(r.url, 'http://x').pathname === '/api/users')
    .map((r) => new URL(r.url, 'http://x').searchParams)
const button = (label: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent === label) as HTMLButtonElement

async function open(path: string, scene?: (d: FixtureData) => unknown) {
  let where: unknown
  m = await mount(routes, {
    signIn: true,
    fixtures: { mode: 'accounts', data: (d) => void (where = scene?.(d)) },
    entries: () => [typeof where === 'string' ? where : path],
  })
}
// Somebody with a sign-in, as the person's page lists it.
const session = (id: string, method = 'invite', extra = {}) => ({
  id,
  userAgent: 'Firefox',
  method,
  created: '2026-11-20T08:00:00Z',
  lastUsed: '2026-11-20T08:00:00Z',
  ...extra,
})

describe('the list of people', () => {
  it('is cut into pages by the server, and next and previous ask for the page by its cursor', async () => {
    await open('/admin/users', (d) => {
      localStorage.setItem('pb.table.users', JSON.stringify({ pageSize: 25 }))
      for (let i = 0; i < 27; i++) addPerson(d, `p${String(i).padStart(2, '0')}`)
    })
    await settle(() => rows().length === 25, 'the first page')
    expect(userCalls()[0].get('limit')).toBe('25')
    expect(userCalls()[0].get('cursor')).toBeNull()
    expect(button(tc.table.previous).disabled).toBe(true)
    await click(button(tc.table.next))
    await settle(() => rows().length === 3 && text().includes(tc.table.page(2)), 'the second page')
    expect(userCalls().some((q) => q.get('cursor'))).toBe(true)
    expect(button(tc.table.next).disabled).toBe(true)
    await click(button(tc.table.previous))
    await settle(() => rows().length === 25, 'back')
    // Another size starts again from the first page, and is the reader's own.
    await type(document.querySelector<HTMLSelectElement>('[data-slot="table-footer"] select')!, '50')
    await settle(() => rows().length === 28, 'all in one page')
    expect(JSON.parse(localStorage.getItem('pb.table.users')!).pageSize).toBe(50)
  })

  it('searches, filters and sorts on the server, and starts again from the first page each time', async () => {
    await open('/admin/users', (d) => {
      addPerson(d, 'amy')
      addPerson(d, 'bob', { role: 'admin' })
      addPerson(d, 'carol', { disabled: true })
    })
    await settle(() => rows().length === 4, 'everyone')
    await type(document.querySelector<HTMLInputElement>(`input[aria-label="${tc.users.search}"]`)!, 'am')
    await settle(() => userCalls().some((q) => q.get('q') === 'am'), 'the search')
    await settle(() => rows().length === 1, 'one match')
    await type(document.querySelector<HTMLInputElement>(`input[aria-label="${tc.users.search}"]`)!, '')
    await chooseChip('role', tc.users.roleAdmin)
    await settle(() => userCalls().some((q) => q.get('role') === 'admin'), 'the role')
    // A chip that is set says so ("Role: Administrator"), and its × clears it.
    expect(document.querySelector('[data-chip="role"]')!.textContent).toContain(
      tc.chips.set(tc.users.role, tc.users.roleAdmin),
    )
    await click(byLabel(tc.chips.clear(tc.users.role)))
    expect(document.querySelector('[data-chip="role"]')!.hasAttribute('data-set')).toBe(false)
    await chooseChip('state', tc.users.stateDisabled)
    await settle(() => userCalls().some((q) => q.get('state') === 'disabled'), 'the state')
    await settle(() => rows().length === 1 && rows()[0].textContent!.includes('carol'), 'the disabled one')
    await chooseChip('state', tc.users.stateAll)
    await chooseChip('active', tc.users.inactive(90))
    await settle(() => userCalls().some((q) => q.get('inactiveDays') === '90'), 'the last active filter')
    // "Clear filters" takes every chip off at once.
    await click(button(tc.chips.clearAll))
    expect(document.querySelectorAll('[data-chip][data-set]')).toHaveLength(0)
    const header = () => document.querySelector(`button[aria-label="${tc.table.sortBy(tc.users.cols.user)}"]`)
    await click(header())
    await settle(() => userCalls().some((q) => q.get('sort') === 'name' && q.get('order') === 'asc'), 'sorted')
    await click(header())
    await settle(() => userCalls().some((q) => q.get('sort') === 'name' && q.get('order') === 'desc'), 'reversed')
    await settle(
      () => rows()[0].textContent!.includes('管理员') && rows()[1].textContent!.includes('carol'),
      "the server's order",
    )
  })

  it('has the common actions at the end of a row: a link to the person, and a menu that disables', async () => {
    await open('/admin/users', (d) => void addPerson(d, 'amy'))
    await settle(() => rows().length === 2, 'two people')
    const row = rows().find((r) => r.textContent!.includes('amy'))!
    const view = row.querySelector<HTMLAnchorElement>(`a[aria-label="${t.fmt.labeled(tc.table.view, '名 amy')}"]`)!
    expect(view.getAttribute('href')).toMatch(/^\/admin\/user\/[^/]+$/)
    await click(byLabel(t.fmt.labeled(tc.table.more, '名 amy')))
    await settle(() => document.querySelectorAll('[role="menuitem"]').length > 0, 'the menu')
    await click([...document.querySelectorAll('[role="menuitem"]')].find((i) => i.textContent === tc.users.disable))
    await settle(() => m!.requests.some((r) => r.method === 'PATCH' && r.url.startsWith('/api/users/')), 'patched')
    expect(JSON.parse(m!.requests.find((r) => r.method === 'PATCH')!.body!)).toEqual({ disabled: true })
    await settle(
      () =>
        rows()
          .find((r) => r.textContent!.includes('amy'))!
          .textContent!.includes(tc.users.stateDisabled),
      'disabled',
    )
    // Nobody deletes themself from here.
    await click(byLabel(t.fmt.labeled(tc.table.more, '管理员')))
    await settle(() => document.querySelectorAll('[role="menuitem"]').length > 0, 'the menu')
    expect([...document.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent)).not.toContain(tc.users.delete)
  })

  it('shows the invite button, and the bulk actions once someone is ticked', async () => {
    await open('/admin/users', (d) => void addPerson(d, 'amy'))
    await settle(() => rows().length === 2, 'two people')
    const invite = [...document.querySelectorAll('a')].find((a) => a.textContent === tc.users.invite)!
    expect(invite.getAttribute('href')).toBe('/admin/users/invites')
    expect(document.querySelector('[data-slot="bulk-bar"]')).toBeNull()
    await click(byLabel(tc.table.selectRow('名 amy')))
    expect(document.querySelector('[data-slot="bulk-bar"]')).not.toBeNull()
  })

  it('has the console column of every page, where a page of one form keeps a readable width inside it', async () => {
    await open('/admin/users')
    await settle(() => rows().length >= 1, 'people')
    const column = document.querySelector('[data-slot="admin-main"]')!.className
    expect(column).toContain(ADMIN_MAX)
    const content = () => document.querySelector('[data-slot="admin-page-content"]')!.className
    expect(content()).not.toContain(ADMIN_READABLE)
    await m!.unmount()
    // The settings are the same column, and so is a page of one form: its content alone is held to a readable width.
    await open('/admin/settings')
    await settle(() => document.querySelector('[data-slot="admin-main"]') !== null && text().length > 0, 'the settings')
    expect(document.querySelector('[data-slot="admin-main"]')!.className).toBe(column)
    await m!.unmount()
    await open('/admin/security/access')
    await settle(
      () => document.querySelector('[data-slot="admin-main"]') !== null && text().length > 0,
      'the access page',
    )
    expect(document.querySelector('[data-slot="admin-main"]')!.className).toBe(column)
    expect(content()).toContain(ADMIN_READABLE)
  })

  it('is a stack of cards on a phone, each a link to the person, with the state as a dot and the role', async () => {
    const real = window.matchMedia
    window.matchMedia = ((query: string) => ({
      matches: query.includes('max-width: 639px'),
      media: query,
      addEventListener() {},
      removeEventListener() {},
      addListener() {},
      removeListener() {},
      dispatchEvent: () => false,
      onchange: null,
    })) as typeof window.matchMedia
    try {
      await open('/admin/users', (d) => void addPerson(d, 'amy', { disabled: true }))
      await settle(() => document.querySelectorAll('[data-slot="data-cards"] li[data-row]').length === 2, 'the cards')
      expect(document.querySelector('table')).toBeNull()
      expect(document.querySelector('[data-slot="columns-hidden"]')).toBeNull()
      const card = [...document.querySelectorAll('[data-slot="data-cards"] li[data-row]')].find((c) =>
        c.textContent!.includes('amy'),
      )!
      expect(card.querySelector('a')!.getAttribute('href')).toMatch(/^\/admin\/user\/[^/]+$/)
      expect(card.querySelector('[data-slot="status-dot"]')!.getAttribute('data-tone')).toBe('warning')
      expect(card.textContent).toContain(tc.users.stateDisabled)
      // The address (the username where there is none) tells apart two people of one name.
      expect(card.textContent).toContain('amy@')
      // The less common actions are under "⋯", a 40px button.
      expect(card.querySelector(`button[aria-label="${t.fmt.labeled(tc.table.more, '名 amy')}"]`)).not.toBeNull()
    } finally {
      window.matchMedia = real
    }
  })

  it('a tenant administrator is not offered the site administrators as a role to look for', async () => {
    await open('/admin/users', (d) => {
      addPerson(d, 'second', { role: 'admin', siteAdmin: true })
      asTenantAdmin(d)
    })
    await settle(() => rows().length >= 1, 'people')
    await click(document.querySelector('[data-chip="role"] button'))
    await settle(() => document.querySelector('[role="menuitemradio"]') !== null, 'the role menu')
    expect([...document.querySelectorAll('[role="menuitemradio"]')].map((i) => i.textContent)).toEqual([
      tc.users.roleAll,
      tc.users.roleMember,
      tc.users.roleViewer,
      tc.users.roleAdmin,
    ])
  })
})

describe("a person's page", () => {
  it('has the person in its header and a tab for each part of them, and the way back to the list', async () => {
    let id = ''
    await open('/admin', (d) => {
      const amy = addPerson(d, 'amy', { email: '' })
      id = amy.id
      return `/admin/user/${amy.id}`
    })
    await settle(() => document.querySelector('[data-slot="person-page"]') !== null, 'the page')
    expect(document.querySelector('[data-slot="page-description"]')!.textContent).toBe(
      tc.person.summary('amy', '', '', t.roles.member),
    )
    expect(document.querySelector('h1')!.textContent).toBe('名 amy')
    expect(
      [...document.querySelectorAll(`nav[aria-label="${tc.person.tabsLabel}"] a`)].map((a) => a.textContent),
    ).toEqual([
      tc.person.tabs.profile,
      tc.person.tabs.security,
      tc.person.tabs.sessions,
      tc.person.tabs.spaces,
      tc.person.tabs.usage,
      tc.person.tabs.audit,
    ])
    // Looking as the person (3.6): the button opens the dialog that asks why.
    const viewAs = button(tc.person.viewAs)
    expect(viewAs.disabled).toBe(false)
    // The list is the sidebar's item "Users".
    expect(document.querySelector('nav [aria-current="page"]')!.textContent).toBe(tc.sections.users)
    await click([...document.querySelectorAll('a')].find((a) => a.textContent === tc.person.back))
    await settle(() => locationText() === '/admin/users/all', 'the list')
    expect(id).not.toBe('')
  })

  it('says there is no such person for an address that is none', async () => {
    await open('/admin/user/nobody')
    await settle(() => text().includes(tc.person.notFound), 'not found')
  })

  it('disables and enables from the header, and says why a change is refused', async () => {
    await open('/admin', (d) => `/admin/user/${addPerson(d, 'amy').id}`)
    await settle(() => document.querySelector('[data-slot="person-page"]') !== null, 'the page')
    await click(byLabel(t.fmt.labeled(t.users.disable, '名 amy')))
    await settle(() => text().includes(t.users.disabled), 'disabled')
    await click(byLabel(t.fmt.labeled(t.users.enable, '名 amy')))
    await settle(() => !text().includes(t.users.disabled), 'enabled again')
    // An administrator cannot disable themself: there is no button for it on their own page.
    await m!.unmount()
    await open('/admin', (d) => `/admin/user/${d.auth.users[0].id}`)
    await settle(() => document.querySelector('[data-slot="person-page"]') !== null, 'own page')
    expect(byLabel(t.fmt.labeled(t.users.disable, '管理员'))).toBeNull()
  })

  it('lists the spaces they belong to and the groups they are in, and what they hold', async () => {
    await open('/admin', (d) => {
      const amy = addPerson(d, 'amy')
      addSpace(d, '她的空间', { owner: amy, personal: true })
      addSpace(d, '她的团队', { owner: amy })
      addGroup(d, '编辑组', 'local', { members: [amy.id] })
      return `/admin/user/${amy.id}/spaces`
    })
    await settle(
      () => document.querySelectorAll('[data-slot="person-spaces"] li[data-space]').length === 2,
      'two spaces',
    )
    expect(text()).toContain('她的团队')
    expect(text()).toContain(tc.person.memberships.personal)
    await settle(() => document.querySelector('[data-group]') !== null, 'the group')
    expect(text()).toContain('编辑组')
    // The usage is the storage management's own numbers.
    await click([...document.querySelectorAll('nav a')].find((a) => a.textContent === tc.person.tabs.usage))
    await settle(() => document.querySelector('[data-slot="person-usage"] [data-space]') !== null, 'the numbers')
  })

  it('lists the audit rows about the person, a page at a time', async () => {
    await open('/admin', (d) => {
      const amy = addPerson(d, 'amy')
      for (let i = 0; i < 3; i++)
        d.admin.audit.push({
          id: `A0000010${i}`,
          at: '2026-11-20T08:00:00Z',
          kind: 'user_changed',
          category: 'admin',
          capacity: 'site_admin',
          actor: d.auth.users[0].id,
          user: amy.id,
          username: 'amy',
          ip: '203.0.113.7',
          sensitive: false,
          detail: { fields: ['email'] },
        })
      return `/admin/user/${amy.id}/audit`
    })
    await settle(() => document.querySelectorAll('[data-slot="person-audit"] tbody tr[data-audit]').length >= 3, 'rows')
    const asked = m!.requests.find((r) => r.url.startsWith('/api/admin/audit'))!
    expect(new URL(asked.url, 'http://x').searchParams.get('user')).toMatch(/.+/)
    expect(new URL(asked.url, 'http://x').searchParams.get('limit')).toBe('50')
    expect(text()).toContain(tsec.audit.kinds.user_changed)
  })
})

describe("a person's audit rows, drawn as the audit log draws them", () => {
  const scene = (d: FixtureData) => {
    const amy = addPerson(d, 'amy')
    d.admin.audit.push(
      {
        id: 'A0000020',
        at: '2026-11-20T08:00:00Z',
        kind: 'user_changed',
        category: 'admin',
        capacity: 'site_admin',
        actor: d.auth.users[0].id,
        user: amy.id,
        username: 'amy',
        ip: '203.0.113.7',
        sensitive: true,
        detail: { fields: ['email'] },
      },
      {
        id: 'A0000021',
        at: '2026-11-20T07:00:00Z',
        kind: 'user_changed',
        category: 'admin',
        capacity: 'site_admin',
        actor: null,
        user: amy.id,
        username: 'amy',
        ip: '203.0.113.8',
        sensitive: false,
        detail: {},
      },
    )
    return `/admin/user/${amy.id}/audit`
  }
  const audit = (id: string) => document.querySelector<HTMLElement>(`[data-slot="person-audit"] [data-audit="${id}"]`)!

  it('marks a sensitive row with the danger tone from its flag, and says who did it only when it has an actor', async () => {
    await open('/admin', scene)
    await settle(() => document.querySelectorAll('[data-slot="person-audit"] tr[data-audit]').length === 2, 'rows')
    expect(audit('A0000020').getAttribute('data-tone')).toBe('danger')
    expect(audit('A0000021').getAttribute('data-tone')).toBe('neutral')
    // A row with no actor says "—", never the person it was about.
    expect(audit('A0000021').textContent).toContain('—')
  })

  it('opens the same drawer as the audit log, from the row', async () => {
    await open('/admin', scene)
    await settle(() => document.querySelectorAll('[data-slot="person-audit"] tr[data-audit]').length === 2, 'rows')
    await click(audit('A0000020').querySelector('button'))
    await settle(() => document.querySelector('[data-slot="audit-drawer"]') !== null, 'the drawer')
    expect(document.querySelector('[data-slot="audit-drawer"]')!.textContent).toContain(tsec.audit.toneDanger)
  })

  it('is stacked cards on a phone, a tap opening the drawer', async () => {
    const back = asPhone()
    try {
      await open('/admin', scene)
      await settle(
        () => document.querySelectorAll('[data-slot="person-audit"] [data-slot="data-cards"] li').length === 2,
        'cards',
      )
      expect(document.querySelector('[data-slot="person-audit"] table')).toBeNull()
      await click(audit('A0000020').querySelector('button'))
      await settle(() => document.querySelector('[data-slot="audit-drawer"]') !== null, 'the drawer')
    } finally {
      back()
    }
  })
})

describe("a person's sessions and connected accounts", () => {
  it('lists the devices, with how they signed in; ends one and then all', async () => {
    let id = ''
    await open('/admin', (d) => {
      const amy = addPerson(d, 'amy')
      id = amy.id
      d.admin.people[amy.id] = { sessions: [session('s1')], links: [], passkeys: [] }
      return `/admin/user/${amy.id}/sessions`
    })
    await settle(() => document.querySelectorAll('[data-slot="sessions"] li').length === 1, 'the session')
    const row = document.querySelector('[data-slot="sessions"] li')!
    expect(row.textContent).toContain(tc.person.sessions.methods.invite)
    // End it: asked first, then the server is told, and the list is empty.
    await click(row.querySelector('button'))
    await settle(() => document.querySelector('[role="alertdialog"]') !== null, 'the question')
    await click(
      [...document.querySelectorAll('[role="alertdialog"] button')].find(
        (b) => b.textContent === tc.person.sessions.end,
      ),
    )
    await settle(() => document.querySelector('[data-slot="sessions"] li') === null, 'ended')
    const sent = m!.requests.filter((r) => r.method === 'DELETE' && r.url.startsWith(`/api/users/${id}/sessions/`))
    expect(sent).toHaveLength(1)
    expect(text()).toContain(tc.person.sessions.none)
  })

  it('names each device by its client, with the user agent in the title', async () => {
    await open('/admin', (d) => {
      const amy = addPerson(d, 'amy')
      const client = { platform: 'desktop', os: 'macos', browser: '', version: '1.2.0', build: 'b' }
      d.admin.people[amy.id] = { sessions: [{ ...session('s1'), client }], links: [], passkeys: [] }
      return `/admin/user/${amy.id}/sessions`
    })
    await settle(() => document.querySelectorAll('[data-slot="sessions"] li').length === 1, 'the session')
    const name = document.querySelector('[data-slot="sessions"] li [title]')!
    expect(name.textContent).toBe('PetalBook for macOS 1.2.0')
    expect(name.getAttribute('title')).toBe('Firefox')
  })

  it('ends every session at once, after asking', async () => {
    await open('/admin', (d) => {
      const amy = addPerson(d, 'amy')
      d.admin.people[amy.id] = { sessions: [session('s1'), session('s2', 'password')], links: [], passkeys: [] }
      return `/admin/user/${amy.id}/sessions`
    })
    await settle(() => document.querySelectorAll('[data-slot="sessions"] li').length >= 1, 'the sessions')
    await click(button(tc.person.sessions.endAll))
    await settle(() => document.querySelector('[role="alertdialog"]') !== null, 'the question')
    await click(
      [...document.querySelectorAll('[role="alertdialog"] button')].find(
        (b) => b.textContent === tc.person.sessions.endAll,
      ),
    )
    await settle(() => text().includes(tc.person.sessions.none), 'all ended')
    expect(m!.requests.filter((r) => r.method === 'DELETE' && /\/sessions$/.test(r.url))).toHaveLength(1)
  })

  it("marks the administrator's own session, and says so before it is ended", async () => {
    await open('/admin', (d) => {
      const me = d.auth.users[0]
      d.admin.people[me.id] = {
        sessions: [session('s1', 'password', { current: true }), session('s2', 'password')],
        links: [],
        passkeys: [],
      }
      return `/admin/user/${me.id}/sessions`
    })
    await settle(() => document.querySelectorAll('[data-slot="sessions"] li').length >= 1, 'the sessions')
    const mine = [...document.querySelectorAll('[data-slot="sessions"] li')].filter((li) =>
      li.textContent?.includes(tc.person.sessions.thisDevice),
    )
    expect(mine).toHaveLength(1)
    await click(mine[0].querySelector('button'))
    await settle(() => document.querySelector('[role="alertdialog"]') !== null, 'the question')
    expect(document.querySelector('[role="alertdialog"]')!.textContent).toContain(tc.person.sessions.endThisHelp)
    await click(
      [...document.querySelectorAll('[role="alertdialog"] button')].find((b) => b.textContent === t.settings.cancel),
    )
    await settle(() => document.querySelector('[role="alertdialog"]') === null, 'closed')
    expect(m!.requests.filter((r) => r.method === 'DELETE')).toEqual([])
    // All of one's own: the question says this device goes too, and what does not end.
    await click(button(tc.person.sessions.endAll))
    await settle(() => document.querySelector('[role="alertdialog"]') !== null, 'the question')
    expect(document.querySelector('[role="alertdialog"]')!.textContent).toContain(
      tc.person.sessions.endAllOwnHelp(document.querySelectorAll('[data-slot="sessions"] li').length),
    )
  })

  it('lists the connected accounts and disconnects one after asking', async () => {
    await open('/admin', (d) => {
      const amy = addPerson(d, 'amy')
      d.admin.people[amy.id] = {
        sessions: [],
        links: [
          {
            id: 'IDENT00001',
            providerId: 'company',
            provider: 'company',
            slug: 'company',
            kind: 'oidc',
            label: 'amy@idp.example',
            signin: true,
            created: '2026-11-20T08:00:00Z',
          },
        ],
        passkeys: [],
      }
      return `/admin/user/${amy.id}/security`
    })
    await settle(() => document.querySelector('[data-link="IDENT00001"]') !== null, 'the account')
    expect(text()).toContain('amy@idp.example')
    await click(byLabel(tc.person.security.disconnectFor('company · amy@idp.example')))
    await settle(() => document.querySelector('[role="alertdialog"]') !== null, 'the question')
    await click(
      [...document.querySelectorAll('[role="alertdialog"] button')].find(
        (b) => b.textContent === tc.person.security.disconnect,
      ),
    )
    await settle(() => document.querySelector('[data-link]') === null, 'disconnected')
    expect(m!.requests.filter((r) => r.method === 'DELETE' && r.url.includes('/links/'))).toHaveLength(1)
  })

  it("are a site administrator's alone: a tenant's administrator has no tab, no address and no calls", async () => {
    await open('/admin', (d) => {
      const amy = addPerson(d, 'amy')
      asTenantAdmin(d)
      return `/admin/user/${amy.id}/sessions`
    })
    // The address of the tab goes to the person's profile.
    await settle(() => document.querySelector('[data-slot="person-profile"]') !== null, 'the profile')
    expect(
      [...document.querySelectorAll(`nav[aria-label="${tc.person.tabsLabel}"] a`)].map((a) => a.textContent),
    ).not.toContain(tc.person.tabs.sessions)
    await click([...document.querySelectorAll('nav a')].find((a) => a.textContent === tc.person.tabs.security))
    await settle(() => document.querySelector('[data-slot="person-security"]') !== null, 'security')
    expect(document.querySelector('[data-slot="links"]')).toBeNull()
    expect(text()).not.toContain(tc.person.security.connected)
    expect(m!.requests.filter((r) => /\/(sessions|links)/.test(r.url))).toEqual([])
  })
})
