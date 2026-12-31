// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { act, createElement } from 'react'
import type { Root } from 'react-dom/client'
import { markSignedIn } from '@/api/client'
import { fixtureFetch } from '@/api/fixtures/fetch'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import type { FixtureData } from '@/api/fixtures/data/model'
import { addPerson } from '@/api/fixtures/data/scenes'
import { createFixtureServer } from '@/api/fixtures/server'
import { t } from '@/i18n'
import { addTenant } from '@/testing/adminScene'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { installDomShims } from '@/testing/harness'

// `app.ready` (docs/design/apps.md §7.2, §10), through the entry the app starts from (main.tsx): the real app, in
// StrictMode, against the fixture server. The clock and the frames move only when a test steps them.

beforeAll(installDomShims)

const roots: Root[] = []
// An app that never reports goes on looking at the body after its test: each test's watchers are stopped with it.
let watching: MockInstance<MutationObserver['observe']>
const realFetch = globalThis.fetch
let shell: FakeShell | null = null

beforeEach(() => {
  watching = vi.spyOn(MutationObserver.prototype, 'observe')
  localStorage.clear()
  sessionStorage.clear()
  vi.useFakeTimers({
    toFake: [
      'setTimeout',
      'clearTimeout',
      'setInterval',
      'clearInterval',
      'requestAnimationFrame',
      'cancelAnimationFrame',
    ],
  })
  vi.doMock('react-dom/client', async (original) => {
    const real = await original<typeof import('react-dom/client')>()
    return {
      ...real,
      createRoot: (el: Element) => {
        const root = real.createRoot(el)
        roots.push(root)
        return root
      },
    }
  })
})
afterEach(async () => {
  for (const watcher of watching.mock.contexts) (watcher as MutationObserver).disconnect()
  for (const root of roots.splice(0)) await act(async () => root.unmount())
  document.body.innerHTML = ''
  globalThis.fetch = realFetch
  shell?.remove()
  shell = null
  markSignedIn()
  vi.useRealTimers()
  vi.restoreAllMocks()
  delete (document as { hidden?: boolean }).hidden
  vi.doUnmock('react-dom/client')
  vi.doUnmock('@/components/home/HomePage')
  vi.doUnmock('@/pages/auth/LoginPage')
  vi.doUnmock('@/components/settings/SettingsRoute')
  vi.doUnmock('@/components/settings/TokensPanel')
  vi.doUnmock('@/components/editor/EditorSession')
  vi.doUnmock('@/source/SourceEditor')
  vi.doUnmock('@/lib/time')
  vi.doUnmock('@/api/client')
  vi.resetModules()
})

const inApp = (calls = ['app.ready']) => (shell = installFakeShell({ calls }))
const reports = () => shell?.calls.filter((c) => c.name === 'app.ready') ?? []
const text = () => document.body.textContent ?? ''
// One turn of the event loop, which the clock of the tests does not hold back.
const turn = () =>
  new Promise<void>((done) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => {
      port1.close()
      done()
    }
    port2.postMessage(null)
  })
// Lets what has arrived be handled (answers, the code of a page), with the clock all but where it is.
async function until(check: () => boolean, what: string) {
  const end = performance.now() + 15_000
  let moved = performance.now()
  while (!check()) {
    if (performance.now() > end) throw new Error(`never happened: ${what}`)
    // A timer of no delay that is set while the clock is being moved is due a millisecond later (React Query hands
    // out its answers with one): the clock moves by that now and then, at most 300 ms in all.
    const ms = performance.now() - moved < 50 ? 0 : 1
    if (ms) moved = performance.now()
    await act(async () => {
      await turn()
      await vi.advanceTimersByTimeAsync(ms)
    })
  }
}
const step = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
// The frames of a report that is on its way.
const painted = () => step(100)
const codeHere = () => !has('[data-slot="code-wait"]')
const reported = async () => {
  await until(() => document.querySelector('main, [data-slot="error-state"]') !== null, 'a screen')
  await until(codeHere, 'the code')
  for (let i = 0; i < 200 && reports().length === 0; i++) {
    await act(turn)
    await step(10)
  }
  expect(reports()).toHaveLength(1)
}
const has = (selector: string) => document.querySelector(selector) !== null
// Carol is in two organizations, so the session alone does not say whether she administers something.
function server(mode: 'single' | 'accounts') {
  const data = (d: FixtureData) => {
    const { id: userId } = addPerson(d, 'carol')
    for (const slug of ['acme', 'beta'])
      d.admin.members[addTenant(d, slug, slug).id] = [
        { userId, role: 'member', via: 'invite', state: 'active', emergency: false, joined: '2026-01-01T00:00:00Z' },
      ]
  }
  globalThis.fetch = fixtureFetch(createFixtureServer({ now: () => Date.now(), mode, data }))
}
async function signIn(who: { username: string; password: string } = MOCK_ADMIN) {
  const login = await globalThis.fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: who.username, password: who.password }),
  })
  expect(login.status).toBe(200)
}
async function start(path: string) {
  window.history.pushState({}, '', path)
  const el = document.createElement('div')
  el.id = 'root'
  document.body.appendChild(el)
  await act(async () => void (await import('@/main')))
}
async function go(path: string) {
  await act(async () => {
    window.history.pushState({}, '', path)
    window.dispatchEvent(new PopStateEvent('popstate'))
  })
}
const throwing = (message: string) => () => ({
  default: () => {
    throw new Error(message)
  },
})

const shown = () => shell?.calls.filter((c) => c.name === 'app.shown').length ?? 0

// The app's launch screen goes with it.
describe('app.shown', () => {
  it('is said once, with the first screen', async () => {
    inApp(['app.ready', 'app.shown'])
    server('accounts')
    await start('/login')
    expect(shown()).toBe(0)
    await until(() => has('input'), 'the form')
    await reported()
    expect(shown()).toBe(1)
    await step(20_000)
    expect(shown()).toBe(1)
  })

  it('waits four seconds for the answers, and then shows what waits for them', async () => {
    inApp(['app.ready', 'app.shown'])
    server('single')
    const answer = globalThis.fetch
    globalThis.fetch = (input, init) =>
      /\/pages\?/.test(String(input instanceof Request ? input.url : input))
        ? new Promise<Response>(() => {})
        : answer(input, init)
    await start('/s/default')
    await until(() => codeHere() && has('main [data-skeleton]'), 'the page with a list on its way')
    await step(3_000)
    expect(shown()).toBe(0)
    await step(1_100)
    expect(shown()).toBe(1)
    expect(reports()).toEqual([])
  })

  it.each([
    ['', '/', '[data-slot="page-fallback"]'],
    [' on the sign-in page', '/login', '[data-carry="waiting"]'],
  ])('waits for words while there is nothing but pale bars%s', async (_where, path, wait) => {
    inApp(['app.ready', 'app.shown'])
    globalThis.fetch = () => new Promise<Response>(() => {})
    await start(path)
    await until(() => has(wait) && codeHere(), 'the wait')
    await step(4_300)
    expect(has(wait)).toBe(true)
    expect(shown()).toBe(0)
    // Before the app takes its launch screen away by itself.
    await step(2_000)
    expect(document.querySelector('[data-connection="loading"] button')).not.toBeNull()
    expect(shown()).toBe(1)
  })

  it('is said where the app is broken, for the words that say so', async () => {
    inApp(['app.ready', 'app.shown'])
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.doMock('@/lib/time', async (original) => ({
      ...(await original<typeof import('@/lib/time')>()),
      relativeTime: () => {
        throw new Error('broken row')
      },
    }))
    server('single')
    await start('/s/default')
    await until(() => text().includes('broken row') || has('[data-slot="crash"]'), 'the error')
    await painted()
    expect(shown()).toBe(1)
    expect(reports()).toEqual([])
  })
})

describe('app.ready', () => {
  it('is said once when the app is on the screen, and not again after moving on', async () => {
    inApp()
    server('accounts')
    await signIn()
    await start('/')
    await until(() => window.location.pathname.startsWith('/s/') && !has('[data-slot="page-fallback"]'), 'home')
    await reported()
    await go('/todos')
    await painted()
    expect(reports()).toEqual([{ name: 'app.ready', payload: undefined }])
  })

  it('is said on the sign-in page', async () => {
    inApp()
    server('accounts')
    await start('/login')
    await until(() => has('input'), 'the form')
    await reported()
  })

  it('is said when the server cannot be reached and the app says so', async () => {
    inApp()
    globalThis.fetch = () => Promise.reject(new TypeError('Failed to fetch'))
    await start('/')
    for (let i = 0; i < 100 && !has('[data-slot="error-state"]'); i++) await step(100)
    await painted()
    expect(text()).toContain(t.list.retry)
    expect(reports()).toHaveLength(1)
  })

  it('is said after ten seconds for the home page while one of its lists is still awaited', async () => {
    inApp()
    server('single')
    const answer = globalThis.fetch
    globalThis.fetch = (input, init) =>
      /\/pages\?/.test(String(input instanceof Request ? input.url : input))
        ? new Promise<Response>(() => {})
        : answer(input, init)
    await start('/s/default')
    await until(() => codeHere() && has('main [data-skeleton]'), 'the page with a list on its way')
    await step(9_000)
    expect(reports()).toEqual([])
    await step(1_100)
    expect(has('main [data-skeleton]')).toBe(true)
    expect(reports()).toHaveLength(1)
  })

  // Answers that come half a second late, on the clock of the tests.
  const late = (asked: RegExp) => {
    const answer = globalThis.fetch
    globalThis.fetch = async (input, init) => {
      if (asked.test(String(input instanceof Request ? input.url : input)))
        await new Promise((done) => setTimeout(done, 500))
      return answer(input, init)
    }
  }
  const aPage = async () => {
    const found = await globalThis.fetch('/api/spaces/default/pages?recursive=true&limit=1')
    return ((await found.json()) as { items: { id: string }[] }).items[0].id
  }

  it('is not said where the rows of the home page throw once their list has come', async () => {
    inApp()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.doMock('@/lib/time', async (original) => ({
      ...(await original<typeof import('@/lib/time')>()),
      relativeTime: () => {
        throw new Error('broken row')
      },
    }))
    server('single')
    late(/\/pages\?/)
    await start('/s/default')
    await until(() => codeHere() && has('main [data-skeleton]'), 'the page with its lists on their way')
    await painted()
    await step(500)
    await until(() => text().includes('broken row'), 'the error')
    await step(20_000)
    expect(reports()).toEqual([])
  })

  it('is not said where the editor throws once its page has come', async () => {
    inApp()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.doMock('@/components/editor/EditorSession', async (original) => ({
      ...(await original<typeof import('@/components/editor/EditorSession')>()),
      EditorSession: () => {
        throw new Error('broken editor')
      },
    }))
    server('single')
    const id = await aPage()
    late(new RegExp(`/pages/${id}(\\?|$)`))
    await start(`/s/default/p/${id}`)
    await until(() => codeHere() && has('main [data-skeleton]'), 'the shape of the page')
    await painted()
    await step(500)
    await until(() => text().includes('broken editor'), 'the error')
    await step(20_000)
    expect(reports()).toEqual([])
  })

  it('is not said where the panel beside a list shows that its page threw', async () => {
    inApp()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.doMock('@/components/editor/EditorSession', async (original) => ({
      ...(await original<typeof import('@/components/editor/EditorSession')>()),
      EditorSession: () => {
        throw new Error('broken editor')
      },
    }))
    server('single')
    const id = await aPage()
    // As wide as a screen with room for the panel: a phone has none.
    window.innerWidth = 1400
    await start(`/s/default/recent?peek=${id}`)
    await until(() => has('[data-slot="peek-error"]'), 'the panel’s error')
    await step(20_000)
    expect(reports()).toEqual([])
  })

  it('is not said where a part asked for once the page has come cannot be loaded', async () => {
    inApp()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.doMock('@/source/SourceEditor', throwing('Failed to fetch dynamically imported module: x'))
    // A reload was tried just before, so the boundary says so.
    sessionStorage.setItem('petalbook.staleChunkReload', String(Date.now()))
    localStorage.setItem('pb.editor.mode', 'source')
    server('single')
    const id = await aPage()
    late(new RegExp(`/pages/${id}(\\?|$)`))
    await start(`/s/default/p/${id}`)
    await until(() => codeHere() && has('main [data-skeleton]'), 'the shape of the page')
    await painted()
    await step(500)
    await until(() => text().includes(t.errors.reloadPage), 'the error')
    await step(20_000)
    expect(reports()).toEqual([])
  })

  it('is not said where the list of a page shows a fault of the interface', async () => {
    inApp()
    server('single')
    vi.doMock('@/api/client', async (original) => {
      const real = await original<typeof import('@/api/client')>()
      return {
        ...real,
        spaceApi: (space: string) => ({
          ...real.spaceApi(space),
          listPages: () => Promise.reject(new TypeError('x is undefined')),
        }),
      }
    })
    await start('/s/default/recent')
    for (let i = 0; i < 200 && !has('main [data-slot="error-state"]'); i++) {
      await act(turn)
      await step(100)
    }
    expect(has('main [data-slot="error-state"]')).toBe(true)
    await step(20_000)
    expect(reports()).toEqual([])
  })

  it('is not said for a page that draws nothing', async () => {
    inApp()
    vi.doMock('@/components/home/HomePage', () => ({ default: () => null }))
    server('single')
    await start('/s/default')
    await until(() => codeHere() && has('main') && !has('[data-slot="page-fallback"], [data-skeleton]'), 'the page')
    await step(20_000)
    expect(reports()).toEqual([])
  })

  it('is not said while the code of a page has not arrived', async () => {
    inApp()
    let arrive = () => {}
    vi.doMock(
      '@/components/home/HomePage',
      () => new Promise((done) => (arrive = () => done({ default: () => createElement('p', null, 'late') }))),
    )
    server('single')
    await start('/s/default')
    await until(() => has('[data-slot="code-wait"] ~ [data-skeleton]'), 'the shape of the page')
    await step(30_000)
    expect(reports()).toEqual([])
    await act(async () => arrive())
    await until(() => text().includes('late'), 'the page')
    await painted()
    expect(reports()).toHaveLength(1)
  })

  it('is not said while the code of the settings has not arrived, over a page that is drawn', async () => {
    inApp()
    vi.doMock('@/components/settings/SettingsRoute', () => new Promise(() => {}))
    server('single')
    await start('/settings')
    // The settings' own wait stays, with no shape; the page behind has its code.
    await until(
      () => has('main h1, main h2') && !has('[data-slot="code-wait"] ~ [data-skeleton], [data-slot="page-fallback"]'),
      'the page behind',
    )
    await step(20_000)
    expect(reports()).toEqual([])
  })

  // The settings are a dialog under `body`, outside the element the app is in.
  const dialog = '[data-slot="settings-dialog"]'
  const spacesAnswer = (answer: () => Promise<Response>) => {
    const rest = globalThis.fetch
    globalThis.fetch = (input, init) =>
      /\/api\/spaces(\?|$)/.test(String(input instanceof Request ? input.url : input)) ? answer() : rest(input, init)
  }
  const json = (status: number, body: unknown) => () =>
    Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))

  it.each([
    ['for a person with no spaces', json(200, { spaces: [] })],
    ['where the list of spaces fails', json(500, { code: 'internal' })],
  ])('is said at once for the settings with nothing behind them, %s', async (_what, answer) => {
    inApp()
    server('accounts')
    await signIn()
    spacesAnswer(answer)
    await start('/settings/profile')
    await until(() => has(`${dialog} nav a`) && codeHere(), 'the settings')
    expect(document.querySelector('#root main')?.textContent?.trim() || '').toBe('')
    // A placeholder that was seen stays for 300 ms (ui/page-gate).
    await step(300)
    await painted()
    expect(reports()).toHaveLength(1)
  })

  it('is said after ten seconds for the settings whose section waits for the list of spaces', async () => {
    inApp()
    server('accounts')
    await signIn()
    spacesAnswer(() => new Promise<Response>(() => {}))
    await start('/settings/profile')
    await until(() => has(`${dialog} [data-skeleton="section"]`) && codeHere(), 'the shape of the section')
    await step(9_000)
    expect(reports()).toEqual([])
    await step(1_100)
    expect(reports()).toHaveLength(1)
  })

  it('is not said while the code of a section of the settings has not arrived', async () => {
    inApp()
    vi.doMock('@/components/settings/TokensPanel', () => new Promise(() => {}))
    server('accounts')
    await signIn()
    await start('/settings/tokens')
    await until(
      () => has(`${dialog} [data-slot="code-wait"]`) && has('#root main h1, #root main h2'),
      'the section waiting over the page',
    )
    await step(20_000)
    expect(reports()).toEqual([])
  })

  // The two screens that say the places a person administers could not be read.
  it.each([
    ['of the gate', '/admin', { username: 'carol', password: 'a-long-password' }],
    ['of an organization in the administration', '/admin/t/0000000000/users', MOCK_ADMIN],
  ])('is not said where the unread screen %s shows a fault, also while it is tried again', async (_what, path, who) => {
    inApp()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    server('accounts')
    await signIn(who)
    const { adminApi } = await import('@/api/admin')
    const asked = vi.spyOn(adminApi, 'scopes').mockRejectedValue(new TypeError('x is undefined'))
    await start(path)
    await until(() => has('[data-slot="error-state"] button'), 'the screen')
    await step(20_000)
    expect(reports()).toEqual([])
    asked.mockImplementation(() => new Promise(() => {}))
    const before = asked.mock.calls.length
    await act(async () => document.querySelector<HTMLElement>('[data-slot="error-state"] button')!.click())
    await until(() => asked.mock.calls.length > before, 'the retry')
    await step(20_000)
    expect(has('[data-slot="error-state"]')).toBe(true)
    expect(reports()).toEqual([])
  })

  it('is said after ten seconds when the first answer does not come', async () => {
    inApp()
    globalThis.fetch = () => new Promise<Response>(() => {})
    await start('/')
    await until(() => has('[data-slot="page-fallback"]'), 'the wait')
    await step(9_000)
    expect(reports()).toEqual([])
    await step(1_100)
    expect(has('[data-slot="page-fallback"]')).toBe(true)
    expect(reports()).toHaveLength(1)
  })

  it.each([
    ['the list of spaces', '/', /\/api\/spaces(\?|$)/, '[data-skeleton="home"]', undefined],
    [
      'who may open the administration',
      '/admin',
      /\/api\/admin\/scopes/,
      '[data-skeleton="admin-frame"]',
      { username: 'carol', password: 'a-long-password' },
    ],
  ])('is said after ten seconds when %s does not come', async (_what, path, asked, wait, who) => {
    inApp()
    server('accounts')
    await signIn(who)
    const answer = globalThis.fetch
    globalThis.fetch = (input, init) =>
      asked.test(String(input instanceof Request ? input.url : input))
        ? new Promise<Response>(() => {})
        : answer(input, init)
    await start(path)
    await until(() => has(wait) && codeHere(), 'the wait')
    await step(9_000)
    expect(reports()).toEqual([])
    await step(1_100)
    expect(has(wait)).toBe(true)
    expect(reports()).toHaveLength(1)
  })

  it('is said after ten seconds when the sign-in page waits for its first answer', async () => {
    inApp()
    globalThis.fetch = () => new Promise<Response>(() => {})
    await start('/login')
    await until(() => has('[data-carry="waiting"]') && !has('[data-slot="code-wait"]'), 'the wait')
    await step(9_000)
    expect(reports()).toEqual([])
    await step(1_100)
    expect(reports()).toHaveLength(1)
  })

  it('is said by an app left in the background for long while it waited for its first answer', async () => {
    inApp()
    globalThis.fetch = () => new Promise<Response>(() => {})
    await start('/')
    await until(() => has('[data-slot="page-fallback"]'), 'the wait')
    await step(2_000)
    // In the background no frames come; on the way back every timer that is overdue runs before the first one does.
    let frames: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((frame) => frames.push(frame))
    await step(70_000)
    for (let i = 0; i < 2; i++) {
      const due = frames
      frames = []
      await act(async () => due.forEach((frame) => frame(performance.now())))
    }
    expect(reports()).toHaveLength(1)
  })

  it('is said in a document that is hidden, where no frames come', async () => {
    inApp()
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 0)
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true })
    server('accounts')
    await start('/login')
    await until(() => has('input'), 'the form')
    await painted()
    expect(reports()).toHaveLength(1)
  })

  it('counts the error of a gate only when it is not a fault of the interface', async () => {
    const { installAppReady } = await import('@/lib/appReady')
    const { ErrorState } = await import('@/components/common')
    const { ApiError } = await import('@/api/client')
    const { createRoot } = await import('react-dom/client')
    for (const [error, times] of [
      [new TypeError('x is undefined'), 0],
      [new ApiError(0, 'network', 'no connection'), 1],
    ] as const) {
      inApp()
      const el = document.body.appendChild(document.createElement('div'))
      installAppReady(el)
      const shown = createRoot(el)
      await act(async () => shown.render(createElement(ErrorState, { message: error.message, error })))
      await painted()
      expect(reports()).toHaveLength(times)
      // The first one never reports and goes on looking: nothing of it is left to be seen.
      await act(async () => shown.unmount())
      el.remove()
      shell!.remove()
    }
  })

  it('is not said where the sign-in page shows a fault of the interface', async () => {
    inApp()
    server('accounts')
    const { api } = await import('@/api/client')
    vi.spyOn(api, 'providers').mockRejectedValue(new TypeError('x is undefined'))
    await start('/login')
    await until(() => has('[data-slot="error-state"]'), 'the error')
    await step(20_000)
    expect(reports()).toEqual([])
  })

  it('is said where the sign-in page cannot reach the server for the ways to sign in', async () => {
    inApp()
    server('accounts')
    const answer = globalThis.fetch
    globalThis.fetch = (input, init) =>
      /\/auth\/providers/.test(String(input instanceof Request ? input.url : input))
        ? Promise.reject(new TypeError('Failed to fetch'))
        : answer(input, init)
    await start('/login')
    for (let i = 0; i < 400 && !has('[data-slot="error-state"]'); i++) {
      await act(turn)
      await step(100)
    }
    expect(has('[data-slot="error-state"]')).toBe(true)
    await reported()
  })

  it('is not said where a page that threw is', async () => {
    inApp()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.doMock('@/components/home/HomePage', throwing('broken page'))
    server('single')
    await start('/s/default')
    await until(() => text().includes('broken page'), 'the error')
    await step(20_000)
    expect(reports()).toEqual([])
  })

  it('is not said where the code of a page could not be loaded', async () => {
    inApp()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.doMock('@/components/home/HomePage', throwing('Failed to fetch dynamically imported module: x'))
    // A reload was tried just before, so the boundary says so.
    sessionStorage.setItem('petalbook.staleChunkReload', String(Date.now()))
    server('single')
    await start('/s/default')
    await until(() => text().includes(t.errors.reloadPage), 'the error')
    await step(20_000)
    expect(reports()).toEqual([])
  })

  it('is not said where a page outside the app threw', async () => {
    inApp()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.doMock('@/pages/auth/LoginPage', throwing('broken sign-in'))
    server('accounts')
    await start('/login')
    await until(() => text().includes('broken sign-in'), 'the error')
    await step(20_000)
    expect(reports()).toEqual([])
  })

  it('is not said to a shell that does not list it', async () => {
    inApp(['theme.set'])
    server('accounts')
    await start('/login')
    await until(() => has('input'), 'the form')
    await step(20_000)
    expect(reports()).toEqual([])
  })

  it('changes nothing in a browser', async () => {
    server('accounts')
    await start('/login')
    await until(() => has('input'), 'the form')
    await step(20_000)
    expect(window).not.toHaveProperty('petalbookShell')
  })
})
