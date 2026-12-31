// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { RouterProvider, useBlocker, type RouteObject } from 'react-router'
import { toast, Toaster } from 'sonner'
import { connection } from '@/api/exchange'
import { t } from '@/i18n'
import { tcn } from '@/i18n/connection'
import * as saves from '@/editor/saveController'
import type { SaveController } from '@/editor/saveController'
import { chunk } from './chunk'
import { createOrgRouter } from './orgAddress'
import { env, installStaleChunkHandler, resetStaleChunkForTests } from './staleChunk'

// A page whose code has not been read, and a server that does not answer: the person stays where they are.

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const gone = () => new TypeError('Failed to fetch dynamically imported module: http://x/assets/Home-1.js')
const pong = () =>
  Promise.resolve(new Response('{}', { status: 200, headers: { 'PetalBook-API': '1', 'PetalBook-Instance': 'one' } }))
const dead = () => Promise.reject(new TypeError('failed'))

let root: Root
let router: ReturnType<typeof createOrgRouter>
let host: HTMLElement
let reads: number
let read: () => Promise<{ default: () => React.ReactNode }>
let answer: () => Promise<Response>
let asked = 0
const reload = vi.fn()
const realReload = env.reload
const online = (on: boolean) => vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(on)
const wait = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))))
// (What is drawn is drawn as each `act` ends.)
async function until(f: () => void) {
  for (let left = 200; left > 0; left--) {
    try {
      return f()
    } catch {
      await wait(20)
    }
  }
  f()
}
const text = () => host.textContent ?? ''
const field = () => host.querySelector<HTMLInputElement>('input')!

async function boot(at = '/list') {
  const Home = chunk(() => {
    reads++
    return read()
  })
  const Edit = () => {
    useBlocker(() => (asked++, false))
    return <input defaultValue="" />
  }
  const routes: RouteObject[] = [
    { path: '/list', element: <p>the list</p> },
    { path: '/edit', element: <Edit /> },
    { path: '/home', element: <Home waiting={<p>the shape</p>} /> },
  ]
  window.history.replaceState(null, '', at)
  router = createOrgRouter(routes, (path) => (path === '/home' ? Home : null))
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  await act(async () =>
    root.render(
      <>
        <RouterProvider router={router} />
        <Toaster />
      </>,
    ),
  )
}

beforeEach(() => {
  resetStaleChunkForTests()
  sessionStorage.clear()
  reads = asked = 0
  reload.mockClear()
  env.reload = reload
  read = () => Promise.resolve({ default: () => <p>the home page</p> })
  answer = pong
  connection.heard('one', 10)
  vi.stubGlobal('fetch', () => answer())
})
afterEach(async () => {
  await act(async () => void toast.dismiss())
  // A message that closes has a timer of 200 ms, which outlives the page.
  await wait(250)
  await act(async () => {
    root.unmount()
    router.dispose()
    connection.heard('one', 10)
  })
  host.remove()
  env.reload = realReload
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('a page whose code cannot be read', () => {
  it.each([
    ['nothing was written', null, false],
    ['what was written is on this device', true, true],
    ['what was written could not be kept on this device', false, false],
  ])('says that the text is on this device only when it is: %s', async (_, kept, said) => {
    const editor = {
      hasUnsaved: () => kept !== null,
      persistNow: vi.fn(),
      get keptHere() {
        return kept !== null && editor.persistNow.mock.calls.length > 0 && kept
      },
    }
    vi.spyOn(saves, 'unsavedEditors').mockReturnValue(kept === null ? [] : [editor as unknown as SaveController])
    await boot('/edit')
    online(false)
    answer = dead
    read = () => Promise.reject(gone())
    await act(async () => void router.navigate('/home'))
    await until(() => expect(text()).toContain(tcn.unread.title))
    if (said) expect(text()).toContain(tcn.unread.kept)
    else expect(text()).not.toContain(tcn.unread.kept)
  })

  it('is not gone to while the system is offline: what was typed, the address and the history stay', async () => {
    await boot()
    await act(async () => void (await router.navigate('/edit')))
    field().value = 'typed'
    const length = window.history.length
    online(false)
    answer = dead
    read = () => Promise.reject(gone())
    await act(async () => void router.navigate('/home'))
    await until(() => expect(text()).toContain(tcn.unread.title))
    expect(field().value).toBe('typed')
    expect(window.location.pathname).toBe('/edit')
    expect(window.history.length).toBe(length)
    expect(asked).toBe(0)
    expect(reload).not.toHaveBeenCalled()
  })

  it('is not gone to when the server stops answering without a word from the system', async () => {
    await boot()
    await act(async () => void (await router.navigate('/edit')))
    field().value = 'typed'
    await wait(1100)
    answer = dead
    await act(async () => void router.navigate('/home'))
    await until(() => expect(text()).toContain(tcn.unread.title))
    expect(field().value).toBe('typed')
    expect(window.location.pathname).toBe('/edit')
    // Nothing was asked for that could hang for as long as the page lives.
    expect(reads).toBe(0)
  })

  it('Back, which has moved already, is undone, and Forward and Back lead where they did', async () => {
    // The first page's code is still on its way.
    read = () => new Promise(() => {})
    await boot('/home')
    await act(async () => void (await router.navigate('/edit')))
    await act(async () => void (await router.navigate('/list')))
    online(false)
    answer = dead
    read = () => Promise.reject(gone())
    await act(async () => window.history.back())
    await until(() => expect(field()).not.toBeNull())
    field().value = 'typed'
    await act(async () => window.history.back())
    await until(() => expect(text()).toContain(tcn.unread.title))
    await until(() => expect(window.location.pathname).toBe('/edit'))
    expect(field().value).toBe('typed')
    expect(router.state.location.pathname).toBe('/edit')
    await act(async () => window.history.forward())
    await until(() => expect(text()).toContain('the list'))
    await act(async () => window.history.back())
    await until(() => expect(field()).not.toBeNull())
  })

  it('a move between two entries of the same place in the history is a move', async () => {
    await boot()
    await act(async () => {
      const state = { ...window.history.state, key: 'other' }
      window.history.pushState(state, '', '/home')
      window.dispatchEvent(new PopStateEvent('popstate', { state }))
    })
    await until(() => expect(text()).toContain('the home page'))
  })

  it('is offered once the connection is back, and gone to by a press only', async () => {
    await boot()
    await act(async () => void (await router.navigate('/edit')))
    online(false)
    answer = dead
    read = () => Promise.reject(gone())
    await act(async () => void router.navigate('/home'))
    await until(() => expect(text()).toContain(tcn.unread.title))
    await until(() => expect(connection.state()).toBe('away'))
    online(true)
    answer = pong
    read = () => Promise.resolve({ default: () => <p>the home page</p> })
    await act(async () => connection.heard('one', 10))
    await until(() => expect(text()).toContain(tcn.unread.back))
    expect(window.location.pathname).toBe('/edit')
    const open = [...host.querySelectorAll('button')].find((b) => b.textContent === tcn.unread.open)!
    await act(async () => open.click())
    await until(() => expect(text()).toContain('the home page'))
    expect(window.location.pathname).toBe('/home')
  })

  it('is gone to at once when the server was just heard, with its shape', async () => {
    await boot()
    connection.heard('one', 10)
    let arrive!: () => void
    read = () => new Promise((r) => (arrive = () => r({ default: () => <p>the home page</p> })))
    await act(async () => void router.navigate('/home'))
    expect(text()).toContain('the shape')
    await act(async () => arrive())
    expect(text()).toContain('the home page')
  })

  it('is gone to offline when the browser still has its code', async () => {
    await boot()
    online(false)
    answer = dead
    await act(async () => void router.navigate('/home'))
    await until(() => expect(text()).toContain('the home page'))
  })

  it('is gone to when the browser says it is offline and the server answers, also with the file of an old build gone', async () => {
    installStaleChunkHandler()
    await boot()
    await wait(1100)
    online(false)
    answer = async () => {
      await new Promise((r) => setTimeout(r, 100))
      return pong()
    }
    read = () => Promise.reject(gone())
    await act(async () => void router.navigate('/home'))
    await until(() => expect(reload).toHaveBeenCalledTimes(1))
    expect(window.location.pathname).toBe('/home')
    expect(text()).not.toContain(tcn.unread.title)
  })

  it('in an app the code is in the package: nothing is asked and nothing is held', async () => {
    vi.stubGlobal('petalbookShell', { bridge: 1, platform: 'ios', calls: [], events: [], call: vi.fn(), on: vi.fn() })
    await boot()
    online(false)
    answer = dead
    await act(async () => void router.navigate('/home'))
    expect(text()).toContain('the home page')
  })
})

describe('code that is asked for in the page and gets no answer', () => {
  it('says so in its place, never reloads the page, and is read again when the connection is back', async () => {
    installStaleChunkHandler()
    await boot()
    connection.heard('one', 10)
    const failing = () => {
      const error = gone()
      const event = Object.assign(new Event('vite:preloadError', { cancelable: true }), { payload: error })
      window.dispatchEvent(event)
      return event.defaultPrevented ? Promise.resolve(undefined as never) : Promise.reject(error)
    }
    read = failing
    answer = dead
    await act(async () => void router.navigate('/home'))
    await until(() => expect(text()).toContain(tcn.reach.none.title))
    expect(text()).toContain(t.list.retry)
    expect(reload).not.toHaveBeenCalled()
    read = () => Promise.resolve({ default: () => <p>the home page</p> })
    answer = pong
    await act(async () => connection.heard('one', 10))
    await until(() => expect(text()).toContain('the home page'))
    expect(reload).not.toHaveBeenCalled()
  })
})
