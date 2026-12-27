// To-dos in a phone's local place (docs/api.md, "To-dos on the device"; docs/design/apps.md §7.2, "Reminders"): the
// page asks the engine of the device, keeps nothing to send later, and hands the phone the list of reminders.

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { fixtureFetch } from '@/api/fixtures/fetch'
import { createFixtureServer, type FixtureServer } from '@/api/fixtures/server'
import type { ReminderItem } from '@/lib/shell'
import { onboardingKey } from '@/lib/onboarding'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { click, installDomShims, settle, type } from '@/testing/harness'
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

const DAY = 24 * 3_600_000
const iso = (ms: number) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z')

function row(fx: FixtureServer, id: string, title: string, at: number | null) {
  const now = iso(Date.now())
  fx.data.todos.rows.push({
    id,
    owner: 'local',
    title,
    space: null,
    page: null,
    pageTitle: null,
    access: 'ok',
    remindAt: at === null ? null : iso(at),
    tz: 'UTC',
    email: false,
    emailAllowed: false,
    repeat: null,
    done: null,
    firedAt: null,
    late: false,
    rev: 1,
    created: now,
    updated: now,
  })
}

async function boot(options: {
  path?: string
  // Without: a shell that does not know reminders.
  reminds?: false
  answer?: { notices: 'on' | 'off' | 'unasked'; exact: boolean }
  seed?: (fx: FixtureServer) => void
}) {
  vi.resetModules()
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null)
  setWidth(375, true)
  const fake: FakeShell = installFakeShell({
    platform: 'android',
    place: 'local',
    calls: options.reminds === false ? [] : ['reminders.set', 'reminders.settings'],
    events: ['app.state', 'nav.open'],
    answers: { 'reminders.set': options.answer ?? { notices: 'on', exact: true } },
  })
  const fx = createFixtureServer({ mode: 'single', local: true, now: () => Date.now() })
  ;(fx.data.auth as { local?: object }).local = { multiSpace: true, todos: true }
  localStorage.setItem(onboardingKey('local'), JSON.stringify({ state: 'done', at: '2026-01-01T00:00:00Z' }))
  options.seed?.(fx)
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
  window.history.pushState({}, '', options.path ?? '/todos')
  const { installNavOpen } = await import('@/lib/navOpen')
  installNavOpen()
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

const sent = (fake: FakeShell) =>
  fake.calls.filter((c) => c.name === 'reminders.set').map((c) => c.payload as { items: ReminderItem[]; ask?: true })
const last = (fake: FakeShell) => sent(fake).at(-1)!
const textOf = (e: Element) => e.textContent ?? ''
const text = () => document.body.textContent ?? ''
const notice = () => document.querySelector<HTMLElement>('[data-slot="reminders-notice"]')
const input = () => document.querySelector<HTMLInputElement>('input[aria-label="添加待办"]')!
const button = (name: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === name) as HTMLElement | undefined

describe('the to-dos of a phone’s local place', () => {
  beforeAll(installDomShims)
  it('are asked of the engine, with nothing kept in the window to be sent later', async () => {
    const { asked, fake } = await boot({ seed: (fx) => row(fx, '000000000000000001', '买花', null) })
    await waitFor(() => expect(text()).toContain('买花'))
    await type(input(), '浇水')
    await click(button('添加')!)
    await waitFor(() => expect(document.querySelectorAll('[data-todo]')).toHaveLength(2))
    expect(asked).toContain('POST /device/api/todos')
    expect(asked.filter((a) => !a.includes(' /device/api/'))).toEqual([])
    expect(Object.keys(localStorage).filter((k) => /todo/i.test(k))).toEqual([])
    // Neither has a time.
    expect(last(fake).items).toEqual([])
  })

  it('sends the whole list at the start, past a first page of overdue ones, soonest first and at most 100', async () => {
    const { fake } = await boot({
      seed: (fx) => {
        for (let i = 0; i < 60; i++)
          row(fx, `0000000000000001${String(i).padStart(2, '0')}`, `old ${i}`, Date.now() - 3 * DAY)
        for (let i = 0; i < 110; i++)
          row(fx, `0000000000000002${String(i).padStart(2, '0')}`, `next ${i}`, Date.now() + DAY + i * 60_000)
      },
    })
    await waitFor(() => expect(sent(fake).length).toBeGreaterThan(0))
    const { items, ask } = last(fake)
    expect(ask).toBeUndefined()
    expect(items).toHaveLength(100)
    expect(items[0]).toMatchObject({ title: 'next 0', body: '', path: '/todos' })
    expect(items[99]!.title).toBe('next 99')
  })

  it('names a to-do of an untitled page as the list does', async () => {
    const { fake } = await boot({
      seed: (fx) => {
        row(fx, '000000000000000001', '', Date.now() + DAY)
      },
    })
    await waitFor(() => expect(sent(fake).length).toBeGreaterThan(0))
    await waitFor(() => expect(last(fake).items.map((i) => i.title)).toEqual(['无标题页面']))
  })

  it('sends it again after each change and as the app comes and goes', async () => {
    const { fake } = await boot({ seed: (fx) => row(fx, '000000000000000001', '交房租', Date.now() + DAY) })
    await waitFor(() => expect(last(fake).items).toHaveLength(1))
    const before = sent(fake).length
    await act(async () => fake.emit('app.state', { active: false }))
    await waitFor(() => expect(sent(fake).length).toBeGreaterThan(before))
    await click(document.querySelector<HTMLElement>('[data-todo] input[type="checkbox"]')!)
    await waitFor(() => expect(last(fake).items).toEqual([]))
    expect(sent(fake).some((p) => p.ask)).toBe(false)
  })

  it('asks for the system’s permission only when a time was just set, and offers no e-mail', async () => {
    const { fake } = await boot({})
    await waitFor(() => expect(input()).toBeTruthy())
    await click(document.querySelector<HTMLElement>('button[title="设置提醒时间"]')!)
    await waitFor(() => expect(document.querySelector('[data-pick="tomorrow"]')).toBeTruthy())
    expect(document.querySelector('[data-slot="reminder-picker"]')!.textContent).not.toContain('邮件')
    await click(document.querySelector<HTMLElement>('[data-pick="tomorrow"]')!)
    await type(input(), '交房租')
    await click(button('添加')!)
    await waitFor(() => expect(last(fake).items.map((i) => i.title)).toEqual(['交房租']))
    expect(last(fake).ask).toBe(true)
  })

  it('says that notices are off, and leads to the system’s setting', async () => {
    const { fake } = await boot({
      answer: { notices: 'off', exact: true },
      seed: (fx) => row(fx, '000000000000000001', '交房租', Date.now() + DAY),
    })
    await waitFor(() => expect(notice()?.textContent).toContain('PetalBook 的通知已关闭，因此不会显示提醒。'))
    await click(button('打开设置')!)
    expect(fake.calls).toContainEqual({ name: 'reminders.settings', payload: { of: 'notices' } })
  })

  it('says that reminders may be late where exact times are not allowed', async () => {
    const { fake } = await boot({
      answer: { notices: 'on', exact: false },
      seed: (fx) => row(fx, '000000000000000001', '交房租', Date.now() + DAY),
    })
    await waitFor(() => expect(notice()?.textContent).toContain('提醒可能延迟最多一小时。'))
    await click(button('允许准时提醒')!)
    expect(fake.calls).toContainEqual({ name: 'reminders.settings', payload: { of: 'exact' } })
  })

  it('has no times in a shell that shows no reminders', async () => {
    const { fake } = await boot({ reminds: false, seed: (fx) => row(fx, '000000000000000001', '买花', null) })
    await waitFor(() => expect(text()).toContain('买花'))
    expect(document.querySelector('button[title="设置提醒时间"]')).toBeNull()
    expect(text()).not.toContain('提醒我')
    expect(sent(fake)).toEqual([])
  })

  it('sends it again once a page has another title or is deleted, and not for other changes', async () => {
    const on = createFixtureServer({ mode: 'single', local: true }).data.spaces[0]!
    const page = on.pages.find((p) => p.folder === '随笔' && p.meta.title)!
    const { fake, fx } = await boot({
      path: `/s/${on.info.id}/p/${page.id}`,
      seed: (fx) => {
        row(fx, '000000000000000001', '', Date.now() + DAY)
        const r = fx.data.todos.rows.at(-1)!
        Object.assign(r, { space: { id: on.info.id, name: on.info.name }, page: page.id, pageTitle: 'x' })
      },
    })
    const field = (label: string) =>
      document.querySelector<HTMLTextAreaElement>(`textarea[aria-label="${label}"], input[aria-label="${label}"]`)
    await waitFor(() => expect(field('无标题')).toBeTruthy())
    await waitFor(() => expect(last(fake).items.map((i) => i.title)).toEqual([page.meta.title]))
    const stored = () => fx.data.spaces[0]!.drafts[page.id]?.meta
    let before = sent(fake).length
    await type(field('副标题')!, '另一个副标题')
    await settle(() => stored()?.subtitle === '另一个副标题', 'stored')
    await act(() => new Promise((r) => setTimeout(r, 100)))
    expect(sent(fake).length).toBe(before)
    before = sent(fake).length
    for (const s of ['新', '新标', '新标题']) await type(field('无标题')!, s)
    await waitFor(() => expect(last(fake).items.map((i) => i.title)).toEqual(['新标题']))
    expect(sent(fake).length).toBe(before + 1)

    await click(document.querySelector<HTMLElement>('button[aria-label="更多操作"]')!)
    const entry = () =>
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"], [role="option"]')].find((i) =>
        /删除页面/.test(textOf(i)),
      )
    await waitFor(() => expect(entry()).toBeTruthy())
    await click(entry()!)
    // (The reminder under the title has a button of the same name.)
    const yes = () =>
      [...document.querySelectorAll<HTMLElement>('[role$="dialog"] button')].find((b) => textOf(b) === '删除')
    await waitFor(() => expect(yes()).toBeTruthy())
    await click(yes()!)
    await waitFor(() => expect(last(fake).items.map((i) => i.path)).toEqual(['/todos']))
  })

  it('goes where a tapped reminder leads', async () => {
    const { fake } = await boot({ path: '/me' })
    await waitFor(() => expect(text()).toContain('仅保存在此设备上'))
    await act(async () => fake.emit('nav.open', { path: '/todos' }))
    await waitFor(() => expect(input()).toBeTruthy())
  })
})
