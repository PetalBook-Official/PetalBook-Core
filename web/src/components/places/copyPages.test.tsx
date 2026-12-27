// Copying this device's pages to the account, in the whole app (docs/design/apps.md §6.8): where it is offered, that it is
// asked once, and that what was not copied is named. The steps alone are lib/copyToAccount.test.

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { fixtureFetch } from '@/api/fixtures/fetch'
import { createLocalPlace, type LocalPlace } from '@/api/fixtures/localPlace'
import { createFixtureServer, type FixtureServer } from '@/api/fixtures/server'
import type { Handover } from '@/api/types'
import { onboardingKey } from '@/lib/onboarding'
import { installFakeShell } from '@/testing/fakeShell'
import { click, settle } from '@/testing/harness'
import { setWidth } from '@/testing/phoneApp'

const waitFor = (check: () => void) =>
  settle(() => {
    try {
      check()
      return true
    } catch {
      return false
    }
  }, check.toString())

let done: (() => Promise<void>) | undefined
afterEach(async () => {
  await done?.()
  done = undefined
})

interface Options {
  path?: string
  width?: number
  tour?: boolean
  what?: 'none' | 'some' | 'many'
  record?: Handover
  prepare?: (fx: FixtureServer, place: LocalPlace) => void
}
async function boot({ path = '/me', width = 375, tour, what = 'some', record, prepare }: Options = {}) {
  vi.resetModules()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null)
  setWidth(width, true)
  const fake = installFakeShell({
    platform: 'ios',
    place: 'account',
    calls: ['places.list', 'places.open'],
    answers: {
      'places.list': [
        { id: 'local', kind: 'local', name: '', used: true },
        { id: 'account', kind: 'account', name: 'A', used: true },
      ],
    },
  })
  const fx = createFixtureServer({ mode: 'accounts' })
  const place = createLocalPlace(what)
  const me = fx.data.auth.users.find((u) => u.username === MOCK_ADMIN.username)!.id
  if (record) place.records[me] = record
  prepare?.(fx, place)
  if (!tour) localStorage.setItem(onboardingKey(me), JSON.stringify({ state: 'done', at: '2026-01-01T00:00:00Z' }))
  const realFetch = globalThis.fetch
  const serve = fixtureFetch(fx)
  const sent: string[] = []
  globalThis.fetch = async (input, init) => {
    const url = String(input)
    const method = init?.method ?? 'GET'
    if (method !== 'GET') sent.push(`${method} ${decodeURIComponent(url)}`)
    if (!url.startsWith('/device/local/api')) return serve(input, init)
    const r = place.handle(method, url.slice('/device/local'.length), init?.body as string | undefined)
    const body = r.bytes ? (r.bytes as BodyInit) : JSON.stringify(r.body)
    return new Response(body, { status: r.status, headers: { 'PetalBook-API': '1' } })
  }
  await serve('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier: MOCK_ADMIN.username, password: MOCK_ADMIN.password }),
  })
  window.history.pushState({}, '', path)
  const { default: App } = await import('@/App')
  const host = document.createElement('div')
  host.id = 'root'
  document.body.appendChild(host)
  const root: Root = createRoot(host)
  await act(async () => root.render(<App />))
  done = async () => {
    await act(async () => root.unmount())
    fake.remove()
    host.remove()
    document.body.innerHTML = ''
    localStorage.clear()
    globalThis.fetch = realFetch
    vi.restoreAllMocks()
  }
  const personal = fx.data.spaces.find((s) => s.info.personal)!
  const imports = () => sent.filter((s) => s.includes('/import?'))
  return { fx, place, me, sent, imports, personal }
}

const ASKED: Handover = { asked: true, spaces: {} }
const ROW = '将页面复制到账号'
const button = (name: string, root: ParentNode = document) =>
  [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === name)
const dialog = () => document.querySelector<HTMLElement>('[data-slot="copy-pages"]')
const foot = () => [...dialog()!.querySelectorAll<HTMLButtonElement>('[data-slot="dialog-footer"] button')]
const boxes = () => [...dialog()!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]
async function open() {
  await waitFor(() => expect(button(ROW)).toBeTruthy())
  await click(button(ROW)!)
  await waitFor(() => expect(boxes().length).toBeGreaterThan(0))
}
const finished = () => waitFor(() => expect(dialog()!.querySelector('h2 svg')).toBeTruthy())

describe('the question', () => {
  const ask = () => document.querySelector<HTMLElement>('[data-slot="copy-ask"]')

  it('is put once, and no is an answer: nothing is sent', async () => {
    const { place, me, imports } = await boot()
    await waitFor(() => expect(ask()).toBeTruthy())
    expect(ask()!.textContent).toContain(
      '「我的笔记」和「Travel」中共有 6 个页面，另有 3 个待办。原内容保留在此设备上。',
    )
    await click(button('仅保留在此设备上', ask()!)!)
    await waitFor(() => expect(place.records[me]).toEqual({ asked: true, spaces: {} }))
    await waitFor(() => expect(ask()).toBeNull())
    expect(imports()).toEqual([])
  })

  it('leads to the list at a yes, which says other things, and is answered by it', async () => {
    const { place, me, personal } = await boot()
    await waitFor(() => expect(ask()).toBeTruthy())
    const question = ask()!.textContent!
    await click(button('复制到账号', ask()!)!)
    await waitFor(() => expect(boxes()).toHaveLength(3))
    await waitFor(() => expect(ask()).toBeNull())
    expect(place.records[me]).toEqual({ asked: true, spaces: {} })
    const head = [...dialog()!.querySelectorAll('h2, [data-slot="dialog-description"]')].map((e) => e.textContent!)
    expect(head).toEqual(['选择要复制的内容', '副本将放入你的个人空间，不含历史版本、空间设置和已完成的待办。'])
    for (const text of head) expect(question).not.toContain(text)
    await click(foot().at(-1)!)
    await finished()
    expect(place.records[me]).toMatchObject({ asked: true, todos: { state: 'done', copied: 3 } })
    expect(personal.pages.filter((p) => p.folder.startsWith('来自此设备/'))).toHaveLength(6)
  })

  it('goes straight to copying where there is one space and no to-do', async () => {
    const { place, me, imports } = await boot({
      prepare: (_, p) => {
        const { handle } = p
        p.handle = (method, path, body) => {
          const r = handle(method, path, body)
          if (path.startsWith('/api/todos')) return { ...r, body: { ...(r.body as object), items: [], next: null } }
          if (path !== '/api/spaces') return r
          return { ...r, body: { spaces: (r.body as { spaces: unknown[] }).spaces.slice(0, 1) } }
        }
      },
    })
    await waitFor(() => expect(ask()).toBeTruthy())
    expect(ask()!.textContent).toContain('「我的笔记」中共有 3 个页面。原页面保留在此设备上。')
    await click(button('复制到账号', ask()!)!)
    await waitFor(() => expect(dialog()).toBeTruthy())
    expect(boxes()).toHaveLength(0)
    await finished()
    expect(imports()).toHaveLength(1)
    expect(place.records[me]).toMatchObject({ asked: true })
  })

  it('is not put where there is nothing, nor again to who answered', async () => {
    await boot({ what: 'none' })
    await waitFor(() => expect(button('设置') ?? document.body.textContent).toBeTruthy())
    await act(async () => new Promise((r) => setTimeout(r, 100)))
    expect(ask()).toBeNull()
    expect(button(ROW)).toBeUndefined()
    await done!()
    await boot({ record: ASKED })
    await waitFor(() => expect(button(ROW)).toBeTruthy())
    expect(ask()).toBeNull()
  })

  it('says how many spaces there are when they are many', async () => {
    await boot({ what: 'many' })
    await waitFor(() => expect(ask()?.textContent).toContain('100 个空间中共有 300 个页面'))
  })

  it('is put to another account, whatever the first one said', async () => {
    await boot({ prepare: (_, place) => (place.records['someone-else'] = ASKED) })
    await waitFor(() => expect(ask()).toBeTruthy())
  })

  it('is a page of the introduction, with "only here" chosen', async () => {
    const { place, me, imports } = await boot({ tour: true })
    const tour = () => document.querySelector<HTMLElement>('[data-slot="tour"]')
    await waitFor(() => expect(tour()).toBeTruthy())
    await act(async () => new Promise((r) => setTimeout(r, 200)))
    for (let i = 0; i < 3 && !tour()!.querySelector('input[type="radio"]'); i++) await click(button('下一步', tour()!)!)
    const radios = [...tour()!.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
    expect(radios.map((r) => r.checked)).toEqual([true, false])
    await click(button('下一步', tour()!)!)
    await waitFor(() => expect(place.records[me]?.asked).toBe(true))
    expect(imports()).toEqual([])
  })
})

describe('the window', () => {
  it('copies what is chosen, and says where it is', async () => {
    const { imports, place, me } = await boot({ record: ASKED })
    await open()
    // To-dos, then the spaces.
    await click(boxes()[1]!)
    await click(foot().at(-1)!)
    await finished()
    expect(imports()).toHaveLength(1)
    expect(imports()[0]).toContain('folder=来自此设备/Travel')
    expect(Object.keys(place.records[me]!.spaces)).toEqual(['6J9W429GQX'])
    expect(dialog()!.textContent).toContain('已复制 3 个页面。')
    expect(dialog()!.textContent).toContain('「来自此设备/Travel」')
  })

  it('has what was copied before unchosen, and copies it again to another folder', async () => {
    const { imports } = await boot({
      record: {
        asked: true,
        spaces: {
          '6J9W429GQW': {
            state: 'done',
            folder: '来自此设备/我的笔记',
            pages: 3,
            copied: 3,
            at: '2026-12-20T08:00:00Z',
            used: ['来自此设备/我的笔记'],
          },
        },
        todos: { state: 'done', at: '2026-12-20T08:00:00Z', copied: 3 },
      },
    })
    await open()
    expect(boxes().map((b) => b.checked)).toEqual([false, false, true])
    expect(dialog()!.textContent).toContain('上次复制于 12月20日')
    await click(boxes()[1]!)
    await click(boxes()[2]!)
    expect(foot().at(-1)!.textContent).toContain('再次复制')
    await click(foot().at(-1)!)
    await finished()
    expect(imports()).toHaveLength(1)
    expect(imports()[0]).toContain('folder=来自此设备/我的笔记 (2)')
  })

  const sending = (folder: string): Handover => ({
    asked: true,
    spaces: {
      '6J9W429GQW': { state: 'sending', folder, request: 'r1', pages: 3, at: '2026-12-20T08:00:00Z', used: [folder] },
    },
  })
  it('finds an interrupted copy that had arrived', async () => {
    const { place, me } = await boot({
      record: sending('来自此设备/我的笔记'),
      prepare: (fx) => {
        const s = fx.data.spaces.find((x) => x.info.personal)!
        for (let i = 0; i < 3; i++)
          s.pages.push({
            ...structuredClone(s.pages[0]!),
            id: `01FCOPIED${i}`,
            folder: '来自此设备/我的笔记',
            file: `${i}.md`,
          })
        s.folders.push('来自此设备', '来自此设备/我的笔记')
      },
    })
    await open()
    expect(place.records[me]!.spaces['6J9W429GQW']).toMatchObject({ state: 'done', copied: 3 })
    expect(boxes()[1]!.checked).toBe(false)
  })

  it('says that the pages are in the folder twice', async () => {
    await boot({
      record: {
        asked: true,
        spaces: {
          '6J9W429GQW': { state: 'done', folder: 'F', pages: 3, copied: 6, at: '2026-12-20T08:00:00Z', used: ['F'] },
        },
      },
    })
    await open()
    expect(dialog()!.textContent).toContain('「我的笔记」的页面在文件夹「F」中保存了两份')
  })

  it('does not call pages that arrived twice "not copied"', async () => {
    const { leftOf, checksOf } = await import('./CopyDialog')
    const run = {
      who: 'a',
      running: false,
      step: null,
      personal: 'p',
      unsaved: [],
      result: {
        spaces: [
          {
            space: 's',
            name: 'N',
            kind: 'copied' as const,
            pages: 3,
            folder: 'F',
            skipped: [],
            more: 0,
            doubled: true,
          },
        ],
      },
    }
    expect(leftOf(run)).toEqual([])
    expect(checksOf(run)).toEqual(['由于连接中断，「N」的页面在文件夹「F」中保存了两份。你可以删除重复的页面。'])
  })

  it('says that one was interrupted, and sends it to a new folder', async () => {
    const { imports } = await boot({ record: sending('来自此设备/我的笔记') })
    await open()
    expect(dialog()!.textContent).toContain('上次复制已中断')
    await click(foot().at(-1)!)
    await finished()
    // (The first one asks whether the interrupted import has ended.)
    expect(imports()[0]).toContain('folder=来自此设备/我的笔记&')
    expect(imports().find((s) => s.includes('(2)'))).toContain('folder=来自此设备/我的笔记 (2)')
  })

  it('says so where attachments may be missing', async () => {
    const { checksOf } = await import('./CopyDialog')
    const { complete } = await import('@/lib/copyRun')
    const space = { space: 's', name: 'N', kind: 'copied' as const, pages: 3, folder: 'F', skipped: [], more: 0 }
    const result = { spaces: [{ ...space, unsure: true, part: 'E' }] }
    const old = { spaces: [{ ...space, before: true }] }
    const run = { who: 'a', running: false, step: null, personal: 'p', unsaved: [], result }
    expect(complete(result)).toBe(false)
    expect(complete(old)).toBe(false)
    expect(checksOf({ ...run, result: old })).toEqual(['「N」此前已复制。此后在此设备上所作的更改不在副本中。'])
    expect(checksOf(run)).toEqual([
      '「N」先前未完成的副本位于文件夹「E」中。你可以删除该副本。',
      '「N」的副本中可能缺少部分附件。请查看副本。',
    ])
  })

  it('writes down what an earlier attempt came to without undoing what was noted meanwhile', async () => {
    const { place, me, personal } = await boot({ record: sending('F') })
    const { settleCopies, keepHere } = await import('@/lib/copyRun')
    personal.folders.push('F')
    personal.pages.push({ ...structuredClone(personal.pages[0]!), id: '01FCOPIED1', folder: 'F', file: '1.md' })
    // While the server is asked, another space is done, and the question is answered.
    const other = { state: 'done' as const, folder: 'T', pages: 1, copied: 1, at: '2026-12-20T08:00:00Z', used: ['T'] }
    const serve = globalThis.fetch
    globalThis.fetch = async (input, init) => {
      if (String(input).includes('/import?')) {
        const now = place.records[me]!
        place.records[me] = { ...now, spaces: { ...now.spaces, '6J9W429GQX': other } }
      }
      return serve(input, init)
    }
    await act(() => Promise.all([settleCopies(me, personal.info.id), keepHere(me)]))
    expect(place.records[me]).toMatchObject({
      asked: true,
      spaces: { '6J9W429GQW': { state: 'partial', copied: 1 }, '6J9W429GQX': other },
    })
  })

  it('goes on writing down after a write that failed', async () => {
    const { place, me, personal } = await boot({ record: sending('F') })
    const { settleCopies, keepHere } = await import('@/lib/copyRun')
    personal.folders.push('F')
    personal.pages.push({ ...structuredClone(personal.pages[0]!), id: '01FCOPIED1', folder: 'F', file: '1.md' })
    const serve = globalThis.fetch
    let full = true
    globalThis.fetch = async (input, init) => {
      if (!full || init?.method !== 'PUT' || !String(input).includes('/handover/')) return serve(input, init)
      full = false
      return new Response('{"error":"device_full"}', { status: 507, headers: { 'PetalBook-API': '1' } })
    }
    await act(async () => {
      await expect(settleCopies(me, personal.info.id)).rejects.toMatchObject({ status: 507 })
      await keepHere(me)
    })
    expect(place.records[me]).toMatchObject({ asked: true, spaces: { '6J9W429GQW': { state: 'sending' } } })
    await act(() => settleCopies(me, personal.info.id))
    expect(place.records[me]).toMatchObject({ asked: true, spaces: { '6J9W429GQW': { state: 'partial' } } })
  })

  it('names what was refused and what was not sent', async () => {
    const { place, me } = await boot({
      record: ASKED,
      prepare: (fx) => fx.fail('POST', '/api/spaces/:space/import', 507, { code: 'quota_exceeded' }),
    })
    await open()
    await click(foot().at(-1)!)
    await finished()
    expect(dialog()!.textContent).toContain('「我的笔记」未复制。')
    expect(dialog()!.textContent).toContain('「Travel」未复制。')
    expect(dialog()!.textContent).toContain('「我的笔记」未复制。存储空间或页面数量已达上限。')
    expect(place.records[me]!.spaces).toEqual({})
  })

  it('names a page with text that is not saved', async () => {
    await boot({
      record: ASKED,
      prepare: (_, place) => place.unsaved.push({ space: '6J9W429GQX', page: 'x', title: 'Half a thought' }),
    })
    await open()
    await click(foot().at(-1)!)
    await finished()
    expect(dialog()!.textContent).toContain('Half a thought')
    expect(dialog()!.textContent).toContain('部分内容未复制')
  })

  it('copies the to-dos alone where the personal space cannot be written', async () => {
    const { imports, fx, me } = await boot({
      record: ASKED,
      prepare: (f) => (f.data.spaces.find((s) => s.info.personal)!.info.permissions = ['read']),
    })
    await open()
    expect(dialog()!.textContent).toContain('个人空间当前无法写入')
    expect(boxes().map((b) => b.disabled)).toEqual([false, true, true])
    await click(foot().at(-1)!)
    await finished()
    expect(imports()).toEqual([])
    expect(fx.data.todos.rows.filter((t) => t.owner === me)).toHaveLength(3)
  })

  it('has a hundred spaces in steps, with a search', async () => {
    await boot({ record: ASKED, what: 'many' })
    await open()
    expect(dialog()!.querySelector('input[type="search"]')).toBeTruthy()
    expect(boxes()).toHaveLength(51)
  })
})

it('is in the account’s menu on a tablet, and under Import in the settings', async () => {
  await boot({ record: ASKED, width: 1024, path: '/' })
  const trigger = () => document.querySelector<HTMLElement>('[aria-haspopup="menu"][aria-label^="账号菜单"]')
  await waitFor(() => expect(trigger()).toBeTruthy())
  await click(trigger()!)
  await waitFor(() =>
    expect([...document.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent)).toContain(`${ROW}…`),
  )
  await done!()
  await boot({ record: ASKED, path: '/settings/import' })
  await waitFor(() => expect(button(ROW)).toBeTruthy())
})
