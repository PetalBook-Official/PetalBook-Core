// What a phone's local place shows and hides (docs/design/apps.md §6.8, "What is shown in the local place"): by
// `local.folders` and `local.sync` of the session, and the two ways between the places.

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fixtureFetch } from '@/api/fixtures/fetch'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { createFixtureServer, type FixtureServer } from '@/api/fixtures/server'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { click, settle } from '@/testing/harness'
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
  // Whether spaces can be folders and follow repositories, as the desktop's engine says.
  more?: boolean
}) {
  vi.resetModules()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null)
  setWidth(375, true)
  const fake: FakeShell = installFakeShell({
    platform: 'ios',
    place: options.place,
    calls: ['places.list', 'places.open'],
    answers: { 'places.list': options.places },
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
})

describe("Me in a phone's account place", () => {
  it.each([true, false])("has this device's pages only once they were used: %s", async (used) => {
    await boot({ path: '/me', place: 'account', places: [pages(used), account(true, 'A')] })
    await waitFor(() => expect(button('设置')).toBeTruthy())
    expect(!!button('此设备上的页面')).toBe(used)
    expect(text()).not.toContain('仅保存在此设备上')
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
