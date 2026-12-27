// @vitest-environment jsdom
import { act } from 'react'
import type { Editor } from '@tiptap/core'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Page } from '@/api/types'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { fixtureFetch } from '@/api/fixtures/fetch'
import { createFixtureServer, type FixtureServer } from '@/api/fixtures/server'
import { onboardingKey } from '@/lib/onboarding'
import { badWire } from '@/testing/badWire'
import { fakeEngine, type FakeEngine } from '@/testing/fakeEngine'
import { click, installDomShims, settle, type } from '@/testing/harness'
import { memoryChanges, storageOnDisk } from '@/testing/memoryChanges'
import { memoryShelf } from '@/testing/memoryShelf'
import { to } from '@/i18n/onboard'

// What was just written online in a kept space is there when the app is ended and started without a connection, also when
// the system killed it before its storage was on the disk, and the engine has the page as it was made, or not at all
// (docs/design/milestones/server-spaces-offline.md §4.4; docs/design/apps.md §9.5).

beforeAll(installDomShims)

const real = globalThis.fetch
let fx: FixtureServer
let net: ReturnType<typeof badWire>
let engine: FakeEngine
let shelf: ReturnType<typeof memoryShelf>
let changes: ReturnType<typeof memoryChanges>
let disk: ReturnType<typeof storageOnDisk>
let root: Root | undefined
let host: HTMLElement
let offline = false

const nap = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))))
const main = () => fx.data.spaces[0].info.id
const title = () => document.querySelector<HTMLTextAreaElement>('textarea.pb-title')
const prose = () => document.querySelector<HTMLElement & { editor?: Editor }>('.tiptap.pb-prose')
const link = (id: string) => document.querySelector(`main a[href$="/p/${id}"]`)
const tour = () => document.querySelector<HTMLElement>('[data-slot="tour"]')
const told = () => engine.asked.filter((a) => a.path.endsWith('/saved')).length
const homeIsThere = () => settle(() => document.querySelector('[data-slot="home"]') !== null, 'the home page', 750)
const seenBefore = () =>
  fx.data.auth.users.forEach((u) =>
    localStorage.setItem(onboardingKey(u.id), JSON.stringify({ state: 'done', at: 'x' })),
  )

beforeEach(async () => {
  localStorage.clear()
  offline = false
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
  shelf = memoryShelf()
  changes = memoryChanges()
  fx = createFixtureServer({ now: () => Date.now(), mode: 'accounts' })
  net = badWire(fixtureFetch(fx))
  engine = fakeEngine(fx, { online: () => !offline })
  engine.keep(main())
  globalThis.fetch = engine.wire(net.wire)
  await globalThis.fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: MOCK_ADMIN.username, password: MOCK_ADMIN.password }),
  })
})
afterEach(async () => {
  net.clear()
  await end()
  engine.remove()
  globalThis.fetch = real
  window.history.replaceState(null, '', '/')
})

async function start(path = `/s/${main()}`) {
  vi.resetModules()
  window.history.pushState({}, '', path)
  const { pace } = await import('@/lib/connection')
  Object.assign(pace, { background: 0, between: 0 })
  const lasting = await import('@/lib/lastingStorage')
  lasting.setChangeTable(changes)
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
async function end(kill = false) {
  if (!root) return
  // What was written by now is all that is kept.
  const rows = [...changes.rows]
  await act(async () => root!.unmount())
  // (What it would have asked for again later: its timers outlive it here.)
  ;(await import('@/App')).queryClient.clear()
  ;(await import('@/lib/lastAnswers')).useShelf(null)
  ;(await import('@/lib/lastingStorage')).setChangeTable(null)
  const { connection } = await import('@/api/exchange')
  vi.spyOn(connection, 'heard').mockImplementation(() => undefined)
  host.remove()
  document.body.innerHTML = ''
  root = undefined
  await nap(100)
  if (!kill) return
  disk.killed()
  changes.rows.clear()
  rows.forEach(([k, v]) => changes.rows.set(k, v))
}
const cut = () => {
  offline = true
  net.fault(/./, { kind: 'reset' })
}

// A page made and written in the app, whose text is a draft on the server; the storage is on the disk as it was before.
async function written(o: {
  title?: string
  body?: string
  known: boolean
  folder?: string
  here?: boolean
}): Promise<string> {
  seenBefore()
  const make = { folder: o.folder ?? '', meta: {}, body: '' }
  let id = o.here ? '' : (fx.on(main())('POST', '/pages', make).body as Page).id
  if (o.known) engine.keep(main())
  await start()
  if (o.here) {
    await homeIsThere()
    offline = true
    id = (await act(async () => (await import('@/api/client')).spaceApi(main()).createPage(make))).id
    await end()
    await start()
  }
  await settle(() => link(id) !== null, 'the list', 750)
  await click(link(id))
  disk = storageOnDisk()
  await settle(() => !!prose()?.editor, 'the page', 750)
  await nap(60)
  if (o.title) await type(title()!, o.title)
  if (o.body) await act(async () => void prose()!.editor!.commands.insertContent(o.body!))
  await settle(() => !!fx.data.spaces[0].drafts[id], 'the draft', 750)
  await nap(60)
  return id
}

describe('a page just written online, after the app was killed and without a connection', () => {
  it.each([
    ['the engine has it as it was made', true],
    ['the engine does not have it', false],
  ])(
    'is in the lists with its title, and opens with its text to go on: %s',
    async (_, known) => {
      const id = await written({ title: '刚写的标题', body: '刚写的一段', known })
      await end(true)
      cut()
      await start()
      await settle(() => !!link(id)?.textContent?.includes('刚写的标题'), 'the title in the list', 750)
      expect(document.querySelectorAll(`main a[href$="/p/${id}"]`)).toHaveLength(1)
      await click(link(id))
      await settle(() => !!prose()?.editor, 'the page', 750)
      expect(title()!.value).toBe('刚写的标题')
      expect(prose()!.textContent).toBe('刚写的一段')
      expect(prose()!.getAttribute('contenteditable')).toBe('true')
      // What is written now goes on from it, and all of it is the server's after the return.
      await act(
        async () =>
          void prose()!.editor!.commands.insertContentAt(prose()!.editor!.state.doc.content.size - 1, '，又写'),
      )
      await nap(300)
      offline = false
      net.clear()
      await act(async () => void window.dispatchEvent(new Event('online')))
      await settle(
        () => {
          const { draft, body } = fx.on(main())('GET', `/pages/${id}`).body as Page
          return (draft?.body ?? body).includes('刚写的一段，又写')
        },
        'the text on the server',
        1500,
      )
      expect(fx.data.spaces[0].pages.filter((p) => p.id.startsWith(id))).toHaveLength(1)
    },
    60_000,
  )

  it('with a title alone, it opens on the text it was read with', async () => {
    const id = await written({ title: '只有标题', known: true })
    await end(true)
    cut()
    await start(`/s/${main()}/p/${id}`)
    await settle(() => !!prose()?.editor, 'the page', 750)
    expect(title()!.value).toBe('只有标题')
    expect(prose()!.getAttribute('contenteditable')).toBe('true')
  }, 60_000)

  it('without a title, the first words of its text name it', async () => {
    const id = await written({ body: '没有标题的一段', known: true })
    await end(true)
    cut()
    await start()
    await settle(() => !!link(id)?.textContent?.includes('没有标题的一段'), 'the words in the list', 750)
  }, 60_000)

  it('what the device has fetched since from others is not covered by the older text', async () => {
    const id = await written({ title: '旧的标题', body: '旧的', known: true })
    await end(true)
    const there = fx.data.spaces[0]
    delete there.drafts[id]
    const page = fx.on(main())('GET', `/pages/${id}`).body as Page
    fx.on(main())('PUT', `/pages/${id}`, {
      baseRev: page.rev,
      meta: { ...page.meta, title: '别处的标题' },
      body: '别处的\n',
    })
    engine.keep(main())
    engine.says(main(), { copy: { synced: Date.now() } })
    cut()
    await start()
    await settle(() => !!link(id)?.textContent?.includes('别处的标题'), 'the title of the other device', 750)
    await nap(300)
    expect(link(id)!.textContent).not.toContain('旧的标题')
  }, 60_000)
})

describe('a page that was left, which the device fetches some seconds later', () => {
  it('is there with its text when the app is killed in between', async () => {
    const id = await written({ title: '离开的标题', body: '离开的一段', known: true })
    // The engine is slow.
    engine.keep(main())
    const slow = net.asked.length
    offline = true
    await act(async () => window.history.back())
    await settle(() => fx.data.spaces[0].pages.find((p) => p.id === id)!.meta.title === '离开的标题', 'the file', 750)
    await nap(100)
    expect(net.asked.length).toBeGreaterThan(slow)
    await end(true)
    cut()
    await start()
    await settle(() => !!link(id)?.textContent?.includes('离开的标题'), 'the title in the list', 750)
    await click(link(id))
    await settle(() => !!prose()?.editor, 'the page', 750)
    expect(prose()!.textContent).toBe('离开的一段')
    expect(prose()!.getAttribute('contenteditable')).toBe('true')
    await act(
      async () => void prose()!.editor!.commands.insertContentAt(prose()!.editor!.state.doc.content.size - 1, '，又写'),
    )
    await nap(300)
    offline = false
    net.clear()
    await act(async () => void window.dispatchEvent(new Event('online')))
    await settle(
      () => {
        const { draft, body } = fx.on(main())('GET', `/pages/${id}`).body as Page
        return (draft?.body ?? body).includes('离开的一段，又写')
      },
      'the text on the server',
      1500,
    )
  }, 60_000)

  it('is the device’s once it has it, and nothing is kept of it here', async () => {
    const id = await written({ title: '标题', body: '正文', known: true })
    await act(async () => window.history.back())
    const kept = () => Object.keys({ ...localStorage }).filter((k) => k.startsWith('pb.draft.') && k.includes(id))
    await settle(() => told() > 0 && kept().length === 0, 'nothing kept', 750)
    expect(engine.device.data.spaces[0].pages.find((p) => p.id === id)!.meta.title).toBe('标题')
  }, 60_000)

  it('a newer file of somebody else that the device has is what opens, to be edited', async () => {
    const id = await written({ title: '我的标题', body: '我的一段', known: true })
    engine.keep(main())
    offline = true
    await act(async () => window.history.back())
    await settle(() => fx.data.spaces[0].pages.find((p) => p.id === id)!.meta.title === '我的标题', 'the file', 750)
    await nap(200)
    const page = fx.on(main())('GET', `/pages/${id}`).body as Page
    fx.on(main())('PUT', `/pages/${id}`, {
      baseRev: page.rev,
      meta: { ...page.meta, title: '别处的标题' },
      body: '别处的一段\n',
    })
    offline = false
    engine.keep(main())
    engine.says(main(), { copy: { synced: Date.now() } })
    await end(true)
    cut()
    // By its address, so nothing else has looked at the copy before.
    await start(`/s/${main()}/p/${id}`)
    await settle(() => prose()?.textContent === '别处的一段', 'the newer text', 750)
    expect(prose()!.getAttribute('contenteditable')).toBe('true')
  }, 60_000)

  it('the file before the last save, fetched just after it, does not cover it', async () => {
    const id = await written({ title: '第一', body: '第一段', known: true })
    engine.keep(main())
    offline = true
    await act(async () => window.history.back())
    const file = (t: string) =>
      settle(() => fx.data.spaces[0].pages.find((p) => p.id === id)!.meta.title === t, 'the file', 750)
    await file('第一')
    await nap(100)
    offline = false
    engine.keep(main())
    offline = true
    await click(link(id))
    await settle(() => !!prose()?.editor, 'the page', 750)
    await nap(60)
    await type(title()!, '第二')
    await nap(60)
    await act(async () => window.history.back())
    await file('第二')
    await nap(200)
    engine.says(main(), { copy: { synced: Date.now() } })
    await end(true)
    cut()
    await start()
    await settle(() => !!link(id)?.textContent?.includes('第二'), 'the title in the list', 750)
    await nap(500)
    expect(link(id)!.textContent).toContain('第二')
  }, 60_000)

  it('a new page the server has not committed when the device asks is not taken for deleted', async () => {
    const id = await written({ title: '新的', body: '新的一段', known: false, here: true })
    engine.says(main(), { copy: { synced: Date.now() + 5 } })
    await end(true)
    cut()
    await start()
    await settle(() => !!link(id)?.textContent?.includes('新的'), 'the title in the list', 750)
  }, 60_000)

  it('a page that was deleted online is not listed by the text kept of it', async () => {
    const id = await written({ title: '删掉的', body: '一段', known: false })
    offline = true
    await act(async () => window.history.back())
    await settle(() => fx.data.spaces[0].pages.find((p) => p.id === id)!.meta.title === '删掉的', 'the file', 750)
    await nap(200)
    const { spaceApi } = await import('@/api/client')
    await act(() => spaceApi(main()).deletePage(id))
    await end()
    cut()
    await start()
    await homeIsThere()
    await nap(500)
    expect(link(id)).toBeNull()
  }, 60_000)
})

// The engine is slow: what is done online is not on the device when the app is killed.
describe('pages that are deleted or moved right after something was written in one', () => {
  const left = async (id: string, name: string) => {
    offline = true
    await act(async () => window.history.back())
    await settle(() => fx.data.spaces[0].pages.find((p) => p.id === id)!.meta.title === name, 'the file', 750)
    await nap(100)
  }
  const mine = async () => (await import('@/api/client')).spaceApi(main())
  const listed = async (folder = '', recursive = true) => {
    const list = await (await mine()).listPages({ folder, recursive, limit: 200 })
    return [...(list.pinned ?? []), ...list.items]
  }
  const again = async () => {
    await end(true)
    cut()
    await start()
    await homeIsThere()
    await nap(300)
  }
  const opensNothing = async (id: string, text: string) => {
    await end()
    await start(`/s/${main()}/p/${id}`)
    await nap(2500)
    expect(document.querySelector('main')!.textContent).not.toContain(text)
  }
  // `online`: the server does it. Otherwise the device, after a start without a connection.
  const ways = [
    ['online', true, true],
    ['online, a page new to the device', true, false],
    ['offline', false, true],
  ] as const
  const begin = async (online: boolean, known: boolean) => {
    const id = await written({ title: '甲页', body: '甲的正文', known, folder: '旧处', here: !known })
    await left(id, '甲页')
    if (!online) {
      offline = false
      engine.keep(main())
      engine.says(main(), { copy: { synced: Date.now() } })
      await nap(300)
      cut()
      const { connection } = await import('@/api/exchange')
      await act(async () => void (await connection.sure()))
      const sides = await import('./deviceSides')
      await settle(() => sides.isHere(main()), 'with the device', 750)
    }
    return id
  }

  it.each(ways)(
    'several deleted, %s',
    async (_, online, known) => {
      const id = await begin(online, known)
      await act(async () => void (await (await mine()).batchPages({ op: 'delete', ids: [id] })))
      await again()
      expect(link(id)).toBeNull()
      expect((await listed()).filter((x) => x.id === id)).toEqual([])
      await opensNothing(id, '甲的正文')
    },
    60_000,
  )

  it.each(ways)(
    'a folder deleted, %s',
    async (_, online, known) => {
      const id = await begin(online, known)
      await act(async () => void (await (await mine()).deleteFolder('旧处', true)))
      await again()
      expect(link(id)).toBeNull()
      expect((await listed()).filter((x) => x.id === id)).toEqual([])
      await opensNothing(id, '甲的正文')
    },
    60_000,
  )

  it.each(ways)(
    'a folder moved, %s',
    async (_, online, known) => {
      const id = await begin(online, known)
      await act(async () => void (await (await mine()).moveFolder('旧处', '新处')))
      await again()
      expect(link(id)?.textContent).toContain('甲页')
      expect((await listed()).filter((x) => x.id === id).map((x) => x.folder)).toEqual(['新处'])
      expect((await listed('旧处')).filter((x) => x.id === id)).toEqual([])
      expect((await listed('新处')).filter((x) => x.id === id)).toHaveLength(1)
    },
    60_000,
  )

  it.each(ways)(
    'several moved, %s',
    async (_, online, known) => {
      const id = await begin(online, known)
      await act(async () => void (await (await mine()).batchPages({ op: 'move', ids: [id], folder: '新处' })))
      await again()
      expect((await listed()).filter((x) => x.id === id).map((x) => x.folder)).toEqual(['新处'])
      expect((await listed('旧处')).filter((x) => x.id === id)).toEqual([])
      expect((await listed('新处')).filter((x) => x.id === id)).toHaveLength(1)
    },
    60_000,
  )

  it('a text the server does not have is no page of the list after its page was deleted, and stays', async () => {
    const id = await begin(true, true)
    const key = `pb.draft.${fx.data.auth.signedIn}/${main()}/${id}`
    const { confirmed: _confirmed, ...unsent } = JSON.parse(localStorage.getItem(key)!) as Record<string, unknown>
    void _confirmed
    ;(await import('./lastingStorage')).lastingStorage()!.setItem(key, JSON.stringify(unsent))
    await act(async () => void (await (await mine()).batchPages({ op: 'delete', ids: [id] })))
    await again()
    expect((await listed()).filter((x) => x.id === id)).toEqual([])
    expect(localStorage.getItem(key)).toContain('甲的正文')
  }, 60_000)

  const elsewhere = async (id: string) => {
    offline = false
    engine.keep(main())
    fx.on(main())('DELETE', `/pages/${id}`)
    engine.keep(main())
    engine.says(main(), { copy: { synced: Date.now() + 10 } })
    await again()
  }
  it('deleted on another device, a page whose text the server had goes', async () => {
    const id = await begin(true, true)
    await elsewhere(id)
    expect(link(id)).toBeNull()
    expect((await listed()).filter((x) => x.id === id)).toEqual([])
    await opensNothing(id, '甲的正文')
  }, 60_000)

  it('deleted on another device, a text the server does not have stays to be reached', async () => {
    const id = await begin(true, true)
    const key = `pb.draft.${fx.data.auth.signedIn}/${main()}/${id}`
    const { confirmed: _confirmed, ...unsent } = JSON.parse(localStorage.getItem(key)!) as Record<string, unknown>
    void _confirmed
    ;(await import('./lastingStorage')).lastingStorage()!.setItem(key, JSON.stringify(unsent))
    await elsewhere(id)
    expect((await listed()).filter((x) => x.id === id)).toEqual([])
    await end()
    await start(`/s/${main()}/p/${id}`)
    await settle(() => prose()?.textContent === '甲的正文', 'the text', 750)
  }, 60_000)
})

describe('the engine', () => {
  it('is told of what is saved to the server, and not of drafts', async () => {
    const id = await written({ title: '标题', body: '正文', known: true })
    expect(told()).toBe(0)
    await act(async () => window.history.back())
    await settle(() => fx.on(main())('GET', `/pages/${id}`).status === 200 && told() > 0, 'the word', 750)
    expect(engine.device.data.spaces[0].pages.find((p) => p.id === id)!.meta.title).toBe('标题')
  }, 60_000)
})

describe('the introduction', () => {
  it('that was skipped does not come back when the app is killed and started without a connection', async () => {
    disk = storageOnDisk()
    await start()
    await settle(() => tour() !== null, 'the introduction', 750)
    disk.written()
    await click([...tour()!.querySelectorAll('button')].find((b) => b.textContent?.trim() === to.tour.skip))
    await settle(() => tour() === null, 'closed', 750)
    await nap(100)
    await end(true)
    cut()
    await start()
    await homeIsThere()
    await nap(1000)
    expect(tour()).toBeNull()
  }, 60_000)
})
