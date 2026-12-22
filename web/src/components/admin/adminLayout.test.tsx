// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router'
import { SidebarProvider } from '@/components/ui/sidebar'
import { tc } from '@/i18n/console'
import { tt } from '@/i18n/tenants'
import { click, installDomShims, locationText, mount, settle, type FxMounted } from '@/testing/harness'
import type { FixtureData } from '@/api/fixtures/data/model'
import { addPerson, addTenant, asOrgAdmin, asTenantAdmin } from '@/testing/adminScene'
import { AdminGate } from './AdminGate'
import * as navPlaces from '@/lib/navPlaces'
import { expectCompactHit, expectTapArea } from '@/testing/touch'

// The frame of the administration: a sidebar of sections with the pages of each along its top, a drawer on a phone, a
// rail that folds on a tablet.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  vi.restoreAllMocks()
})

const routes = (
  <SidebarProvider>
    <Routes>
      <Route path="/admin/*" element={<AdminGate />} />
      <Route path="/s/:space/*" element={<div>a space</div>} />
      <Route path="*" element={<div>elsewhere</div>} />
    </Routes>
  </SidebarProvider>
)
const open = (path: string, scene?: (d: FixtureData) => void) =>
  mount(routes, { signIn: true, fixtures: { mode: 'accounts', data: (d) => void scene?.(d) }, entries: [path] })
// The signed-in person administers their own tenant only.
const tenantAdmin = (d: FixtureData) => {
  addPerson(d, 'second', { role: 'admin', siteAdmin: true })
  asTenantAdmin(d)
}
const sidebar = () => document.querySelector<HTMLElement>('aside[data-collapsed], aside')!
const links = (root: ParentNode = document) =>
  [...root.querySelectorAll(`nav[aria-label="${tc.nav}"] a`)].map((a) => a.textContent?.trim())
const tabs = () => [...document.querySelectorAll(`nav[aria-label="${tc.tabsLabel}"] a`)].map((a) => a.textContent)

describe('the administration frame', () => {
  it('is a sidebar of sections with a way back to the space in its foot, the open one marked', async () => {
    m = await open('/admin/groups')
    await settle(() => document.querySelector('[data-slot="admin-layout"]') !== null, 'the frame')
    expect(document.querySelector('h1')!.textContent).toBe(tc.sections.groups)
    expect(sidebar().getAttribute('aria-label')).toBe(tc.nav)
    expect(sidebar().querySelector(`[data-slot="admin-tag"]`)!.textContent).toBe(tc.adminTag)
    expect(sidebar().className).toContain('w-[232px]')
    const current = document.querySelector('nav [aria-current="page"]')!
    expect(current.textContent).toBe(tc.sections.groups)
    // The marked item is a filled surface in the sidebar's own accent; only its icon is the brand color.
    expect(current.className).toContain('bg-sidebar-accent')
    expect(current.className).toContain('font-medium')
    expect(current.className).not.toContain('text-brand')
    expect(current.querySelector('svg')!.getAttribute('class')).toContain('text-brand')
    // Every item has an icon of its own.
    expect(document.querySelectorAll(`nav[aria-label="${tc.nav}"] a svg`)).toHaveLength(links().length)
    const back = [...document.querySelectorAll('aside a')].find((a) =>
      a.getAttribute('aria-label')?.startsWith('返回'),
    )!
    // In the foot of the sidebar, under the sections (so the sections start higher), above the fold button.
    const foot = back.closest('[data-slot="admin-foot"]')!
    expect(foot.className).toContain('border-t')
    expect(
      sidebar().querySelector('nav')!.compareDocumentPosition(back) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy()
    expect(foot.querySelector(`button[aria-label="${tc.collapse}"]`)).not.toBeNull()
    expect(back.getAttribute('href')).toMatch(/^\/s\//)
    expect(back.textContent).toMatch(/^返回 /)
    await click(back)
    await settle(() => locationText().startsWith('/s/'), 'back in the space')
  })

  it('keeps the foot of the sidebar compact: the version as small text, back and fold in one row of small items', async () => {
    m = await open('/admin/groups')
    await settle(() => document.querySelector('aside [data-slot="version-badge"]') !== null, 'the version')
    const foot = sidebar().querySelector('[data-slot="admin-foot"]')!
    const back = foot.querySelector('a')!
    const fold = foot.querySelector(`button[aria-label="${tc.collapse}"]`)!
    const badge = foot.querySelector('[data-slot="version-badge"]')!
    // Back and fold side by side in one row; the version above them.
    expect(back.parentElement).toBe(fold.parentElement)
    expect(back.parentElement!.className).toContain('flex')
    expect(badge.parentElement).not.toBe(back.parentElement)
    expect(badge.compareDocumentPosition(back) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    // None of the three is a tall row on a desktop (no h-10 / h-11 of its own), and each keeps a 44 px target on a touch screen.
    for (const el of [back, fold, badge]) {
      expect(el.className).not.toMatch(/(^|\s)(md:)?h-(10|11)(\s|$)/)
      expectTapArea(el)
    }
    expect(badge.className).toContain('text-xs')
    // Folded to the rail, the three are small squares on a desktop and still 44 px wide as well as tall on a touch screen.
    await click(fold)
    await settle(() => sidebar().querySelector(`button[aria-label="${tc.expand}"]`) !== null, 'the folded rail')
    const rail = sidebar().querySelector('[data-slot="admin-foot"]')!
    const items = [
      rail.querySelector('a')!,
      rail.querySelector(`button[aria-label="${tc.expand}"]`)!,
      rail.querySelector('[data-slot="version-badge"]')!,
    ]
    for (const el of items) {
      expect(el.className).toContain('size-8')
      expectTapArea(el)
    }
  })

  it('has a compact rail: 32 px rows to a mouse and 44 px to a touch, a quiet active row, a thin scrollbar', async () => {
    m = await open('/admin/groups')
    await settle(() => document.querySelector('[data-slot="admin-layout"]') !== null, 'the frame')
    const links = [...sidebar().querySelectorAll<HTMLElement>('nav a')]
    expect(links.length).toBeGreaterThan(3)
    for (const a of links) {
      expect(a.className).toContain('md:h-8')
      expect(a.className).not.toMatch(/md:h-(10|11)/)
      expect(a.className).toContain('pointer-coarse:min-h-11')
    }
    // The active row is a filled background, not a bordered card with a shadow.
    const on = sidebar().querySelector<HTMLElement>('nav a[aria-current="page"]')!
    expect(on.className).toContain('bg-sidebar-accent')
    expect(on.className).not.toMatch(/ring-1|shadow/)
    const nav = sidebar().querySelector('nav')!
    expect(nav.className).toContain('scroll-thin')
    expect(nav.className).toContain('scroll-gutter')
    for (const label of sidebar().querySelectorAll('[data-slot="nav-group-label"]'))
      expect(label.className).toContain('text-[11px]')
  })

  it('marks the version with an (i) icon and calls it the build version, expanded and folded', async () => {
    m = await open('/admin/groups')
    await settle(() => document.querySelector('aside [data-slot="version-badge"]') !== null, 'the version')
    const badge = () => sidebar().querySelector('[data-slot="version-badge"]')!
    expect(badge().querySelector('[data-slot="version-info"]')).not.toBeNull()
    expect(badge().textContent).toMatch(/\S/)
    const name = badge().getAttribute('aria-label')!
    expect(name).toMatch(/Build version|构建版本/)
    expect(badge().getAttribute('title')).toBe(name)
    await click(sidebar().querySelector(`button[aria-label="${tc.collapse}"]`))
    await settle(() => sidebar().querySelector(`button[aria-label="${tc.expand}"]`) !== null, 'the folded rail')
    expect(badge().querySelector('[data-slot="version-info"]')).not.toBeNull()
    expect(badge().getAttribute('title')).toBe(name)
  })

  it("puts a section's pages along its top, and none when it has one", async () => {
    m = await open('/admin/users')
    await settle(() => locationText() === '/admin/users', 'the section')
    await settle(() => tabs().length === 4, 'the tabs')
    expect(tabs()).toEqual([tc.tabs.users.all, tc.tabs.users.invites, tc.tabs.users.deleted, tc.tabs.users.approvals])
    expect(document.querySelector('nav a[aria-current="page"][href="/admin/users/all"]')).not.toBeNull()
    await click([...document.querySelectorAll('nav a')].find((a) => a.textContent === tc.tabs.users.deleted))
    await settle(() => locationText() === '/admin/users/deleted', 'the page')
    expect(document.title).toContain(tc.tabs.users.deleted)
    await m.unmount()
    m = await open('/admin/groups')
    await settle(() => document.querySelector('[data-slot="admin-layout"]') !== null, 'groups')
    expect(tabs()).toEqual([])
  })

  it("opens the home at /admin, and takes an unknown address there, or a section's own to the section", async () => {
    for (const [from, to] of [
      ['/admin/nothing', '/admin'],
      ['/admin/users/nothing', '/admin/users'],
      ['/admin/home', '/admin'],
      ['/admin', '/admin'],
    ] as const) {
      m = await open(from)
      await settle(() => document.querySelector('[data-slot="admin-layout"]') !== null, `${from}: the frame`)
      await settle(() => locationText() === to, `${from} -> ${to}`)
      await m.unmount()
      m = undefined
    }
  })

  it('falls back to the first section when the person holds no key that opens the home', async () => {
    m = await open('/admin', (d) => {
      d.auth.users[0].permissions = ['tenant.groups.read']
    })
    await settle(() => locationText() === '/admin/users', 'the first section, as before the home existed')
    expect(links()).not.toContain(tc.sections.home)
  })

  it('shows a tenant administrator the sections and pages of their tenant only', async () => {
    m = await open('/admin/storage', tenantAdmin)
    await settle(() => tabs().length > 0, 'the tabs')
    expect(tabs()).toEqual([tc.tabs.storage.manage, tc.tabs.storage.usage])
    expect(links()).not.toContain(tc.sections.security)
    // The pages of the server's own are not theirs: the address goes to the section.
    await m.unmount()
    m = await open('/admin/storage/rules', tenantAdmin)
    await settle(() => locationText() === '/admin/storage', 'sent back to the section')
  })

  it("hides the audit log from a tenant administrator while the site withholds it, and never from the site's", async () => {
    m = await open('/admin/audit', (d) => {
      tenantAdmin(d)
      d.features['features.tenantAudit'] = true
    })
    await settle(() => links().includes(tc.sections.audit), 'the audit section')
    await m.unmount()
    m = await open('/admin/audit', (d) => {
      tenantAdmin(d)
      d.features['features.tenantAudit'] = false
    })
    await settle(() => locationText() === '/admin', 'sent to the home')
    expect(links()).not.toContain(tc.sections.audit)
    await m.unmount()
    m = await open('/admin/audit', (d) => void (d.features['features.tenantAudit'] = false))
    await settle(() => links().includes(tc.sections.audit), 'the site still has it')
  })

  it('folds on a tablet, and the choice is kept in this browser', async () => {
    m = await open('/admin/groups')
    await settle(() => document.querySelector('[data-slot="admin-layout"]') !== null, 'the frame')
    const fold = () =>
      document.querySelector<HTMLButtonElement>(
        `aside button[aria-label="${tc.collapse}"], aside button[aria-label="${tc.expand}"]`,
      )!
    expect(fold().getAttribute('aria-expanded')).toBe('true')
    await click(fold())
    expect(sidebar().getAttribute('data-collapsed')).toBe('true')
    expect(sidebar().className).toContain('w-16')
    expect(localStorage.getItem('pb.admin.collapsed')).toBe('1')
    // A rail still names each item to a screen reader and a pointer.
    expect(document.querySelector(`nav a[aria-label="${tc.sections.groups}"]`)!.getAttribute('title')).toBe(
      tc.sections.groups,
    )
    await m.unmount()
    m = await open('/admin/groups')
    await settle(() => document.querySelector('[data-slot="admin-layout"]') !== null, 'again')
    expect(sidebar().getAttribute('data-collapsed')).toBe('true')
  })

  it('starts folded on a tablet that has no saved choice, and open on a desktop', async () => {
    vi.stubGlobal('innerWidth', 768)
    m = await open('/admin/groups')
    await settle(() => document.querySelector('[data-slot="admin-layout"]') !== null, 'the frame')
    expect(sidebar().getAttribute('data-collapsed')).toBe('true')
    await m.unmount()
    vi.stubGlobal('innerWidth', 1280)
    m = await open('/admin/groups')
    await settle(() => document.querySelector('[data-slot="admin-layout"]') !== null, 'the frame')
    expect(sidebar().getAttribute('data-collapsed')).toBeNull()
    vi.unstubAllGlobals()
  })

  it('is a drawer behind a menu button on a phone, which closes when a section is chosen', async () => {
    m = await open('/admin/groups')
    await settle(() => document.querySelector('[data-slot="admin-layout"]') !== null, 'the frame')
    const menu = document.querySelector<HTMLButtonElement>(`button[aria-label="${tc.menu}"]`)!
    // The button is the phone's: a finger-sized target (the tap box of a 36 px button), hidden from a desktop.
    expectCompactHit(menu)
    expect(menu.closest('header')!.className).toContain('md:hidden')
    expect(document.querySelector('[data-slot="sheet-content"]')).toBeNull()
    await click(menu)
    await settle(() => document.querySelector('[data-slot="sheet-content"]') !== null, 'the drawer')
    const drawer = document.querySelector<HTMLElement>('[data-slot="sheet-content"]')!
    expect(links(drawer)).toContain(tc.sections.users)
    await click([...drawer.querySelectorAll('a')].find((a) => a.textContent === tc.sections.spaces))
    await settle(() => locationText().startsWith('/admin/spaces'), 'the section')
    await settle(() => document.querySelector('[data-slot="sheet-content"]') === null, 'the drawer is closed')
  })

  it('does not carry the app sidebar, and nothing in its frame is wider than the screen', async () => {
    m = await open('/admin/users')
    await settle(() => document.querySelector('[data-slot="admin-layout"]') !== null, 'the frame')
    expect(document.querySelector('[data-slot="sidebar"]')).toBeNull()
    const main = document.querySelector('main')!
    expect(main.className).toContain('min-w-0')
    // The tables scroll in a box of their own.
    await settle(() => document.querySelector('[data-slot="data-table"] .overflow-x-auto') !== null, 'the table')
  })
})

describe('the trail along the top', () => {
  const bar = () => document.querySelector<HTMLElement>('[data-slot="admin-topbar"]')
  const crumbs = () => [...(bar()?.querySelectorAll('[data-crumb]') ?? [])].map((c) => c.textContent)

  it('is a slim bar above the page, on a tablet and a desktop only, named by its label', async () => {
    m = await open('/admin/groups')
    await settle(() => bar() !== null, 'the bar')
    expect(bar()!.className).toContain('hidden')
    expect(bar()!.className).toContain('md:flex')
    expect(bar()!.className).toContain('h-12')
    expect(bar()!.className).toContain('sticky')
    // It sits under the banner and the bar fixed above the app, like the sidebar.
    expect(bar()!.className).toContain('top-(--banner-h)')
    expect(bar()!.querySelector(`nav[aria-label="${tc.crumbsLabel}"]`)).not.toBeNull()
    // The phone's bar is the other one, and is not this.
    expect(document.querySelector('header.md\\:hidden')).not.toBeNull()
    expect(bar()!.contains(document.querySelector('header.md\\:hidden'))).toBe(false)
  })

  it('names the scope, the section, and the page of it when the section has several', async () => {
    m = await open('/admin/users/invites')
    // A site administrator has two places at least (the whole site and the default organization): the trail starts
    // with the one the console is in.
    await settle(() => crumbs().length === 3, 'the trail')
    expect(crumbs()).toEqual([tt.scope.selector.site, tc.sections.users, tc.tabs.users.invites])
    // The page is the one you are on; the section leads back to its first.
    // Only the sidebar's item carries aria-current; the last crumb is plain text.
    expect(bar()!.querySelector('[aria-current]')).toBeNull()
    expect(document.querySelector('aside nav [aria-current="page"]')).not.toBeNull()
    expect(bar()!.querySelector(`a[href="/admin/users"]`)!.textContent).toBe(tc.sections.users)
    await m.unmount()
    // One page only: the section alone, and it is the page.
    m = await open('/admin/groups')
    await settle(() => crumbs().length === 2, 'the trail')
    expect(crumbs()).toEqual([tt.scope.selector.site, tc.sections.groups])
    expect(bar()!.querySelector('[aria-current]')).toBeNull()
    expect(bar()!.querySelector('a[href^="/admin/groups"]')).toBeNull()
  })

  it('follows the page chosen from the tabs, and has no search box', async () => {
    m = await open('/admin/users')
    await settle(() => tabs().length === 4, 'the tabs')
    await click([...document.querySelectorAll('nav a')].find((a) => a.textContent === tc.tabs.users.deleted))
    await settle(() => crumbs().at(-1) === tc.tabs.users.deleted, 'the trail follows')
    expect(bar()!.querySelector('input')).toBeNull()
  })

  it('names the pages of the settings by their group: no page is called Settings, as the section and the heading are', async () => {
    // An organization's own administrator: the default organization's console has no groups of settings.
    m = await open('/admin/settings', (d) => {
      addPerson(d, 'second', { role: 'admin', siteAdmin: true })
      asOrgAdmin(d, addTenant(d, 'ours', 'Ours'))
    })
    await settle(() => tabs().length > 1, 'the tabs')
    expect(tabs()[0]).toBe(tt.settings.groupTabs.features)
    expect(tabs()).not.toContain(tc.sections.settings)
    expect(crumbs().at(-1)).toBe(tt.settings.groupTabs.features)
    expect(crumbs().filter((c) => c === tc.sections.settings)).toHaveLength(1)
    expect(document.title.startsWith(`${tt.settings.groupTabs.features} · ${tc.sections.settings} · ${tc.title}`)).toBe(
      true,
    )
  })

  describe('on a detail page', () => {
    const openAt = async (path: (d: FixtureData) => string, scene?: (d: FixtureData) => void) => {
      let to = ''
      m = await mount(routes, {
        signIn: true,
        fixtures: {
          mode: 'accounts',
          data: (d) => {
            scene?.(d)
            to = path(d)
          },
        },
        entries: () => [to],
      })
    }

    it("leads back to the list from a person's page, and ends in their name", async () => {
      let name = ''
      await openAt(
        (d) => `/admin/user/${d.auth.users[0].id}`,
        (d) => void (name = d.auth.users[0].name),
      )
      await settle(() => crumbs().length === 3 && crumbs()[2] === name, 'the name in the trail')
      expect(crumbs().slice(0, 2)).toEqual([tt.scope.selector.site, tc.sections.users])
      expect(bar()!.querySelector('a[href="/admin/users"]')!.textContent).toBe(tc.sections.users)
      expect(bar()!.querySelector('[aria-current]')).toBeNull()
    })

    it("leads back to the list from a tenant's page, and ends in its name", async () => {
      await openAt(
        () => '/admin/tenants/01TNACMEXX',
        (d) => void addTenant(d, 'acme', 'Acme'),
      )
      await settle(() => crumbs().at(-1) === 'Acme', 'the name in the trail')
      expect(crumbs().slice(0, 2)).toEqual([tt.scope.selector.site, tc.sections.tenants])
      expect(bar()!.querySelector('a[href="/admin/tenants"]')!.textContent).toBe(tc.sections.tenants)
    })

    it('says what the page is while the name is not known', async () => {
      await openAt(
        () => '/admin/user/01NOSUCHUSERXXXXXXXXXXXXXX',
        () => {},
      )
      await settle(() => crumbs().length === 3, 'the trail')
      expect(crumbs()[2]).toBe(tc.crumbPerson)
    })
  })

  it('has the home as its one crumb after the scope at /admin', async () => {
    m = await open('/admin')
    await settle(() => crumbs().length === 2, 'the trail')
    expect(crumbs()).toEqual([tt.scope.selector.site, tc.sections.home])
  })
})

describe('the sidebar in groups', () => {
  const groupsOf = (root: ParentNode = document) =>
    [...root.querySelectorAll('[data-slot="nav-group"]')].map((g) => ({
      label: g.querySelector('[data-slot="nav-group-label"]')!.textContent,
      items: [...g.querySelectorAll('a')].map((a) => a.textContent?.trim()),
    }))

  it('puts the home first, outside every group, and the sections under their labels', async () => {
    m = await open('/admin/groups')
    await settle(() => document.querySelector('[data-slot="nav-group"]') !== null, 'the groups')
    const nav = document.querySelector(`aside nav[aria-label="${tc.nav}"]`)!
    // The first item is the home, a direct child of the list; the groups follow.
    expect(nav.querySelector('ul > li:first-child > a')!.textContent).toBe(tc.sections.home)
    expect(groupsOf(nav)).toEqual([
      { label: tc.groups.people, items: [tc.sections.users, tc.sections.groups, tc.sections.tenants] },
      { label: tc.groups.content, items: [tc.sections.spaces, tc.sections.storage, tc.sections.exports] },
      {
        label: tc.groups.settings,
        items: [tc.sections.settings, tc.sections.security, tc.sections.mail, tc.sections.daily],
      },
      {
        label: tc.groups.oversight,
        items: [tc.sections.audit, tc.sections.reports, tc.sections.feedback, tc.sections.status],
      },
    ])
    // A list under each label, named by it.
    for (const g of nav.querySelectorAll('[data-slot="nav-group"]')) {
      const label = g.querySelector('[data-slot="nav-group-label"]')!
      expect(g.querySelector('ul')!.getAttribute('aria-labelledby')).toBe(label.id)
    }
  })

  it('does not draw a group none of whose sections the person may open', async () => {
    m = await open('/admin/groups', (d) => {
      addPerson(d, 'second', { role: 'admin', siteAdmin: true })
      asTenantAdmin(d)
      d.features['features.tenantAudit'] = false
    })
    await settle(() => document.querySelector('[data-slot="nav-group"]') !== null, 'the groups')
    // A tenant administrator has no tenants, no server status and, with the audit withheld, nothing under Oversight.
    expect(groupsOf().map((g) => g.label)).toEqual([tc.groups.people, tc.groups.content, tc.groups.settings])
    expect(groupsOf()[0].items).toEqual([tc.sections.users, tc.sections.groups])
  })

  it('shows the labels to a screen reader only on the folded rail, with a line between the groups', async () => {
    localStorage.setItem('pb.admin.collapsed', '1')
    m = await open('/admin/groups')
    await settle(() => document.querySelector('[data-slot="nav-group"]') !== null, 'the groups')
    const labels = [...sidebar().querySelectorAll('[data-slot="nav-group-label"]')]
    expect(labels).toHaveLength(4)
    for (const l of labels) expect(l.className).toContain('sr-only')
    for (const g of sidebar().querySelectorAll('[data-slot="nav-group"]')) expect(g.className).toContain('border-t')
    // Open, the labels are seen and the groups are parted by room.
    await m.unmount()
    localStorage.setItem('pb.admin.collapsed', '0')
    m = await open('/admin/groups')
    await settle(() => document.querySelector('[data-slot="nav-group"]') !== null, 'the groups')
    for (const l of sidebar().querySelectorAll('[data-slot="nav-group-label"]'))
      expect(l.className).not.toContain('sr-only')
  })

  it('shows the same labels in the drawer of a phone', async () => {
    m = await open('/admin/groups')
    await settle(() => document.querySelector('[data-slot="admin-layout"]') !== null, 'the frame')
    await click(document.querySelector(`[aria-label="${tc.menu}"]`))
    await settle(() => document.querySelector('[role="dialog"] [data-slot="nav-group"]') !== null, 'the drawer')
    const drawer = document.querySelector('[role="dialog"]')!
    expect(groupsOf(drawer).map((g) => g.label)).toEqual([
      tc.groups.people,
      tc.groups.content,
      tc.groups.settings,
      tc.groups.oversight,
    ])
    // A row is at least 44 px tall on a phone.
    for (const a of drawer.querySelectorAll('nav a')) expect(a.className).toContain('h-11')
  })
})

describe('the way back', () => {
  const link = () => document.querySelector<HTMLAnchorElement>('[data-slot="admin-foot"] a')!
  const opened = async (kept: string) => {
    vi.spyOn(navPlaces, 'adminReturn').mockReturnValue({ to: kept, y: 40 })
    m = await open('/admin/groups')
    await settle(() => link() !== null, 'the frame')
  }

  it('leads to the page the person came from', async () => {
    await opened('/me')
    expect(link().getAttribute('href')).toBe('/me')
    expect(link().getAttribute('aria-label')).toBe(tc.backFallback)
  })

  it('names the space when the page is one of its own', async () => {
    await opened('/me')
    await m!.unmount()
    m = await open('/admin/groups')
    await settle(() => link() !== null, 'the frame')
    vi.mocked(navPlaces.adminReturn).mockReturnValue(null)
    await click(document.querySelector(`button[aria-label="${tc.collapse}"]`)!)
    const home = link().getAttribute('href')!
    const name = link().getAttribute('aria-label')!
    vi.mocked(navPlaces.adminReturn).mockReturnValue({ to: `${home.replace(/\/+$/, '')}/recent`, y: 0 })
    await click(document.querySelector(`button[aria-label="${tc.expand}"]`)!)
    expect(link().getAttribute('href')).toBe(`${home.replace(/\/+$/, '')}/recent`)
    expect(link().getAttribute('aria-label')).toBe(name)
  })
})
