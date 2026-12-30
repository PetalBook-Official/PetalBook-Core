// @vitest-environment jsdom
import { act } from 'react'
import type { Editor } from '@tiptap/core'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Page, SpaceInfo } from '@/api/types'
import { DEMO_MEMBER, MOCK_ADMIN } from '@/api/fixtures/data/people'
import { fixtureFetch } from '@/api/fixtures/fetch'
import { createFixtureServer, type FixtureServer } from '@/api/fixtures/server'
import { onboardingKey } from '@/lib/onboarding'
import { badWire } from '@/testing/badWire'
import { endConnections, watchConnection } from '@/testing/endedConnection'
import { fakeEngine, type FakeEngine } from '@/testing/fakeEngine'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { click, installDomShims, settle } from '@/testing/harness'
import { memoryChanges } from '@/testing/memoryChanges'
import { memoryShelf } from '@/testing/memoryShelf'
import { ours } from '@/testing/ours'
import { setWidth } from '@/testing/phoneApp'
import { t } from '@/i18n'
import { tcn } from '@/i18n/connection'
import { tnav } from '@/i18n/nav'
import { onButton } from '@/i18n/menuWords'

// An app opens with what is on the device, and never waits for the server (docs/design/apps.md §9.5).

beforeAll(installDomShims)

const real = globalThis.fetch
let fx: FixtureServer
let net: ReturnType<typeof badWire>
let shelf: ReturnType<typeof memoryShelf>
let shell: FakeShell | null
let root: Root | undefined
let host: HTMLElement

const nap = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))))
const text = () => document.body.textContent ?? ''
const at = () => window.location.pathname
const main = () => fx.data.spaces[0].info.id
const me = () => fx.data.auth.users.find((u) => u.username === MOCK_ADMIN.username)!
const calls = (path: RegExp) => net.asked.filter((a) => path.test(a.path)).length

beforeEach(() => {
  localStorage.clear()
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  shelf = memoryShelf()
  shell = installFakeShell({ platform: 'ios', calls: ['theme.set'] })
  fx = createFixtureServer({ now: () => Date.now(), mode: 'accounts' })
  const served = fixtureFetch(fx)
  net = badWire(async (input, init) => {
    const nobody = fx.data.auth.signedIn === null && !/\/api\/(session|login|logout|ping)/.test(String(input))
    return nobody ? ours(JSON.stringify({ error: 'unauthenticated' }), { status: 401 }) : served(input, init)
  })
  globalThis.fetch = net.wire
  for (const u of fx.data.auth.users) localStorage.setItem(onboardingKey(u.id), JSON.stringify({ state: 'done' }))
})
afterEach(async () => {
  net.clear()
  await stop()
  shell?.remove()
  globalThis.fetch = real
  window.history.replaceState(null, '', '/')
})

const signIn = (who: { username: string; password: string } = MOCK_ADMIN) =>
  globalThis.fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: who.username, password: who.password }),
  })

async function start(path = '/') {
  vi.resetModules()
  window.history.pushState({}, '', path)
  net.asked.length = 0
  const { pace } = await import('@/lib/connection')
  Object.assign(pace, { background: 0, between: 0 })
  watchConnection((await import('@/api/exchange')).connection)
  const answers = await import('@/lib/lastAnswers')
  answers.useShelf(shelf)
  answers.pacing.settle = 20
  const { default: App, queryClient } = await import('@/App')
  await answers.startFromDevice(queryClient)
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root!.render(<App />))
}
async function stop() {
  if (!root) return
  await nap(60)
  await act(async () => root!.unmount())
  // An app that was ended writes nothing more.
  ;(await import('@/lib/lastAnswers')).useShelf(null)
  // Nor does it find the server again: React Query is not loaded anew with the app, and its one focusManager would have
  // the next app read everything once more.
  endConnections()
  host.remove()
  document.body.innerHTML = ''
  root = undefined
}

const TITLE = '设备上的页面'
const long = Array.from({ length: 200 }, (_, i) => `第 ${i} 段，说明一件事。`).join('\n\n')
function addPage(body = `${long}\n\n最后一段\n`, title = TITLE): string {
  return (fx.on(main())('POST', '/pages', { folder: '', meta: { title }, body }).body as Page).id
}
const pageAt = (id: string) => `/s/${main()}/p/${id}`
const editor = () => document.querySelector('.tiptap.pb-prose')
const keptPage = () => document.querySelector('[data-slot="kept-page"]')
const home = () => settle(() => text().includes(TITLE), 'the home page', 750)

// A first visit with a connection, that opens a page and is closed.
async function visited(): Promise<string> {
  await signIn()
  const id = addPage()
  await start(`/s/${main()}`)
  await home()
  await click(document.querySelector(`main a[href$="/p/${id}"]`))
  await settle(() => editor() !== null, 'the page', 750)
  await settle(() => [...shelf.rows.values()].some((r) => r.kind === 'page'), 'the page kept', 200)
  await stop()
  return id
}
const nothingWaits = () => {
  expect(document.querySelector('[data-slot="error-state"]')).toBeNull()
  expect(document.querySelector('[data-slot="page-fallback"]')).toBeNull()
  expect(document.querySelector('[data-skeleton="home"]')).toBeNull()
}

describe('a start with something on the device', () => {
  it('shows the space at once while the server says nothing', async () => {
    await visited()
    net.fault(/./, { kind: 'hang' })
    await start('/')
    expect(at()).toBe(`/s/${main()}`)
    await nap(50)
    expect(text()).toContain(TITLE)
    expect(text()).toContain(fx.data.spaces[0].info.name)
    nothingWaits()
  }, 40_000)

  // The app was not with the server for so long.
  const age = (days: number) =>
    shelf.rows.forEach((r) => {
      r.used -= days * 86_400_000
      r.at -= days * 86_400_000
    })

  it.each([31, 400])(
    'opens without a connection %i days after the server was last seen',
    async (days) => {
      const id = await visited()
      age(days)
      const had = [...shelf.rows.keys()].sort()
      net.fault(/./, { kind: 'reset' })
      await start('/')
      expect(at()).toBe(`/s/${main()}`)
      await home()
      expect(text()).toContain(fx.data.spaces[0].info.name)
      nothingWaits()
      // Nor does that start take anything from the next one.
      await nap(100)
      expect([...shelf.rows.keys()].sort()).toEqual(had)
      await stop()
      await start(pageAt(id))
      await settle(() => editor() !== null, 'the page', 750)
      expect(editor()!.textContent).toContain('最后一段')
    },
    60_000,
  )

  it('after that long, a sign-in the server ended still takes everything away', async () => {
    await visited()
    age(400)
    fx.data.auth.signedIn = null
    await start('/')
    await settle(() => at() === '/login', 'the sign-in page', 750)
    await settle(() => shelf.rows.size === 0, 'nothing kept', 200)
  }, 40_000)

  it('what every start needs stays, also when pages take all the room', async () => {
    await visited()
    for (const r of shelf.rows.values()) r.used -= 86_400_000
    const needed = [...shelf.rows.keys()].filter((k) => k.endsWith('|session') || /\|\|\["(spaces|settings)"/.test(k))
    expect(needed).toHaveLength(3)
    for (let i = 0; i < 12; i++) {
      const key = `${me().id}|t||${main()}|["space","${main()}","seen","FILL${i}"]`
      shelf.rows.set(key, { key, kind: 'page', json: '{}', at: Date.now(), used: Date.now() + i, bytes: 5 << 20 })
    }
    const { roomForAnswers } = await import('@/lib/lastAnswers')
    await roomForAnswers(shelf, me().id)
    for (const key of needed) expect(shelf.rows.has(key)).toBe(true)
  }, 40_000)

  it('without a connection nothing takes the place of what is there', async () => {
    await visited()
    net.fault(/./, { kind: 'reset' })
    await start('/')
    await settle(() => document.querySelector('[data-slot="offline-bar"]') !== null, 'the bar', 750)
    await nap(300)
    expect(text()).toContain(TITLE)
    nothingWaits()
  }, 40_000)

  it('takes what the server says in its place, each asked for once', async () => {
    const id = await visited()
    const page = fx.on(main())('GET', `/pages/${id}`).body as Page
    fx.on(main())('PUT', `/pages/${id}`, { baseRev: page.rev, meta: { ...page.meta, title: '新的名称' }, body: 'x\n' })
    // The app was closed for an hour.
    for (const row of shelf.rows.values()) row.at -= 3_600_000
    await start('/')
    await settle(() => text().includes('新的名称'), 'the new name', 750)
    expect(text()).not.toContain(TITLE)
    expect(calls(/^\/api\/session$/)).toBe(1)
    expect(calls(/^\/api\/spaces$/)).toBe(1)
  }, 40_000)

  it('a browser keeps nothing', async () => {
    shell!.remove()
    shell = null
    await signIn()
    addPage()
    await start(`/s/${main()}`)
    await home()
    await nap(100)
    expect(shelf.rows.size).toBe(0)
  }, 40_000)
})

// "Me" on a phone, whose list of spaces is the one the capsule has.
describe('the spaces on “Me” without a connection', () => {
  let realMedia: typeof window.matchMedia
  beforeEach(() => {
    realMedia = window.matchMedia
    setWidth(390, true)
  })
  afterEach(() => {
    window.matchMedia = realMedia
    vi.unstubAllGlobals()
  })
  const page = () => document.querySelector('[data-slot="me-page"]')
  const section = () =>
    [...(page()?.querySelectorAll('section') ?? [])].find(
      (s) => s.querySelector('h2')?.textContent === t.spaces.section,
    )
  const names = () => fx.data.spaces.map((s) => s.info.name)
  const shownThere = () => names().every((n) => section()?.textContent?.includes(n))
  const enter = (id: string) => click(document.querySelector(`[data-nav="${id}"]`))
  const LIST = /\/api\/spaces$/

  it('are those of the last answer, after a start and when the connection goes while the app is open', async () => {
    await visited()
    net.fault(/./, { kind: 'reset' })
    await start('/me')
    await settle(shownThere, 'the spaces', 750)
    await stop()
    net.clear()
    await start(`/s/${main()}`)
    await home()
    net.fault(/./, { kind: 'reset' })
    await enter('me')
    await settle(shownThere, 'the spaces', 750)
  }, 60_000)

  it('are waited for while the list is on its way', async () => {
    await signIn()
    net.fault(LIST, { kind: 'hang' })
    await start('/me')
    await settle(() => section() !== undefined, 'the section', 750)
    expect(section()!.querySelector('[data-placeholder]')).not.toBeNull()
    expect(section()!.textContent).not.toContain(onButton(t.spaces.new))
  }, 40_000)

  it('are not said to be none where no list ever came, and come with another try', async () => {
    await signIn()
    net.fault(LIST, { kind: 'reset' })
    await start('/me')
    await settle(() => !!section()?.querySelector('[data-slot="error-state"]'), 'why', 750)
    expect(section()!.textContent).not.toContain(onButton(t.spaces.new))
    // Nor does New, in the bar.
    await enter('new')
    await nap(100)
    expect(text()).not.toContain(tnav.noSpace)
    net.clear()
    await click(section()!.querySelector('[data-slot="error-state"] button'))
    await settle(shownThere, 'the spaces', 750)
    expect(section()!.textContent).toContain(onButton(t.spaces.new))
  }, 40_000)
})

describe('whose it is', () => {
  it('a session that is refused after such a start leads to the sign-in page, and takes everything away', async () => {
    await visited()
    fx.data.auth.signedIn = null
    await start('/')
    await settle(() => at() === '/login', 'the sign-in page', 750)
    expect(text()).not.toContain(TITLE)
    await settle(() => shelf.rows.size === 0, 'nothing kept', 200)
  }, 40_000)

  it('another person who signed in sees nothing of the one before', async () => {
    await visited()
    fx.data.auth.users.push(structuredClone(DEMO_MEMBER))
    expect((await signIn(DEMO_MEMBER)).status).toBe(200)
    // Nothing but who it is gets an answer, so all that is on the page is the device's.
    net.fault(/^\/api\/(?!session$)/, { kind: 'hang' })
    await start('/')
    await settle(() => calls(/^\/api\/session$/) > 0 && !text().includes(TITLE), 'the other person', 750)
    await settle(() => [...shelf.rows.keys()].join() === `${DEMO_MEMBER.id}|session`, 'their session alone', 200)
    expect(text()).not.toContain(TITLE)
  }, 40_000)

  it('nothing is shown where the device says that nobody, or somebody else, is signed in', async () => {
    await visited()
    for (const mark of ['', 'somebody']) {
      localStorage.setItem('pb.signedIn', mark)
      net.fault(/./, { kind: 'reset' })
      await start('/')
      await nap(100)
      expect(text()).not.toContain(TITLE)
      expect(shelf.rows.size).toBe(0)
      await stop()
      net.clear()
    }
  }, 40_000)

  // The app was ended in a sign-out, after the shell had cleared this and before the page could empty the mark.
  it('nothing is shown for a mark that a sign-out left, once what was kept is gone', async () => {
    const id = await visited()
    const draft = `pb.draft.${[me().id, 'elsewhere', '01FZ'].join('/')}`
    localStorage.setItem(draft, '{"kept":true}')
    fx.data.auth.signedIn = null
    await shelf.clear()
    expect(localStorage.getItem('pb.signedIn')).toBe(me().id)
    for (const path of ['/', pageAt(id)]) {
      net.fault(/./, { kind: 'reset' })
      await start(path)
      await nap(100)
      expect(text()).not.toContain(TITLE)
      expect(text()).not.toContain(fx.data.spaces[0].info.name)
      expect(text()).not.toContain('最后一段')
      expect(localStorage.getItem(draft)).toBe('{"kept":true}')
      await stop()
      net.clear()
    }
  }, 40_000)

  it('signing out takes it away', async () => {
    await visited()
    await start('/')
    await home()
    const { api } = await import('@/api/client')
    const { applySession } = await import('@/api/hooks')
    const { queryClient } = await import('@/App')
    await act(async () => {
      await api.logout(false)
      applySession(queryClient, null)
    })
    await nap(100)
    expect(shelf.rows.size).toBe(0)
  }, 40_000)

  it('texts that were not sent have no part in it', async () => {
    await visited()
    const draft = `pb.draft.${[me().id, 'elsewhere', '01FZ'].join('/')}`
    localStorage.setItem(draft, '{"kept":true}')
    await shelf.clear()
    fx.data.auth.signedIn = null
    await start('/')
    await settle(() => at() === '/login', 'the sign-in page', 750)
    expect(localStorage.getItem(draft)).toBe('{"kept":true}')
  }, 40_000)
})

describe('a page opened before', () => {
  it('is there to read, whole, and cannot be written on while the server may still answer', async () => {
    const id = await visited()
    net.fault(/./, { kind: 'hang' })
    await start(pageAt(id))
    await settle(() => keptPage() !== null, 'the page', 750)
    expect(keptPage()!.textContent).toContain(TITLE)
    expect(keptPage()!.textContent).toContain('最后一段')
    expect(document.querySelector('[contenteditable="true"]')).toBeNull()
    // What is typed there would go nowhere.
    const fields = [...keptPage()!.querySelectorAll('input, textarea, button')]
    expect(fields.filter((el) => !el.closest('[inert]'))).toEqual([])
    await settle(() => text().includes(tcn.kept.asking), 'that it is asked for', 200)
    await nap(300)
    nothingWaits()
  }, 40_000)

  it('shows while the server says nothing, and becomes the page once it answers', async () => {
    const id = await visited()
    let answer = () => {}
    const until = new Promise<void>((done) => (answer = done))
    const wire = globalThis.fetch
    globalThis.fetch = async (i, init) => {
      if (String(i).endsWith(`/pages/${id}`)) await until
      return wire(i, init)
    }
    await start(pageAt(id))
    await settle(() => keptPage() !== null, 'the page', 750)
    expect(text()).toContain(tcn.kept.asking)
    await act(async () => answer())
    await settle(() => editor() !== null, 'the editor', 750)
    expect(keptPage()).toBeNull()
    expect(text()).not.toContain(tcn.kept.asking)
    globalThis.fetch = wire
  }, 40_000)

  it('its line stands under the bar of the page, and stays there with the editor', async () => {
    const id = await visited()
    net.fault(/./, { kind: 'reset' })
    await start(pageAt(id))
    const line = () => document.querySelector('[data-slot="under-bar"]')
    const plain = () => /这是此设备上 .+ 的版本。$/.test(line()?.textContent ?? '')
    await settle(plain, 'the line', 750)
    await settle(() => editor() !== null, 'the page to write on', 750)
    const bar = () => document.querySelector('header')!
    expect(bar().compareDocumentPosition(line()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const before = line()
    net.clear()
    const { connection } = await import('@/api/exchange')
    await act(async () => connection.check(true))
    expect(line()).toBe(before)
    await settle(() => !line()?.textContent, 'the line gone', 200)
  }, 40_000)

  it('one never opened says that it is not on this device', async () => {
    await visited()
    const id = addPage('nothing', '没有打开过')
    net.fault(/./, { kind: 'reset' })
    await start(pageAt(id))
    await settle(() => text().includes(tcn.under.page.title), 'the notice', 750)
    expect(keptPage()).toBeNull()
  }, 40_000)

  // A text of the page `id` that the server does not have: its title, on the page as it was read.
  function titleTyped(id: string, more: object = {}) {
    const row = [...shelf.rows.values()].find((r) => r.kind === 'page' && r.key.includes(id))!
    const ref = [me().id, main(), id].join('/')
    const fields = { title: '新的标题', subtitle: '', source: [], tags: [] }
    const draft = {
      v: 1,
      id: ref,
      baseRev: (JSON.parse(row.json) as Page).rev,
      fields,
      savedAt: Date.now(),
      token: 'x',
    }
    localStorage.setItem(`pb.draft.${ref}`, JSON.stringify({ ...draft, ...more }))
    return row
  }
  // Pages opened after it take all the room there is.
  const fill = () => {
    for (let i = 0; i < 12; i++) {
      const key = `${me().id}|t||${main()}|["space","${main()}","seen","FILL${i}"]`
      shelf.rows.set(key, {
        key,
        kind: 'page',
        json: '{}',
        at: Date.now(),
        used: Date.now() + 1000 + i,
        bytes: 5 << 20,
      })
    }
  }
  const there = (id: string) => [...shelf.rows.values()].some((r) => r.kind === 'page' && r.key.includes(id))

  it.each(['no room', 'not used for long'])(
    'stays while a text of it was not sent: %s',
    async (why) => {
      const id = await visited()
      const row = titleTyped(id)
      if (why === 'no room') fill()
      else row.used -= 31 * 86_400_000
      net.fault(/./, { kind: 'reset' })
      await start(pageAt(id))
      await settle(() => editor() !== null, 'the page', 750)
      expect(editor()!.textContent).toContain('最后一段')
      // The others keep to the limit.
      if (why === 'no room') expect([...shelf.rows.keys()].filter((k) => k.includes('FILL')).length).toBeLessThan(11)
    },
    40_000,
  )

  it.each(['source.', 'source.old.'])(
    'stays while source text of it is kept here: %s',
    async (kind) => {
      const id = await visited()
      const raw = { rev: 'r', text: '---\nbad' }
      localStorage.setItem(
        `pb.${kind}${[me().id, main(), id].join('/')}`,
        JSON.stringify(kind === 'source.' ? raw : [raw]),
      )
      fill()
      net.fault(/./, { kind: 'reset' })
      await start('/')
      await nap(100)
      expect(there(id)).toBe(true)
    },
    40_000,
  )

  it('goes when it was of no use in the 30 days before the server was last seen', async () => {
    const id = await visited()
    const row = [...shelf.rows.values()].find((r) => r.kind === 'page')!
    row.used -= 31 * 86_400_000
    net.fault(/./, { kind: 'reset' })
    await start('/')
    await settle(() => !there(id), 'the page gone', 200)
  }, 40_000)

  it('goes for want of room once the server has the text', async () => {
    const id = await visited()
    titleTyped(id, { confirmed: 'v1' })
    fill()
    net.fault(/./, { kind: 'reset' })
    await start('/')
    await settle(() => !there(id), 'the page gone', 200)
  }, 40_000)

  it('nothing goes while it is not known what was not sent', async () => {
    const id = await visited()
    fill()
    const lasting = await import('@/lib/lastingStorage')
    const known = vi.spyOn(lasting, 'lastingStorage').mockReturnValue(null)
    const { roomForAnswers } = await import('@/lib/lastAnswers')
    await roomForAnswers(shelf, me().id)
    expect(there(id)).toBe(true)
    known.mockRestore()
    // What the storage lost with the last end is not put back yet.
    lasting.setChangeTable(memoryChanges())
    await roomForAnswers(shelf, me().id)
    expect(there(id)).toBe(true)
    lasting.setChangeTable(null)
    await roomForAnswers(shelf, me().id)
    expect(there(id)).toBe(false)
  }, 40_000)

  // By hand, on Settings, Storage: the same rule as for the limits.
  const answers = () => import('@/lib/lastAnswers')

  it('cleared by hand, the pages go, what a start needs stays, and the app opens without a connection', async () => {
    const id = await visited()
    await start('/')
    await home()
    const { clearPages, sizeOfPages } = await answers()
    const had = await sizeOfPages()
    expect(had.bytes).toBeGreaterThan(0)
    expect(had.removable).toBe(had.bytes)
    const frames = [...shelf.rows.values()].filter((r) => r.kind === 'frame').length
    expect(await clearPages()).toBe(had.bytes)
    expect(there(id)).toBe(false)
    expect([...shelf.rows.values()].filter((r) => r.kind === 'frame').length).toBeGreaterThanOrEqual(frames)
    expect(await sizeOfPages()).toEqual({ bytes: 0, removable: 0 })
    await stop()
    net.fault(/./, { kind: 'reset' })
    await start('/')
    expect(at()).toBe(`/s/${main()}`)
    await home()
    nothingWaits()
  }, 40_000)

  it('cleared by hand, a page with a text that was not sent stays', async () => {
    const id = await visited()
    titleTyped(id)
    await start('/')
    await home()
    const { clearPages, sizeOfPages } = await answers()
    const had = await sizeOfPages()
    expect(had.bytes).toBeGreaterThan(0)
    expect(had.removable).toBe(0)
    expect(await clearPages()).toBe(0)
    expect(there(id)).toBe(true)
  }, 40_000)

  it('lets a page go after the time chosen on this device, and never with “never”', async () => {
    const id = await visited()
    await start('/')
    await home()
    const { keepPagesFor, pageDays, sizeOfPages } = await answers()
    expect(pageDays()).toBe(30)
    // Opened long ago.
    for (const row of shelf.rows.values()) if (row.kind !== 'frame') row.used -= 40 * 86_400_000
    expect(await keepPagesFor(0)).toBe(0)
    expect(there(id)).toBe(true)
    const had = (await sizeOfPages()).bytes
    expect(await keepPagesFor(7)).toBe(had)
    expect(there(id)).toBe(false)
    expect(pageDays()).toBe(7)
  }, 40_000)

  it('cleared by hand, nothing goes while it is not known what was not sent', async () => {
    const id = await visited()
    await start('/')
    await home()
    const lasting = await import('@/lib/lastingStorage')
    const unknown = vi.spyOn(lasting, 'isRestored').mockReturnValue(false)
    const { clearPages, sizeOfPages } = await answers()
    expect((await sizeOfPages()).removable).toBe(0)
    expect(await clearPages()).toBeNull()
    expect(there(id)).toBe(true)
    unknown.mockRestore()
  }, 40_000)

  it('goes when the server says that it is gone', async () => {
    const id = await visited()
    fx.on(main())('DELETE', `/pages/${id}`)
    await start(pageAt(id))
    await settle(() => text().includes(t.editor.notFound), 'not found', 750)
    await settle(() => ![...shelf.rows.values()].some((r) => r.kind === 'page'), 'the page gone', 200)
  }, 40_000)
})

describe('what is not kept', () => {
  it('a space whose access went, with all that was read in it', async () => {
    await visited()
    const space = main()
    expect([...shelf.rows.keys()].some((k) => k.includes(`|${space}|`))).toBe(true)
    const wire = globalThis.fetch
    globalThis.fetch = async (i, init) => {
      if (String(i).includes(`/api/spaces/${space}`))
        return ours(JSON.stringify({ error: 'not_found' }), { status: 404 })
      if (!/\/api\/spaces$/.test(String(i))) return wire(i, init)
      const answer = (await (await wire(i, init)).json()) as { spaces: SpaceInfo[] }
      return ours(JSON.stringify({ ...answer, spaces: answer.spaces.filter((s) => s.id !== space) }))
    }
    await start('/me')
    await settle(() => ![...shelf.rows.keys()].some((k) => k.includes(`|${space}|`)), 'the space gone', 750)
    globalThis.fetch = wire
  }, 40_000)

  it('anything of an organization that allows no offline copies', async () => {
    const wire = globalThis.fetch
    globalThis.fetch = async (i, init) => {
      const res = await wire(i, init)
      if (!/\/api\/settings/.test(String(i)) || !res.ok) return res
      const said = (await res.json()) as { features: Record<string, boolean> }
      return ours(JSON.stringify({ ...said, features: { ...said.features, 'features.offline': false } }))
    }
    await signIn()
    addPage()
    await start(`/s/${main()}`)
    await home()
    await nap(300)
    // The session alone.
    expect(shelf.rows.size).toBe(1)
    globalThis.fetch = wire
  }, 40_000)

  // (On a phone nothing on the first screens needs to know the settings.)
  it.each([
    [false, 0],
    [true, 2],
  ])('asks by itself whether the organization allows copies, before any is made: %s', async (allowed, kept) => {
    vi.resetModules()
    const answers = await import('@/lib/lastAnswers')
    const { QueryClient } = await import('@tanstack/react-query')
    answers.useShelf(shelf)
    answers.pacing.settle = 5
    await signIn()
    const session = await (await globalThis.fetch('/api/session')).json()
    const spaces = await (await globalThis.fetch('/api/spaces')).json()
    const wire = globalThis.fetch
    let settings = 0
    globalThis.fetch = async (i, init) => {
      if (!String(i).endsWith('/api/settings')) return wire(i, init)
      settings++
      return ours(JSON.stringify({ features: { 'features.offline': allowed }, settings: [], contact: '' }))
    }
    const [mainClient, qc] = [new QueryClient(), new QueryClient()]
    await answers.startFromDevice(mainClient)
    answers.followAnswers(qc, me().id, 'org')
    mainClient.setQueryData(['session'], session)
    qc.setQueryData(['spaces'], spaces)
    qc.setQueryData(['space', main(), 'tree'], { folders: [] })
    await new Promise((r) => setTimeout(r, 150))
    globalThis.fetch = wire
    expect(settings).toBe(1)
    const rows = [...shelf.rows.keys()].filter((k) => k.includes('|t|org|') && !k.includes('settings'))
    expect(rows).toHaveLength(kept)
    qc.clear()
    mainClient.clear()
    answers.useShelf(null)
  })

  it('the results of a search', async () => {
    await visited()
    await start(`/s/${main()}/search?q=${encodeURIComponent('设备')}`)
    await nap(400)
    for (const key of shelf.rows.keys()) expect(key).not.toContain('"q"')
  }, 40_000)
})

describe('a space the app keeps on the device', () => {
  let engine: FakeEngine | undefined
  let online = true
  afterEach(() => {
    engine?.remove()
    engine = undefined
    online = true
  })

  it('opens a page that was never opened, takes what is written, and sends it at a later start', async () => {
    await visited()
    const id = addPage('第一段\n', '没有打开过')
    engine = fakeEngine(fx, { online: () => online })
    engine.keep(main())
    globalThis.fetch = engine.wire(net.wire)
    online = false
    net.fault(/./, { kind: 'reset' })
    await start(pageAt(id))
    const prose = () => editor() as (HTMLElement & { editor?: Editor }) | null
    await settle(
      () => prose()?.textContent === '第一段' && prose()?.getAttribute('contenteditable') === 'true',
      'the page',
      1000,
    )
    await act(async () => void prose()!.editor!.commands.insertContentAt(4, '离线写的'))
    await settle(() => !!engine!.device.data.spaces[0].drafts[id], 'the draft on the device', 750)
    // The app is ended before the draft is a version.
    await stop()
    const stored = () => fx.data.spaces[0].pages.find((p) => p.id === id)!.body
    expect(stored()).toBe('第一段\n')

    online = true
    net.clear()
    await start(pageAt(id))
    await settle(() => !!prose()?.textContent, 'the page', 1000)
    expect(prose()!.textContent).toBe('第一段离线写的')
    await settle(() => stored().includes('离线写的'), 'the text on the server', 1500)
    expect(prose()!.textContent).toBe('第一段离线写的')
    expect(fx.data.spaces[0].pages.filter((p) => p.meta.title === '没有打开过')).toHaveLength(1)
  }, 90_000)
})
