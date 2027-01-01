import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query'
import { adminApi } from './admin'
import { api } from './client'
import { applyHoldLifted, applySignIn, keys } from './hooks'
import { storageWrites } from './settingsFold'
import type { PutStorageRules, SessionInfo } from './types'
import { manageApi } from './manage'
import { ownMovesApi, ownMovesPollMs, useOwnMoves } from './ownMoves'
import { fixtureFetch } from './fixtures/fetch'
import { createFixtureServer, type FixtureServer } from './fixtures/server'
import { MOCK_ADMIN } from './fixtures/data/people'
import { namesOf, OWN_MOVE_SECONDS, sceneOfOwnSpaces } from './fixtures/data/ownMoves'

const START = Date.parse('2026-12-01T00:00:00Z')
const DAY = 86_400_000
const id = (n: number) => `01FOWN${String(n).padStart(3, '0')}0`
const target = { provider: 'github', owner: 'tang', private: true }

let at = START
let fx: FixtureServer
beforeEach(() => {
  at = START
  fx = createFixtureServer({
    mode: 'accounts',
    signedIn: true,
    now: () => at,
    data: (d) => sceneOfOwnSpaces(d, 100, START),
  })
  vi.stubGlobal('fetch', fixtureFetch(fx))
})
afterEach(() => vi.unstubAllGlobals())

const sent = () => {
  const r = fx.requests.at(-1)!
  return [r.method, r.url, r.body ? JSON.parse(r.body) : undefined]
}
const later = (seconds: number) => (at += seconds * 1000)
const start = (spaces: { id: string; name?: string }[], what: ('notes' | 'assets')[] = ['notes', 'assets']) =>
  fx.call('POST', '/api/account/storage/moves', { spaces, what, target })
const moves = () => fx.call('GET', '/api/account/storage/moves').body

describe('the requests', () => {
  it('asks for the spaces and the moves, starts and cancels', async () => {
    await ownMovesApi.spaces({ what: 'assets', due: true, q: 'a b', limit: 20 })
    expect(sent()).toEqual(['GET', '/api/account/storage/spaces?what=assets&due=1&q=a+b&limit=20', undefined])
    const input = { all: true as const, due: true, what: ['notes' as const], target }
    await ownMovesApi.start(input)
    expect(sent()).toEqual(['POST', '/api/account/storage/moves', input])
    await ownMovesApi.moves({ state: 'waiting' })
    expect(sent()).toEqual(['GET', '/api/account/storage/moves?state=waiting', undefined])
    const last = moves()
    const waiting = fx.call('GET', '/api/account/storage/moves?state=waiting&limit=200').body.items.at(-1)
    expect(last.summary.total).toBeGreaterThan(2)
    await ownMovesApi.cancel(waiting.space.id)
    expect(sent().slice(0, 2)).toEqual(['DELETE', `/api/account/storage/moves/${waiting.space.id}`])
  })

  it('previews a change, prolongs and asks who is not done', async () => {
    await adminApi.storagePreview({
      level: 'all',
      require: 'github',
      graceDays: 0,
      assetsSeparate: false,
      assetsLevel: 'new',
      assetsGraceDays: 7,
    })
    expect(sent()[1]).toBe(
      '/api/admin/storage?level=all&require=github&graceDays=0&assetsSeparate=false&assetsLevel=new&assetsGraceDays=7',
    )
    const input = { kind: 'user' as const, id: fx.data.auth.signedIn!, until: '2027-03-01T00:00:00Z' }
    await manageApi.prolong(input)
    expect(sent()).toEqual(['PUT', '/api/admin/storage/extension', input])
    await manageApi.organizations({ missing: 'any', q: 'a', sort: 'deadline', order: 'asc' })
    expect(sent()[1]).toBe('/api/admin/storage/organizations?missing=any&q=a&sort=deadline&order=asc')
    await manageApi.people({ missing: 'assets', sort: 'deadline' })
    expect(sent()[1]).toBe('/api/admin/storage/people?sort=deadline&missing=assets')
    await adminApi.adminSpaces({ missing: 'notes' })
    expect(sent()[1]).toBe('/api/admin/spaces?missing=notes')
  })
})

describe('the example server: moving several spaces', () => {
  it('lists what could move, by name and in pages', () => {
    const list = fx.call('GET', '/api/account/storage/spaces?due=1').body
    expect(list.items).toHaveLength(50)
    expect(list.total).toBe(100)
    // One without an attachment lacks their repository too.
    expect(list.summary).toMatchObject({ due: 100, overdue: 11, assets: 101 })
    const names = list.items.map((s: { space: { name: string } }) => s.space.name)
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)))
    expect(fx.call('GET', '/api/account/storage/spaces?what=assets&due=1').body.total).toBe(100)
  })

  it('moves two at a time, from waiting through running to done, and tells the end once', () => {
    expect(moves()).toEqual({ summary: null, items: [], next: '' })
    expect(start([{ id: id(1) }, { id: id(2) }, { id: id(3) }]).body).toEqual({ started: 3, skipped: [] })
    expect(moves().summary).toMatchObject({ running: 2, waiting: 1, secondsLeft: null })
    later(3)
    expect(moves().summary.secondsLeft).toBeGreaterThan(0)
    later(OWN_MOVE_SECONDS - 3)
    expect(moves().summary).toMatchObject({ done: 2, running: 1, waiting: 0 })
    later(OWN_MOVE_SECONDS)
    expect(moves().summary).toMatchObject({ done: 3, running: 0, secondsLeft: null })
    expect(fx.call('GET', '/api/account/storage/spaces').body.total).toBe(
      fx.call('GET', '/api/account/storage/spaces').body.summary.spaces,
    )
    expect(start([{ id: id(1) }]).body.skipped[0].code).toBe('nothing_to_move')
    const told = fx.data.area.notifications.filter((n) => n.kind === 'storage_moved')
    expect(told.map((n) => n.payload)).toEqual([{ done: 3, failed: 0 }])
    later(31 * 86_400)
    expect(moves().summary).toBeNull()
  })

  it('fails for a word in the repository name, and tries again with another', () => {
    start([
      { id: id(1), name: 'a-large-one' },
      { id: id(2), name: 'taken' },
    ])
    later(OWN_MOVE_SECONDS)
    const [large, taken] = moves().items
    expect(large).toMatchObject({ state: 'failed', code: 'attachments_too_large', count: 1, limit: 104857600 })
    expect(large.files).toHaveLength(1)
    expect(taken).toMatchObject({ state: 'failed', code: 'name_taken', retryable: true })
    start([{ id: id(2), name: 'free' }])
    later(OWN_MOVE_SECONDS)
    expect(moves().summary).toMatchObject({ total: 2, done: 1, failed: 1 })
  })

  it('skips what cannot start, and refuses a request that names no space or nothing to move', () => {
    fx.data.area.own.spaces[id(1)].tooLarge = [{ path: 'assets/x/film.mp4', bytes: 200_000_000 }]
    start([{ id: id(2) }])
    const out = start([{ id: id(1) }, { id: id(2) }, { id: 'NOPE' }]).body
    expect(out.started).toBe(0)
    expect(out.skipped.map((s: { code: string }) => s.code)).toEqual(['attachments_too_large', 'busy', 'forbidden'])
    expect(out.skipped[2].space).toEqual({ id: 'NOPE' })
    expect(start([]).status).toBe(400)
    expect(start([{ id: id(3) }], []).status).toBe(400)
  })

  it('cancels one that waits, and no other', () => {
    start([{ id: id(1) }, { id: id(2) }, { id: id(3) }])
    expect(fx.call('DELETE', `/api/account/storage/moves/${id(1)}`).status).toBe(409)
    expect(fx.call('DELETE', `/api/account/storage/moves/${id(3)}`).status).toBe(204)
    expect(moves().summary).toMatchObject({ total: 3, cancelled: 1, waiting: 0 })
  })

  it('says nothing when all were canceled', () => {
    start([{ id: id(1) }, { id: id(2) }, { id: id(3) }])
    for (const m of fx.data.area.own.moves) m.since = at + 60_000
    for (const n of [1, 2, 3]) expect(fx.call('DELETE', `/api/account/storage/moves/${id(n)}`).status).toBe(204)
    later(60)
    moves()
    expect(fx.data.area.notifications.filter((n) => n.kind === 'storage_moved')).toEqual([])
  })

  it('proposes a different name for every space, from the username, the name or the end of the id', () => {
    const names = [...namesOf(fx.data).values()]
    const all = [...names, ...names.map((n) => `${n}-assets`)]
    expect(new Set(all).size).toBe(all.length)
    const space = (n: number) => fx.data.spaces.find((s) => s.info.id === id(n))!
    space(1).info.name = '旅行笔记'
    space(2).info.name = 'Tang'
    space(3).info.name = 'tang!'
    const by = namesOf(fx.data)
    expect(by.get(id(1))).toBe(`petalbook-${id(1).slice(-4).toLowerCase()}`)
    expect([by.get(id(2)), by.get(id(3))]).toEqual(['petalbook-tang', 'petalbook-tang-2'])
    const user = fx.data.auth.users.find((u) => u.id === fx.data.auth.signedIn)!
    expect(by.get('default')).toBe(`petalbook-${user.username.toLowerCase()}`)
  })

  it('takes by `all` what lacks some of what is asked, and gives attachments a repository with both', () => {
    const out = fx.call('POST', '/api/account/storage/moves', { all: true, due: true, what: ['assets'], target })
    expect(out.body).toEqual({ started: 100, skipped: [] })
    fx.data.area.own.moves = []
    start([{ id: id(5) }])
    expect(moves().items[0]).toMatchObject({ what: ['notes', 'assets'], bytesTotal: null })
    expect(moves().summary.bytesTotal).toBeNull()
    later(OWN_MOVE_SECONDS / 2)
    expect(moves().items[0].bytesTotal).toBeGreaterThan(0)
    later(OWN_MOVE_SECONDS)
    moves()
    expect(fx.data.area.remotes[id(5)].assets).not.toBeNull()
  })

  it('says in a whole session alone that spaces of one’s own have a last day', () => {
    const due = () => fx.call('GET', '/api/session').body.user.storageDue
    expect(due()).toEqual({ required: 'any' })
    const a = fx.data.auth
    for (const change of [{ scoped: '0000000001' }, { restricted: true }, { hold: 'password' as const }]) {
      const was = { ...a }
      Object.assign(a, change)
      expect(due()).toBeUndefined()
      Object.assign(a, { scoped: was.scoped, restricted: was.restricted, hold: was.hold })
    }
    fx.data.area.own.spaces = {}
    expect(due()).toBeUndefined()
  })

  it('is not there in single-user mode', () => {
    const single = createFixtureServer({ mode: 'single' })
    expect(single.call('GET', '/api/account/storage/spaces').status).toBe(404)
  })
})

describe('the example server: prolonging and who is not done', () => {
  const extend = (body: object) => fx.call('PUT', '/api/admin/storage/extension', body)
  const day = (n: number) => new Date(START + n * DAY).toISOString()
  const me = () => fx.data.auth.signedIn!

  it('moves a last day later, never earlier, and never takes it back', () => {
    const out = extend({ kind: 'user', id: me(), until: day(60) }).body
    expect(out).toMatchObject({ spaces: 100, writable: 11 })
    expect(extend({ kind: 'user', id: me(), until: day(45) }).status).toBe(400)
    expect(extend({ kind: 'user', id: me(), until: day(-1) }).status).toBe(400)
    expect(extend({ kind: 'tenant', id: '0000000000', until: day(90) }).status).toBe(400)
    const list = fx.call('GET', '/api/account/storage/spaces').body
    expect(list.summary).toMatchObject({ overdue: 0, deadline: out.until })
  })

  it('takes no new attachment past the attachments’ last day', () => {
    fx.data.area.own.spaces.default = { assetFiles: 1, assetsDeadline: day(-1) }
    const page = fx.data.spaces[0].pages[0].id
    const upload = () => fx.call('POST', `/api/spaces/default/pages/${page}/assets?name=a.png`)
    const refused = upload()
    expect(refused.status).toBe(409)
    expect(refused.body).toMatchObject({ error: 'remote_required', about: 'assets', reason: 'overdue' })
    fx.data.area.own.spaces.default.assetsDeadline = day(1)
    expect(upload().status).toBe(201)
  })

  it('plays the refusals of an attachment repository and what has no copy', () => {
    const connect = (name: string, more: object = {}) =>
      fx.call('PUT', '/api/spaces/default/remote/assets', {
        url: `https://example.test/${name}.git`,
        credential: { type: 'token' },
        ...more,
      })
    expect(connect('large').body).toMatchObject({ error: 'attachments_too_large', count: 1 })
    expect(connect('history').body.files[0].inHistory).toBe(true)
    expect(connect('one').body.move).toBeNull()
    expect(connect('gone').body.move.direction).toBe('across')
    // A job: nothing else is connected while it runs.
    const ends = () => {
      fx.data.area.remotes.default!.assets!.move!.state = 'done'
      fx.call('GET', '/api/spaces/default/remote/assets')
    }
    expect(connect('two').body.error).toBe('conflict')
    ends()
    expect(connect('two').body).toMatchObject({ error: 'attachments_unreachable', files: 1 })
    expect(connect('two', { startAgain: true }).status).toBe(200)
    ends()
    expect(connect('three', { startAgain: true }).body.error).toBe('conflict')
    connect('unreached')
    ends()
    expect(connect('four', { startAgain: true }).status).toBe(503)
    expect(fx.call('GET', '/api/spaces/default/assets/missing').body.items).toHaveLength(1)
  })

  it('previews what a write would be refused with', () => {
    const refused = (query: string) => fx.call('GET', `/api/admin/storage?${query}`).body.preview.refused
    fx.data.admin.siteBucket.bucket = null
    expect(refused('level=all&assetsSeparate=true&assetsLevel=off')).toBe('conflict')
    expect(refused('level=all&assetsSeparate=true&assetsLevel=all')).toBe('')
    const places = fx.data.admin.settings.find((s) => s.key === 'storage.assets')!
    places.site = { value: 'bucket', lower: { mode: 'lock' } }
    expect(refused('level=all')).toBe('conflict')
    places.site.value = 'space'
    expect(refused('level=all')).toBe('')
    expect(refused('level=off&assetsSeparate=true&assetsLevel=new')).toBe('conflict')
  })

  it('writes the notes’ values over the attachments’ when the switch alone turns them apart', () => {
    const put = (key: string, value: unknown) => fx.call('PUT', `/api/admin/settings/${key}`, { value })
    const of = (key: string) => fx.data.admin.settings.find((s) => s.key === key)!.site.value
    put('storage.remotes.scope', 'all')
    put('storage.assets.graceDays', 7)
    put('storage.assets.separate', true)
    expect([of('storage.assets.scope'), of('storage.assets.graceDays')]).toEqual(['all', 30])
  })

  it('is the site administrators’ alone', () => {
    fx.data.auth.users.find((u) => u.id === me())!.siteAdmin = false
    expect(extend({ kind: 'user', id: me(), until: day(60) }).status).toBe(403)
    expect(fx.call('GET', '/api/admin/storage/organizations').status).toBe(403)
    expect(fx.call('GET', '/api/admin/storage?level=all').status).toBe(403)
    expect(fx.call('GET', '/api/admin/storage/people?missing=any').status).toBe(403)
  })

  it('says what is missing of spaces and people', () => {
    const spaces = fx.call('GET', '/api/admin/spaces?missing=assets&limit=200').body.items
    expect(spaces).toHaveLength(80)
    expect(spaces[0].storage).toMatchObject({ missing: ['notes', 'assets'], assetsRemote: { required: 'any' } })
    const people = fx.call('GET', '/api/admin/storage/people?missing=any&sort=deadline').body.items
    expect(people).toHaveLength(1)
    expect(people[0]).toMatchObject({ dueSpaces: 100, dueAssets: 80, until: null, reason: '' })
    expect(fx.call('GET', '/api/admin/storage/people?missing=all').status).toBe(400)
  })

  it('searches the organizations and pages them by cursor', () => {
    const tenant = fx.data.admin.tenants[0]
    for (const [n, name] of [
      ['1', 'Globex'],
      ['2', 'Initech'],
    ])
      fx.data.admin.tenants.push({ ...tenant, id: `01TNDUE00${n}`, slug: name.toLowerCase(), name, default: false })
    const all = fx.call('GET', '/api/admin/storage/organizations?limit=200').body.items
    expect(all.length).toBeGreaterThan(1)
    const first = fx.call('GET', '/api/admin/storage/organizations?limit=1').body
    const second = fx.call('GET', `/api/admin/storage/organizations?limit=1&cursor=${first.next}`).body
    expect(second.items[0].tenant.id).toBe(all[1].tenant.id)
    const found = fx.call('GET', `/api/admin/storage/organizations?q=${all[0].tenant.slug}`).body.items
    expect(found.map((o: { tenant: { id: string } }) => o.tenant.id)).toContain(all[0].tenant.id)
  })

  it('previews a level without changing anything, with the attachments while they are asked', () => {
    const none = fx.call('GET', '/api/admin/storage?level=suggest').body.preview
    expect(none.assets).toBeUndefined()
    const all = fx.call('GET', '/api/admin/storage?level=all&graceDays=10').body.preview
    expect(all.due).toBeGreaterThanOrEqual(100)
    expect(all.stay + all.own + all.due + all.exempt).toBe(fx.data.spaces.length + fx.data.admin.otherSpaces.length)
    expect(all.deadline).toBe('2026-12-11T00:00:00Z')
    expect(all.assets.inHistory).toBeGreaterThan(0)
    expect(fx.call('GET', '/api/admin/storage?level=nope').status).toBe(400)
    expect(fx.call('GET', '/api/admin/storage').body.remotes).toEqual({})
  })
})

describe('the storage rules', () => {
  it('are one request, and the other settings one each', () => {
    expect(
      storageWrites({ remotes: { scope: 'all' }, assets: { separate: false }, hosts: { allowed: ['a.test'] } }),
    ).toEqual([
      { rules: { remotes: { scope: 'all' }, assets: { separate: false } } },
      { key: 'storage.hosts', value: ['a.test'] },
    ])
  })

  const rules = (body: PutStorageRules) => fx.call('PUT', '/api/admin/storage/rules', body)
  const site = (key: string) => fx.data.admin.settings.find((s) => s.key === `storage.${key}`)!.site
  const now = () => [site('remotes.scope').value, site('assets.separate').value, site('assets.scope').value]
  const lockToSpace = () =>
    Object.assign(
      fx.data.admin.settings.find((s) => s.key === 'storage.assets')!,
      { site: { value: 'space', lower: { mode: 'lock' } } },
    )

  it('check only where they end: joined at all without a bucket, from a level of their own at off', () => {
    fx.data.admin.siteBucket.bucket = null
    rules({ assets: { separate: true, scope: 'off' } })
    expect(now()).toEqual(['suggest', true, 'off'])
    expect(rules({ remotes: { scope: 'all' }, assets: { separate: false } }).status).toBe(200)
    expect(now().slice(0, 2)).toEqual(['all', false])
  })

  it('check only where they end: both at all and apart, and back, with attachments locked to the space', () => {
    lockToSpace()
    expect(rules({ remotes: { scope: 'all' }, assets: { separate: true, scope: 'all' } }).status).toBe(200)
    expect(now()).toEqual(['all', true, 'all'])
    const back = rules({ remotes: { scope: 'suggest' }, assets: { separate: false } })
    expect(back.status).toBe(200)
    expect(back.body.git).toBeDefined()
    expect(now().slice(0, 2)).toEqual(['suggest', false])
  })

  it('write nothing when the end is refused', () => {
    lockToSpace()
    const refused = rules({ remotes: { graceDays: 3 }, assets: { separate: true, scope: 'all' } })
    expect(refused.status).toBe(409)
    expect(refused.body).toEqual({ error: 'conflict', message: expect.any(String) })
    expect([site('remotes.graceDays').value, ...now()]).toEqual([30, 'suggest', false, 'suggest'])
    expect(rules({ remotes: { scope: 'new' }, assets: { graceDays: 400 } }).status).toBe(400)
    expect(site('remotes.scope').value).toBe('suggest')
  })
})

describe('following the moves', () => {
  const was = ownMovesPollMs.value
  beforeEach(() => void (ownMovesPollMs.value = 10))
  afterEach(() => void (ownMovesPollMs.value = was))

  it('asks again while moves run or wait, and no longer once none does', async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false
    start([{ id: id(1) }])
    const qc = new QueryClient()
    const asked = () => fx.requests.filter((r) => r.method === 'GET' && r.url.startsWith('/api/account/storage/moves'))
    let done: number | undefined
    function Probe() {
      done = useOwnMoves().data?.pages[0].summary?.done
      return null
    }
    const root = createRoot(document.createElement('div'))
    await act(async () => root.render(createElement(QueryClientProvider, { client: qc }, createElement(Probe))))
    await vi.waitFor(() => expect(asked().length).toBeGreaterThan(2))
    later(OWN_MOVE_SECONDS)
    await vi.waitFor(() => expect(done).toBe(1))
    const then = asked().length
    await new Promise((r) => setTimeout(r, 100))
    expect(asked().length).toBe(then)
    await act(async () => root.unmount())
    qc.clear()
  })

  it('asks for the summary with the first page, and for the further pages only when the counts change', async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false
    start(Array.from({ length: 60 }, (_, i) => ({ id: id(i + 1) })))
    const qc = new QueryClient()
    const asked = () => fx.requests.filter((r) => r.method === 'GET' && r.url.startsWith('/api/account/storage/moves'))
    const further = () => asked().filter((r) => r.url.includes('cursor=')).length
    let list: ReturnType<typeof useOwnMoves> | undefined
    function Probe() {
      list = useOwnMoves()
      return null
    }
    const root = createRoot(document.createElement('div'))
    await act(async () => root.render(createElement(QueryClientProvider, { client: qc }, createElement(Probe))))
    await vi.waitFor(() => expect(list!.hasNextPage).toBe(true))
    await list!.fetchNextPage()
    await vi.waitFor(() => expect(list!.data!.pages).toHaveLength(2))
    const then = { all: asked().length, further: further() }
    await vi.waitFor(() => expect(asked().length).toBeGreaterThan(then.all + 2))
    expect(further()).toBe(then.further)
    later(OWN_MOVE_SECONDS)
    await vi.waitFor(() => expect(further()).toBeGreaterThan(then.further))
    await vi.waitFor(() => expect(list!.data!.pages[0].summary!.done).toBe(2))
    expect(list!.data!.pages).toHaveLength(2)
    await act(async () => root.unmount())
    qc.clear()
  })
})

// What a sign-in answers does not say whether spaces of one's own are due (docs/api.md, "GET /api/session").
describe('the session after a sign-in', () => {
  const reads = () => fx.requests.filter((r) => r.method === 'GET' && r.url === '/api/session').length
  // The page watching the session, and whether it was ever without one after it had it.
  function watch(qc: QueryClient) {
    const seen: (SessionInfo | undefined)[] = []
    const observer = new QueryObserver<SessionInfo>(qc, {
      queryKey: keys.session,
      queryFn: ({ signal }) => api.session(signal),
      staleTime: Infinity,
    })
    const stop = observer.subscribe((r) => void seen.push(r.data))
    return { seen, stop }
  }
  async function signIn() {
    fx = createFixtureServer({
      mode: 'accounts',
      now: () => at,
      data: (d) => sceneOfOwnSpaces(d, 2, START),
    })
    vi.stubGlobal('fetch', fixtureFetch(fx))
    return api.login({ identifier: MOCK_ADMIN.username, password: MOCK_ADMIN.password })
  }

  it('is read again, once and behind the page', async () => {
    const answer = await signIn()
    const qc = new QueryClient()
    const session = () => qc.getQueryData<SessionInfo>(keys.session)
    qc.setQueryData(keys.session, { mode: 'accounts', user: null })
    const { seen, stop } = watch(qc)
    applySignIn(qc, answer as Parameters<typeof applySignIn>[1])
    expect(session()!.user!.storageDue).toBeUndefined()
    await vi.waitFor(() => expect(session()!.user!.storageDue).toEqual({ required: 'any' }))
    expect(seen.every((s) => s !== undefined)).toBe(true)
    await new Promise((r) => setTimeout(r, 50))
    expect(reads()).toBe(1)
    stop()
    qc.clear()
  })

  it('waits while the session is held, and is read once the hold is lifted', async () => {
    const answer = await signIn()
    const qc = new QueryClient()
    qc.setQueryData(keys.session, { mode: 'accounts', user: null })
    const { stop } = watch(qc)
    applySignIn(qc, { ...(answer as Parameters<typeof applySignIn>[1]), hold: 'password' })
    await new Promise((r) => setTimeout(r, 50))
    expect(reads()).toBe(0)
    applyHoldLifted(qc)
    await vi.waitFor(() => expect(qc.getQueryData<SessionInfo>(keys.session)!.user!.storageDue).toBeDefined())
    expect(reads()).toBe(1)
    stop()
    qc.clear()
  })
})
