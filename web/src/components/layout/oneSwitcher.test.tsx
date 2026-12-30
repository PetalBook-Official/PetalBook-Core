// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { markSignedIn } from '@/api/client'
import { fixtureFetch } from '@/api/fixtures/fetch'
import { MEMBER_PERMISSIONS, MOCK_ADMIN } from '@/api/fixtures/data/people'
import { sharedSpace, type FixtureData } from '@/api/fixtures/data/model'
import { createFixtureServer, type FixtureServer } from '@/api/fixtures/server'
import { t } from '@/i18n'
import { click, installDomShims, press, settle, type } from '@/testing/harness'
import { giveLogo } from '@/api/fixtures/data/avatars'
import { addTenant, asTenantAdmin } from '@/testing/adminScene'
import { onboardingKey } from '@/lib/onboarding'

// The one switcher at the top of the sidebar: the space in use, with the organization above its name, and one menu with
// the organizations and the spaces.

beforeAll(installDomShims)

let host: HTMLElement | undefined
let root: Root | undefined
const realFetch = globalThis.fetch

beforeEach(() => localStorage.clear())
afterEach(async () => {
  if (root) await act(async () => root!.unmount())
  host?.remove()
  document.body.innerHTML = ''
  globalThis.fetch = realFetch
  markSignedIn()
  root = host = undefined
  vi.resetModules()
})

async function boot(scene?: (d: FixtureData) => void, path = '/'): Promise<FixtureServer> {
  const fx = createFixtureServer({ now: () => Date.now(), mode: 'accounts', data: (d) => void scene?.(d) })
  globalThis.fetch = fixtureFetch(fx)
  // The tour of a first sign-in would open over the menu and take the focus.
  for (const u of fx.data.auth.users)
    localStorage.setItem(onboardingKey(u.id), JSON.stringify({ state: 'done', at: '2026-01-01T00:00:00Z' }))
  const login = await globalThis.fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: MOCK_ADMIN.username, password: MOCK_ADMIN.password }),
  })
  expect(login.status).toBe(200)
  window.history.pushState({}, '', path)
  const { default: App } = await import('@/App')
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root!.render(<App />))
  return fx
}

// The address without the organization's own prefix (/o/<slug>).
const where = () => window.location.pathname.replace(/^\/o\/[^/]+/, '').replace(/\/$/, '') || '/'
const text = () => document.body.textContent ?? ''
const trigger = () => document.querySelector<HTMLElement>('[data-slot="switcher"]')
const orgLine = () => trigger()?.querySelector<HTMLElement>('[data-slot="switcher-org"]') ?? null
const entries = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"],[role="menuitemradio"]')]
const entry = (label: string) => entries().find((e) => e.textContent?.includes(label))
const manage = () => document.querySelector<HTMLElement>('[data-action="manage"]') ?? undefined

function organization(d: FixtureData, slug: string, name: string, space: string, role: 'admin' | 'member' = 'admin') {
  const org = addTenant(d, slug, name)
  d.admin.members[org.id] = [
    {
      userId: d.auth.users[0].id,
      role,
      via: 'created',
      state: 'active',
      emergency: false,
      joined: '2026-11-01T09:00:00Z',
    },
  ]
  sharedSpace(d, 'owner', space).tenant = org.id
  return org
}
const two = (d: FixtureData) => {
  organization(d, 'acme', 'Acme', 'Acme 手册')
  organization(d, 'globex', 'Globex', 'Globex 公告')
}

async function open() {
  await settle(() => trigger() !== null, 'the switcher')
  await click(trigger())
  await settle(() => entries().length > 0, 'the menu')
  // It takes the focus a frame later. A step taken before that would lose its own to it.
  await settle(() => document.activeElement?.closest('[data-menu="space"]') != null, 'the focus in the menu')
}

const places = () => [...document.querySelectorAll<HTMLElement>('[data-place]')]
// The organizations are a step of the menu, behind the row of the current one.
async function openOrgs() {
  await settle(() => document.querySelector('[data-slot="space-org"]') !== null, 'the organization row')
  await click(document.querySelector('[data-slot="space-org"]'))
  await settle(() => places().length > 0, 'the places')
}

describe('the one switcher', () => {
  it('is one trigger, with no separate organization row', async () => {
    await boot(two)
    await settle(() => trigger() !== null, 'the switcher')
    expect(document.querySelectorAll('[data-slot="switcher"]')).toHaveLength(1)
    expect(document.querySelector('[data-slot="tenant-switcher"]')).toBeNull()
  })

  it('names the organization above the space when there are two places or more', async () => {
    await boot(two)
    await settle(() => orgLine() !== null, 'the organization line')
    expect(orgLine()!.textContent).toBe('Acme')
  })

  it('shows no organization line for a person with only their own home', async () => {
    await boot()
    await settle(() => trigger() !== null, 'the switcher')
    expect(orgLine()).toBeNull()
  })

  it('has the organizations and the spaces in one menu, the current one checked', async () => {
    await boot(two)
    await open()
    const heads = () => [...document.querySelectorAll('[data-slot="dropdown-menu-label"]')].map((e) => e.textContent)
    expect(heads()).toEqual([t.spaces.section].slice(0, heads().length))
    expect(document.querySelector('[data-slot="space-org"]')!.textContent).toContain('Acme')
    expect(entry(t.spaces.new)).toBeTruthy()
    await openOrgs()
    expect(entry('Acme')!.getAttribute('aria-checked')).toBe('true')
    expect(entry('Globex')!.getAttribute('aria-checked')).toBe('false')
    // The step has the organizations alone, and the way back.
    expect(entry(t.spaces.new)).toBeUndefined()
    await click(document.querySelector('[data-slot="org-back"]'))
    await settle(() => places().length === 0, 'the first step')
    await settle(
      () => document.activeElement === document.querySelector('[data-slot="space-org"]'),
      'the focus on its row',
    )
  })

  it('goes back a step with Escape, and closes with the next', async () => {
    await boot(two)
    await settle(() => text().includes('Acme 手册'), "Acme's space")
    await open()
    await openOrgs()
    expect(document.activeElement).toBe(document.querySelector('[data-slot="org-back"]'))
    await press(document.activeElement!, 'Escape')
    await settle(() => places().length === 0, 'the first step')
    expect(document.querySelector('[role="menu"]')).not.toBeNull()
    expect(document.activeElement).toBe(document.querySelector('[data-slot="space-org"]'))
    await press(document.activeElement!, 'Escape')
    await settle(() => entries().length === 0, 'the menu closing')
    await settle(() => document.activeElement === trigger(), 'the trigger')
  })

  it('switches organization from the menu', async () => {
    const fx = await boot(two)
    await settle(() => text().includes('Acme 手册'), "Acme's space")
    await open()
    await openOrgs()
    const globex = fx.data.admin.tenants.find((x) => x.slug === 'globex')!
    await click(entry('Globex'))
    await settle(() => text().includes('Globex 公告'), "Globex's space")
    expect(orgLine()!.textContent).toBe('Globex')
    expect(fx.data.auth.currentTenant).toBe(globex.id)
  })

  it('closes with Escape and gives the focus back to the trigger', async () => {
    await boot(two)
    // Not while the space is still being read, as Escape may then come before the menu listens.
    await settle(() => text().includes('Acme 手册'), "Acme's space")
    await open()
    await act(async () => {
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    await settle(() => entries().length === 0, 'the menu closing')
    expect(document.activeElement).toBe(trigger())
  })

  it('leads a site administrator to the scoped console of the organization', async () => {
    await boot(two)
    await open()
    await openOrgs()
    expect(manage()).toBeTruthy()
    await click(manage())
    await settle(() => where().startsWith('/admin/t/'), 'the console')
  })

  it('offers no management of the personal home', async () => {
    await boot(two)
    await open()
    await openOrgs()
    await click(entry(t.tenantSwitcher.home))
    await settle(() => orgLine()?.textContent === t.tenantSwitcher.home, 'the home')
    await click(trigger())
    await settle(() => entries().length > 0, 'the menu')
    await openOrgs()
    expect(manage()).toBeUndefined()
  })

  it('offers no management of an organization the person does not administer', async () => {
    await boot((d) => {
      asTenantAdmin(d)
      d.auth.users[0].permissions = MEMBER_PERMISSIONS
      organization(d, 'acme', 'Acme', 'Acme 手册', 'member')
      organization(d, 'globex', 'Globex', 'Globex 公告', 'member')
    })
    await open()
    await openOrgs()
    expect(manage()).toBeUndefined()
  })

  it('leads an organization administrator to that organization, by the rules of the console', async () => {
    await boot((d) => {
      asTenantAdmin(d)
      const org = organization(d, 'acme', 'Acme', 'Acme 手册')
      organization(d, 'globex', 'Globex', 'Globex 公告')
      d.admin.scopeTenants = [org.id]
    })
    await open()
    await openOrgs()
    expect(manage()).toBeTruthy()
    await click(manage())
    await settle(() => where().startsWith('/admin'), 'the console')
    expect(where()).toBe('/admin')
  })
})

describe('the account menu', () => {
  const adminItem = () => entry(t.userMenu.admin)
  it('opens the console of the organization the person is in', async () => {
    await boot(two)
    await settle(() => text().includes('Acme 手册'), "Acme's space")
    await click(document.querySelector(`[aria-label^="${t.userMenu.label}"]`))
    await settle(() => adminItem() !== undefined, 'the item')
    await click(adminItem())
    await settle(() => where().startsWith('/admin'), 'the console')
    expect(where()).toMatch(/^\/admin\/t\/[^/]+\/?$/)
  })

  it('opens the site console when the person is at home', async () => {
    await boot(two)
    await open()
    await openOrgs()
    await click(entry(t.tenantSwitcher.home))
    await settle(() => orgLine()?.textContent === t.tenantSwitcher.home, 'the home')
    await click(document.querySelector(`[aria-label^="${t.userMenu.label}"]`))
    await settle(() => adminItem() !== undefined, 'the item')
    await click(adminItem())
    await settle(() => where().startsWith('/admin'), 'the console')
    expect(where()).toBe('/admin')
  })
})

// Nine organizations and the personal home: ten places, past the search box's limit.
const many = (d: FixtureData) => {
  for (let i = 1; i <= 9; i++) organization(d, `org${i}`, `Organization ${i}`, `Space ${i}`)
}
const searchBox = () => document.querySelector<HTMLInputElement>('[data-slot="place-search"]')

describe('many organizations', () => {
  it('has a search box that takes typed keys and narrows real menu radio items', async () => {
    await boot(many)
    await open()
    await openOrgs()
    await settle(() => searchBox() !== null, 'the search box')
    expect(places()).toHaveLength(10)
    expect(places().every((e) => e.getAttribute('role') === 'menuitemradio')).toBe(true)
    expect(document.querySelector('[role="listbox"]')).toBeNull()
    const box = searchBox()!
    box.focus()
    // Typed keys do not reach the menu's typeahead, which would move the focus to an item.
    const lit = () => document.querySelector('[data-highlighted]')
    const before = lit()
    for (const key of 'organization 7') {
      await press(box, key)
      expect(document.activeElement).toBe(box)
    }
    expect(lit()).toBe(before)
    await type(box, 'organization 7')
    await settle(() => places().length === 1, 'the filtered list')
    expect(places()[0].textContent).toContain('Organization 7')
  })

  it('reaches the organizations with the arrow keys', async () => {
    await boot(many)
    await open()
    await openOrgs()
    await settle(() => searchBox() !== null, 'the search box')
    searchBox()!.focus()
    await press(searchBox()!, 'ArrowDown')
    await settle(() => places().includes(document.activeElement as HTMLElement), 'an organization focused')
  })
})

describe('the menu', () => {
  it('names the organization and the space on the trigger', async () => {
    await boot(two)
    await settle(() => orgLine() !== null, 'the organization line')
    await settle(() => trigger()!.getAttribute('aria-label')!.includes('Acme 手册'), 'the space')
    expect(trigger()!.getAttribute('aria-label')).toBe(t.fmt.labeled(t.spaces.switcherOrg, 'Acme / Acme 手册'))
  })

  it('has the spaces in a group labeled by its heading, and the organizations in a named one', async () => {
    // One space alone is no list.
    await boot((d) => {
      two(d)
      const acme = d.admin.tenants.find((x) => x.slug === 'acme')!
      sharedSpace(d, 'owner', 'Acme 周报').tenant = acme.id
    })
    await open()
    for (const head of [t.spaces.section]) {
      const label = [...document.querySelectorAll('[data-slot="dropdown-menu-label"]')].find(
        (e) => e.textContent === head,
      )!
      const group = label.parentElement!
      expect(group.getAttribute('role')).toBe('group')
      expect(group.getAttribute('aria-labelledby')).toBe(label.id)
    }
    const row = document.querySelector('[data-slot="space-row"]')!
    const label = [...document.querySelectorAll('[data-slot="dropdown-menu-label"]')].find(
      (e) => e.textContent === t.spaces.section,
    )!
    expect(label.parentElement!.contains(row)).toBe(true)
    await openOrgs()
    expect(places()[0]!.closest(`[role="group"][aria-label="${t.tenantSwitcher.sectionTitle}"]`)).not.toBeNull()
  })

  it("shows an organization's logo as its mark", async () => {
    await boot((d) => {
      two(d)
      giveLogo(d, d.admin.tenants.find((x) => x.slug === 'acme')!.id)
    })
    await open()
    await openOrgs()
    expect(document.querySelectorAll('[data-place] img')).toHaveLength(1)
  })

  it('closes when an organization is chosen', async () => {
    await boot(two)
    await open()
    await openOrgs()
    await click(entry('Globex'))
    await settle(() => entries().length === 0, 'the menu closing')
  })

  it('is at least 18rem wide, never wider than the screen', async () => {
    await boot(two)
    await open()
    expect(document.querySelector<HTMLElement>('[role="menu"]')!.className).toContain(
      'min-w-[min(18rem,calc(100vw-1rem))]',
    )
  })
})
