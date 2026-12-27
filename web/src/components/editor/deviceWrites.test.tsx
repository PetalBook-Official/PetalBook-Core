// @vitest-environment jsdom
import { act } from 'react'
import type { Editor } from '@tiptap/core'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { sweepDrafts } from '@/api/fixtures/routes/drafts'
import type { Page } from '@/api/types'
import type { WriteId } from '@/api/writeIds'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { forgetPlaces } from '@/lib/navPlaces'
import { t } from '@/i18n'
import { badWire } from '@/testing/badWire'
import { fakeEngine, type FakeEngine } from '@/testing/fakeEngine'
import { click, installDomShims, settle, type } from '@/testing/harness'
import { openApp, type PhoneApp } from '@/testing/phoneApp'

// Writing in a kept space of a phone's app without a connection (docs/design/milestones/server-spaces-offline.md, §4.3 and §9).

beforeAll(installDomShims)

let app: PhoneApp | undefined
let engine: FakeEngine | undefined
let net: ReturnType<typeof badWire>
let id = ''
let offline = false
// The engine is not there.
let gone = false
beforeEach(() => {
  localStorage.clear()
  forgetPlaces()
  offline = gone = false
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
})
afterEach(async () => {
  vi.restoreAllMocks()
  await nap(250)
  net.clear()
  offline = false
  const { flushAllSaves, waitForSaves } = await import('@/editor/saveController')
  await act(async () => void (await Promise.all([flushAllSaves(), app && waitForSaves(app.space, id)])))
  await app?.close()
  engine?.remove()
  app = engine = undefined
  window.history.replaceState(null, '', '/')
})

const nap = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))))
const at = () => window.location.pathname
const title = () => document.querySelector<HTMLTextAreaElement>('textarea.pb-title')
const prose = () => document.querySelector<HTMLElement & { editor?: Editor }>('.tiptap.pb-prose')
const words = () => prose()?.textContent
const write = (text: string) =>
  act(async () => {
    const { editor } = prose()!
    // On the last line, as somebody goes on typing.
    editor!.commands.insertContentAt(editor!.state.doc.content.size - 1, text)
  })
const icon = () => document.querySelector('[data-slot="save-state"]')?.getAttribute('data-icon')
const pages = () => app!.fx.data.spaces.find((s) => s.info.id === app!.space)!.pages
const onServer = () => (app!.fx.on(app!.space)('GET', `/pages/${id}`) as { body: Page }).body
const link = (page = id) => document.querySelector(`main a[href$="/p/${page}"]`)
const said = () => [...document.querySelectorAll('[data-sonner-toast]')].map((e) => e.textContent).join('\n')
// (That something was saved to the server is a word to the engine, and no write.)
const deviceWrites = () => engine!.asked.filter((a) => a.method !== 'GET' && !/\/(settle|saved)$/.test(a.path))
const asks = () =>
  [t.conflict.title, t.conflict.draftTitle, t.conflict.olderTitle].some((x) => document.body.textContent!.includes(x))

const open = async () => {
  await click(link())
  await settle(() => title() !== null && !!prose()?.editor, 'the page', 750)
}
const back = async () => {
  await click(document.querySelector('[data-slot="bar-back"]'))
  await settle(() => at().endsWith('/recent') && title() === null, 'the list')
}
const cut = async () => {
  offline = true
  net.fault(/./, { kind: 'reset' })
  const { connection } = await import('@/api/exchange')
  await act(async () => void (await connection.sure()))
  await settle(() => connection.state() === 'away', 'no connection')
}
const returns = () =>
  act(async () => {
    offline = false
    net.clear()
    window.dispatchEvent(new Event('online'))
    await Promise.resolve()
  })

async function start(o: { kept?: boolean; readOnly?: boolean; engine?: boolean } = {}) {
  const { kept = true } = o
  app = await openApp((fx) => {
    const { info } = fx.data.spaces[0]
    id = (fx.on(info.id)('POST', '/pages', { folder: '', meta: { title: '离线页' }, body: '第一段\n' }).body as Page).id
    net = badWire(globalThis.fetch)
    if (o.engine === false) globalThis.fetch = net.wire
    else {
      engine = fakeEngine(fx, { online: () => !offline, readOnly: o.readOnly })
      if (kept) engine.keep(info.id)
      const wire = engine.wire(net.wire)
      globalThis.fetch = (input, init) =>
        gone && String(input).startsWith('/device/')
          ? Promise.resolve(new Response('{"error":"closed"}', { status: 503 }))
          : wire(input, init)
    }
    return `/s/${info.id}/recent`
  })
  const { pace } = await import('@/lib/connection')
  Object.assign(pace, { background: 20, between: 20 })
  const sender = await import('@/editor/draftSender')
  Object.assign(sender.pace, { start: [50, 60], back: [50, 60], backForAll: [50, 60] })
  await settle(() => link() !== null, 'the list')
}

describe('typing while the connection goes and comes back', () => {
  it('a page with a draft on the server stays with the server: one page, and no conflict with one’s own text', async () => {
    await start()
    await open()
    await write('甲')
    await settle(() => !!app!.fx.data.spaces[0].drafts[id], 'the draft', 750)
    await cut()
    await write('乙')
    await settle(() => icon() === 'cloud-off', 'the failed save', 750)
    // 3 minutes: the server writes the draft to its file meanwhile.
    sweepDrafts(app!.fx.data, Date.now(), 0, 0)
    expect(onServer().body).toContain('第一段甲')
    const count = pages().length
    await returns()
    await settle(() => (onServer().draft?.body ?? onServer().body).includes('第一段甲乙'), 'the text', 750)
    await back()
    await settle(() => onServer().body.includes('第一段甲乙'), 'the version', 750)
    expect(pages()).toHaveLength(count)
    expect(asks()).toBe(false)
    expect(deviceWrites()).toEqual([])
  }, 40_000)

  it('the same when it was left and opened again without a connection', async () => {
    await start()
    await open()
    await write('甲')
    await settle(() => !!app!.fx.data.spaces[0].drafts[id], 'the draft', 750)
    await cut()
    await write('乙')
    await settle(() => icon() === 'cloud-off', 'the failed save', 750)
    await back()
    await open()
    expect(words()).toBe('第一段甲乙')
    await write('丙')
    await back()
    sweepDrafts(app!.fx.data, Date.now(), 0, 0)
    const count = pages().length
    await returns()
    await settle(() => (onServer().draft?.body ?? onServer().body).includes('第一段甲乙丙'), 'the text', 750)
    expect(pages()).toHaveLength(count)
    expect(deviceWrites()).toEqual([])
  }, 40_000)

  it('typed offline, the text is there when the page is opened at once after the return', async () => {
    await start()
    await cut()
    await open()
    await write('离线写的')
    await back()
    await settle(() => deviceWrites().some((a) => a.path.endsWith('/commit')), 'the file on the device', 750)
    expect(onServer().body).toBe('第一段\n')
    await returns()
    await open()
    expect(words()).toBe('第一段离线写的')
    await settle(() => onServer().body.includes('离线写的'), 'the text on the server', 1500)
    expect(words()).toBe('第一段离线写的')
    expect(asks()).toBe(false)
    expect(pages().filter((p) => p.meta.title === '离线页')).toHaveLength(1)
  }, 60_000)

  it('the space stays with the device while somebody types on it', async () => {
    await start()
    await cut()
    await open()
    await write('一')
    await settle(() => deviceWrites().length > 0, 'the draft on the device', 750)
    await returns()
    for (let i = 0; i < 8; i++) {
      await write('字')
      await nap(300)
    }
    expect(engine!.asked.some((a) => a.path.endsWith('/settle'))).toBe(false)
    expect(net.writes().filter((r) => r.path.includes('/pages/'))).toEqual([])
    await settle(() => onServer().body.includes('第一段一字字字字字字字字'), 'the text on the server', 1500)
    // It is the server's from here on.
    await write('后')
    await settle(
      () => net.writes().some((r) => r.path.endsWith('/draft') && !!r.body?.includes('后')),
      'the draft',
      750,
    )
    expect(asks()).toBe(false)
  }, 60_000)

  it('what the server does not take keeps the space with the device', async () => {
    await start()
    await cut()
    await open()
    await write('太长')
    await back()
    await settle(() => deviceWrites().some((a) => a.path.endsWith('/commit')), 'the file on the device', 750)
    await act(async () =>
      engine!.says(app!.space, {
        items: [{ page: id, path: '离线页.md', kind: 'changed', held: 'too_large', limit: 1024 }],
      }),
    )
    await returns()
    await settle(() => engine!.asked.some((a) => a.path.endsWith('/settle')), 'the question', 1500)
    await settle(() => document.querySelector('[data-slot="device-notice"]') !== null, 'the notice', 750)
    await open()
    expect(words()).toBe('第一段太长')
  }, 60_000)
})

describe('the engine is gone', () => {
  it('a page opened on its own text stays with the device: no conflict with it, and it is sent once', async () => {
    await start()
    await cut()
    await open()
    await write('甲')
    await settle(() => deviceWrites().some((a) => a.path.endsWith('/draft')), 'the draft on the device', 750)
    gone = true
    await write('乙')
    await back()
    await open()
    expect(words()).toBe('第一段甲乙')
    await returns()
    await nap(1500)
    expect(asks()).toBe(false)
    expect(net.writes().filter((r) => r.path.includes('/pages/'))).toEqual([])
    await write('丙')

    gone = false
    await act(async () => engine!.changed())
    await settle(() => onServer().body.includes('第一段甲乙丙'), 'the text on the server', 1500)
    expect(asks()).toBe(false)
    expect(pages().filter((p) => p.meta.title === '离线页')).toHaveLength(1)
  }, 60_000)
})

describe('leaving a page without a connection', () => {
  it.each([
    ['the server’s', async () => (await open(), await write('甲'), await cut()), false],
    ['the device’s', async () => (await cut(), await open(), await write('甲')), true],
  ])(
    'says nothing beside the row above the app: %s',
    async (_, begin, isGone) => {
      await start()
      await begin()
      gone = isGone
      await write('乙')
      await back()
      await nap(1200)
      expect(said()).not.toContain(t.editor.leaveFailed)
      expect(said()).not.toContain(t.editor.leaveDrafted)
    },
    40_000,
  )
})

describe('one number', () => {
  it('counts a page once that the device and this window both have text of', async () => {
    await start()
    const said = () => engine!.shell.calls.filter((c) => c.name === 'unsent.changed').at(-1)?.payload
    await open()
    await write('甲')
    await cut()
    await settle(() => icon() === 'cloud-off', 'the failed save', 750)
    await back()
    await settle(() => (said() as { count?: number })?.count === 1, 'the text of the window')
    await act(async () =>
      engine!.says(app!.space, {
        items: [
          { page: id, path: '离线页.md', kind: 'changed' },
          { page: 'OTHER', path: '新.md', kind: 'new' },
          { path: 'files/a.png', kind: 'deleted' },
        ],
      }),
    )
    await settle(() => (said() as { count?: number })?.count === 3, 'three')
    const mark = link()!.closest('li, tr, div')!.parentElement!
    expect(mark.querySelectorAll('[data-slot="unsent-mark"]').length).toBeGreaterThan(0)
  }, 40_000)
})

describe('without the engine', () => {
  it.each([
    ['a browser', { engine: false }],
    ['an engine that does not write yet', { readOnly: true }],
    ['a space that is not kept', { kept: false }],
  ])(
    '%s asks the device for nothing of a space',
    async (_, o) => {
      await start(o)
      await cut()
      await click(link())
      await nap(400)
      expect(net.asked.some((a) => a.path.startsWith('/device'))).toBe(false)
      expect(engine?.asked.filter((a) => a.path !== '/copies') ?? []).toEqual([])
      expect(MOCK_ADMIN.username).not.toBe('')
    },
    40_000,
  )
})

// The connection is gone, and nothing has noticed yet: every request hangs.
describe('a quick note while the server does not answer', () => {
  const field = () => document.querySelector<HTMLTextAreaElement>('[data-slot="home-quick-note"] textarea')
  const button = () => document.querySelector<HTMLButtonElement>('[data-slot="home-quick-note"] button[type="submit"]')!
  const isNote = (p: { body: string }) => p.body === '买牛奶\n'
  const onDevice = () => engine!.device.data.spaces[0].pages.filter(isNote)
  const sent = () => net.writes().filter((a) => a.path.endsWith('/pages') && a.body?.includes('买牛奶'))
  async function note() {
    const { noteSide } = await import('@/lib/deviceCopies')
    noteSide.soon = 300
    await start()
    await act(async () => {
      window.history.pushState(null, '', `/s/${app!.space}`)
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await settle(() => field() !== null, 'the field', 750)
    await type(field()!, '买牛奶')
  }

  it('goes to the device, which sends it once', async () => {
    await note()
    net.fault(/./, { kind: 'hang' })
    offline = true
    // (A second press is not a second note, also before the button shows the first.)
    await act(async () => (button().click(), button().click()))
    await settle(() => onDevice().length > 0, 'the note on the device', 750)
    await settle(() => field()!.value === '', 'the empty field')
    expect(sent()).toEqual([])
    await returns()
    await settle(() => pages().some(isNote), 'the note on the server', 2000)
    expect(pages().filter(isNote)).toHaveLength(1)
    expect(sent()).toEqual([])
  }, 60_000)

  it('is one note when another window sends it during the wait', async () => {
    await note()
    net.fault(/./, { kind: 'hang' })
    offline = true
    const { captureKey, makeNote } = await import('@/lib/capture')
    vi.resetModules()
    const other = await import('@/lib/capture')
    const key = captureKey(app!.fx.data.auth.signedIn, app!.space)
    const input = { folder: '', body: '买牛奶\n' }
    const writes: WriteId[] = []
    const make = async (write: WriteId) => void writes.push(write)
    const first = makeNote(key, input, make)
    // (It is a copy of the module of its own, which knows of no space here and does not wait.)
    await other.makeNote(key, input, make)
    await act(async () => void (await first))
    // The first says that it may be there, and sends nothing (api/client).
    expect(writes.map((w) => w.before ?? null)).toEqual([null, 'elsewhere'])
  }, 30_000)

  it('waits for a server that is only slow', async () => {
    await note()
    net.fault(/ping/, { kind: 'late', ms: 150 })
    await click(button())
    await settle(() => pages().some(isNote), 'the note on the server', 750)
    expect(sent()).toHaveLength(1)
    // (The device fetches it from the server; nothing is written there.)
    expect(deviceWrites()).toEqual([])
  }, 30_000)

  it('of which the device gave no answer is the same note again', async () => {
    await note()
    net.fault(/./, { kind: 'hang' })
    offline = true
    const through = globalThis.fetch
    let lost = 2
    globalThis.fetch = async (input, init) => {
      const res = await through(input, init)
      const made = init?.method === 'POST' && /^\/device\/api\/spaces\/[^/]+\/pages$/.test(String(input))
      if (made && lost-- > 0) throw new TypeError('Failed to fetch')
      return res
    }
    await click(button())
    await settle(
      () => !!document.querySelector('[data-slot="home-quick-note"] [role="alert"]')?.textContent,
      'said',
      750,
    )
    await settle(() => !button().disabled, 'the button')
    await click(button())
    await settle(() => field()!.value === '', 'the empty field', 750)
    expect(onDevice()).toHaveLength(1)
  }, 60_000)

  it('is made once when the server answered the question and not the note, and the connection goes', async () => {
    await note()
    net.fault(/\/pages$/, { kind: 'reset', deliver: true }, { method: 'POST', times: 9 })
    await click(button())
    await settle(() => pages().some(isNote), 'made at the server', 750)
    await cut()
    await settle(() => !button().disabled, 'the button', 1500)
    await click(button())
    await nap(1500)
    await returns()
    await nap(2500)
    expect(pages().filter(isNote)).toHaveLength(1)
  }, 60_000)
})
