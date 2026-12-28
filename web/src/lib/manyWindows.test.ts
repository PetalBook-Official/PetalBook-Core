// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fixtureFetch } from '@/api/fixtures/fetch'
import { createFixtureServer, type FixtureServer } from '@/api/fixtures/server'
import type { Page } from '@/api/types'
import { badWire } from '@/testing/badWire'
import { fakeEngine, type FakeEngine } from '@/testing/fakeEngine'
import { fakeWindows } from '@/testing/fakeWindows'

// Several windows of a computer's app with one engine (docs/design/milestones/server-spaces-offline.md, §4.3): on which
// side their spaces are, and what becomes of what is typed in one of them. Each window is the code of its own.

const kept = { fetch: globalThis.fetch, channel: globalThis.BroadcastChannel }
let fx: FixtureServer
let net: ReturnType<typeof badWire>
let engine: FakeEngine
let browser: ReturnType<typeof fakeWindows>
let offline: boolean
// The engine's process is gone: something else answers for it.
let dead: boolean
// What the engine does not answer although it is there.
let refused: RegExp | null
// How long it takes to say what it keeps.
let slow: number
let space: string
let me: string
let open: { close: () => void }[]

type Win = Awaited<ReturnType<typeof openWindow>>
const nap = (ms: number) => new Promise((r) => setTimeout(r, ms))
async function until(check: () => boolean, what: string, ms = 6_000) {
  for (const end = Date.now() + ms; !check(); await nap(5))
    if (Date.now() > end) throw new Error(`never happened: ${what}`)
}
const makePage = (title: string) =>
  (fx.on(space)('POST', '/pages', { folder: '', meta: { title }, body: '原文\n' }).body as Page).id
const onServer = (id: string) => (fx.on(space)('GET', `/pages/${id}`) as { body: Page }).body
const pages = () => fx.data.spaces.find((s) => s.info.id === space)!.pages
const settles = () => engine.asked.filter((a) => a.path.endsWith('/settle')).length

beforeEach(() => {
  localStorage.clear()
  offline = dead = false
  refused = null
  slow = 0
  open = []
  fx = createFixtureServer({ now: () => Date.now(), mode: 'accounts' })
  space = fx.data.spaces[0].info.id
  net = badWire(fixtureFetch(fx))
  engine = fakeEngine(fx, { online: () => !offline, shell: { platform: 'desktop' } })
  const wire = engine.wire(net.wire)
  globalThis.fetch = async (input, init) => {
    const asked = `${init?.method ?? 'GET'} ${String(input)}`
    if (/ \/device\/api/.test(asked) && (dead || refused?.test(asked))) return new Response('', { status: 503 })
    if (slow && asked === 'GET /device/api/copies') await nap(slow)
    return wire(input, init)
  }
  browser = fakeWindows()
})
afterEach(async () => {
  open.forEach((w) => w.close())
  await nap(30)
  engine.remove()
  globalThis.fetch = kept.fetch
  globalThis.BroadcastChannel = kept.channel
  delete (navigator as { locks?: unknown }).locks
})

async function openWindow(name: string, begin = true) {
  vi.resetModules()
  const own = browser.open(name)
  const client = await import('@/api/client')
  const { connection } = await import('@/api/exchange')
  const copies = await import('./deviceCopies')
  const sides = await import('./deviceSides')
  const saves = await import('@/editor/saveController')
  const store = await import('@/editor/draftStore')
  const pace = (await import('./connection')).pace
  Object.assign(pace, { background: 5, between: 5, near: 40 })
  Object.assign(copies.handBack, { still: 120, first: 60, longest: 200, ready: 600, word: 300, learn: 20 })
  if (!me || open.length === 0) {
    const { MOCK_ADMIN } = await import('@/api/fixtures/data/people')
    const { user } = await client.api.login({ identifier: MOCK_ADMIN.username, password: MOCK_ADMIN.password })
    me = user!.id
  }
  ;(await import('./currentPerson')).adoptCurrentPersonId(me)
  const moved: string[] = []
  let stop = () => {}
  const start = () => {
    own.use()
    stop = copies.watchCopies(me, { moved: (s) => void moved.push(s), renewed: () => undefined })
  }
  const w = {
    moved,
    start,
    sides,
    isHere: () => sides.isHere(space),
    knows: sides.sidesKnown,
    connection,
    client: client.spaceApi(space),
    freeze: own.freeze,
    // Nobody is signed in any more.
    stop: () => stop(),
    kill: () => {
      own.kill()
      stop()
    },
    close: () => {
      stop()
      own.kill()
      // Its watch over the connection ends with it, and does not ask on after the tests.
      Object.assign(connection['deps'], { ping: () => new Promise(() => {}) })
      clearTimeout(connection['next'])
    },
    // An editor of the page, as the app opens one.
    async edit(id: string) {
      const api = client.spaceApi(space)
      const read = await api.getPage(id)
      const release = sides.holdPage(space, id, read)
      let body = read.body
      const { draft, ...file } = read
      const c = new saves.SaveController({
        scope: space,
        page: file,
        draft,
        read: () => ({ ...saves.fieldsOf(read.meta), body }),
        normalizeBody: (md: string) => md,
        reachable: () => connection.state() !== 'away' || sides.sideOf(space, id) === 'device',
        drafts: store.draftStoreFor(
          store.draftRef(me, space, id),
          undefined,
          () => sides.sideOf(space, id) === 'device',
        ),
        readDraft: () => ({ fields: saves.fieldsOf(read.meta), bodyText: body }),
        api: { ...api, commit: api.commitPage },
        debounceMs: 20,
        draftDebounceMs: 5,
      } as ConstructorParameters<typeof saves.SaveController>[0])
      c.attach()
      return {
        c,
        text: read.body,
        side: () => sides.sideOf(space, id),
        type(more: string) {
          body = body.replace(/\n$/, `${more}\n`)
          c.markDirty()
        },
        leave: () => c.detach().finally(release),
      }
    },
  }
  open.push(w)
  if (begin) {
    start()
    await until(w.knows, `${name} knows the sides`)
  }
  return w
}
async function cut(...windows: Win[]) {
  offline = true
  net.fault(/./, { kind: 'reset' })
  for (const w of windows) {
    await w.connection.sure()
    await until(() => w.connection.state() === 'away', 'no connection')
  }
}
function comesBack(...windows: Win[]) {
  offline = false
  net.clear()
  windows.forEach((w) => w.connection.check())
}

describe('two windows', () => {
  it('are with the device together, also the one that has not noticed that there is no connection', async () => {
    const id = makePage('页')
    engine.keep(space)
    const a = await openWindow('a')
    const b = await openWindow('b')
    expect([a.isHere(), b.isHere()]).toEqual([false, false])
    await cut(b)
    await until(() => a.isHere() && b.isHere(), 'both on the device')
    expect((await a.edit(id)).side()).toBe('device')
    comesBack(b)
    await until(() => !a.isHere() && !b.isHere(), 'both on the server')
  })

  it('leave the space with the device while somebody types in the other one, and end with one text', async () => {
    const id = makePage('页')
    engine.keep(space)
    const a = await openWindow('a')
    const b = await openWindow('b')
    await cut(a, b)
    await until(() => a.isHere() && b.isHere(), 'both on the device')
    const page = await b.edit(id)
    page.type('一')
    comesBack(a, b)
    for (let i = 0; i < 12; i++) {
      page.type('字')
      await nap(40)
    }
    expect(settles()).toBe(0)
    expect([a.isHere(), b.isHere(), page.side()]).toEqual([true, true, 'device'])
    await until(() => !a.isHere() && !b.isHere(), 'handed back')
    expect(page.side()).toBe('server')
    page.type('后')
    await page.leave()
    expect(onServer(id).body).toBe(`原文一${'字'.repeat(12)}后\n`)
    expect(pages().filter((p) => p.meta.title === '页')).toHaveLength(1)
  })

  it('keep the space with the device when something is typed after the server has everything', async () => {
    const id = makePage('页')
    engine.keep(space)
    const a = await openWindow('a')
    const b = await openWindow('b')
    await cut(a, b)
    await until(() => b.isHere(), 'on the device')
    const page = await b.edit(id)
    page.type('一')
    await until(() => page.c.state === 'drafted', 'the draft')
    const through = globalThis.fetch
    let first = true
    globalThis.fetch = async (input, init) => {
      const answer = await through(input, init)
      if (first && String(input).endsWith('/settle')) {
        first = false
        page.type('二')
      }
      return answer
    }
    comesBack(a, b)
    await until(() => !first, 'the first question')
    await nap(40)
    expect([a.isHere(), b.isHere()]).toEqual([true, true])
    await until(() => !a.isHere() && !b.isHere(), 'handed back')
    expect(settles()).toBe(2)
    await page.leave()
    expect(onServer(id).body).toBe('原文一二\n')
    expect(pages().filter((p) => p.meta.title === '页')).toHaveLength(1)
  })

  it('write nothing on the device once they have said that it may be handed back, and lose nothing', async () => {
    engine.keep(space)
    const a = await openWindow('a')
    await cut(a)
    await until(() => a.isHere(), 'on the device')
    a.sides.turnSpace(space, 10_000)
    const made = a.client.createPage({ folder: '', meta: { title: '新页' }, body: '新\n' })
    comesBack(a)
    const page = await made
    expect(engine.asked.filter((x) => x.method === 'POST' && x.path.endsWith('/pages'))).toEqual([])
    expect(onServer(page.id).body).toBe('新\n')
  })

  it('go on when one is closed in the middle, whichever it is', async () => {
    const id = makePage('页')
    for (const gone of ['a', 'b']) {
      engine.keep(space)
      const a = await openWindow(`a${gone}`)
      const b = await openWindow(`b${gone}`)
      await cut(a, b)
      await until(() => a.isHere() && b.isHere(), 'both on the device')
      const [left, stays] = gone === 'a' ? [a, b] : [b, a]
      const page = await left.edit(id)
      page.type(gone)
      await until(() => page.c.state === 'drafted', 'the draft')
      comesBack(a, b)
      await nap(30)
      left.kill()
      await until(() => !stays.isHere(), `handed back without ${gone}`)
      stays.close()
    }
    expect(onServer(id).body).toContain('原文a')
    expect(pages().filter((p) => p.meta.title === '页')).toHaveLength(1)
  })

  it('wait for one that is there and says nothing', async () => {
    engine.keep(space)
    const a = await openWindow('a')
    const b = await openWindow('b')
    await cut(a, b)
    await until(() => a.isHere() && b.isHere(), 'both on the device')
    b.freeze()
    comesBack(a)
    await nap(900)
    expect(a.isHere()).toBe(true)
    expect(settles()).toBe(0)
    b.kill()
    await until(() => !a.isHere(), 'handed back')
  })

  it('ask the engine for nothing more once nobody is signed in', async () => {
    engine.keep(space)
    const a = await openWindow('a')
    const b = await openWindow('b')
    await cut(a, b)
    await until(() => a.isHere() && b.isHere(), 'both on the device')
    b.freeze()
    comesBack(a)
    // It waits for the other one's answer.
    await nap(200)
    a.stop()
    b.stop()
    await nap(100)
    expect(settles()).toBe(0)
  })

  it('keep what is typed after a window said yes on its page, also when it is minimized right then', async () => {
    const id = makePage('页')
    engine.keep(space)
    const a = await openWindow('a')
    const b = await openWindow('b')
    await cut(a, b)
    await until(() => a.isHere() && b.isHere(), 'both on the device')
    const page = await b.edit(id)
    page.type('一')
    await until(() => page.c.state === 'drafted', 'the draft')
    browser.slow(100)
    comesBack(a, b)
    await until(() => b.sides.whenTurned(`/spaces/${space}/pages`) !== undefined, 'the second yes')
    page.type('二')
    page.c.flushKeepalive()
    await until(() => !a.isHere() && !b.isHere(), 'handed back')
    await until(() => page.c.state === 'drafted', 'the draft on the server')
    expect(engine.device.data.spaces.find((s) => s.info.id === space)!.drafts[id]).toBeUndefined()
    await page.leave()
    expect(onServer(id)).toMatchObject({ body: '原文一二\n' })
    expect(onServer(id).draft ?? null).toBeNull()
  })

  it('hand back what a window that nobody looks at leads', async () => {
    engine.keep(space)
    const a = await openWindow('a')
    const b = await openWindow('b')
    await cut(a, b)
    await until(() => a.isHere() && b.isHere(), 'both on the device')
    // Only the other one asks for the server.
    const { visibilityState } = Object.getOwnPropertyDescriptors(Document.prototype)
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' })
    await nap(80)
    comesBack(b)
    await until(() => !a.isHere() && !b.isHere(), 'handed back')
    Object.defineProperty(document, 'visibilityState', visibilityState)
  })
})

describe('a window that opens', () => {
  it('reads nothing of a space before it knows whom to ask, also while it is handed back', async () => {
    const id = makePage('页')
    engine.keep(space)
    const a = await openWindow('a')
    await cut(a)
    await until(() => a.isHere(), 'on the device')
    const page = await a.edit(id)
    const b = await openWindow('b', false)
    browser.slow(50)
    // The server answers again. (The device has nothing that it lacks, which would say it to a new window as well.)
    net.clear()
    const before = net.asked.length
    b.start()
    await until(b.knows, 'the sides')
    const read = await b.edit(id)
    expect(read.side()).toBe('device')
    expect(read.text).toBe('原文\n')
    expect(net.asked.slice(before).filter((x) => x.path.includes(`/pages/${id}`))).toEqual([])
    page.type('一')
    await until(() => page.c.state === 'drafted', 'the draft')
    comesBack(a)
    const c = await openWindow('c', false)
    await until(() => settles() > 0, 'the question')
    c.start()
    await until(() => !a.isHere() && !b.isHere(), 'handed back')
    expect((await c.edit(id)).text).toBe('原文一\n')
    expect([a.isHere(), b.isHere(), c.isHere()]).toEqual([false, false, false])
  })
})

describe('a window that opens while the device has text the server lacks', () => {
  // Written offline and left; the connection is there again.
  async function written(id: string) {
    engine.keep(space)
    const a = await openWindow('a')
    await cut(a)
    await until(() => a.isHere(), 'on the device')
    const page = await a.edit(id)
    page.type('一')
    await until(() => page.c.state === 'drafted', 'the draft')
    await page.leave()
    return a
  }
  const online = () => {
    offline = false
    net.clear()
  }
  const oneText = async (w: Win, id: string) => {
    const page = await w.edit(id)
    expect(page.text).toBe('原文一\n')
    page.type('乙')
    await until(() => !w.isHere(), 'handed back')
    await page.leave()
    expect(onServer(id)).toMatchObject({ body: '原文一乙\n' })
    expect(onServer(id).draft ?? null).toBeNull()
    expect(pages().filter((p) => p.meta.title === '页')).toHaveLength(1)
  }
  const askedOfServer = (id: string) => net.asked.filter((x) => x.path.includes(`/pages/${id}`))

  it.each(['beside another', 'alone'])('%s, without the engine: it reads nothing until that is back', async (how) => {
    const id = makePage('页')
    const a = await written(id)
    dead = true
    if (how === 'alone') a.close()
    online()
    if (how !== 'alone') a.connection.check()
    const before = askedOfServer(id).length
    const b = await openWindow('b')
    await expect(b.edit(id)).rejects.toMatchObject({ lost: 'read' })
    expect(askedOfServer(id)).toHaveLength(before)
    b.moved.length = 0
    dead = false
    engine.changed()
    // The page is read again.
    await until(() => b.moved.includes(space), 'the word that it is back')
    await oneText(b, id)
  })

  it('without an answer in the time a start waits', async () => {
    const id = makePage('页')
    const a = await written(id)
    a.close()
    online()
    slow = 2_300
    const b = await openWindow('b', false)
    b.start()
    const before = askedOfServer(id).length
    const read = await b.client.getPage(id)
    expect(b.knows()).toBe(true)
    expect(read.draft?.body ?? read.body).toBe('原文一\n')
    expect(askedOfServer(id)).toHaveLength(before)
    slow = 0
    await oneText(b, id)
  })

  it('goes by what the others say, not by what was noted of an earlier time', async () => {
    const id = makePage('页')
    engine.keep(space)
    const a = await openWindow('a')
    const b = await openWindow('b', false)
    // The note of a hand-back that crossed its opening.
    localStorage.setItem(`pb.device-side.${encodeURIComponent(me)}/${encodeURIComponent(space)}`, '1')
    dead = true
    b.start()
    await until(b.knows, 'the sides')
    expect([a.isHere(), b.isHere()]).toEqual([false, false])
    expect((await b.edit(id)).side()).toBe('server')
  })
})

describe('the engine was away', () => {
  it('is not said of one that refuses what is written and answers the rest: the tries slow down', async () => {
    const id = makePage('页')
    engine.keep(space)
    const a = await openWindow('a')
    await cut(a)
    await until(() => a.isHere(), 'on the device')
    const page = await a.edit(id)
    refused = /^PUT /
    a.moved.length = 0
    page.type('一')
    await until(() => page.c.state === 'error', 'the failed save')
    for (let i = 0; i < 10; i++) {
      engine.changed()
      await a.client.getPage(id)
      await nap(20)
    }
    expect(a.moved).toEqual([])
    expect((page.c as unknown as { failures: number }).failures).toBeGreaterThan(0)
    refused = null
  })

  it('for a while in which somebody typed: the text is saved without another key', async () => {
    const id = makePage('页')
    engine.keep(space)
    const a = await openWindow('a')
    await cut(a)
    await until(() => a.isHere(), 'on the device')
    const page = await a.edit(id)
    page.type('一')
    await until(() => page.c.state === 'drafted', 'the draft')
    dead = true
    page.type('二')
    await until(() => page.c.state === 'error', 'the failed save')
    // Its next tries are far apart by now, and nobody looks at the window.
    page.c.noticeHidden()
    const failed = page.c as unknown as { failures: number; backoffUntil: number; hiddenAt: number }
    Object.assign(failed, { failures: 6, hiddenAt: failed.hiddenAt - 3_600_000 })
    page.c.noticeAway()
    await nap(1_600)
    dead = false
    expect(page.c.state).toBe('error')
    engine.changed()
    await until(() => page.c.state === 'drafted', 'the text on the device', 400)
    const draft = engine.device.data.spaces.find((s) => s.info.id === space)!.drafts[id]
    expect(draft.body).toBe('原文一二\n')
  })
})
