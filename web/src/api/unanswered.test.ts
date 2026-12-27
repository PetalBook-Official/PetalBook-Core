// Requests that get no answer of the server's, or one that is not its own (docs/design/connection.md), over a network
// that misbehaves and a false clock.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { badWire } from '@/testing/badWire'
import { ours } from '@/testing/ours'
import { connection } from './exchange'
import { limits } from './limits'
import {
  api as accountApi,
  ApiError,
  isSignedOut,
  markSignedIn,
  onAlreadyDone,
  onSignedOut,
  setReverifyHost,
  spaceApi,
} from './client'
import { MOCK_ADMIN } from './fixtures/data/people'
import { fixtureFetch } from './fixtures/fetch'
import { createFixtureServer, type FixtureServer } from './fixtures/server'
import { makeZip } from './fixtures/zip'
import { serverOf } from './toAccount'

const api = { ...accountApi, ...spaceApi('default') }
const real = globalThis.fetch
const PAGES = /\/pages$/
let fx: FixtureServer
let net: ReturnType<typeof badWire>

beforeEach(async () => {
  vi.useFakeTimers()
  markSignedIn()
  fx = createFixtureServer({ mode: 'single' })
  net = badWire(fixtureFetch(fx))
  globalThis.fetch = net.wire
  // The running server is known from its first answer, as in the app.
  await api.meta()
  net.asked.length = 0
})
afterEach(() => {
  vi.useRealTimers()
  globalThis.fetch = real
  markSignedIn()
})

// What became of a promise, looked at without waiting for it.
function watch<T>(p: Promise<T>) {
  const out: { done: boolean; value?: T; error?: ApiError } = { done: false }
  p.then(
    (value) => Object.assign(out, { done: true, value }),
    (error: ApiError) => Object.assign(out, { done: true, error }),
  )
  return out
}
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const pages = () => api.listPages({ limit: 200 }).then((l) => l.items.length)

describe('what counts as an answer', () => {
  it.each([
    [200, '{}'],
    [200, ''],
    [204, undefined],
    [200, '<html>Welcome</html>'],
  ])('a foreign %i with %j to a save is not "saved"', async (status, body) => {
    const [{ id }] = (await api.listPages({ limit: 1 })).items
    const page = await api.getPage(id)
    net.fault(/\/draft$/, { kind: 'answer', status, body })
    const save = watch(api.putDraft(id, { baseRev: page.rev, prev: '', meta: page.meta, body: 'typed\n' }))
    await pass(60_000)
    expect(save.error).toMatchObject({ code: 'network', status: 0 })
  })

  it.each([500, 502, 504])('says that something answered %i to a draft: the network is there', async (status) => {
    const [{ id }] = (await api.listPages({ limit: 1 })).items
    const page = await api.getPage(id)
    net.fault(/\/draft$/, { kind: 'answer', status, body: '<html>Bad gateway</html>' })
    const save = watch(api.putDraft(id, { baseRev: page.rev, prev: '', meta: page.meta, body: 'typed\n' }))
    await pass(60_000)
    // Still a write that may or may not have been made.
    expect(save.error).toMatchObject({ code: 'network', status: 0, lost: 'unknown', answered: status })
  })

  it.each([
    ['in seconds', () => '40', {}],
    ['as a date', () => new Date(Date.now() + 40_000).toUTCString(), {}],
    // By the clock of whoever says it.
    [
      'as a date, with this clock an hour off',
      () => 'Wed, 23 Dec 2026 12:00:40 GMT',
      { Date: 'Wed, 23 Dec 2026 12:00:00 GMT' },
    ],
  ])('says to a save the time a proxy names %s', async (_, at, headers) => {
    const [{ id }] = (await api.listPages({ limit: 1 })).items
    const page = await api.getPage(id)
    net.fault(/\/draft$/, {
      kind: 'answer',
      status: 503,
      body: '<html>Busy</html>',
      headers: { ...headers, 'Retry-After': at() },
    })
    const save = watch(api.putDraft(id, { baseRev: page.rev, prev: '', meta: page.meta, body: 'typed\n' }))
    await pass(60_000)
    expect(save.error).toMatchObject({ code: 'network', answered: 503 })
    expect(Math.abs(save.error!.waits! - 40)).toBeLessThanOrEqual(1)
  })

  // A read is asked once more: after a short time that was named, else as if none was.
  const PROXY = { kind: 'answer', status: 503, body: '<html>Busy</html>' } as const
  it.each([
    [undefined, 0],
    ['0', 0],
    ['3', 3000],
    ['5', 5000],
    ['6', 0],
    ['3600', 0],
    ['Fri, 31 Dec 9999 23:59:59 GMT', 0],
  ])('a read that meets one 503 of a proxy with Retry-After %s recovers after %i ms', async (named, ms) => {
    const [{ id }] = (await api.listPages({ limit: 1 })).items
    net.asked.length = 0
    net.fault(
      /\/pages\/[^/]+$/,
      { ...PROXY, headers: named === undefined ? {} : { 'Retry-After': named } },
      { times: 1 },
    )
    const read = watch(api.getPage(id))
    const asked = () => net.asked.filter((a) => /\/pages\/[^/]+$/.test(a.path)).length
    if (ms) {
      await pass(ms - 100)
      expect(asked()).toBe(1)
    }
    await pass(200)
    expect(asked()).toBe(2)
    expect(read.value).toMatchObject({ id })
  })
  it.each([
    [undefined, 1000],
    ['3', 3000],
    ['60', 1000],
  ])('and one 503 of the server’s own with Retry-After %s after %i ms', async (named, ms) => {
    limits.serverError = 1000
    const headers: Record<string, string> = named === undefined ? {} : { 'Retry-After': named }
    fx.fail('GET', '/api/spaces/default/tree', 503, { code: 'internal' }, { times: 1, headers })
    const read = watch(api.tree())
    await pass(ms - 100)
    expect(read.value).toBeUndefined()
    await pass(200)
    limits.serverError = null
    expect(read.value).toBeDefined()
  })

  it('a read fails with what is known by then: that PetalBook cannot be reached, not that a part has a fault', async () => {
    const [{ id }] = (await api.listPages({ limit: 1 })).items
    net.fault(/./, { ...PROXY, headers: { 'Retry-After': '60' } })
    const read = watch(api.getPage(id))
    await pass(60_000)
    expect(connection.state()).toBe('away')
    expect(read.error).toMatchObject({ code: 'network', lost: 'read' })
    expect(read.error!.answered).toBeUndefined()
    expect(read.error!.waits).toBeUndefined()
  })

  it('reads a date in Retry-After of the server’s own, and nothing in what is over or no time', async () => {
    const wait = async (value: string) => {
      fx.fail(
        'GET',
        '/api/spaces/default/tree',
        503,
        { code: 'internal' },
        { times: 2, headers: { 'Retry-After': value } },
      )
      const read = watch(api.tree())
      await pass(5_000)
      return read.error?.waits
    }
    expect(await wait(new Date(Date.now() + 90_000).toUTCString())).toBeGreaterThan(80)
    // No longer than a day: a timer has an end.
    expect(await wait('Fri, 31 Dec 9999 23:59:59 GMT')).toBe(86_400)
    expect(await wait(new Date(Date.now() - 90_000).toUTCString())).toBeUndefined()
    expect(await wait('soon')).toBeUndefined()
  })

  it('says nothing of the kind of a page of another server, or of no answer at all', async () => {
    const [{ id }] = (await api.listPages({ limit: 1 })).items
    const page = await api.getPage(id)
    net.fault(/\/draft$/, { kind: 'answer', status: 200, body: '<html>Welcome</html>' })
    const save = watch(api.putDraft(id, { baseRev: page.rev, prev: '', meta: page.meta, body: 'typed\n' }))
    await pass(60_000)
    expect(save.error!.answered).toBeUndefined()
  })

  it.each([401, 403])('a foreign %i, empty or not, signs nobody out', async (status) => {
    const told = vi.fn()
    const off = onSignedOut(told)
    net.fault(/tree/, { kind: 'answer', status }, { times: 1 })
    net.fault(/tree/, { kind: 'answer', status, body: '{"error":"unauthenticated"}' })
    const read = watch(api.tree())
    await pass(60_000)
    off()
    expect(read.error).toMatchObject({ code: 'network', status: 0 })
    expect(told).not.toHaveBeenCalled()
    expect(isSignedOut()).toBe(false)
  })

  it('a 401 of the server signs out as before', async () => {
    fx.fail('GET', '/api/spaces/default/tree', 401, { code: 'unauthenticated' })
    await expect(api.tree()).rejects.toMatchObject({ status: 401 })
    expect(isSignedOut()).toBe(true)
  })

  it('a foreign 413 names no cause while the server answers its ping: it can be a proxy that refused this one', async () => {
    net.fault(PAGES, { kind: 'answer', status: 413, body: 'Too large' }, { method: 'POST' })
    const made = watch(api.createPage({ body: 'x' }))
    await pass(60_000)
    expect(made.error).toMatchObject({ code: 'network', status: 0, lost: 'unknown' })
    expect(made.error!.message).not.toMatch(/网络/)
  })

  it('an answer that is cut off, or cannot be read, never came', async () => {
    net.fault(/tree/, { kind: 'cut', bytes: 5 })
    const read = watch(api.tree())
    await pass(60_000)
    expect(read.error).toMatchObject({ code: 'network', status: 0, lost: 'read' })
    net.clear()
    globalThis.fetch = ((input, init) =>
      String(input).includes('tree') ? Promise.resolve(ours('{"folders": [')) : net.wire(input, init)) as typeof fetch
    const half = watch(api.tree())
    await pass(60_000)
    expect(half.error).toMatchObject({ code: 'network', status: 0, lost: 'read' })
  })
})

describe('how long it is waited for', () => {
  it('a read that hangs is asked for once more, with a minute, and then ends', async () => {
    net.fault(/tree/, { kind: 'hang' })
    const read = watch(api.tree())
    await pass(14_900)
    expect(net.asked.filter((a) => a.path.includes('tree'))).toHaveLength(1)
    await pass(5_000)
    expect(net.asked.filter((a) => a.path.includes('tree'))).toHaveLength(2)
    await pass(54_000)
    expect(read.done).toBe(false)
    await pass(10_000)
    expect(read.error).toMatchObject({ code: 'network', lost: 'read' })
    expect(net.asked.filter((a) => a.path.includes('tree'))).toHaveLength(2)
  })

  it('a server that needs 20 seconds is waited for', async () => {
    net.fault(/tree/, { kind: 'late', ms: 20_000 })
    const read = watch(api.tree())
    await pass(40_000)
    expect(read.value).toBeDefined()
  })

  it('an answer of one byte a second ends after about ten seconds, one of 2 KB a second gets through', async () => {
    net.fault(/tree/, { kind: 'trickle', bytes: 1, everyMs: 1000, size: 1000 }, { times: 1 })
    const slow = watch(api.tree())
    await pass(9_000)
    expect(net.asked.filter((a) => a.path.includes('tree'))).toHaveLength(1)
    await pass(3_000)
    expect(net.asked.filter((a) => a.path.includes('tree'))).toHaveLength(2)
    expect(slow.value).toBeDefined()
    net.fault(/tags/, { kind: 'trickle', bytes: 2048, everyMs: 1000, size: 120 * 1024 })
    const steady = watch(api.tags())
    await pass(62_000)
    expect(steady.done && steady.error).toBeUndefined()
    expect(net.asked.filter((a) => a.path.includes('tags'))).toHaveLength(1)
  })

  it('an answer that stops halfway ends', async () => {
    net.fault(/tree/, { kind: 'stall', bytes: 5 })
    const read = watch(api.tree())
    await pass(11_000)
    expect(net.asked.filter((a) => a.path.includes('tree'))).toHaveLength(2)
    await pass(12_000)
    expect(read.error).toMatchObject({ code: 'network', lost: 'read' })
  })

  it('a sign-in that hangs ends after 30 seconds, is not repeated, and says what to do', async () => {
    net.fault(/login|email\/finish/, { kind: 'hang' })
    const password = watch(api.login({ identifier: MOCK_ADMIN.username, password: 'x' }))
    const code = watch(api.emailCodeFinish({ email: 'a@b.example', code: '123456' } as never))
    await pass(31_000)
    expect(password.error?.message).toBe('登录未完成，请重试。')
    expect(code.error?.message).toBe('登录未完成，请重新获取验证码。')
    expect(net.writes()).toHaveLength(2)
  })
})

describe('a write is made once', () => {
  it('carries an id of its own; a lost answer is asked for with the same one, once', async () => {
    const before = await pages()
    net.fault(PAGES, { kind: 'reset', deliver: true }, { method: 'POST', times: 1 })
    const page = watch(api.createPage({ body: 'One' }))
    await pass(20_000)
    expect(page.value).toMatchObject({ id: expect.any(String) })
    const ids = net.writes().map((w) => w.id)
    expect(ids).toHaveLength(2)
    expect(ids[0]).toMatch(/^[0-9a-f]{32}$/)
    expect(ids[1]).toBe(ids[0])
    expect(await pages()).toBe(before + 1)
  })

  it('when the repeat is lost too, pressing again is the same write; the one after it is another', async () => {
    const before = await pages()
    net.fault(PAGES, { kind: 'reset', deliver: true }, { method: 'POST', times: 2 })
    const first = watch(api.createPage({}))
    await pass(20_000)
    expect(first.error).toMatchObject({ lost: 'unknown', message: '无法确认更改是否已生效。请重试。' })
    await api.createPage({})
    expect(await pages()).toBe(before + 1)
    await api.createPage({})
    expect(await pages()).toBe(before + 2)
    const ids = net.writes().map((w) => w.id)
    expect(new Set(ids).size).toBe(2)
    expect(ids.slice(0, 3)).toEqual([ids[0], ids[0], ids[0]])
  })

  it('two empty pages made on purpose are two', async () => {
    const before = await pages()
    await Promise.all([api.createPage({}), api.createPage({})])
    expect(await pages()).toBe(before + 2)
  })

  it('is not repeated by itself on a server that was started again, nor after ten minutes', async () => {
    const other = createFixtureServer({ mode: 'single' })
    const elsewhere = fixtureFetch(other)
    net.fault(PAGES, { kind: 'reset', deliver: true }, { method: 'POST' })
    globalThis.fetch = ((input, init) =>
      String(input).startsWith('/api/ping') ? elsewhere(input, init) : net.wire(input, init)) as typeof fetch
    const lost = watch(api.createPage({}))
    await pass(20_000)
    expect(net.writes()).toHaveLength(1)
    expect(lost.error).toMatchObject({ lost: 'unknown', message: '无法确认更改是否已生效。重试前请先查看结果。' })
    net.clear()
    globalThis.fetch = net.wire
    await api.meta()
    net.asked.length = 0
    net.fault(PAGES, { kind: 'reset', deliver: true }, { method: 'POST', times: 2 })
    const again = watch(api.createPage({}))
    await pass(20_000)
    expect(again.error).toMatchObject({ lost: 'unknown' })
    await pass(10 * 60_000)
    await api.createPage({})
    const ids = net.writes().map((w) => w.id)
    expect(ids).toHaveLength(3)
    expect(ids[2]).not.toBe(ids[0])
  })

  it('a refusal by the checks on a repeat does not say that it was not made', async () => {
    const [{ id }] = (await api.listPages({ limit: 1 })).items
    net.fault(new RegExp(`/pages/${id}$`), { kind: 'reset', deliver: true }, { method: 'DELETE', times: 1 })
    fx.fail('DELETE', '/api/spaces/default/pages/:id', 404, { code: 'not_found' })
    const gone = watch(api.deletePage(id))
    await pass(20_000)
    expect(gone.error).toMatchObject({ lost: 'unknown' })
  })

  it('409 already_done is a success: the thing made is read, or what is on screen is read again', async () => {
    const [{ id }] = (await api.listPages({ limit: 1 })).items
    const told = vi.fn()
    const off = onAlreadyDone(told)
    const answer = (location?: string) =>
      ((input, init) =>
        init?.method === 'POST' || init?.method === 'DELETE'
          ? Promise.resolve(
              ours('{"error":"already_done"}', { status: 409, headers: location ? { Location: location } : {} }),
            )
          : net.wire(input, init)) as typeof fetch
    globalThis.fetch = answer(`/api/spaces/default/pages/${id}`)
    expect(await api.createPage({})).toMatchObject({ id })
    globalThis.fetch = answer()
    expect(await api.deletePage(id)).toBeUndefined()
    await expect(api.createPage({})).rejects.toMatchObject({ code: 'already_done' })
    off()
    expect(told).toHaveBeenCalledTimes(3)
  })

  it('keeps its id through a verification', async () => {
    const off = setReverifyHost(() => Promise.resolve(true))
    fx.fail(
      'POST',
      '/api/spaces/default/pages',
      403,
      { code: 'reverify_required', methods: ['password'] },
      { times: 1 },
    )
    await api.createPage({})
    off()
    const ids = net.writes().map((w) => w.id)
    expect(ids).toHaveLength(2)
    expect(ids[1]).toBe(ids[0])
  })

  it('a draft is left to whoever holds the text, and a sign-out is not repeated', async () => {
    const [{ id }] = (await api.listPages({ limit: 1 })).items
    const page = await api.getPage(id)
    net.fault(/draft|logout/, { kind: 'reset' })
    const save = watch(api.putDraft(id, { baseRev: page.rev, prev: '', meta: page.meta, body: 'typed\n' }))
    const out = watch(api.logout(false))
    await pass(20_000)
    expect(save.error).toMatchObject({ code: 'network' })
    expect(out.error).toMatchObject({ code: 'network' })
    expect(net.writes()).toHaveLength(2)
  })

  it('an import is sent again with its id, and pressed again after that it is the same one', async () => {
    net.fault(/\/import/, { kind: 'reset', deliver: true }, { method: 'POST', times: 2 })
    const file = new Blob([makeZip({ 'One.md': 'text' })])
    const lost = watch(api.importMarkdown(file, { name: 'a.zip' }))
    await pass(20_000)
    expect(net.writes()).toHaveLength(2)
    expect(lost.error).toMatchObject({ lost: 'unknown' })
    const after = watch(api.importMarkdown(file, { name: 'a.zip' }))
    await pass(20_000)
    expect(after.value).toMatchObject({ pages: 1 })
    expect(new Set(net.writes().map((w) => w.id)).size).toBe(1)
    expect((await api.listPages({ limit: 200 })).items.filter((p) => p.title === 'One')).toHaveLength(1)
  })

  it('a space copied from the device is one import for a run, and is not sent to a server that was started again', async () => {
    const file = new Blob([makeZip({ 'One.md': 'text' })])
    fx = createFixtureServer({ mode: 'accounts' })
    net = badWire(fixtureFetch(fx))
    globalThis.fetch = net.wire
    await accountApi.login({ identifier: MOCK_ADMIN.username, password: MOCK_ADMIN.password })
    const { user } = await accountApi.session()
    const server = serverOf(user!.id, fx.data.spaces.find((x) => x.info.personal)!.info.id)
    const { request, send } = server.importer()
    net.asked.length = 0
    net.fault(/\/import/, { kind: 'reset', deliver: true }, { method: 'POST', times: 2 })
    const lost = watch(send(file, 'F', 'a.zip'))
    await pass(20_000)
    expect(lost.error).toMatchObject({ lost: 'unknown' })
    const again = watch(send(file, 'F', 'a.zip'))
    await pass(20_000)
    expect(again.value).toMatchObject({ pages: 1 })
    expect(new Set(net.writes().map((w) => w.id)).size).toBe(1)
    const count = net.writes().length
    vi.spyOn(connection, 'instance').mockReturnValue('another')
    const late = watch(send(file, 'F', 'a.zip'))
    await pass(20_000)
    vi.restoreAllMocks()
    expect(late.error).toMatchObject({ lost: 'unknown' })
    expect(net.writes()).toHaveLength(count)
    // Another run is another import.
    await server.importer().send(file, 'G', 'a.zip')
    expect(new Set(net.writes().map((w) => w.id)).size).toBe(2)
    // Asked whether it has ended, with an id that is known and one that is not: refused, and nothing is made.
    const before = fx.data.spaces.flatMap((s) => s.pages).length
    for (const id of [request, 'unknown']) {
      await expect(server.probe('F', 'a.zip', id)).rejects.toMatchObject({ status: 400 })
      expect(net.writes().at(-1)).toMatchObject({ id, path: net.writes()[0]!.path })
    }
    expect(fx.data.spaces.flatMap((s) => s.pages)).toHaveLength(before)
  })
})

describe('the id of a lost write', () => {
  const lose = (path: RegExp, method: string) => net.fault(path, { kind: 'reset', deliver: true }, { method, times: 2 })

  it('is of no use once the person has undone the write: the next one is made', async () => {
    const [{ id }] = (await api.listPages({ limit: 1 })).items
    const ref = { kind: 'page', target: id } as const
    const starred = async () => (await api.favorites()).items.some((i) => i.target === id)
    if (await starred()) await api.removeFavorite(ref)
    lose(/favorites/, 'POST')
    const first = watch(api.addFavorite(ref))
    await pass(20_000)
    expect(first.error).toMatchObject({ lost: 'unknown' })
    expect(await starred()).toBe(true)
    await api.removeFavorite(ref)
    expect(await starred()).toBe(false)
    await api.addFavorite(ref)
    expect(await starred()).toBe(true)
  })

  it('nor when the answer to undoing it was lost as well', async () => {
    const [{ id }] = (await api.listPages({ limit: 1 })).items
    const ref = { kind: 'page', target: id } as const
    const starred = async () => (await api.favorites()).items.some((i) => i.target === id)
    if (await starred()) await api.removeFavorite(ref)
    lose(/favorites/, 'POST')
    watch(api.addFavorite(ref))
    await pass(20_000)
    lose(/favorites/, 'DELETE')
    watch(api.removeFavorite(ref))
    await pass(20_000)
    await api.addFavorite(ref)
    expect(await starred()).toBe(true)
  })

  it('of a new page outlives other changes, but not a deletion', async () => {
    const before = await pages()
    lose(PAGES, 'POST')
    watch(api.createPage({ body: 'One' }))
    await pass(20_000)
    await api.createPage({ body: 'Two' })
    const one = await api.createPage({ body: 'One' })
    expect(await pages()).toBe(before + 2)
    lose(PAGES, 'POST')
    watch(api.createPage({ body: 'One' }))
    await pass(20_000)
    await api.deletePage(one.id)
    const now = await pages()
    await api.createPage({ body: 'One' })
    expect(await pages()).toBe(now + 1)
  })

  describe('on a server that was started again', () => {
    // The same data, and nothing remembered.
    const restart = () => {
      const answers: typeof fetch = async (input, init) => {
        const headers = new Headers(init?.headers)
        headers.delete('PetalBook-Request')
        const r = await fixtureFetch(fx)(input, { ...init, headers: Object.fromEntries(headers) })
        const named = new Headers(r.headers)
        named.set('PetalBook-Instance', 'another')
        return new Response(r.status === 204 ? null : await r.text(), { status: r.status, headers: named })
      }
      globalThis.fetch = ((input, init) => {
        void net.asked.push({ method: init?.method ?? 'GET', path: String(input), id: null })
        return answers(input, init)
      }) as typeof fetch
    }
    const CHECK = '无法确认更改是否已生效。重试前请先查看结果。'
    const lostInARestart = async () => {
      net.fault(PAGES, { kind: 'reset', deliver: true }, { method: 'POST', times: 1 })
      net.fault(/./, { kind: 'reset' })
      const lost = watch(api.createPage({ body: 'One' }))
      await pass(20_000)
      // Nothing is promised while it is not known which server comes back.
      expect(lost.error).toMatchObject({ lost: 'unknown', message: CHECK })
      net.asked.length = 0
    }

    it.each([['while it is away'], ['after it came back']])('asks to look first, once: pressed %s', async (when) => {
      const before = await pages()
      await lostInARestart()
      restart()
      if (when === 'after it came back') await api.meta()
      const second = watch(api.createPage({ body: 'One' }))
      await pass(20_000)
      expect(second.error).toMatchObject({ lost: 'unknown', message: CHECK })
      expect(net.writes()).toHaveLength(0)
      expect(await pages()).toBe(before + 1)
      await api.createPage({ body: 'One' })
      expect(await pages()).toBe(before + 2)
    })
  })
})

describe('a computer that slept, in a browser whose clock stood still meanwhile', () => {
  it('does not send the write from before again: the server has forgotten it', async () => {
    const before = await pages()
    let fail: () => void = () => undefined
    const through = net.wire
    globalThis.fetch = (async (input, init) => {
      const r = await through(input, init)
      if (init?.method !== 'POST') return r
      return new Promise<Response>((_, no) => (fail = () => no(new TypeError('suspended'))))
    }) as typeof fetch
    const made = watch(api.createPage({ body: 'One' }))
    await pass(1_000)
    vi.setSystemTime(Date.now() + 3_600_000)
    fail()
    await pass(30_000)
    expect(net.writes()).toHaveLength(1)
    expect(made.error).toMatchObject({ lost: 'unknown', message: '无法确认更改是否已生效。重试前请先查看结果。' })
    expect(await pages()).toBe(before + 1)
  })
})
