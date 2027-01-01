// What the local place shows and hides, on a phone and on a computer (docs/design/apps.md §6.8, "What is shown in the local place"): by
// `local.folders` and `local.sync` of the session, and the two ways between the places.

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import { apiErrorText } from '@/i18n/apiErrors'
import { tpl } from '@/i18n/places'
import { fixtureFetch } from '@/api/fixtures/fetch'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { createFixtureServer, type FixtureServer } from '@/api/fixtures/server'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { click, installDomShims, settle } from '@/testing/harness'
import { setWidth } from '@/testing/phoneApp'
import { onboardingKey } from '@/lib/onboarding'
import type { Place } from '@/lib/shell'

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

async function boot(options: {
  path: string
  place: 'local' | 'account'
  places: Place[]
  answers?: Record<string, unknown>
  // Whether spaces can be folders and follow repositories, as the desktop's engine says.
  more?: boolean
  width?: number
  platform?: 'ios' | 'desktop'
  calls?: string[]
}) {
  vi.resetModules()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null)
  const platform = options.platform ?? 'ios'
  setWidth(options.width ?? 375, platform === 'ios')
  const fake: FakeShell = installFakeShell({
    platform,
    place: options.place,
    calls: options.calls ?? ['places.list', 'places.open'],
    answers: { 'places.list': options.places, ...options.answers },
  })
  const fx: FixtureServer = createFixtureServer(
    options.place === 'local' ? { mode: 'single', local: true } : { mode: 'accounts' },
  )
  if (options.place === 'local' && !options.more) (fx.data.auth as { local?: object }).local = { multiSpace: true }
  // The tour of a first start would lie over everything.
  for (const id of [...fx.data.auth.users.map((u) => u.id), 'local'])
    localStorage.setItem(onboardingKey(id), JSON.stringify({ state: 'done', at: '2026-01-01T00:00:00Z' }))
  const realFetch = globalThis.fetch
  const serve = fixtureFetch(fx)
  const asked: string[] = []
  globalThis.fetch = async (input, init) => {
    const url = String(input)
    asked.push(`${init?.method ?? 'GET'} ${url}`)
    const answer = await serve(url.replace('/device/api/', '/api/'), init)
    const headers = new Headers(answer.headers)
    headers.set('PetalBook-API', '1')
    return new Response(answer.body, { status: answer.status, headers })
  }
  if (options.place === 'account')
    await serve('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: MOCK_ADMIN.username, password: MOCK_ADMIN.password }),
    })
  window.history.pushState({}, '', options.path)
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
  return { fake, fx, asked }
}

const text = () => document.body.textContent ?? ''
const button = (name: string) =>
  [...document.querySelectorAll('button, a')].find((b) => b.textContent?.trim() === name) as HTMLElement | undefined
const account = (used: boolean, name = ''): Place => ({ id: 'account', kind: 'account', name, used })
const pages = (used: boolean): Place => ({ id: 'local', kind: 'local', name: '', used })

describe("Me in a phone's local place", () => {
  it('says what the place is, and leads to the sign-in', async () => {
    const { fake, asked } = await boot({ path: '/me', place: 'local', places: [pages(true), account(false)] })
    await waitFor(() => expect(button('登录')).toBeTruthy())
    expect(text()).toContain('此设备')
    expect(text()).toContain('仅保存在此设备上')
    expect(text()).not.toContain('退出登录')
    await click(button('登录')!)
    await waitFor(() =>
      expect(fake.calls).toContainEqual({ name: 'places.open', payload: { id: 'account', path: '/login' } }),
    )
    expect(asked.filter((a) => !a.includes(' /device/api/'))).toEqual([])
  })

  it('names the account when somebody is signed in, and opens it where it was', async () => {
    const { fake } = await boot({ path: '/me', place: 'local', places: [pages(true), account(true, 'Danika')] })
    await waitFor(() => expect(button('Danika')).toBeTruthy())
    expect(button('登录')).toBeUndefined()
    await click(button('Danika')!)
    await waitFor(() => expect(fake.calls).toContainEqual({ name: 'places.open', payload: { id: 'account' } }))
  })

  it.each([
    ['newer', apiErrorText('newer', {}), tpl.openFailed],
    ['failed', tpl.openFailed, apiErrorText('newer', {})],
  ])('says why it does not open: %s', async (code, said, not) => {
    const open = () => {
      throw Object.assign(new Error(code), { code })
    }
    await boot({
      path: '/me',
      place: 'local',
      places: [pages(true), account(true, 'Danika')],
      answers: { 'places.open': open },
    })
    await waitFor(() => expect(button('Danika')).toBeTruthy())
    await click(button('Danika')!)
    await waitFor(() => expect(text()).toContain(said))
    expect(text()).not.toContain(not)
    // (It would stay on into the next test.)
    toast.dismiss()
    await waitFor(() => expect(text()).not.toContain(said))
  })
})

// One entry, at the foot of the sidebar of a window wider than a phone, on every platform.
describe('the way to the account in the sidebar', () => {
  const inFoot = (name: string) =>
    [...document.querySelectorAll<HTMLElement>('[data-slot="sidebar-footer"] button')].find(
      (b) => b.textContent?.trim() === name,
    )

  it.each(['ios', 'desktop'] as const)('leads to the sign-in: %s', async (platform) => {
    const { fake, asked } = await boot({
      path: '/',
      place: 'local',
      places: [pages(true), account(false)],
      width: 1180,
      platform,
      more: platform === 'desktop',
    })
    await waitFor(() => expect(inFoot('登录')).toBeTruthy())
    await click(inFoot('登录')!)
    await waitFor(() =>
      expect(fake.calls).toContainEqual({ name: 'places.open', payload: { id: 'account', path: '/login' } }),
    )
    // Only a phone's engine is reached below /device/api.
    expect(asked.every((a) => a.includes(' /device/api/') === (platform === 'ios'))).toBe(true)
  })

  it('names the account that is signed in', async () => {
    await boot({ path: '/', place: 'local', places: [pages(true), account(true)], width: 1180, platform: 'desktop' })
    await waitFor(() => expect(inFoot('你的账号')).toBeTruthy())
    expect(inFoot('登录')).toBeUndefined()
  })

  it.each([
    ['names no account', ['places.list', 'places.open'], [pages(true)]],
    ['cannot open one', ['places.list'], [pages(true), account(false)]],
  ])('is not there where the shell %s', async (_, calls, places) => {
    await boot({ path: '/', place: 'local', places, width: 1180, platform: 'desktop', calls })
    await waitFor(() => expect(document.querySelector('[data-slot="sidebar-footer"] button')).toBeTruthy())
    expect(inFoot('登录')).toBeUndefined()
  })

  it('Me says the same in a narrow window of a computer, in its words', async () => {
    await boot({ path: '/me', place: 'local', places: [pages(true), account(false)], platform: 'desktop', more: true })
    await waitFor(() => expect(button('登录')).toBeTruthy())
    expect(text()).toContain('本机')
    expect(text()).toContain('仅保存在本机')
    expect(text()).not.toContain('此设备')
  })
})

describe('Me in the account place', () => {
  it.each([
    ['ios', true],
    ['ios', false],
    ['desktop', true],
    ['desktop', false],
  ] as const)("has this device's pages only once they were used: %s, %s", async (platform, used) => {
    await boot({ path: '/me', place: 'account', places: [pages(used), account(true, 'A')], platform })
    await waitFor(() => expect(button('设置')).toBeTruthy())
    expect(!!button(platform === 'ios' ? '此设备上的页面' : '本机页面')).toBe(used)
    expect(text()).not.toMatch(/仅保存在(此设备上|本机)/)
    // Copying them to the account is asked of an engine that only a phone's account place reaches.
    if (platform === 'desktop') expect(text()).not.toContain('将页面复制到账号')
  })
})

describe.each([
  ['without folders and repositories', false],
  ['with them', true],
])('a local engine %s', (_, more) => {
  it('offers a folder for a new space, and sync, only then', async () => {
    await boot({ path: '/me', place: 'local', places: [], more })
    await waitFor(() => expect(button('新建空间')).toBeTruthy())
    await click(button('新建空间')!)
    await waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeTruthy())
    const dialog = document.querySelector('[role="dialog"]')!
    expect(!!dialog.querySelector('input[type="checkbox"]')).toBe(more)
    expect(dialog.textContent).not.toMatch(/电脑/)
  })

  it('lists Sync in the settings only then', async () => {
    await boot({ path: '/settings', place: 'local', places: [], more })
    const entry = (id: string) => document.querySelector(`a[href*="/settings/${id}"]`)
    await waitFor(() => expect(entry('import')).toBeTruthy())
    expect(!!entry('sync')).toBe(more)
  })
})

describe('removing a space where there are no folders', () => {
  it('says that the pages are deleted, asks for the name, and deletes the files', async () => {
    const { asked } = await boot({ path: '/me', place: 'local', places: [] })
    await waitFor(() => expect(document.querySelector('[data-slot="me-page"] [aria-haspopup="menu"]')).toBeTruthy())
    await click(document.querySelector<HTMLElement>('[data-slot="me-page"] [aria-haspopup="menu"]')!)
    const item = () =>
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => /删除空间/.test(i.textContent ?? ''))
    await waitFor(() => expect(item()).toBeTruthy())
    await click(item()!)
    await waitFor(() => expect(document.querySelector('[role="dialog"]')).toBeTruthy())
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!
    expect(dialog.textContent).toMatch(/全部页面及其待办将从此设备上删除/)
    expect(dialog.textContent).toMatch(/删除「[^」]+」？/)
    expect(dialog.textContent).not.toMatch(/移除/)
    expect(dialog.querySelector('input[type="checkbox"]')).toBeNull()
    expect(dialog.querySelector('[data-slot="space-path"]')).toBeNull()
    const submit = dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!
    expect(submit.textContent).toBe('删除')
    expect(submit.disabled).toBe(true)
    const name = /“([^”]+)”|「([^」]+)」/.exec(dialog.textContent!)!
    const field = dialog.querySelector('input')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, name[1] ?? name[2])
      field.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(submit.disabled).toBe(false)
    await click(submit)
    await waitFor(() =>
      expect(asked.some((a) => /^DELETE \/device\/api\/spaces\/[^/?]+\?files=delete$/.test(a))).toBe(true),
    )
  })
})

// Every entry of the menus of the local place, by name: what a server or an account is needed for (sharing, publishing,
// members, …) has no place in them, and a new entry comes in here only by hand, once it works on the device alone.
describe('the menus of the local place', () => {
  beforeAll(installDomShims)
  const space = createFixtureServer({ mode: 'single', local: true }).data.spaces[0]!
  const page = space.pages.find((p) => p.folder === '随笔')!
  const at = `/s/${space.info.id}`
  const named = (name: string) =>
    [...document.querySelectorAll<HTMLElement>('button')].filter((b) =>
      (b.getAttribute('aria-label') ?? b.textContent!.trim()).startsWith(name),
    )
  const entries = () =>
    [...document.querySelectorAll('[role^="menuitem"], [role="option"]')]
      .map((i) => i.textContent!.trim())
      .filter(Boolean)
  const menuOf = async (path: string, name: string, which = 0, width = 375) => {
    await boot({ path, place: 'local', places: [], width })
    await waitFor(() => expect(named(name).at(which)).toBeTruthy())
    await click(named(name).at(which)!)
    await waitFor(() => expect(entries().length).toBeGreaterThan(0))
    return entries()
  }
  const PAGE = ['打开', '收藏', '置顶', '图标和颜色…', '选择', '移动到…', '删除…']
  const SPACE = ['重命名当前空间…', '删除空间…', '空间设置']

  it.each([
    [375, ['前往所在文件夹', '搜索…', '新建页面', '快速记录']],
    [1180, []],
  ])('has these for a page that is open, at %i', async (width, first) => {
    const got = await menuOf(`${at}/p/${page.id}`, '更多操作', 0, width)
    expect(got).toEqual([
      ...first,
      // No account here: what Share… opens has the copy alone.
      '分享…',
      '历史版本',
      '置顶',
      '图标和颜色…',
      '添加封面…',
      '页面宽度…标准',
      '创建副本',
      '移动到…',
      '删除页面…',
    ])
    await click(
      [...document.querySelectorAll<HTMLElement>('[role^="menuitem"], [role="option"]')].find(
        (i) => i.textContent!.trim() === '分享…',
      )!,
    )
    await waitFor(() =>
      expect(document.querySelector('[data-slot="copy-rows"], [data-choice="Markdown"]')).toBeTruthy(),
    )
    expect(
      document.querySelector('[data-slot="dialog-content"] [role="radiogroup"][aria-label]')?.textContent ?? '',
    ).not.toContain('分享链接')
    expect(document.querySelector('[data-slot="dialog-content"]')!.textContent).not.toContain('分享链接')
  })
  it('has these for a page in a list', async () => {
    expect(await menuOf(`${at}/recent`, '更多操作: ')).toEqual(PAGE)
  })
  it('has these for a folder', async () => {
    expect(await menuOf(`${at}/f/${page.folder}`, '更多操作: 2026')).toEqual([
      '打开',
      '收藏',
      '重命名…',
      '图标和颜色…',
      '设置类型…',
      '设置默认模板…',
      '导出文件夹…',
      '选择',
      '移动到…',
      '删除…',
    ])
  })
  it('has these for the folder that is shown', async () => {
    expect(await menuOf(`${at}/f/${page.folder}`, '更多操作')).toEqual(['新建', '标签', '来源', '正文摘要'])
  })
  it('has these for the space', async () => {
    expect(await menuOf('/me', '当前空间')).toEqual(SPACE)
  })
  it('has these for the space, in its switcher', async () => {
    // One space alone is no list: it is the head, with its two buttons (settings, renaming).
    expect(await menuOf(at, '切换空间')).toEqual(['设置', '重命名…', '新建空间…', '删除空间…'])
  })
  it('has these for pages that are selected', async () => {
    await menuOf(`${at}/recent`, '更多操作: ')
    await click([...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((i) => i.textContent === '选择')!)
    await waitFor(() => expect(document.querySelector('[role="toolbar"], [data-slot="selection-bar"]')).toBeTruthy())
    const bar = document.querySelector('[role="toolbar"], [data-slot="selection-bar"]')!
    expect(
      [...bar.querySelectorAll('button')].map((b) => b.getAttribute('aria-label') ?? b.textContent!.trim()),
    ).toEqual(['设置字段', '标签', '更多操作', '移动到', '删除', '取消选择'])
    await click(bar.querySelector<HTMLElement>('[aria-label="更多操作"]')!)
    await waitFor(() => expect(entries().length).toBeGreaterThan(0))
    expect(entries()).toEqual(['设置字段…', '标签…'])
  })
  it('has these for New', async () => {
    await boot({ path: at, place: 'local', places: [] })
    // (Once it is known that the space can be written in.)
    await waitFor(() => expect(named('存入收件箱').length).toBe(1))
    await click(document.querySelector<HTMLElement>('[data-nav="new"]')!)
    await waitFor(() => expect(entries().length).toBeGreaterThan(0))
    expect(entries()).toEqual(['页面新建于「我的笔记」', '快速记录存入「收件箱」'])
  })
  it('has these in Me and in the settings', async () => {
    const rows = (of: Element) =>
      [...of.querySelectorAll('button, a')].map((b) => b.textContent!.trim()).filter(Boolean)
    await boot({ path: '/me', place: 'local', places: [pages(true), account(false)] })
    await waitFor(() => expect(button('登录')).toBeTruthy())
    expect(rows(document.querySelector('[data-slot="me-page"]')!)).toEqual([
      '登录',
      space.info.name,
      '新建空间',
      '设置',
      '导入 Markdown',
      '新手引导',
      '浅色',
      '深色',
      '跟随系统',
    ])
  })
  it('has these sections of the settings', async () => {
    await boot({ path: `/settings/general?space=${space.info.id}`, place: 'local', places: [] })
    await waitFor(() => expect(document.querySelector('[data-section="general"]')).toBeTruthy())
    expect([...document.querySelectorAll<HTMLElement>('[data-section]')].map((s) => s.dataset.section)).toEqual([
      'preferences',
      'general',
      'types',
      'templates',
      'import',
      'storage',
      'about',
    ])
    // The home page's text is a part of General.
    await waitFor(() => expect(document.getElementById('home-heading')).toBeTruthy())
  })
})

// The switcher's menu, from the capsule of a phone's home and from the sidebar: the way to the other place, after the
// spaces and before what can be done with them.
describe('the other place in the space menu', () => {
  beforeAll(installDomShims)
  const space = createFixtureServer({ mode: 'single', local: true }).data.spaces[0]!
  const at = `/s/${space.info.id}`
  const trigger = () => document.querySelector<HTMLElement>('[data-slot="space-capsule"], [data-slot="switcher"]')
  const items = () => [...document.querySelectorAll<HTMLElement>('[role^="menuitem"]')]
  // A row is named by its name, a button in the head by what it is for.
  const named = (name: string) =>
    items().find(
      (i) =>
        (i.getAttribute('aria-label') ?? (i.querySelector('[data-slot="menu-name"]') ?? i).textContent!.trim()) ===
        name,
    )
  const menu = () => document.querySelector('[role="menu"]')
  const openMenu = async () => {
    await waitFor(() => expect(trigger()).toBeTruthy())
    await click(trigger()!)
    await waitFor(() => expect(menu()).toBeTruthy())
  }
  const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
  const widths = [
    ['ios', 375, '此设备上的页面', '仅保存在此设备上'],
    ['desktop', 1180, '本机页面', '仅保存在本机'],
  ] as const

  it.each(widths)('leads from the account to this device: %s', async (platform, width, entry, only) => {
    const { fake } = await boot({ path: '/', place: 'account', places: [pages(true), account(true)], platform, width })
    await openMenu()
    await waitFor(() => expect(named(entry)).toBeTruthy())
    expect(before(named('空间设置')!, named(entry)!)).toBe(true)
    expect(menu()!.textContent).not.toContain(only)
    expect(trigger()!.textContent).not.toContain(only)
    await click(named(entry)!)
    await waitFor(() => expect(fake.calls).toContainEqual({ name: 'places.open', payload: { id: 'local' } }))
  })

  it.each(widths)('is not there before this device’s pages were used: %s', async (platform, width, entry) => {
    await boot({ path: '/', place: 'account', places: [pages(false), account(true)], platform, width })
    await openMenu()
    expect(named(entry)).toBeUndefined()
  })

  it.each(widths)('leads to the sign-in, and says where the spaces are: %s', async (platform, width, _, only) => {
    const { fake } = await boot({ path: at, place: 'local', places: [pages(true), account(false)], platform, width })
    await openMenu()
    await waitFor(() => expect(named('登录')).toBeTruthy())
    expect(menu()!.textContent).toContain(only)
    expect(trigger()!.textContent).toContain(only)
    expect(trigger()!.getAttribute('aria-label')).toContain(only)
    await click(named('登录')!)
    await waitFor(() =>
      expect(fake.calls).toContainEqual({ name: 'places.open', payload: { id: 'account', path: '/login' } }),
    )
  })

  it('names the account that is signed in', async () => {
    const { fake } = await boot({ path: at, place: 'local', places: [pages(true), account(true, 'Danika')] })
    await openMenu()
    await waitFor(() => expect(named('Danika')).toBeTruthy())
    await click(named('Danika')!)
    await waitFor(() => expect(fake.calls).toContainEqual({ name: 'places.open', payload: { id: 'account' } }))
  })
})
