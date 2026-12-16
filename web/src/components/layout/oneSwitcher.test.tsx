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
import { click, installDomShims, settle } from '@/testing/harness'
import { addTenant, asTenantAdmin } from '@/testing/adminScene'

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
const manage = () => entry(t.tenantSwitcher.manage)

function organisation(d: FixtureData, slug: string, name: string, space: string, role: 'admin' | 'member' = 'admin') {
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
  organisation(d, 'acme', 'Acme', 'Acme 手册')
  organisation(d, 'globex', 'Globex', 'Globex 公告')
}

async function open() {
  await settle(() => trigger() !== null, 'the switcher')
  await click(trigger())
  await settle(() => entries().length > 0, 'the menu')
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
    const heads = [...document.querySelectorAll('[data-slot="dropdown-menu-label"]')].map((e) => e.textContent)
    expect(heads).toEqual([t.tenantSwitcher.sectionTitle, t.spaces.section])
    const acme = entry('Acme')!
    expect(acme.getAttribute('aria-checked')).toBe('true')
    expect(entry('Globex')!.getAttribute('aria-checked')).toBe('false')
    expect(entry(t.spaces.new)).toBeTruthy()
  })

  it('switches organization from the menu', async () => {
    const fx = await boot(two)
    await settle(() => text().includes('Acme 手册'), "Acme's space")
    await open()
    const globex = fx.data.admin.tenants.find((x) => x.slug === 'globex')!
    await click(entry('Globex'))
    await settle(() => text().includes('Globex 公告'), "Globex's space")
    expect(orgLine()!.textContent).toBe('Globex')
    expect(fx.data.auth.currentTenant).toBe(globex.id)
  })

  it('closes with Escape and gives the focus back to the trigger', async () => {
    await boot(two)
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
    expect(manage()).toBeTruthy()
    await click(manage())
    await settle(() => where().startsWith('/admin/t/'), 'the console')
  })

  it('offers no management of the personal home', async () => {
    await boot(two)
    await open()
    await click(entry(t.tenantSwitcher.home))
    await settle(() => orgLine()?.textContent === t.tenantSwitcher.home, 'the home')
    await click(trigger())
    await settle(() => entries().length > 0, 'the menu')
    expect(manage()).toBeUndefined()
  })

  it('offers no management of an organization the person does not administer', async () => {
    await boot((d) => {
      asTenantAdmin(d)
      d.auth.users[0].permissions = MEMBER_PERMISSIONS
      organisation(d, 'acme', 'Acme', 'Acme 手册', 'member')
      organisation(d, 'globex', 'Globex', 'Globex 公告', 'member')
    })
    await open()
    expect(manage()).toBeUndefined()
  })

  it('leads an organization administrator to that organization, by the rules of the console', async () => {
    await boot((d) => {
      asTenantAdmin(d)
      const org = organisation(d, 'acme', 'Acme', 'Acme 手册')
      organisation(d, 'globex', 'Globex', 'Globex 公告')
      d.admin.scopeTenants = [org.id]
    })
    await open()
    expect(manage()).toBeTruthy()
    await click(manage())
    await settle(() => where().startsWith('/admin'), 'the console')
    expect(where()).toMatch(/^\/admin(\/t\/[^/]+)?\/?$/)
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
    await click(entry(t.tenantSwitcher.home))
    await settle(() => orgLine()?.textContent === t.tenantSwitcher.home, 'the home')
    await click(document.querySelector(`[aria-label^="${t.userMenu.label}"]`))
    await settle(() => adminItem() !== undefined, 'the item')
    await click(adminItem())
    await settle(() => where().startsWith('/admin'), 'the console')
    expect(where()).toBe('/admin')
  })
})
