// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { tc } from '@/i18n/console'
import { tt } from '@/i18n/tenants'
import { forgetPlaces } from '@/lib/navPlaces'
import { addPerson, addPlan, addTenant, tenancyOn } from '@/testing/adminScene'
import { chooseChip, click, installDomShims, settle, type } from '@/testing/harness'
import { openApp, where, type PhoneApp } from '@/testing/phoneApp'

// The lists of people, members, organizations and plans keep what they show in their entry of the history: Back and a
// reload find it again. The words and the page's cursor, which may name a person, are in its state and in no address.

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

let acme = ''
async function open(path: string, people = 0, tenants = 0, state?: unknown) {
  for (const table of people ? ['users', 'members'] : [])
    localStorage.setItem(`pb.table.${table}`, JSON.stringify({ pageSize: 25 }))
  app = await openApp(path, {
    width: 1200,
    state: () => state,
    data: (d) => {
      tenancyOn(d)
      const all = Array.from({ length: people }, (_, i) => addPerson(d, `p${String(i).padStart(2, '0')}`))
      for (let i = 0; i < tenants; i++) addTenant(d, `org${i}`, `Org ${i}`)
      acme = addTenant(d, 'acme', 'Acme').id
      d.admin.members[acme] = all.map((u) => ({
        userId: u.id,
        role: 'member',
        via: 'invite',
        state: 'active',
        emergency: false,
        joined: '2026-01-01T00:00:00Z',
      }))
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
// A reload: the app again, on the entry the browser has.
async function reload(people = 0, tenants = 0) {
  const [path, state] = [window.location.pathname + window.location.search, window.history.state as unknown]
  await app!.close()
  // (The made-up server is a new one: it has no preferences that this browser took from it.)
  localStorage.clear()
  await open(path, people, tenants, state)
}
// Every address the history is given from now on.
function addresses() {
  const spies = [vi.spyOn(window.history, 'pushState'), vi.spyOn(window.history, 'replaceState')]
  return () => [window.location.href, ...spies.flatMap((s) => s.mock.calls.map(([, , url]) => String(url ?? '')))]
}
const secret = (urls: string[], word: string) =>
  urls.filter((u) => decodeURIComponent(u).includes(word) || /[?&](q|after)=/.test(u))
// What the server was asked for the list, in order.
const queries = (path: RegExp) =>
  app!.fx.requests
    .map((r) => new URL(r.url, 'http://x'))
    .flatMap((u) => (path.test(u.pathname) ? [u.searchParams] : []))
const asked = () => queries(/^\/api\/users$/)
const askedMembers = () => queries(/\/members$/).filter((q) => q.get('role') !== 'admin')
const goBack = () => act(async () => window.history.back())
const idx = () => (window.history.state as { idx?: number } | null)?.idx ?? 0

describe('the list of people', () => {
  it('has its filters and order in the address, its words and page in the state, and Back and a reload find all', async () => {
    await open('/admin/users', 60)
    await settle(() => rows('user').length === 25, 'the people')
    const at = idx()
    const urls = addresses()
    await chooseChip('role', tc.users.roleMember)
    await settle(() => params().get('role') === 'member', 'the filter')
    const sort = [...document.querySelectorAll<HTMLElement>('th button')].find((b) =>
      b.textContent?.includes(tc.users.cols.user),
    )
    await click(sort)
    await settle(() => params().get('sort') === 'name', 'the order')
    await type(search(), 'p')
    await settle(() => asked().at(-1)?.get('q') === 'p', 'the words')
    await settle(() => rows('user').length === 25 && !button(tc.table.next).disabled, 'the answer')
    await click(button(tc.table.next))
    await settle(() => text().includes(tc.table.page(2)) && !button(tc.table.previous).disabled, 'the second page')
    await settle(() => asked().at(-1)?.has('cursor') === true, 'its rows')
    const cursor = asked().at(-1)!.get('cursor')!
    await settle(() => rows('user')[0]?.textContent?.includes('p25') === true, 'its rows')
    const shown = () => rows('user').map((r) => r.querySelector('a')?.textContent)
    const [address, before] = [window.location.search, shown()]
    // None of it is a step of the history.
    expect(idx()).toBe(at)
    expect(address).toBe('?role=member&sort=name&order=asc')
    await click(rows('user')[0].querySelector('a'))
    await settle(() => where().startsWith('/admin/user/'), 'a person')
    const found = async () => {
      await settle(() => where() === '/admin/users' && rows('user').length > 0, 'the list')
      expect(window.location.search).toBe(address)
      expect(search().value).toBe('p')
      await settle(() => shown().join() === before.join(), 'the same rows')
      expect(text()).toContain(tc.table.page(2))
    }
    await goBack()
    await found()
    expect(secret(urls(), cursor)).toEqual([])
    vi.restoreAllMocks()
    await reload(60)
    await found()
    // The words and the cursor are asked for together.
    const first = asked().find((q) => q.has('limit'))!
    expect([first.get('q'), first.get('cursor')]).toEqual(['p', cursor])
    // And the page before it is still known. Another filter, or other words, start at the first.
    await click(button(tc.table.previous))
    await settle(() => text().includes(tc.table.page(1)), 'the first page')
    await click(button(tc.table.next))
    await settle(() => text().includes(tc.table.page(2)), 'the second')
    await chooseChip('state', tc.users.stateEnabled)
    await settle(() => params().get('state') === 'enabled' && text().includes(tc.table.page(1)), 'the first again')
    expect(search().value).toBe('p')
    await settle(() => !button(tc.table.next).disabled, 'the answer')
    await click(button(tc.table.next))
    await settle(() => text().includes(tc.table.page(2)), 'the second')
    await type(search(), 'p0')
    await settle(() => rows('user').length === 10 && text().includes(tc.table.page(1)), 'the ten')
    expect(asked().at(-1)!.has('cursor')).toBe(false)
  })

  it('writes no email that is typed into an address, adds no step for it, and keeps the marks of the entry', async () => {
    await open('/admin/users', 3, 0, { usr: { top: true, other: 'kept' }, key: 'k1', idx: 0 })
    await settle(() => rows('user').length > 0, 'the people')
    const [length, at] = [window.history.length, idx()]
    const urls = addresses()
    const email = 'p02@example.com'
    for (const words of ['p02', 'p02@exam', email]) await type(search(), words)
    await settle(() => asked().at(-1)?.get('q') === email, 'the search')
    expect([window.history.length, idx()]).toEqual([length, at])
    expect(urls().filter((u) => u.includes('/admin/users')).length).toBeLessThan(4)
    expect(asked().filter((q) => q.has('q'))).toHaveLength(1)
    expect((window.history.state as { usr: object }).usr).toMatchObject({ top: true, other: 'kept' })
    // Away and back.
    await act(async () => {
      document.querySelector<HTMLElement>('a[href$="/admin/groups"], a[href*="/admin/tenants"]')!.click()
    })
    await settle(() => where() !== '/admin/users', 'another section')
    await goBack()
    await settle(() => where() === '/admin/users' && search()?.value === email, 'the list and its words')
    expect(secret(urls(), 'example.com')).toEqual([])
    vi.restoreAllMocks()
    await reload(3)
    await settle(() => asked().some((q) => q.get('q') === email), 'the search after a reload')
    expect(search().value).toBe(email)
    expect(asked().filter((q) => q.has('limit') && !q.has('q'))).toEqual([])
  })

  it('opens as its address says', async () => {
    await open('/admin/users?role=member&state=enabled&sort=name&order=desc', 12)
    await settle(() => rows('user').length > 10, 'the people')
    expect(rows('user')[0].textContent).toContain('p11')
  })

  it('makes nothing of words and a cursor in an address, and clears it of them', async () => {
    await open('/admin/users?q=p02&after=nonsense&sort=name', 12)
    await settle(() => rows('user').length > 10 && window.location.search === '?sort=name', 'all the people')
    expect(search().value).toBe('')
    expect(asked().some((q) => q.has('q') || q.has('cursor'))).toBe(false)
  })

  it('takes what does not exist for nothing said', async () => {
    await open('/admin/users?role=king&state=9&active=x&sort=shoe&order=up', 30, 0, {
      usr: { adminList: { list: 'users', q: 'p', after: ['nonsense', 7] } },
      key: 'k1',
      idx: 0,
    })
    // A cursor the server does not take leads to the first page of the same words.
    await settle(() => rows('user').length === 25 && text().includes(tc.table.page(1)), 'the first page')
    expect(search().value).toBe('p')
    expect(document.querySelector('[data-slot="filter-chip"][data-set]')).toBeNull()
  })

  it('takes nothing from the state of another list', async () => {
    await open('/admin/users', 3, 0, {
      usr: { adminList: { list: 'tenants', q: 'acme', after: ['x'] } },
      key: 'k1',
      idx: 0,
    })
    await settle(() => rows('user').length > 2, 'the people')
    expect(search().value).toBe('')
  })
})

describe('the members of an organization', () => {
  it('keep their words and page in the state', async () => {
    await open('/admin/users', 60)
    await settle(() => rows('user').length === 25, 'the people')
    await act(async () => {
      const state = { idx: idx() + 1, key: 'org' }
      window.history.pushState(state, '', `/admin/t/${acme}/users`)
      window.dispatchEvent(new PopStateEvent('popstate', { state }))
    })
    await settle(() => rows('member').length === 25, 'the members')
    const urls = addresses()
    await type(search(), 'p')
    await settle(() => askedMembers().at(-1)?.get('q') === 'p' && !button(tc.table.next).disabled, 'the words')
    await click(button(tc.table.next))
    await settle(
      () => text().includes(tc.table.page(2)) && rows('member')[0]?.textContent?.includes('p25') === true,
      'two',
    )
    const cursor = askedMembers().at(-1)!.get('cursor')!
    expect(cursor).toBeTruthy()
    expect(secret(urls(), cursor)).toEqual([])
    expect(window.location.search).toBe('')
    vi.restoreAllMocks()
    await reload(60)
    await settle(() => rows('member')[0]?.textContent?.includes('p25') === true, 'the second page again')
    expect(search().value).toBe('p')
    expect(text()).toContain(tc.table.page(2))
  })
})

describe('the list of organizations', () => {
  it('keeps its words in the state, and how many are drawn in the address', async () => {
    await open('/admin/tenants', 0, 70)
    await settle(() => rows('tenant').length === 50, 'the first fifty')
    const urls = addresses()
    const more = document.querySelector<HTMLElement>('[data-slot="tenant-list"] button.justify-self-start')
    await click(more)
    await settle(() => rows('tenant').length > 70, 'all of them')
    expect(params().get('rows')).toBe('100')
    await type(search(), 'org 1')
    await settle(() => !params().has('rows'), 'the words')
    const n = rows('tenant').length
    await click(rows('tenant')[0].querySelector('a'))
    await settle(() => /^\/admin\/tenants\/[^/]+$/.test(where()), 'an organization')
    await goBack()
    await settle(() => rows('tenant').length === n, 'the list')
    expect(search().value).toBe('org 1')
    expect(secret(urls(), 'org 1')).toEqual([])
    vi.restoreAllMocks()
    await reload(0, 70)
    await settle(() => rows('tenant').length === n, 'the list')
    expect(search().value).toBe('org 1')
  })
  it('takes what does not exist for nothing said', async () => {
    await open('/admin/tenants?rows=77&origin=moon', 0, 60)
    await settle(() => rows('tenant').length === 50, 'the first fifty')
  })
})

describe('the list of plans', () => {
  it('keeps its words in the state, also around a plan that was opened', async () => {
    await open('/admin/tenants/plans')
    await settle(() => rows('plan').length === 2, 'the plans')
    const urls = addresses()
    await type(search(), 'team')
    await settle(() => rows('plan').length === 1, 'the plan')
    await settle(() => JSON.stringify(window.history.state).includes('"q":"team"'), 'the words in the state')
    await click(document.querySelector(`button[aria-label="${tt.plans.manageFor('Team')}"]`))
    await settle(() => document.querySelector('[data-slot="plan-detail"]') !== null, 'its page')
    await click(button(tt.plans.back))
    await settle(() => rows('plan').length === 1, 'the list')
    expect(search().value).toBe('team')
    expect(secret(urls(), 'team')).toEqual([])
    vi.restoreAllMocks()
    await reload()
    await settle(() => rows('plan').length === 1, 'the plan')
    expect(search().value).toBe('team')
    await type(search(), '')
    await settle(() => rows('plan').length === 2, 'all of them')
  })
})
