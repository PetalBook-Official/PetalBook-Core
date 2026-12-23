// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { tc } from '@/i18n/console'
import { tt } from '@/i18n/tenants'
import { forgetPlaces } from '@/lib/navPlaces'
import { addPerson, addPlan, addTenant, tenancyOn } from '@/testing/adminScene'
import { chooseChip, click, installDomShims, settle, type } from '@/testing/harness'
import { openApp, where, type PhoneApp } from '@/testing/phoneApp'

// The lists of people, organizations and plans keep what they show in their address: Back and a reload find it again.

beforeAll(installDomShims)

let app: PhoneApp | undefined
beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  forgetPlaces()
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
})
afterEach(async () => {
  await app?.close()
  app = undefined
  window.history.replaceState(null, '', '/')
})

async function open(path: string, people = 0, tenants = 0) {
  if (people) localStorage.setItem('pb.table.users', JSON.stringify({ pageSize: 25 }))
  app = await openApp(path, {
    width: 1200,
    data: (d) => {
      tenancyOn(d)
      for (let i = 0; i < people; i++) addPerson(d, `p${String(i).padStart(2, '0')}`)
      for (let i = 0; i < tenants; i++) addTenant(d, `org${i}`, `Org ${i}`)
      addTenant(d, 'acme', 'Acme')
      addPlan(d, 'team', 'Team')
      addPlan(d, 'solo', 'Solo')
    },
  })
}
const params = () => new URLSearchParams(window.location.search)
const search = () => document.querySelector<HTMLInputElement>('[data-slot="list-toolbar"] input[type="search"]')!
const rows = (what: string) => [...document.querySelectorAll<HTMLElement>(`tbody tr[data-${what}]`)]
const button = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('[data-slot="admin-main"] button')].find(
    (b) => b.textContent === label,
  )!
const text = () => document.querySelector('[data-slot="admin-main"]')?.textContent ?? ''
const goBack = () => act(async () => window.history.back())
const idx = () => (window.history.state as { idx?: number } | null)?.idx ?? 0

describe('the list of people', () => {
  it('has its words, filters, order and page in the address, and Back finds them', async () => {
    await open('/admin/users', 60)
    await settle(() => rows('user').length === 25, 'the people')
    const at = idx()
    await chooseChip('role', tc.users.roleMember)
    await settle(() => params().get('role') === 'member', 'the filter')
    const sort = [...document.querySelectorAll<HTMLElement>('th button')].find((b) =>
      b.textContent?.includes(tc.users.cols.user),
    )
    await click(sort)
    await settle(() => params().get('sort') === 'name', 'the order')
    await type(search(), 'p')
    await settle(() => params().get('q') === 'p', 'the words')
    await settle(() => rows('user').length === 25 && !button(tc.table.next).disabled, 'the answer')
    await click(button(tc.table.next))
    await settle(() => params().getAll('after').length === 1 && text().includes(tc.table.page(2)), 'the second page')
    await settle(() => !button(tc.table.previous).disabled && rows('user')[0]?.dataset.user !== undefined, 'its rows')
    const shown = () => rows('user').map((r) => r.dataset.user)
    const [address, before] = [window.location.search, shown()]
    // None of it is a step of the history.
    expect(idx()).toBe(at)
    await click(rows('user')[0].querySelector('a'))
    await settle(() => where().startsWith('/admin/user/'), 'a person')
    await goBack()
    await settle(() => where() === '/admin/users' && rows('user').length > 0, 'the list')
    expect(window.location.search).toBe(address)
    expect(search().value).toBe('p')
    expect(shown()).toEqual(before)
    expect(text()).toContain(tc.table.page(2))
    // And the page before it is still known. Another filter starts at the first.
    await click(button(tc.table.previous))
    await settle(() => text().includes(tc.table.page(1)), 'the first page')
    await click(button(tc.table.next))
    await settle(() => text().includes(tc.table.page(2)), 'the second')
    await chooseChip('state', tc.users.stateEnabled)
    await settle(() => params().get('state') === 'enabled' && !params().has('after'), 'the first page again')
  })

  it('adds nothing to the history for what is typed, and says it once', async () => {
    await open('/admin/users', 3)
    await settle(() => rows('user').length > 0, 'the people')
    const [length, at] = [window.history.length, idx()]
    const replace = vi.spyOn(window.history, 'replaceState')
    for (const words of ['p', 'p0', 'p02']) await type(search(), words)
    await settle(() => params().get('q') === 'p02' && rows('user').length === 1, 'the one')
    expect([window.history.length, idx()]).toEqual([length, at])
    expect(replace.mock.calls.filter(([, , url]) => String(url).includes('q='))).toHaveLength(1)
    replace.mockRestore()
  })

  it('opens as its address says', async () => {
    await open('/admin/users?q=p0&state=enabled&sort=name&order=desc', 12)
    await settle(() => rows('user').length === 10, 'the ten')
    expect(search().value).toBe('p0')
    expect(rows('user')[0].textContent).toContain('p09')
  })

  it('takes what does not exist for nothing said', async () => {
    await open('/admin/users?role=king&state=9&active=x&sort=shoe&order=up&after=nonsense', 30)
    await settle(() => rows('user').length === 25, 'the first page')
    expect(text()).toContain(tc.table.page(1))
    expect(document.querySelector('[data-slot="filter-chip"][data-set]')).toBeNull()
    expect(params().has('after')).toBe(false)
  })
})

describe('the list of organizations', () => {
  it('keeps its words and how many are drawn', async () => {
    await open('/admin/tenants', 0, 70)
    await settle(() => rows('tenant').length === 50, 'the first fifty')
    const more = document.querySelector<HTMLElement>('[data-slot="tenant-list"] button.justify-self-start')
    await click(more)
    await settle(() => rows('tenant').length > 70, 'all of them')
    expect(params().get('rows')).toBe('100')
    await type(search(), 'org 1')
    await settle(() => params().get('q') === 'org 1', 'the words')
    expect(params().has('rows')).toBe(false)
    const n = rows('tenant').length
    await click(rows('tenant')[0].querySelector('a'))
    await settle(() => /^\/admin\/tenants\/[^/]+$/.test(where()), 'an organization')
    await goBack()
    await settle(() => rows('tenant').length === n, 'the list')
    expect(search().value).toBe('org 1')
  })
  it('takes what does not exist for nothing said', async () => {
    await open('/admin/tenants?rows=77&origin=moon', 0, 60)
    await settle(() => rows('tenant').length === 50, 'the first fifty')
  })
})

describe('the list of plans', () => {
  it('keeps its words, also around a plan that was opened', async () => {
    await open('/admin/tenants/plans?q=team')
    await settle(() => rows('plan').length === 1, 'the plan')
    expect(search().value).toBe('team')
    await click(document.querySelector(`button[aria-label="${tt.plans.manageFor('Team')}"]`))
    await settle(() => document.querySelector('[data-slot="plan-detail"]') !== null, 'its page')
    await click(button(tt.plans.back))
    await settle(() => rows('plan').length === 1, 'the list')
    expect(search().value).toBe('team')
    await type(search(), '')
    await settle(() => !params().has('q') && rows('plan').length === 2, 'all of them')
  })
})
