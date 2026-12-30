// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { toast } from 'sonner'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { sharedSpace } from '@/api/fixtures/data/model'
import type { TodoRec } from '@/api/fixtures/data/todos'
import { fixtureFetch } from '@/api/fixtures/fetch'
import { createFixtureServer, type FixtureServer } from '@/api/fixtures/server'
import type { Page, Todo } from '@/api/types'
import { ttd } from '@/i18n/todos'
import { t } from '@/i18n'
import { onboardingKey } from '@/lib/onboarding'
import { badWire } from '@/testing/badWire'
import { endConnections, watchConnection } from '@/testing/endedConnection'
import { fakeEngine, type FakeEngine } from '@/testing/fakeEngine'
import { click, installDomShims, settle, type } from '@/testing/harness'
import { memoryChanges, storageOnDisk } from '@/testing/memoryChanges'
import { ours } from '@/testing/ours'
import { memoryShelf } from '@/testing/memoryShelf'
import { answerSignOut, signOutQuestion } from '@/testing/question'

// The to-dos of an app without a connection (docs/api.md, "To-dos", "In an app"): those of the spaces kept on the device and
// those of no page are there, and each change is sent once.

beforeAll(installDomShims)

const real = globalThis.fetch
let fx: FixtureServer
let net: ReturnType<typeof badWire>
let shelf: ReturnType<typeof memoryShelf>
let changes: ReturnType<typeof memoryChanges>
let engine: FakeEngine
let online = true
let root: Root | undefined
let host: HTMLElement
let kept = ''
let other = ''
let page = ''

const nap = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))))
const me = () => fx.data.auth.users.find((u) => u.username === MOCK_ADMIN.username)!
const stored = () => fx.data.todos.rows.filter((r) => r.owner === me().id)
const titled = (title: string) => stored().filter((r) => r.title === title)
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-todo]')]
const names = () => rows().map((r) => r.querySelector('.line-clamp-2')!.textContent)
const row = (name: string) => rows().find((r) => r.textContent!.includes(name))
const removeRow = async (name: string) => {
  await click(row(name)!.querySelector('[data-slot="dropdown-menu-trigger"]'))
  await settle(() => !!document.querySelector('[data-do="remove"]'), 'the menu')
  await click(document.querySelector('[data-do="remove"]'))
}
const said = () => [...document.querySelectorAll('[data-sonner-toast]')].map((e) => e.textContent).join('\n')
const writes = () => net.writes().filter((a) => /\/todo(s|$)/.test(a.path))
const outbox = () => Object.keys(localStorage).filter((k) => k.startsWith('pb.todo-out.'))
const ofOthers = () => document.querySelector('[data-slot="todos-kept"]')?.textContent

const rec = (over: Partial<TodoRec> & Pick<TodoRec, 'id' | 'title'>): TodoRec => ({
  space: null,
  page: null,
  pageTitle: null,
  access: 'ok',
  remindAt: null,
  tz: 'UTC',
  email: true,
  emailAllowed: true,
  repeat: null,
  done: null,
  firedAt: null,
  late: false,
  rev: 1,
  created: '2026-12-01T08:00:00Z',
  updated: '2026-12-01T08:00:00Z',
  owner: me().id,
  ...over,
})

beforeEach(() => {
  localStorage.clear()
  online = true
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  shelf = memoryShelf()
  changes = memoryChanges()
  fx = createFixtureServer({ now: () => Date.now(), mode: 'accounts' })
  net = badWire(fixtureFetch(fx))
  for (const u of fx.data.auth.users) localStorage.setItem(onboardingKey(u.id), JSON.stringify({ state: 'done' }))
  const a = fx.data.spaces[0]
  const b = sharedSpace(fx.data, 'owner', '别的空间')
  kept = a.info.id
  other = b.info.id
  page = (fx.on(kept)('POST', '/pages', { folder: '', meta: { title: '一页' }, body: '字\n' }).body as Page).id
  localStorage.setItem(`pb.keep-asked.${me().id}`, '1')
  engine = fakeEngine(fx, { online: () => online, shell: { calls: ['account.signOut', 'account.signOut.keep'] } })
  engine.keep(kept)
  globalThis.fetch = engine.wire(net.wire)
  fx.data.todos.rows.push(
    rec({ id: 'T1', title: '买牛奶' }),
    rec({ id: 'T2', title: '改第一页', space: { id: kept, name: a.info.name }, page }),
    rec({ id: 'T3', title: '别处的事', space: { id: other, name: b.info.name }, page: 'x' }),
    rec({ id: 'T4', title: '做完了的', done: '2026-12-02T08:00:00Z' }),
  )
})
afterEach(async () => {
  net.clear()
  await stop()
  engine.remove()
  globalThis.fetch = real
  window.history.replaceState(null, '', '/')
  vi.restoreAllMocks()
})

async function start(path = '/todos') {
  toast.dismiss()
  vi.resetModules()
  window.history.pushState({}, '', path)
  const { pace } = await import('@/lib/connection')
  Object.assign(pace, { background: 0, between: 0 })
  watchConnection((await import('@/api/exchange')).connection)
  const answers = await import('@/lib/lastAnswers')
  answers.useShelf(shelf)
  ;(await import('@/lib/lastingStorage')).setChangeTable(changes)
  answers.pacing.settle = 20
  const { todoPace } = await import('@/lib/keptTodos')
  Object.assign(todoPace, { first: 10, soon: 300, again: 200 })
  const { default: App, queryClient } = await import('@/App')
  await answers.startFromDevice(queryClient)
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  await act(async () => root!.render(<App />))
}
async function stop() {
  if (!root) return
  await nap(60)
  await act(async () => root!.unmount())
  ;(await import('@/lib/lastAnswers')).useShelf(null)
  endConnections()
  host.remove()
  document.body.innerHTML = ''
  root = undefined
}
// Seen once with a connection.
async function visited(path?: string, app = true) {
  await globalThis.fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: MOCK_ADMIN.username, password: MOCK_ADMIN.password }),
  })
  await start(path)
  if (app)
    await settle(() => [...shelf.rows.keys()].some((k) => k.endsWith('|todos')), 'the to-dos on the device', 1000)
}
async function cut() {
  online = false
  net.fault(/./, { kind: 'reset' })
  const { connection } = await import('@/api/exchange')
  await act(async () => void (await connection.sure()))
  await settle(() => connection.state() === 'away', 'no connection')
}
// `engines`: the engine reaches the server as well.
const returns = (engines = true) =>
  act(async () => {
    online = engines
    net.clear()
    net.asked.length = 0
    window.dispatchEvent(new Event('online'))
    await Promise.resolve()
  })
async function add(title: string) {
  await type(document.querySelector<HTMLInputElement>(`input[aria-label="${ttd.add.label}"]`)!, title)
  await click(document.querySelector(`form[aria-label="${ttd.add.label}"] button[type="submit"]`))
}
async function tick(name: string) {
  await settle(() => !!row(name), name, 750)
  await click(row(name)!.querySelector('input, [role="checkbox"]'))
}

describe('the to-dos without a connection', () => {
  it('are there after a start: of kept spaces and of no page, and it says that others are not', async () => {
    await visited()
    await settle(() => names().length === 3, 'the list of the server')
    expect(ofOthers()).toBeUndefined()
    await stop()
    online = false
    net.fault(/./, { kind: 'reset' })
    await start()
    await settle(() => rows().length > 0, 'the to-dos', 1000)
    expect(names().sort()).toEqual(['买牛奶', '改第一页'].sort())
    expect(ofOthers()).toBe(ttd.list.kept)
    // Nothing of the other space is on the device.
    expect(JSON.stringify([...shelf.rows.values()].filter((r) => r.key.endsWith('|todos')))).not.toContain('别处的事')
    // The count of the sidebar is not lost either, and the done ones are there.
    await click(document.querySelector('[data-group="done"] button'))
    await settle(() => names().includes('做完了的'), 'the done one')
  }, 60_000)

  it.each([true, false])(
    'makes one of two presses (connected: %s)',
    async (connected) => {
      await visited()
      if (!connected) await cut()
      const form = await settle(
        () => document.querySelector(`form[aria-label="${ttd.add.label}"]`) !== null,
        'the form',
        750,
      ).then(() => document.querySelector(`form[aria-label="${ttd.add.label}"]`)!)
      await type(form.querySelector('input')!, '只要一件')
      const button = form.querySelector<HTMLButtonElement>('button[type="submit"]')!
      await act(async () => (button.click(), button.click()))
      await settle(() => !!row('只要一件'), 'the new one')
      if (!connected) await returns()
      await settle(() => outbox().length === 0, 'all sent', 1500)
      expect(titled('只要一件')).toHaveLength(1)
    },
    60_000,
  )

  it('takes a tick, one taken back, a new one and one removed, and sends each once', async () => {
    fx.data.todos.rows.push(rec({ id: 'T5', title: '不要了' }), rec({ id: 'T6', title: '点错了' }))
    await visited()
    await cut()
    await settle(() => ofOthers() !== undefined, 'the list of the device')
    await tick('买牛奶')
    await settle(() => !row('买牛奶'), 'ticked')
    await tick('点错了')
    await settle(() => !row('点错了'), 'ticked')
    await click(document.querySelector('[data-group="done"] button'))
    await settle(() => !!row('点错了'), 'among the done')
    await tick('点错了')
    await settle(() => row('点错了')?.dataset.done === 'false', 'open again')
    await add('新的一件')
    await settle(() => !!row('新的一件'), 'the new one')
    await add('新的又做完')
    await settle(() => !!row('新的又做完'), 'the second')
    await tick('新的又做完')
    await settle(() => row('新的又做完')?.dataset.done === 'true', 'done')
    await removeRow('不要了')
    await settle(() => !row('不要了'), 'removed')
    expect(titled('新的一件')).toEqual([])
    // The app is closed, and opened again without a connection.
    await stop()
    await start()
    await settle(() => !!row('新的一件'), 'still there', 1000)
    expect(row('买牛奶')).toBeUndefined()
    await returns()
    await settle(() => outbox().length === 0, 'all sent', 1500)
    expect(stored().find((r) => r.id === 'T1')!.done).not.toBeNull()
    expect(stored().find((r) => r.id === 'T6')!.done).toBeNull()
    expect(stored().some((r) => r.id === 'T5')).toBe(false)
    expect(titled('新的一件')).toHaveLength(1)
    expect(titled('新的又做完').map((r) => r.done !== null)).toEqual([true])
    expect(writes().filter((a) => a.method === 'POST')).toHaveLength(2)
    await settle(() => !!row('别处的事'), 'the list of the server')
    expect(ofOthers()).toBeUndefined()
    expect(rows().filter((r) => r.textContent!.includes('新的一件'))).toHaveLength(1)
  }, 90_000)

  it('keeps a new one when the app is killed right after it', async () => {
    await visited()
    await cut()
    const disk = storageOnDisk()
    await add('在被结束之前')
    await settle(() => !!row('在被结束之前'), 'the new one')
    const rowsThen = [...changes.rows]
    await stop()
    disk.killed()
    changes.rows.clear()
    rowsThen.forEach(([k, v]) => changes.rows.set(k, v))
    expect(outbox()).toEqual([])
    await start()
    await settle(() => !!row('在被结束之前'), 'still there', 1000)
    await returns()
    await settle(() => outbox().length === 0, 'all sent', 1500)
    expect(titled('在被结束之前')).toHaveLength(1)
  }, 60_000)

  it('does not add one twice whose answer was lost, once the server has forgotten its id', async () => {
    await visited()
    net.fault(/\/api\/todos$/, { kind: 'reset', deliver: true }, { method: 'POST' })
    net.fault(/ping/, { kind: 'reset' })
    await add('只有一件')
    await settle(() => titled('只有一件').length > 0, 'made')
    await cut()
    await settle(() => !!row('只有一件'), 'in the list', 750)
    const now = Date.now()
    vi.spyOn(Date, 'now').mockImplementation(() => now + 11 * 60_000)
    await returns()
    await settle(() => outbox().length === 0, 'settled', 1500)
    expect(titled('只有一件')).toHaveLength(1)
    expect(rows().filter((r) => r.textContent!.includes('只有一件'))).toHaveLength(1)
  }, 60_000)

  it('does not undo what was changed elsewhere meanwhile, and keeps what the person changed', async () => {
    await visited()
    await cut()
    await tick('买牛奶')
    await settle(() => !row('买牛奶'), 'ticked')
    const there = stored().find((r) => r.id === 'T1')!
    Object.assign(there, { title: '买两盒牛奶', rev: 2 })
    await returns()
    await settle(() => outbox().length === 0, 'sent', 1500)
    expect(there).toMatchObject({ title: '买两盒牛奶', rev: 3 })
    expect(there.done).not.toBeNull()
  }, 60_000)

  it('says when one is not accepted, and keeps it', async () => {
    await visited()
    await cut()
    await add('放不下了')
    await settle(() => !!row('放不下了'), 'the new one')
    fx.fail('POST', '/api/todos', 409, { code: 'todos_full', limit: 1000 })
    await returns()
    await settle(() => said().includes('放不下了'), 'the message', 1500)
    expect(outbox()).toHaveLength(1)
    expect(row('放不下了')).toBeDefined()
  }, 60_000)

  it('sets a reminder on a page, and sends it', async () => {
    await visited(`/s/${kept}/p/${page}`)
    await settle(() => document.querySelector('.tiptap.pb-prose') !== null, 'the page', 1000)
    await cut()
    const { keptTodos } = await import('@/lib/keptTodos')
    const at = '2030-01-02T09:00:00Z'
    await act(async () => keptTodos.putPage(kept, page, '一页', { remindAt: at, tz: 'UTC', email: false }))
    const line = () => document.querySelector('[data-slot="page-reminder"]')?.textContent
    await settle(() => !!line(), 'the line under the properties', 750)
    expect(stored().find((r) => r.id === 'T2')!.remindAt).toBeNull()
    await returns()
    await settle(() => outbox().length === 0, 'sent', 1500)
    expect(stored().filter((r) => r.page === page)).toMatchObject([{ id: 'T2', remindAt: at, email: false }])
  }, 60_000)

  it('is asked about before somebody signs out', async () => {
    await visited()
    await cut()
    await add('还没发')
    await settle(() => !!row('还没发'), 'the new one')
    const menu = () => document.querySelector<HTMLElement>(`[aria-label^="${t.fmt.labeled(t.userMenu.label, '')}"]`)
    await click(menu())
    const item = () =>
      [...document.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent === t.userMenu.signOut)
    await settle(() => item() !== undefined, 'sign out')
    await click(item())
    await settle(() => signOutQuestion() !== null, 'the question', 750)
    expect(signOutQuestion()!.textContent).toContain('还没发')
    await answerSignOut('delete')
    await settle(() => outbox().length === 0, 'deleted', 750)
  }, 60_000)
})

describe('each change stands for itself', () => {
  const mod = () => import('@/lib/keptTodos')
  const ops = () => outbox().flatMap((k) => JSON.parse(localStorage.getItem(k)!) as Record<string, unknown>[])
  const posts = () => writes().filter((a) => a.method === 'POST' && a.path === '/api/todos')
  const gets = () => net.asked.filter((a) => a.method === 'GET' && /\/todos/.test(a.path))
  const theOne = (id: string) => stored().find((r) => r.id === id)!
  const shown = (id: string) => ({ id, title: '买牛奶', rev: 1, done: null, email: true, remindAt: null }) as Todo
  // Until nothing has been asked for a while.
  async function quiet() {
    for (let was = -1; was !== net.asked.length; await nap(400)) was = net.asked.length
    net.asked.length = 0
  }
  const at = '2030-01-02T09:00:00Z'
  const field = () => document.querySelector<HTMLInputElement>(`input[aria-label="${ttd.add.label}"]`)!
  const storageIs = (full: (key: string) => boolean) => {
    const set = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      if (full(k)) throw new DOMException('full', 'QuotaExceededError')
      return set.call(this, k, v)
    })
  }
  // A window of its own: another copy of the modules, with the same storage.
  async function window2() {
    vi.resetModules()
    watchConnection((await import('@/api/exchange')).connection)
    const answers = await import('@/lib/lastAnswers')
    answers.useShelf(shelf)
    const { queryClient } = await import('@/App')
    await answers.startFromDevice(queryClient)
    const m = await mod()
    const off = m.watchTodos(me().id, { changed: () => undefined, refused: () => undefined })
    return { ...m, off }
  }
  // The answer of the first sending is lost, or the sending itself.
  function loses(deliver: boolean, path = /\/api\/todos$/, method = 'POST') {
    net.fault(path, { kind: 'reset', deliver }, { method })
    net.fault(/ping/, { kind: 'reset' })
  }

  it('says that a new one was refused, also after it counted as added', async () => {
    await visited()
    fx.fail('POST', '/api/todos', 409, { code: 'todos_full', limit: 1000 })
    net.fault(/\/api\/todos$/, { kind: 'late', ms: 900 }, { method: 'POST' })
    await add('写了很久的一句话')
    await settle(() => field().value === '', 'the empty field', 1000)
    await settle(() => said().includes('写了很久的一句话'), 'the message', 1500)
    expect(row('写了很久的一句话')).toBeDefined()
  }, 60_000)

  it('leaves the text in the field when the refusal comes at once, and nothing beside it', async () => {
    await visited()
    fx.fail('POST', '/api/todos', 409, { code: 'todos_full', limit: 1000 })
    await add('再试一次')
    await settle(() => document.querySelector('main [role="alert"]') !== null, 'the message', 1000)
    expect(field().value).toBe('再试一次')
    expect(ops()).toEqual([])
  }, 60_000)

  it('keeps a tick while the app is too old for the server, and sends it once it no longer is', async () => {
    await visited()
    const old = { code: 'client_too_old', min: '2.0.0' }
    fx.fail('PATCH', '/api/todos/T2', 426, old, { times: 1000 })
    const { keptTodos } = await mod()
    await act(async () => void keptTodos.change('T2', { done: true }, undefined, () => false))
    await settle(() => writes().length > 0, 'the refusal', 1500)
    await nap(300)
    expect(ops()).toHaveLength(1)
    expect(said()).not.toContain('改第一页')
    fx.clear()
    await act(async () => void keptTodos.change('T1', { done: true }, undefined, () => false))
    await settle(() => !!titled('改第一页')[0]!.done, 'the tick', 1500)
    expect(ops()).toEqual([])
  }, 60_000)

  it('says that a tick was refused, late or with the page gone', async () => {
    await visited()
    fx.fail('PATCH', '/api/todos/T1', 404, { code: 'not_found' })
    net.fault(/\/api\/todos\/T1$/, { kind: 'late', ms: 900 }, { method: 'PATCH' })
    await tick('买牛奶')
    await settle(() => said().includes('买牛奶'), 'the message', 1500)
    fx.fail('PATCH', '/api/todos/T2', 404, { code: 'not_found' })
    const { keptTodos } = await mod()
    await act(async () => keptTodos.change('T2', { done: true }, undefined, () => false))
    await settle(() => said().includes('改第一页'), 'the second', 1500)
    expect(ops()).toEqual([])
  }, 60_000)

  it('waits with a refusal for a window somebody looks at', async () => {
    await visited()
    const seen = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    fx.fail('PATCH', '/api/todos/T1', 404, { code: 'not_found' })
    const { keptTodos } = await mod()
    await act(async () => keptTodos.change('T1', { done: true }, undefined, () => false))
    await nap(300)
    expect(said()).not.toContain('买牛奶')
    seen.mockReturnValue('visible')
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
    await settle(() => said().includes('买牛奶'), 'the message')
  }, 60_000)

  it('keeps an answer from whoever signed in meanwhile', async () => {
    await visited('/me')
    const B = { ...structuredClone(me()), id: 'PERSONB', username: 'bbb', name: '乙', email: 'b@example.test' }
    fx.data.auth.users.push(B)
    localStorage.setItem(onboardingKey(B.id), JSON.stringify({ state: 'done' }))
    const through = globalThis.fetch
    let answer = () => {}
    const held = new Promise<void>((r) => (answer = r))
    globalThis.fetch = async (i, init) => {
      const res = await through(i, init)
      if (init?.method === 'POST' && String(i) === '/api/todos') await held
      return res
    }
    const { keptTodos } = await mod()
    void keptTodos.create({ title: '甲的秘密' }).catch(() => undefined)
    await settle(() => titled('甲的秘密').length === 1, 'made')
    fx.data.auth.signedIn = B.id
    await act(async () => {
      localStorage.setItem('pb.signedIn', B.id)
      window.dispatchEvent(new StorageEvent('storage', { key: 'pb.signedIn', newValue: B.id }))
    })
    const { currentPersonId } = await import('@/lib/currentPerson')
    await settle(() => currentPersonId() === B.id, 'B is here', 1000)
    await nap(600)
    await act(async () => answer())
    await nap(500)
    const theirs = [...shelf.rows.entries()].filter(([k]) => k.startsWith('PERSONB|'))
    expect(JSON.stringify(theirs)).not.toContain('甲的秘密')
    await cut()
    const list = await keptTodos.list('open', undefined, '')
    expect(list.items.map((x) => x.title)).not.toContain('甲的秘密')
  }, 60_000)

  it.each([
    ['an organization that wants its sign-in', 403, 'tenant_sso_required'],
    ['a fault of the server', 500, 'internal'],
  ])(
    'one that %s holds back does not hold up the others',
    async (_, status, code) => {
      await visited()
      await cut()
      const { keptTodos } = await mod()
      // More than may fail in a row.
      const many = Array.from({ length: 7 }, (_, i) => rec({ id: `H${i}`, title: `h${i}` }))
      fx.data.todos.rows.push(...many)
      for (const h of many) {
        fx.fail('PATCH', `/api/todos/${h.id}`, status, { code }, { times: 999 })
        await act(async () => keptTodos.change(h.id, { done: true }, shown(h.id)))
      }
      await add('自己的事')
      await settle(() => ops().length === 8, 'all')
      await returns()
      await settle(() => titled('自己的事').length === 1, 'made', 1500)
      expect(ops()).toHaveLength(7)
    },
    60_000,
  )

  it('does not depend on the organization the window was in, which may have been left', async () => {
    await visited()
    await cut()
    const { adoptCurrentTenantId, currentTenantId } = await import('@/lib/currentTenant')
    const home = currentTenantId()
    adoptCurrentTenantId('LEFTORG')
    const { keptTodos } = await mod()
    await act(async () => keptTodos.create({ title: '买票' }))
    await act(async () => keptTodos.remove('T1'))
    await act(async () => keptTodos.removePage(kept, page))
    const through = globalThis.fetch
    globalThis.fetch = async (i, init) =>
      new Headers(init?.headers).get('X-PetalBook-Tenant') === 'LEFTORG'
        ? ours(JSON.stringify({ error: 'not_found', message: 'No such organization.' }), { status: 404 })
        : through(i, init)
    await returns()
    await settle(() => ops().length === 0, 'sent', 1500)
    adoptCurrentTenantId(home)
    expect(titled('买票')).toHaveLength(1)
    expect(stored().filter((r) => ['T1', 'T2'].includes(r.id))).toEqual([])
  }, 60_000)

  it.each([true, false])(
    'makes one of one whose answer was lost, whatever happened since (made: %s)',
    async (made) => {
      await visited()
      loses(made)
      await add('只有一件')
      await settle(() => (made ? titled('只有一件').length > 0 : posts().length > 0), 'sent')
      await cut()
      const id = ops()[0].id
      if (made) Object.assign(theOne(id as string), { remindAt: at, rev: 2 })
      await stop()
      // The server has forgotten the request, and the clock was set back.
      const now = Date.now()
      vi.spyOn(Date, 'now').mockImplementation(() => now - 8 * 60_000)
      await start()
      await returns()
      await settle(() => outbox().length === 0, 'settled', 1500)
      expect(titled('只有一件')).toMatchObject([{ id, remindAt: made ? at : null }])
    },
    60_000,
  )

  it.each([true, false])(
    'deletes one whose answer was lost, and no other of the same words (made: %s)',
    async (made) => {
      await visited()
      loses(made)
      await add('买牛肉')
      await settle(() => posts().length > 0, 'sent')
      await nap(200)
      await cut()
      await settle(() => !!row('买牛肉'), 'there')
      await removeRow('买牛肉')
      await settle(() => !row('买牛肉'), 'removed')
      fx.data.todos.rows.push(rec({ id: 'PHONE', title: '买牛肉' }))
      // (Whether it could be made does not matter any more.)
      fx.fail('POST', '/api/todos', 409, { code: 'todos_full', limit: 1000 }, { times: 99 })
      await returns()
      await settle(() => outbox().length === 0, 'settled', 1500)
      expect(titled('买牛肉').map((r) => r.id)).toEqual(['PHONE'])
    },
    60_000,
  )

  it('is deleted by the id another window shows, once it was sent', async () => {
    await visited()
    await cut()
    const { keptTodos } = await mod()
    await add('第二个窗口')
    await act(async () => keptTodos.putPage(kept, page, '一页', { remindAt: at, tz: 'UTC' }))
    fx.data.todos.rows = fx.data.todos.rows.filter((r) => r.id !== 'T2')
    const [id, ofPage] = ops().map((o) => o.about as string)
    await returns()
    await settle(() => ops().length === 0 && titled('第二个窗口').length === 1, 'sent', 1500)
    const two = await window2()
    await two.keptTodos.remove(id)
    await two.keptTodos.remove(ofPage)
    two.off()
    expect(titled('第二个窗口')).toEqual([])
    expect(stored().filter((r) => r.page === page)).toEqual([])
  }, 60_000)

  it('sends each once from two windows', async () => {
    await visited()
    await cut()
    await add('两个窗口')
    await settle(() => !!row('两个窗口'), 'there')
    const first = await mod()
    const two = await window2()
    await returns()
    await act(async () => void (await Promise.all([first.sendTodos(), two.sendTodos()])))
    await settle(() => outbox().length === 0, 'sent', 1500)
    two.off()
    expect(titled('两个窗口')).toHaveLength(1)
  }, 60_000)

  it('merges a change with one made elsewhere field by field', async () => {
    await visited()
    loses(false, /\/api\/todos\/T1$/, 'PATCH')
    const { keptTodos } = await mod()
    void keptTodos.change('T1', { remindAt: at, tz: 'UTC', email: false }).catch(() => undefined)
    await nap(300)
    await cut()
    Object.assign(theOne('T1'), { email: false, title: '买两盒牛奶', rev: 2 })
    await returns()
    await settle(() => outbox().length === 0, 'settled', 1500)
    expect(theOne('T1')).toMatchObject({ remindAt: at, email: false, title: '买两盒牛奶' })
    expect(said()).not.toContain('买牛奶')
  }, 60_000)

  it('leaves what was set elsewhere after a change that may have been made, and says so', async () => {
    await visited()
    loses(true, /\/api\/todos\/T1$/, 'PATCH')
    const { keptTodos } = await mod()
    void keptTodos.change('T1', { remindAt: at, tz: 'UTC' }).catch(() => undefined)
    await settle(() => theOne('T1').remindAt === at, 'made')
    await cut()
    Object.assign(theOne('T1'), { remindAt: '2031-05-05T09:00:00Z', rev: 3 })
    await returns()
    await settle(() => said().includes(ttd.row.changed), 'the message', 1500)
    expect(theOne('T1').remindAt).toBe('2031-05-05T09:00:00Z')
    expect(ops()).toEqual([])
  }, 60_000)

  it('sends what was changed while it was on its way', async () => {
    await visited()
    net.fault(/\/todo$/, { kind: 'late', ms: 200 }, { method: 'PUT' })
    const { keptTodos } = await mod()
    void keptTodos.putPage(kept, page, '一页', { remindAt: at, tz: 'UTC', email: true })
    void keptTodos.change('T1', { done: true })
    await settle(() => writes().some((a) => a.method === 'PUT'), 'on its way')
    await act(async () => keptTodos.putPage(kept, page, '一页', { email: false }))
    await settle(() => outbox().length === 0, 'sent', 1500)
    expect(theOne('T2')).toMatchObject({ remindAt: at, email: false })
  }, 60_000)

  it('sends a time that has passed as now, and none when there is another by then', async () => {
    await visited()
    await cut()
    const { keptTodos } = await mod()
    const soon = new Date(Date.now() + 60_000).toISOString()
    await act(async () => keptTodos.create({ title: '早过了', remindAt: soon, tz: 'UTC' }))
    await act(async () => keptTodos.create({ title: '做完了', remindAt: soon, tz: 'UTC' }))
    await act(async () => keptTodos.change(ops()[1].id as string, { done: true }))
    await act(async () => keptTodos.change('T1', { remindAt: soon, tz: 'UTC' }))
    await act(async () => keptTodos.putPage(kept, page, '一页', { remindAt: soon, tz: 'UTC' }))
    const now = Date.now() + 2 * 3_600_000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    const RealDate = Date
    vi.stubGlobal(
      'Date',
      class extends RealDate {
        constructor(...a: [] | [number]) {
          super(...((a.length ? a : [now]) as [number]))
        }
      },
    )
    await returns()
    await settle(() => outbox().length === 0, 'sent', 1500)
    vi.unstubAllGlobals()
    const minute = new Date(Math.floor(now / 60_000) * 60_000).toISOString().replace('.000Z', 'Z')
    expect([titled('早过了')[0], theOne('T1'), theOne('T2')].map((r) => r.remindAt)).toEqual([minute, minute, minute])
    expect(titled('做完了')).toMatchObject([{ remindAt: null }])
    expect(titled('做完了')[0].done).not.toBeNull()
  }, 60_000)

  it('waits for a page the server does not have yet', async () => {
    await visited()
    await cut()
    const { keptTodos } = await mod()
    await act(async () => keptTodos.putPage(kept, 'NEWPAGE', '新的一页', { remindAt: at, tz: 'UTC' }))
    // (The engine has not sent it: the space stays with the device.)
    await returns(false)
    await settle(() => writes().filter((a) => a.path.includes('NEWPAGE')).length > 1, 'asked twice', 1500)
    expect(ops()).toHaveLength(1)
    expect(said()).not.toContain('新的一页')
    const p = fx.data.spaces[0].pages.find((x) => x.id === page)!
    fx.data.spaces[0].pages.push({ ...structuredClone(p), id: 'NEWPAGE', file: 'new.md' })
    online = true
    await settle(() => outbox().length === 0, 'sent', 1500)
    expect(stored().find((r) => r.page === 'NEWPAGE')?.remindAt).toBe(at)
  }, 60_000)

  it('sends a refused one again only when there may be room, and tells it once', async () => {
    await visited()
    await cut()
    for (const x of ['甲甲', '乙乙', '丙丙']) {
      await add(x)
      await settle(() => !!row(x), x)
    }
    fx.data.todos.rows.push(...Array.from({ length: 1000 }, (_, i) => rec({ id: `F${i}`, title: `f${i}` })))
    await returns()
    await settle(() => said().includes('丙丙'), 'told', 1500)
    await quiet()
    await nap(1200)
    expect([posts().length, gets().length, ops().length]).toEqual([0, 0, 3])
    // Nor with another change, and what is tried because the person asks is not told a second time.
    const { keptTodos, sendTodos } = await mod()
    await act(async () => keptTodos.change('T1', { title: '买两盒牛奶' }))
    expect([posts().length, theOne('T1').title]).toEqual([0, '买两盒牛奶'])
    toast.dismiss()
    await settle(() => said() === '', 'no message')
    await act(async () => void (await sendTodos()))
    await nap(200)
    expect([posts().length, said()]).toEqual([3, ''])
    // One is done: there is room for one.
    fx.data.todos.rows = fx.data.todos.rows.filter((r) => !/^F9..$/.test(r.id) || r.id === 'F900')
    await act(async () => keptTodos.change('F1', { done: true }, shown('F1')))
    await settle(() => ops().length === 0, 'all of them', 1500)
    expect(['甲甲', '乙乙', '丙丙'].map((x) => titled(x).length)).toEqual([1, 1, 1])
  }, 90_000)

  it('goes straight to the server when the device is full, and says so without one', async () => {
    await visited()
    storageIs((k) => k.startsWith('pb.todo-out.'))
    await add('放不下')
    await settle(() => titled('放不下').length === 1, 'made', 1000)
    await cut()
    await settle(() => field().value === '', 'the empty field')
    await add('还是放不下')
    await settle(() => document.querySelector('main [role="alert"]')?.textContent === ttd.noRoom, 'the message')
    expect(field().value).toBe('还是放不下')
  }, 60_000)

  it('is in one list when it was opened again elsewhere', async () => {
    await visited()
    await nap(300)
    Object.assign(theOne('T4'), { done: null, rev: 2 })
    const { keptTodos } = await mod()
    await keptTodos.list('open', undefined, '')
    await cut()
    const [o, d] = [await keptTodos.list('open', undefined, ''), await keptTodos.list('done', undefined, '')]
    expect(o.items.map((x) => x.id)).toContain('T4')
    expect(d.items.map((x) => x.id)).not.toContain('T4')
  }, 60_000)

  it('has the other windows read once for a tick', async () => {
    await visited()
    await quiet()
    const key = `pb.todo-out.${encodeURIComponent(me().id)}`
    const event = () => act(async () => void window.dispatchEvent(new StorageEvent('storage', { key })))
    // Written, marked as sent, and gone.
    localStorage.setItem(key, JSON.stringify([{ op: 'delete', key: 'k', about: 'X', id: 'X', at: 1, name: '' }]))
    await event()
    await event()
    await nap(100)
    localStorage.removeItem(key)
    await event()
    await nap(700)
    const lists = gets().filter((a) => a.path.startsWith('/api/todos?'))
    expect(lists).toHaveLength(1)
  }, 60_000)

  it('is another text for the question before a sign-out once it was changed', async () => {
    await visited()
    await cut()
    await add('甲')
    await settle(() => !!row('甲'), 'there')
    const { unsentOf, sameText, deleteTexts } = await import('@/editor/unsentOf')
    const [asked] = unsentOf(me().id)
    const { keptTodos } = await mod()
    await act(async () => keptTodos.change(ops()[0].id as string, { remindAt: at, tz: 'UTC' }))
    const [now] = unsentOf(me().id)
    expect(sameText(asked, now)).toBe(false)
    deleteTexts([asked])
    expect(ops()).toHaveLength(1)
    // That it was sent changes nothing of it.
    const k = outbox()[0]
    localStorage.setItem(k, JSON.stringify(ops().map((o) => ({ ...o, sent: true }))))
    expect(sameText(now, unsentOf(me().id)[0])).toBe(true)
  }, 60_000)
})

describe('to-dos that repeat', () => {
  const at = '2030-01-02T09:00:00Z'
  const daily = { unit: 'day' as const, every: 1, until: null, from: '2030-01-02T09:00' }
  const the = (id: string) => stored().find((r) => r.id === id)!
  const mod = async () => (await import('@/lib/keptTodos')).keptTodos

  it('go on once when the answer to finishing one is lost, and twice when it was finished twice', async () => {
    Object.assign(the('T1'), { remindAt: at, repeat: daily })
    await visited()
    net.fault(/\/api\/todos\/T1$/, { kind: 'reset', deliver: true }, { method: 'PATCH' })
    net.fault(/ping/, { kind: 'reset' })
    await tick('买牛奶')
    await settle(() => the('T1').remindAt === '2030-01-03T09:00:00Z', 'made')
    await cut()
    await returns()
    await settle(() => outbox().length === 0, 'settled', 1500)
    expect(the('T1')).toMatchObject({ remindAt: '2030-01-03T09:00:00Z', done: null })
    await cut()
    await act(async () => (await mod()).change('T1', { done: true }))
    await act(async () => (await mod()).change('T1', { done: true }))
    expect(row('买牛奶')).toBeDefined()
    await returns()
    await settle(() => outbox().length === 0, 'settled', 1500)
    expect(the('T1')).toMatchObject({ remindAt: '2030-01-05T09:00:00Z', done: null, repeat: daily })
  }, 60_000)

  it('are made and changed without a connection, and one of a page is finished there', async () => {
    await visited()
    await cut()
    const todos = await mod()
    const rule = { unit: 'day' as const, every: 1, until: null }
    await act(async () => todos.create({ title: '浇花', remindAt: at, tz: 'UTC', repeat: rule }))
    await act(async () => todos.change('T1', { remindAt: at, tz: 'UTC', repeat: rule }))
    await act(async () => todos.putPage(kept, page, '一页', { remindAt: at, tz: 'UTC', repeat: rule }))
    await settle(() => !!row('浇花'), 'there')
    await returns()
    await settle(() => outbox().length === 0, 'settled', 1500)
    for (const r of [titled('浇花')[0]!, the('T1'), the('T2')]) expect(r).toMatchObject({ remindAt: at, repeat: daily })
  }, 60_000)

  it('are finished once by a tick that is sent after the next time has come', async () => {
    const minute = (ms: number) => new Date(Math.floor(ms / 60_000) * 60_000).toISOString()
    const due = minute(Date.now() - 3_600_000)
    const next = Date.parse(due) + 86_400_000
    for (const id of ['T1', 'T2'])
      Object.assign(the(id), { remindAt: due, tz: 'UTC', repeat: { ...daily, from: due.slice(0, 16) } })
    await visited()
    await cut()
    await act(async () => (await mod()).change('T1', { done: true }))
    await act(async () => (await mod()).change('T2', { done: true }))
    const real = Date.now
    vi.spyOn(Date, 'now').mockImplementation(() => real() + 2 * 86_400_000)
    await returns()
    await settle(() => outbox().length === 0, 'settled', 1500)
    for (const id of ['T1', 'T2']) {
      expect(Date.parse(the(id).remindAt!)).toBe(next)
      expect(the(id).done).toBeNull()
    }
  }, 60_000)

  it('are finished on a page the server knows no to-do of, also when the answer is lost', async () => {
    fx.data.todos.rows = fx.data.todos.rows.filter((r) => r.id !== 'T2')
    await visited()
    await cut()
    const todos = await mod()
    const rule = { unit: 'day' as const, every: 1, until: null }
    await act(async () => todos.putPage(kept, page, '一页', { remindAt: at, tz: 'UTC', repeat: rule }))
    const shown = (await todos.page(kept, page)).todo!
    await act(async () => todos.change(shown.id, { done: true, rev: shown.rev }, shown))
    net.fault(/\/todo$/, { kind: 'reset', deliver: true }, { method: 'PUT' })
    await returns()
    await settle(() => outbox().length === 0, 'settled', 1500)
    expect(stored().find((r) => r.page === page)).toMatchObject({ remindAt: '2030-01-03T09:00:00Z', done: null })
    expect(writes().every((a) => !String(a.body).includes('"rev"'))).toBe(true)
  }, 60_000)

  it('are not finished twice by a tick from a screen that is old', async () => {
    Object.assign(the('T1'), { remindAt: at, repeat: daily })
    await visited()
    await cut()
    const old = structuredClone(the('T1'))
    const todos = await mod()
    await act(async () => todos.change('T1', { done: true, rev: old.rev }, old))
    await act(async () => todos.change('T1', { done: true, rev: old.rev }, old))
    expect(JSON.parse(localStorage.getItem(outbox()[0]!)!)).toHaveLength(1)
    await returns()
    await settle(() => outbox().length === 0, 'settled', 1500)
    expect(the('T1').remindAt).toBe('2030-01-03T09:00:00Z')
  }, 60_000)

  it('keep the time a rule goes by when it passed on the way', async () => {
    await visited()
    await cut()
    const minute = (ms: number) => new Date(Math.floor(ms / 60_000) * 60_000).toISOString()
    const soon = minute(Date.now() + 120_000)
    const rule = { unit: 'day' as const, every: 1, until: null }
    await act(async () => (await mod()).change('T1', { remindAt: soon, tz: 'UTC', repeat: rule }))
    const real = Date.now
    vi.spyOn(Date, 'now').mockImplementation(() => real() + 2 * 3_600_000)
    await returns()
    await settle(() => outbox().length === 0, 'settled', 1500)
    expect(Date.parse(the('T1').remindAt!)).toBe(Date.parse(soon))
    expect(the('T1').repeat).toMatchObject({ from: soon.slice(0, 16) })
  }, 60_000)
})

describe('the reminders of an account on a phone', () => {
  const at = '2030-01-02T09:00:00Z'
  type Sent = {
    items: { id: string; at: string; title: string; body: string; path: string }[]
    asOf?: string
    ask?: true
  }
  const sent = () => engine.shell.calls.filter((c) => c.name === 'reminders.set').map((c) => c.payload as Sent)
  const titles = () =>
    sent()
      .at(-1)
      ?.items.map((i) => i.title)
  beforeEach(() => {
    engine.remove()
    engine = fakeEngine(fx, {
      online: () => online,
      shell: {
        calls: ['account.signOut', 'account.signOut.keep', 'reminders.set', 'reminders.settings'],
        events: ['app.state'],
        answers: { 'reminders.set': { notices: 'on', exact: true } },
      },
    })
    engine.keep(kept)
    globalThis.fetch = engine.wire(net.wire)
    for (const [i, id] of ['T1', 'T2', 'T3'].entries())
      Object.assign(
        stored().find((r) => r.id === id)!,
        { remindAt: `2030-01-0${i + 2}T09:00:00Z` },
      )
  })

  it('are those of all spaces, with the space’s name and the time the server read them', async () => {
    await visited()
    await settle(() => titles()?.length === 3, 'the list', 1000)
    const { items, asOf, ask } = sent().at(-1)!
    expect(items.map((i) => i.body)).toEqual(['', fx.data.spaces[0].info.name, '别的空间'])
    expect(items[1]!.path).toContain(page)
    expect(Date.parse(asOf!)).toBeGreaterThan(Date.now() - 60_000)
    expect(ask).toBeUndefined()
  }, 60_000)

  it('follow each change without a connection too, ask once a time is set, and cost no request', async () => {
    await visited()
    await settle(() => titles()?.length === 3, 'the list', 1000)
    await cut()
    const { keptTodos } = await import('@/lib/keptTodos')
    await tick('买牛奶')
    await settle(() => titles()?.length === 2, 'one less')
    // Those of a space that is not on the device are not lost.
    expect(titles()).toEqual(['改第一页', '别处的事'])
    await act(async () => keptTodos.create({ title: '浇花', remindAt: at, tz: 'UTC' }))
    await settle(() => titles()?.[0] === '浇花', 'the new one')
    net.asked.length = 0
    const before = sent().length
    await act(async () => engine.shell.emit('app.state', { active: true }))
    await settle(() => sent().length > before, 'told again')
    expect(net.asked.filter((a) => /todos/.test(a.path))).toEqual([])
  }, 60_000)

  it('are none once the account turned reminders off, and the time of a change is read again', async () => {
    await visited()
    await settle(() => titles()?.length === 3, 'the list', 1000)
    const was = Date.parse(sent().at(-1)!.asOf!)
    await nap(20)
    await tick('买牛奶')
    // What changed here the phone knows, so the server's time of the list is a later one (no push comes for it).
    await settle(() => titles()?.length === 2 && Date.parse(sent().at(-1)!.asOf!) > was, 'read again', 1000)
    fx.data.push.prefs[me().id] = { groups: { reminders: false } }
    const { activeTenantClient } = await import('@/lib/tenantClient')
    await act(() => activeTenantClient()!.invalidateQueries({ queryKey: ['account', 'notifications'] }))
    await settle(() => titles()?.length === 0, 'none')
  }, 60_000)

  it('are none when nobody is signed in', async () => {
    await start('/')
    await settle(() => sent().length > 0, 'told')
    expect(sent().at(-1)).toEqual({ items: [] })
  }, 60_000)
})

describe('a browser', () => {
  it('keeps no to-dos', async () => {
    engine.remove()
    await visited('/todos', false)
    await settle(() => rows().length === 3, 'the list', 1000)
    await add('在浏览器里')
    await settle(() => titled('在浏览器里').length === 1, 'added')
    expect(outbox()).toEqual([])
    expect(shelf.rows.size).toBe(0)
  }, 30_000)
})
