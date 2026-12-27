// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { sharedSpace } from '@/api/fixtures/data/model'
import type { TodoRec } from '@/api/fixtures/data/todos'
import { fixtureFetch } from '@/api/fixtures/fetch'
import { createFixtureServer, type FixtureServer } from '@/api/fixtures/server'
import type { Page } from '@/api/types'
import { ttd } from '@/i18n/todos'
import { t } from '@/i18n'
import { onboardingKey } from '@/lib/onboarding'
import { badWire } from '@/testing/badWire'
import { fakeEngine, type FakeEngine } from '@/testing/fakeEngine'
import { click, installDomShims, settle, type } from '@/testing/harness'
import { memoryChanges, storageOnDisk } from '@/testing/memoryChanges'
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
  vi.resetModules()
  window.history.pushState({}, '', path)
  const { pace } = await import('@/lib/connection')
  Object.assign(pace, { background: 0, between: 0 })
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
  const { connection } = await import('@/api/exchange')
  vi.spyOn(connection, 'heard').mockImplementation(() => undefined)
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
const returns = () =>
  act(async () => {
    online = true
    net.clear()
    net.asked.length = 0
    window.dispatchEvent(new Event('online'))
    await Promise.resolve()
  })
async function add(title: string) {
  await type(document.querySelector<HTMLInputElement>(`input[aria-label="${ttd.add.label}"]`)!, title)
  await click(document.querySelector(`form[aria-label="${ttd.add.label}"] button[type="submit"]`))
}
const tick = (name: string) => click(row(name)!.querySelector('input, [role="checkbox"]'))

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
    await click(row('不要了')!.querySelector(`button[title="${ttd.row.remove}"]`))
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
