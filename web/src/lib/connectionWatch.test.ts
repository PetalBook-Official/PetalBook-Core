// The app and the connection together: what is on screen is asked for again, polls stop, a click is answered. Requests
// go through the real ones (api/client) over a wire that misbehaves (testing/badWire).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { InfiniteQueryObserver, QueryClient, QueryObserver, focusManager } from '@tanstack/react-query'
import { api, ApiError, request } from '@/api/client'
import { connection, wire } from '@/api/exchange'
import { ours } from '@/testing/ours'
import { pace } from './connection'
import { again, longLoading, watchConnection, watchQueries } from './connectionWatch'

type Answers = (url: string, init: RequestInit) => Promise<Response>
let answer: Answers
let calls: { url: string; method: string; at: number }[]
let qc: QueryClient
let t0: number
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const ok = (body: unknown = {}) => Promise.resolve(ours(JSON.stringify(body)))
const broken = () => Promise.reject<Response>(new TypeError('failed'))
const hang = (_: string, init: RequestInit) =>
  new Promise<Response>((_yes, no) =>
    init.signal?.addEventListener('abort', () => no(new DOMException('', 'AbortError'))),
  )
const made = (part: string) => calls.filter((c) => c.url.includes(part))
const spied: { hidden: boolean } = { hidden: false }

watchConnection(() => false)

beforeEach(() => {
  vi.useFakeTimers()
  Object.assign(pace, { between: 2_000, background: 3_000 })
  t0 = performance.now()
  calls = []
  answer = () => ok()
  spied.hidden = false
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => (spied.hidden ? 'hidden' : 'visible'))
  vi.spyOn(Math, 'random').mockReturnValue(0.5)
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) => {
    calls.push({ url, method: init.method ?? 'GET', at: Math.round(performance.now() - t0) })
    return answer(url, init)
  })
  qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { networkMode: 'always' } } })
  watchQueries(qc)
  connection.heard('one', 10)
})
afterEach(async () => {
  qc.clear()
  connection.heard(null, 10)
  await pass(20_000)
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  wire.readsAtOnce = () => Infinity
})

const watch = (path: string) => {
  const o = new QueryObserver(qc, { queryKey: [path], queryFn: ({ signal }) => request(path, { signal }) })
  return { o, stop: o.subscribe(() => undefined) }
}
const goAway = async () => {
  answer = broken
  void request('/probe').catch(() => undefined)
  await pass(2_100)
  expect(connection.state()).toBe('away')
}

it('somebody who comes back to a window beside others has the server asked at once', async () => {
  await goAway()
  const before = made('/ping').length
  window.dispatchEvent(new Event('focus'))
  await pass(10)
  expect(made('/ping').length).toBe(before + 1)
})

describe('what is on screen and could not be read', () => {
  it('is read again after 15 seconds, a minute and then every five', async () => {
    answer = (url) => (url.includes('/ping') ? ok() : ok().then(() => ours('{"error":"internal"}', { status: 500 })))
    const { stop } = watch('/thing')
    await pass(10)
    const start = made('/thing').length
    await pass(14_000)
    expect(made('/thing')).toHaveLength(start)
    await pass(1_100)
    expect(made('/thing')).toHaveLength(start + 1)
    await pass(60_100)
    expect(made('/thing')).toHaveLength(start + 2)
    await pass(299_000)
    expect(made('/thing')).toHaveLength(start + 2)
    await pass(1_100)
    expect(made('/thing')).toHaveLength(start + 3)
    stop()
    await pass(600_000)
    expect(made('/thing')).toHaveLength(start + 3)
  })

  it('waits as long as the server asks, and up to a quarter more', async () => {
    answer = () => Promise.resolve(ours('{"error":"rate_limited"}', { status: 429, headers: { 'Retry-After': '40' } }))
    const { stop } = watch('/thing')
    await pass(44_000)
    expect(made('/thing')).toHaveLength(1)
    await pass(1_500)
    expect(made('/thing')).toHaveLength(2)
    stop()
  })

  it('a refusal is not asked again', async () => {
    answer = () => Promise.resolve(ours('{"error":"not_found"}', { status: 404 }))
    const { stop } = watch('/thing')
    await pass(400_000)
    expect(made('/thing')).toHaveLength(1)
    stop()
  })

  it('nor the next part of a list by itself, which has its own Try again', async () => {
    let first = true
    answer = (url) => (url.includes('/ping') || first ? ok({ n: 1 }) : broken())
    const o = new InfiniteQueryObserver(qc, {
      queryKey: ['list'],
      queryFn: ({ pageParam, signal }) => request(`/list?p=${pageParam}`, { signal }),
      initialPageParam: 0,
      getNextPageParam: () => 1,
    })
    const stop = o.subscribe(() => undefined)
    await pass(10)
    first = false
    void o.fetchNextPage()
    await pass(100)
    const n = made('/list').length
    await pass(400_000)
    expect(made('/list')).toHaveLength(n)
    stop()
  })

  it('is read at once when PetalBook is back, without a press', async () => {
    await goAway()
    const { o, stop } = watch('/thing')
    await pass(100)
    expect(o.getCurrentResult().isError).toBe(true)
    answer = () => ok({ here: 1 })
    window.dispatchEvent(new Event('online'))
    await pass(50)
    expect(o.getCurrentResult().data).toEqual({ here: 1 })
    stop()
  })

  it('when the server was away: at once with nothing on screen, within 15 seconds where something is shown', async () => {
    answer = () => ok({ v: 1 })
    const shown = watch('/shown')
    await pass(10)
    answer = () => Promise.resolve(new Response('<h1>', { status: 502 }))
    void qc.refetchQueries({ queryKey: ['/shown'] })
    const empty = watch('/empty')
    await pass(2_200)
    expect([connection.state(), connection.cause()]).toEqual(['away', 'server'])
    calls = []
    answer = () => ok({ v: 2 })
    connection.check()
    await pass(100)
    expect(made('/empty')).toHaveLength(1)
    expect(made('/shown')).toHaveLength(0)
    await pass(again.shown / 2)
    expect(made('/shown')).toHaveLength(1)
    shown.stop()
    empty.stop()
  })
})

describe('polls', () => {
  it('stop while PetalBook is away: only pings go out; and go on when it is back', async () => {
    const o = new QueryObserver(qc, {
      queryKey: ['poll'],
      queryFn: ({ signal }) => request('/poll', { signal }),
      refetchInterval: 10_000,
    })
    const stop = o.subscribe(() => undefined)
    await pass(25_000)
    expect(made('/poll').length).toBeGreaterThanOrEqual(3)
    await goAway()
    calls = []
    await pass(120_000)
    expect(calls.length).toBeGreaterThan(2)
    expect(calls.every((c) => c.url.includes('/ping'))).toBe(true)
    expect(focusManager.isFocused()).toBe(false)
    answer = () => ok()
    connection.check()
    await pass(12_000)
    expect(made('/poll').length).toBeGreaterThan(0)
    stop()
  })

  it('the bell, which also asks in a hidden window, makes no request while away', async () => {
    await goAway()
    calls = []
    await expect(api.unreadNotifications()).rejects.toMatchObject({ lost: 'read' })
    expect(calls).toHaveLength(0)
  })
})

describe('a hidden window', () => {
  it('whose notices are asked for in the background notices that PetalBook is back', async () => {
    const o = new QueryObserver(qc, {
      queryKey: ['unread'],
      queryFn: ({ signal }) => api.unreadNotifications(signal),
      refetchInterval: 60_000,
      refetchIntervalInBackground: true,
    })
    const stop = o.subscribe(() => undefined)
    await pass(10)
    spied.hidden = true
    document.dispatchEvent(new Event('visibilitychange'))
    answer = broken
    await pass(120_000)
    expect(connection.state()).toBe('away')
    // One question a minute, and nothing else.
    calls = []
    await pass(300_000)
    expect(calls.length).toBeLessThanOrEqual(6)
    expect(calls.every((c) => c.url.includes('/ping'))).toBe(true)
    calls = []
    answer = () => ok({ count: 1 })
    await pass(61_000)
    expect(connection.state()).toBe('good')
    expect(made('/unread')).toHaveLength(1)
    stop()
  })
})

describe('what comes back', () => {
  const back = async (write: () => Promise<unknown>) => {
    const told: boolean[] = []
    const off = connection.onBack((server) => told.push(server))
    answer = () => Promise.resolve(new Response('<h1>', { status: 502 }))
    void request('/probe').catch(() => undefined)
    await pass(2_200)
    expect(connection.state()).toBe('away')
    void write().catch(() => undefined)
    await pass(10)
    answer = () => ok()
    connection.check()
    await pass(10)
    off()
    return told
  }
  it.each([
    ['a draft', () => request('/spaces/a/pages/b/draft', { method: 'PUT', body: {} })],
    ['a preference', () => request('/prefs', { method: 'PATCH', body: { set: {} } })],
  ])('is still spread after %s was stored by itself: nobody pressed', async (_, write) => {
    expect(await back(write)).toEqual([true])
  })
  it('is not after a press', async () => {
    expect(await back(() => request('/pages', { method: 'POST', body: {} }))).toEqual([false])
  })
})

describe('a click while nothing can be reached', () => {
  it('a change is not made, and says so within the ping', async () => {
    await goAway()
    calls = []
    const e = await request('/pages', { method: 'POST', body: {} }).catch((x: unknown) => x)
    expect((e as ApiError).lost).toBe('notSent')
    expect(calls.map((c) => c.method)).toEqual(['GET'])
  })

  it('is made when the ping before it is answered, whatever the browser says about being offline', async () => {
    await goAway()
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    answer = () => ok({ done: 1 })
    await expect(request('/pages', { method: 'POST', body: {} })).resolves.toEqual({ done: 1 })
    expect(connection.state()).toBe('good')
  })
})

describe('requests on their way', () => {
  it('an answer after 18 seconds still arrives, and nobody is told that the connection is gone', async () => {
    answer = (url) =>
      url.includes('/ping') ? ok() : new Promise((r) => setTimeout(() => r(ours('{"late":1}')), 18_000))
    const p = request('/slow-page', { method: 'PUT', body: {} })
    const states = new Set<string>()
    const off = connection.subscribe(() => states.add(connection.state()))
    await pass(18_100)
    await expect(p).resolves.toEqual({ late: 1 })
    expect(states.has('away')).toBe(false)
    off()
  })

  it('what is silent for ten seconds ends when nothing can be reached; a loading screen then has its reason', async () => {
    answer = hang
    const p = request('/thing').catch((e: unknown) => e)
    // 5 s of silence, the pings of 5 and 8 seconds with 2 between them.
    await pass(20_100)
    expect(connection.state()).toBe('away')
    expect(await p).toBeInstanceOf(ApiError)
  })
})

describe('few connections (HTTP/1.1)', () => {
  beforeEach(() => {
    wire.readsAtOnce = () => 4
  })

  it('six requests that hang do not hold up a click: at most four run, and a change goes out at once', async () => {
    answer = (url, init) => (url.includes('/hang') ? hang(url, init) : ok({ ok: 1 }))
    const six = Array.from({ length: 6 }, (_, i) => request(`/hang/${i}`).catch(() => undefined))
    await pass(10)
    expect(made('/hang')).toHaveLength(4)
    await expect(request('/pages', { method: 'POST', body: {} })).resolves.toEqual({ ok: 1 })
    // A read waits for the first of them that has been silent for ten seconds.
    const click = request('/clicked')
    await pass(9_000)
    expect(made('/clicked')).toHaveLength(0)
    await pass(2_500)
    await expect(click).resolves.toEqual({ ok: 1 })
    await pass(200_000)
    await Promise.all(six)
  })

  it.each([8, 12, 17])('a server that takes 12 seconds for each answer is waited for: %i reads', async (n) => {
    answer = (url) => (url.includes('/ping') ? ok() : new Promise((r) => setTimeout(() => r(ours('{}')), 12_000)))
    const all = Promise.allSettled(Array.from({ length: n }, (_, i) => request(`/slow/${i}`)))
    await pass(300_000)
    expect((await all).filter((r) => r.status === 'rejected')).toHaveLength(0)
    // Making room costs a server that is slow already little more.
    expect(made('/slow').length).toBeLessThanOrEqual(n * 1.35)
  })

  it('the newest goes first', async () => {
    const free: (() => void)[] = []
    answer = () => new Promise((r) => free.push(() => r(ours('{}'))))
    const all = ['a', 'b', 'c', 'd', 'e', 'f'].map((x) => request(`/${x}`))
    await pass(10)
    free.shift()!()
    await pass(10)
    expect(calls.map((c) => c.url.slice(-1))).toEqual(['a', 'b', 'c', 'd', 'f'])
    while (free.length) {
      free.shift()!()
      await pass(1)
    }
    await Promise.all(all)
  })

  it('one that is called off while it waits is never sent', async () => {
    answer = hang
    const four = [1, 2, 3, 4].map((i) => request(`/hang/${i}`).catch(() => undefined))
    const ctl = new AbortController()
    const p = request('/never', { signal: ctl.signal }).catch((e: unknown) => e)
    ctl.abort()
    await p
    await pass(100_000)
    await Promise.all(four)
    expect(made('/never')).toHaveLength(0)
  })
})

describe('loading for long', () => {
  it('is said after ten seconds, and Try again asks anew', async () => {
    answer = (url, init) => (url.includes('/ping') ? ok() : hang(url, init))
    const { o, stop } = watch('/page')
    await pass(9_900)
    expect(longLoading.get()).toBe(false)
    await pass(200)
    expect(longLoading.get()).toBe(true)
    answer = () => ok({ page: 1 })
    void longLoading.retry()
    await pass(10)
    expect(longLoading.get()).toBe(false)
    expect(o.getCurrentResult().data).toEqual({ page: 1 })
    stop()
  })
})
