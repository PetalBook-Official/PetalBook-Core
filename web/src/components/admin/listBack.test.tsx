// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { t } from '@/i18n'
import { tc } from '@/i18n/console'
import { tt } from '@/i18n/tenants'
import { forgetPlaces } from '@/lib/navPlaces'
import { addPerson, addPlan, addTenant, tenancyOn } from '@/testing/adminScene'
import { click, installDomShims, settle } from '@/testing/harness'
import { openRows } from '@/testing/settingsPage'
import { answer } from '@/testing/question'
import { openApp, setWidth, where, type PhoneApp } from '@/testing/phoneApp'

// A page of the administration that was opened from a list has one way back: at the top left below 768 px, and in a row
// over the page from there on.

beforeAll(installDomShims)

let app: PhoneApp | undefined
beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  forgetPlaces()
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
})
afterEach(async () => {
  vi.restoreAllMocks()
  await app?.close()
  app = undefined
  window.history.replaceState(null, '', '/')
})

const PERSON = '/admin/user/01FXMEMBR1'
let org = ''
async function open(path: string | (() => string), width = 390) {
  const at = typeof path === 'string' ? () => path : path
  app = await openApp(at, {
    width,
    data: (d) => {
      tenancyOn(d)
      addPerson(d, 'amy', { id: '01FXMEMBR1' })
      org = addTenant(d, 'acme', 'Acme').id
      addPlan(d, 'team', 'Team')
    },
  })
}
const ORG = () => `/admin/tenants/${org}`
// (The bars of a phone and of a wide window are both in the page; the stylesheet shows one.)
const inBar = (selector: string) =>
  document.querySelector<HTMLElement>(`[data-slot="admin-layout"] header.md\\:hidden ${selector}`)
const back = () => inBar('[data-slot="bar-back"]')
const menu = () => inBar(`button[aria-label="${tc.menu}"]`)
const row = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('[data-slot="admin-main"] :is(a, button)')].find(
    (el) => el.textContent === label,
  )
const idx = () => (window.history.state as { idx?: number } | null)?.idx ?? 0
const link = (href: string) => document.querySelector<HTMLElement>(`[data-slot="admin-main"] a[href="${href}"]`)
const there = (what: () => unknown, name: string) => settle(() => Boolean(what()), name)

const DETAILS = [
  { name: 'a person', to: () => PERSON, list: '/admin/users', all: '/admin/users/all', label: tc.person.back },
  { name: 'an organization', to: ORG, list: '/admin/tenants', all: '/admin/tenants/tenants', label: tt.detail.back },
]

describe.each(DETAILS)('the page of $name', ({ to, list, all, label }) => {
  it('has Back in the bar on a phone, by name, and no menu and no row of its own', async () => {
    await open(to)
    await there(() => document.querySelector('[data-slot="admin-main"] h1'), 'the page')
    expect(back()!.getAttribute('aria-label')).toBe(t.nav.backTo)
    expect(menu()).toBeNull()
    expect(row(label)).toBeUndefined()
  })

  it('has the row from 768 px on, and as the window changes', async () => {
    await open(to, 768)
    await there(() => row(label), 'the row')
    expect(back()).toBeNull()
    setWidth(767)
    await there(back, 'Back in the bar')
    expect(row(label)).toBeUndefined()
  })

  it('goes back to the list it was opened from, past its own tabs, as a step back', async () => {
    await open(list)
    await there(() => link(to()), 'the list')
    expect(menu()).not.toBeNull()
    expect(back()).toBeNull()
    const from = idx()
    await click(link(to()))
    await there(back, 'the page')
    const tabs = () => [...document.querySelectorAll<HTMLElement>(`[data-slot="admin-main"] nav a[href^="${to()}/"]`)]
    await there(() => tabs().length > 1, 'its tabs')
    await click(tabs()[1])
    await settle(() => where() !== to(), 'another tab')
    expect(idx()).toBe(from + 2)
    await click(back())
    await settle(() => where() === list, 'the list')
    expect(idx()).toBe(from)
    await there(menu, 'the menu')
    expect(back()).toBeNull()
  })

  it('goes to the list when it was opened by its address, in its own place', async () => {
    await open(to)
    await there(back, 'the page')
    const at = idx()
    await click(back())
    await settle(() => where() === all, 'the list')
    expect(idx()).toBe(at)
    await there(menu, 'the menu')
  })
})

describe('the way back to the list', () => {
  it('does not take a list further back for the one before, with another page between', async () => {
    await open('/admin/tenants')
    await there(() => link(ORG()), 'the organizations')
    const at = idx()
    const go = (path: string, n: number) =>
      act(async () => {
        const state = { idx: at + n, key: `entry${n}` }
        window.history.pushState(state, '', path)
        window.dispatchEvent(new PopStateEvent('popstate', { state }))
      })
    await go('/admin/groups', 1)
    await settle(() => document.querySelector('h1')?.textContent === tc.sections.groups, 'another section')
    // As the log and the home do: a link to the organization from a page that is not its list.
    await go(ORG(), 2)
    await there(back, 'the organization')
    await click(back())
    await settle(() => where() === '/admin/tenants/tenants', 'the list')
    expect(idx()).toBe(at + 2)
  })

  // From the list to the organization, whose page has a way into its console.
  const listThenPage = async () => {
    await open('/admin/tenants')
    await there(() => link(ORG()), 'the organizations')
    const at = idx()
    await click(link(ORG()))
    await there(back, 'the organization')
    return at
  }
  const goBack = () => act(async () => window.history.back())

  it('is still known after a trip out of the administration', async () => {
    const at = await listThenPage()
    await act(async () => {
      const state = { idx: at + 2, key: 'outside' }
      window.history.pushState(state, '', '/s/default/recent')
      window.dispatchEvent(new PopStateEvent('popstate', { state }))
    })
    await settle(() => !document.querySelector('[data-slot="admin-layout"]'), 'a space')
    await goBack()
    await there(back, 'the organization again')
    await click(back())
    await settle(() => where() === '/admin/tenants', 'the list')
    expect(idx()).toBe(at)
  })

  it('is still known after a reload', async () => {
    const at = await listThenPage()
    const here = window.history.state as unknown
    const path = window.location.pathname
    await app!.close()
    app = await openApp(path, {
      width: 390,
      state: () => here,
      data: (d) => {
        tenancyOn(d)
        addTenant(d, 'acme', 'Acme')
      },
    })
    await there(back, 'the organization')
    const go = vi.spyOn(window.history, 'go').mockImplementation(() => {})
    await click(back())
    expect(go).toHaveBeenCalledWith(-1)
    expect(idx()).toBe(at + 1)
  })

  it('is not taken from an entry that another page has overwritten', async () => {
    const at = await listThenPage()
    await goBack()
    await settle(() => where() === '/admin/tenants', 'the list')
    // Another section, and from it the same organization: the list is not right before it.
    const go = (path: string, n: number) =>
      act(async () => {
        const state = { idx: at + n, key: `over${n}` }
        window.history.pushState(state, '', path)
        window.dispatchEvent(new PopStateEvent('popstate', { state }))
      })
    await go('/admin/groups', 1)
    await settle(() => document.querySelector('h1')?.textContent === tc.sections.groups, 'another section')
    await go(ORG(), 2)
    await there(back, 'the organization')
    await click(back())
    await settle(() => where() === '/admin/tenants/tenants', 'the list')
    expect(idx()).toBe(at + 2)
  })

  it('takes a second press for none while the first is on its way', async () => {
    await open('/admin/groups')
    await settle(() => document.querySelector('h1')?.textContent === tc.sections.groups, 'a page before the list')
    const nav = () =>
      [...document.querySelectorAll<HTMLElement>('a[href="/admin/tenants"], a[href="/admin/tenants/tenants"]')][0]
    await click(menu())
    await there(nav, 'the sections')
    await click(nav())
    await there(() => link(ORG()), 'the organizations')
    const [at, list] = [idx(), where()]
    await click(link(ORG()))
    await there(back, 'the organization')
    const go = vi.spyOn(window.history, 'go')
    await act(async () => {
      const b = back()!
      b.click()
      b.click()
    })
    expect(go).toHaveBeenCalledTimes(1)
    await settle(() => where() === list, 'the list')
    await act(async () => void (await new Promise((r) => setTimeout(r, 50))))
    expect([idx(), where()]).toEqual([at, list])
    // Come to again, the page has its Back again.
    await act(async () => window.history.forward())
    await there(back, 'the organization')
    await click(back())
    await settle(() => where() === list, 'the list')
  })

  it('does not open the menu with a second press where Back stood', async () => {
    await open(PERSON)
    await there(back, 'the page')
    let now = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    await click(back())
    await there(menu, 'the list')
    const press = () =>
      act(async () => {
        menu()!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }))
      })
    await press()
    expect(document.querySelector('[data-slot="sheet-content"]')).toBeNull()
    now += 500
    await press()
    await there(() => document.querySelector('[data-slot="sheet-content"]'), 'the drawer')
  })

  it('asks first while the page has changes', async () => {
    await open(() => `${ORG()}/settings?group=users`)
    await settle(() => document.querySelector('[data-setting-id]') !== null, 'the lines')
    await openRows()
    // Its own value in place of the site's, on the first setting that has one.
    const choice = () =>
      document.querySelector<HTMLElement>(
        `[data-slot="setting-row"] [role="switch"][aria-label$="${tt.settings.follow}"]`,
      )
    await there(choice, 'the settings')
    await click(choice())
    await click(back())
    await answer({ title: tt.settings.leaveUnsaved.title(1) }, 'keep')
    expect(where()).toBe(`${ORG()}/settings`)
    await click(back())
    await answer({ title: tt.settings.leaveUnsaved.title(1) }, 'discard')
    await settle(() => where() === '/admin/tenants/tenants', 'the list')
  })
})

describe('the page of a plan, which has no address', () => {
  const openPlan = async (width?: number) => {
    await open('/admin/tenants/plans', width)
    // A table from 768 px on; on a phone each plan is one button.
    const manage = () =>
      document.querySelector<HTMLElement>(`button[aria-label="${tt.plans.manageFor('Team')}"]`) ??
      [...document.querySelectorAll<HTMLElement>('[data-slot="admin-main"] button')].find((b) =>
        b.textContent!.startsWith('Team'),
      )
    await there(manage, 'the plans')
    await click(manage())
    await there(() => document.querySelector('[data-slot="plan-detail"]'), 'the plan')
  }
  it('has Back in the bar on a phone, which goes to the plans', async () => {
    await openPlan()
    expect(back()).not.toBeNull()
    expect(menu()).toBeNull()
    expect(row(tt.plans.back)).toBeUndefined()
    await click(back())
    await settle(() => document.querySelector('[data-slot="plan-detail"]') === null, 'the plans')
    expect(where()).toBe('/admin/tenants/plans')
    expect(menu()).not.toBeNull()
  })
  it('has its button from 768 px on', async () => {
    await openPlan(768)
    expect(back()).toBeNull()
    await click(row(tt.plans.back))
    await settle(() => document.querySelector('[data-slot="plan-detail"]') === null, 'the plans')
  })
})
