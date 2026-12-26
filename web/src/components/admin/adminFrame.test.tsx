// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { click, installDomShims, settle } from '@/testing/harness'
import { openApp, type PhoneApp } from '@/testing/phoneApp'
import { addPerson, addTenant } from '@/testing/adminScene'
import { forgetAdminReturn, forgetPlaces } from '@/lib/navPlaces'
import { t } from '@/i18n'
import { tc } from '@/i18n/console'

// One frame for the app and the administration (docs/design/motion.md, "Into the administration"): the sidebar's surface
// and the page's `main` are the same elements before, inside and after, so only their contents cross over.

beforeAll(installDomShims)

let app: PhoneApp | undefined
beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  forgetPlaces()
  forgetAdminReturn()
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
})
afterEach(async () => {
  await app?.close()
  app = undefined
})

const surfaces = () => document.querySelectorAll<HTMLElement>('[data-slot="sidebar-container"]')
const mains = () => document.querySelectorAll('main')
const header = () => document.querySelector<HTMLElement>('[data-slot="admin-topbar"]')
const layout = () => document.querySelector('[data-slot="admin-layout"]')
const sections = () => document.querySelector(`nav[aria-label="${tc.nav}"]`)
// The first time, the chunk is compiled as it is read.
const inAdmin = () => settle(() => layout() !== null && sections() !== null, 'the administration', 1000)
// The account menu's way in.
const enter = async () => {
  await click(document.querySelector(`button[aria-label^="${t.userMenu.label}"]`))
  await settle(() => document.querySelector('[role="menuitem"]') !== null, 'the menu')
  await click([...document.querySelectorAll('[role="menuitem"]')].find((i) => i.textContent === t.userMenu.admin))
}
// A scope, chosen in the selector.
const choose = async (name: string) => {
  await click(document.querySelector('[data-slot="scope-side"] button'))
  await settle(() => document.querySelector('[role="option"]') !== null, 'the scopes')
  await click([...document.querySelectorAll('[role="option"]')].find((e) => e.textContent?.includes(name)))
}

const open = async (path: (space: string) => string) => {
  app = await openApp((fx) => path(fx.data.spaces[0]!.info.id), {
    width: 1280,
    data: (d) => void addTenant(d, 'acme', 'Acme'),
  })
  await settle(() => surfaces().length === 1, 'the sidebar')
  return app
}

// Someone who administers nothing.
const openPlain = async (at?: (fx: PhoneApp['fx']) => string, more?: (d: PhoneApp['fx']['data']) => void) => {
  app = await openApp(at ?? ((fx) => `/s/${fx.data.spaces[0]!.info.id}/`), {
    width: 1280,
    data: (d) => {
      Object.assign(d.auth.users[0]!, { role: 'user', siteAdmin: false, permissions: [] })
      addPerson(d, 'boss', { role: 'admin', siteAdmin: true })
      more?.(d)
    },
  })
  await settle(() => surfaces().length === 1, 'the sidebar')
}
// An address, as Back or a link of the page would open it.
const go = (to: string) =>
  act(async () => {
    window.history.pushState({ key: to }, '', to)
    window.dispatchEvent(new PopStateEvent('popstate'))
  })

describe('one frame', () => {
  it('keeps the sidebar and the page element from the app into the administration, across a scope and back', async () => {
    await open((s) => `/s/${s}/`)
    const [surface, main] = [surfaces()[0]!, mains()[0]!]
    const same = () => {
      expect(surfaces()).toHaveLength(1)
      expect(surfaces()[0]).toBe(surface)
      expect(mains()).toHaveLength(1)
      expect(mains()[0]).toBe(main)
    }
    await enter()
    await inAdmin()
    same()
    expect(surface.contains(sections())).toBe(true)
    expect(main.getAttribute('aria-label')).toBe(tc.title)
    await choose('Acme')
    await settle(() => window.location.pathname.startsWith('/admin/t/01TNACMEXX') && sections() !== null, 'the scope')
    same()
    await click(document.querySelector('[data-slot="admin-foot"] a'))
    await settle(() => layout() === null, 'the app again')
    same()
    expect(main.getAttribute('aria-label')).toBeNull()
  })

  it('has one width for the sidebar, one height for the header, and the fold of the app', async () => {
    await open(() => '/admin/users')
    await inAdmin()
    expect(surfaces()[0]!.className).toContain('w-(--sidebar-width)')
    expect(document.body.innerHTML).not.toContain('w-[232px]')
    expect(header()!.className).toContain('h-(--topbar-h)')
    await click(document.querySelector(`button[aria-label="${tc.collapse}"]`)!)
    expect(localStorage.getItem('pb.sidebar.desktop')).toBe('0')
    expect(document.querySelector('[data-slot="sidebar"]')!.getAttribute('data-collapsible')).toBe('icon')
    expect(sections()!.closest('aside')!.getAttribute('data-collapsed')).toBe('true')
    await act(async () => void window.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', ctrlKey: true })))
    expect(localStorage.getItem('pb.sidebar.desktop')).toBe('1')
  })

  it('does not bring the app’s sidebar when the settings lie over the administration', async () => {
    await open(() => '/admin/users')
    await inAdmin()
    await act(async () => {
      window.history.pushState({ usr: { from: '/admin/users' }, key: 'x' }, '', '/settings/preferences')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await settle(() => document.querySelector('[data-slot="settings-dialog"]') !== null, 'the settings')
    expect(sections()).not.toBeNull()
    expect(document.querySelector('[data-slot="sidebar-head"]')).toBeNull()
    expect(document.querySelector(`[aria-label="${t.nav.folders}"]`)).toBeNull()
  })
  it('starts folded on a tablet that has no saved choice, as the app’s does', async () => {
    app = await openApp('/admin/users', { width: 768 })
    await inAdmin()
    expect(sections()!.closest('aside')!.getAttribute('data-collapsed')).toBe('true')
    expect(document.querySelector('[data-slot="sidebar"]')!.getAttribute('data-collapsible')).toBe('icon')
  })
})

// How often the list of the places a person may administer was asked for.
const asked = () => app!.fx.requests.filter((r) => r.url === '/api/admin/scopes').length
const pause = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))))
const appSide = () => document.querySelector('[data-slot="sidebar-head"]')

describe('a list of scopes that cannot be read', () => {
  const failed = () => document.querySelector('[data-slot="error-state"]')

  it('is said in the page, with the sections beside it, and is asked for again only when the person does', async () => {
    await open((s) => `/s/${s}/`)
    app!.fx.fail('GET', '/api/admin/scopes', 500, { code: 'internal' })
    await go('/admin/t/01TNACMEXX/users')
    await settle(() => failed() !== null, 'the error', 1000)
    await pause(300)
    expect(failed()).not.toBeNull()
    expect(sections()!.querySelectorAll('a').length).toBeGreaterThan(1)
    const before = asked()
    expect(before).toBeLessThan(4)
    await pause(300)
    expect(asked()).toBe(before)
    app!.fx.clear()
    await click(failed()!.querySelector('button'))
    await settle(
      () => failed() === null && document.querySelector('[data-slot="admin-main"] table') !== null,
      'the page',
    )
    expect(asked()).toBe(before + 1)
  })

  it('refused, it is no loop either', async () => {
    await open((s) => `/s/${s}/`)
    app!.fx.fail('GET', '/api/admin/scopes', 403, { code: 'forbidden' })
    await go('/admin/t/01TNACMEXX/users')
    await settle(() => sections() !== null, 'the administration', 1000)
    await pause(300)
    const before = asked()
    expect(before).toBeLessThan(4)
    await pause(300)
    expect(asked()).toBe(before)
  })

  it('says so to someone who has a console only by a role elsewhere, instead of a page that does not exist', async () => {
    // In two organizations: the session has said the keys of the first alone.
    await openPlain(
      (fx) => {
        fx.fail('GET', '/api/admin/scopes', 500, { code: 'internal' })
        return '/admin/users'
      },
      (d) => {
        for (const slug of ['acme', 'beta'])
          d.admin.members[addTenant(d, slug, slug).id] = [
            {
              userId: d.auth.users[0]!.id,
              role: 'member',
              via: 'invite',
              state: 'active',
              emergency: false,
              joined: '2026-01-01T00:00:00Z',
            },
          ]
      },
    )
    await settle(() => failed() !== null, 'the error', 1000)
    expect(document.body.textContent).not.toContain(t.notFound)
    expect(appSide()).not.toBeNull()
  })
})

describe('an administration that is not there for the person', () => {
  it('keeps the app’s own sidebar beside a page that is not named after the administration', async () => {
    await openPlain()
    await go('/admin/users')
    await settle(() => document.body.textContent!.includes(t.notFound), 'the page', 1000)
    expect(surfaces()).toHaveLength(1)
    expect(appSide()).not.toBeNull()
    expect(mains()[0]!.getAttribute('aria-label')).toBeNull()
  })

  it('does so too for an organization that does not exist', async () => {
    await open((s) => `/s/${s}/`)
    await go('/admin/t/01NOSUCHTN/users')
    await settle(() => document.body.textContent!.includes(t.notFound), 'the page', 1000)
    expect(appSide()).not.toBeNull()
    expect(mains()[0]!.getAttribute('aria-label')).toBeNull()
    // And the administration has its own again once there is one.
    await go('/admin/users')
    await inAdmin()
    expect(appSide()).toBeNull()
    expect(mains()[0]!.getAttribute('aria-label')).toBe(tc.title)
  })
})

describe('the sidebar of the app', () => {
  it('comes back scrolled as it was left', async () => {
    await open((s) => `/s/${s}/`)
    const list = () => document.querySelector<HTMLElement>('[data-slot="sidebar-content"]')!
    list().scrollTop = 180
    await enter()
    await inAdmin()
    expect(list()).toBeNull()
    await click(document.querySelector('[data-slot="admin-foot"] a'))
    await settle(() => layout() === null, 'the app again')
    expect(list().scrollTop).toBe(180)
  })
})
