// @vitest-environment node
// @ts-expect-error: a test runs in Node, whose types the app does not load
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { fakeIdb } from '@/testing/fakeIdb'

// public/push-worker.js, run against what a service worker is given.
const code: string = readFileSync('public/push-worker.js', 'utf8')

interface Shown {
  title: string
  body: string
  tag: string
  data: { n: string; c: string }
  close: () => void
}
function worker(pages: { answers: boolean; focused?: boolean }[] = [], extra: object = {}) {
  const on: Record<string, (e: unknown) => void> = {}
  const shown: Shown[] = []
  const posted: unknown[] = []
  const focused: number[] = []
  const windows = pages.map((p, i) => ({
    focused: !!p.focused,
    visibilityState: p.focused ? 'visible' : 'hidden',
    focus: vi.fn(async () => void focused.push(i)),
    postMessage: (m: unknown, ports?: MessagePort[]) => {
      posted.push([i, m])
      if (p.answers) ports?.[0]?.postMessage(true)
    },
  }))
  const openWindow = vi.fn<(url: string) => Promise<null>>(async () => null)
  const self = {
    addEventListener: (type: string, fn: (e: unknown) => void) => void (on[type] = fn),
    skipWaiting: () => undefined,
    clients: { matchAll: async () => [...windows], openWindow },
    registration: {
      getNotifications: async () => [...shown],
      showNotification: async (title: string, o: { body: string; tag: string; data: Shown['data'] }) => {
        const same = shown.findIndex((x) => x.tag === o.tag)
        if (same >= 0) shown.splice(same, 1)
        const n: Shown = { title, ...o, close: () => void shown.splice(shown.indexOf(n), 1) }
        shown.push(n)
      },
    },
  }
  Object.assign(self, extra)
  new Function('self', 'fetch', code)(self, (self as { fetch?: unknown }).fetch)
  const run = async (type: string, event: object) => {
    let work: Promise<unknown> = Promise.resolve()
    on[type]!({ ...event, waitUntil: (p: Promise<unknown>) => (work = p) })
    await work
  }
  const push = (m: unknown) => run('push', { data: { json: () => (typeof m === 'string' ? JSON.parse(m) : m) } })
  const press = (n: string) => run('notificationclick', { notification: { close: () => undefined, data: { n } } })
  const change = () => run('pushsubscriptionchange', {})
  return { registration: self.registration, on, shown, posted, focused, openWindow, push, press, change }
}

describe('the service worker', () => {
  it('serves nothing: no fetch handler and no cache', () => {
    expect(Object.keys(worker().on).sort()).toEqual(['install', 'notificationclick', 'push', 'pushsubscriptionchange'])
    expect(code).not.toMatch(/caches\b/)
  })

  it('shows the details, or the sentence without any, and something even for what it cannot read', async () => {
    const w = worker()
    await w.push({ n: '1', g: 'shares', s: 'New share or invitation', c: 'a', title: 'Sam shared', body: 'Plan' })
    await w.push({ n: '2', g: 'shares', s: 'New share or invitation', c: 'b' })
    await w.push('{')
    expect(w.shown.map((x) => [x.title, x.body, x.tag])).toEqual([
      ['Sam shared', 'Plan', '1'],
      ['New share or invitation', '', '2'],
      ['PetalBook', '', 'petalbook'],
    ])
  })

  it('lets a later notice of one thing take the place of the earlier one', async () => {
    const w = worker()
    await w.push({ n: '1', s: 'To-do reminder', c: 'todo' })
    await w.push({ n: '2', s: 'To-do reminder', c: 'todo' })
    expect(w.shown.map((x) => x.tag)).toEqual(['2'])
  })

  it('takes a press to an open window that answers, the one in front first', async () => {
    const w = worker([{ answers: true }, { answers: true, focused: true }])
    await w.press('announcement:7')
    const open = { type: 'pb:open', path: '/notifications/announcement%3A7' }
    expect(w.posted.filter((p) => (p as [number, { type: string }])[1].type === 'pb:open')).toEqual([[1, open]])
    expect(w.focused).toEqual([1])
    expect(w.openWindow).not.toHaveBeenCalled()
  })

  it('opens a window where none answers, and the list for a notice without an id', async () => {
    const w = worker([{ answers: false }])
    await w.press('')
    expect(w.openWindow).toHaveBeenCalledWith('/notifications')
    expect(w.focused).toEqual([])
  })

  it('opens a window within the second a browser allows, whatever tabs are open', async () => {
    const w = worker([{ answers: false }, { answers: false }, { answers: false }])
    const began = Date.now()
    await w.press('1')
    expect(w.openWindow).toHaveBeenCalled()
    expect(Date.now() - began).toBeLessThan(1000)
  })
})

describe('a subscription the browser dropped', () => {
  function scene(owner: string | null, person: string | null, pages: { answers: boolean }[] = [], ok = true) {
    const idb = fakeIdb(new Map(owner ? [['owner', owner]] : []))
    const unsubscribe = vi.fn(async () => true)
    const subscribe = vi.fn(async () => ({
      unsubscribe,
      toJSON: () => ({ endpoint: 'https://push.test/1', keys: { p256dh: 'p', auth: 'a' } }),
    }))
    const sent: RequestInit[] = []
    const fetch = vi.fn(async (url: string, init: RequestInit) => {
      if (init.method === 'PUT') return (sent.push(init), { ok })
      const body = url === '/api/session' ? { user: person && { id: person } } : { key: 'AQI' }
      return { ok: true, json: async () => body }
    })
    const w = worker(pages, { indexedDB: idb.indexedDB, fetch, navigator: {} })
    Object.assign(w.registration, { pushManager: { subscribe } })
    return { w, subscribe, unsubscribe, sent }
  }

  it('is made again by an open page', async () => {
    const { w, subscribe } = scene('a', 'a', [{ answers: true }])
    await w.change()
    expect(w.posted).toEqual([[0, { type: 'pb:resubscribe' }]])
    expect(subscribe).not.toHaveBeenCalled()
  })

  it('is made again by the worker with none open, for its owner, as the API asks', async () => {
    const { w, sent } = scene('a', 'a')
    await w.change()
    expect(sent).toMatchObject([{ headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin' }])
    expect(JSON.parse(sent[0]!.body as string)).toEqual({
      endpoint: 'https://push.test/1',
      keys: { p256dh: 'p', auth: 'a' },
    })
  })

  it('is not made again for another person, for nobody, or without an owner', async () => {
    for (const [owner, person] of [
      ['a', 'b'],
      ['a', null],
      [null, 'a'],
    ] as const) {
      const { w, subscribe } = scene(owner, person)
      await w.change()
      expect(subscribe).not.toHaveBeenCalled()
    }
  })

  it('does not stay where the server does not take it', async () => {
    const { w, unsubscribe } = scene('a', 'a', [], false)
    await w.change()
    expect(unsubscribe).toHaveBeenCalled()
  })
})
