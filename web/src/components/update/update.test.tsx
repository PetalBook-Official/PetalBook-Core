// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { tup } from '@/i18n/update'
import { click, installDomShims, settle } from '@/testing/harness'
import { bootApp } from '@/testing/shellApp'

// The desktop app's own updates, in the whole app with a stand-in shell (docs/design/apps.md §7.9).

const CALLS = ['update.state', 'update.check', 'update.download', 'update.restart']
const state = (more: object = {}) => ({
  mode: 'self',
  step: 'none',
  version: '1.0.0',
  next: null,
  progress: null,
  checkedAt: null,
  problem: null,
  metered: false,
  returnedFrom: null,
  ...more,
})
const ready = (more: object = {}) => state({ step: 'ready', next: '1.1.0', ...more })
const shell = (answer: object, more: object = {}) => ({
  calls: CALLS,
  events: ['update.changed'],
  answers: { 'update.state': answer, 'update.check': answer, 'update.download': answer },
  ...more,
})

let app: Awaited<ReturnType<typeof bootApp>> | undefined
beforeAll(installDomShims)
afterEach(async () => {
  await app?.stop()
  app = undefined
  sessionStorage.clear()
  vi.unstubAllGlobals()
})

const $ = (s: string) => document.querySelector<HTMLElement>(s)
const card = () => $('[data-slot="update-card"]')
const about = () => $('[data-slot="about-update"]')
const made = (name: string) => app!.fake!.calls.filter((c) => c.name === name).length
const emit = (s: object) => act(async () => app!.fake!.emit('update.changed', s))
const boot = async (options: Parameters<typeof bootApp>[0]) => {
  app = await bootApp(options)
  await settle(
    () =>
      $('[data-slot="sidebar-footer"], [data-slot="about"], [data-slot="bottom-bar"], [data-slot="sidebar"]') !== null,
    'the app',
  )
}

describe('where updates are shown', () => {
  it('not in a browser', async () => {
    await boot({})
    expect(card()).toBeNull()
  })

  it.each([
    ['an app without the calls', { calls: ['titlebar.set'], events: [] }],
    ['an app without the event', { calls: CALLS, events: [] }],
    ["a phone's app", { ...shell(ready()), platform: 'ios' as const }],
    ['a build with no updater', shell(ready({ mode: 'off' }))],
  ])('not in %s', async (_name, options) => {
    await boot({ shell: options })
    await act(async () => new Promise((r) => setTimeout(r, 50)))
    expect(card()).toBeNull()
    expect($('[data-slot="update-dot"]')).toBeNull()
  })
})

describe('the card', () => {
  it('says nothing while the app looks or downloads, and comes when a version is ready', async () => {
    await boot({ shell: shell(state({ step: 'checking' })) })
    await emit(state({ step: 'downloading', next: '1.1.0', progress: 0.4 }))
    expect(card()).toBeNull()
    await emit(ready())
    await settle(() => card() !== null, 'the card')
    expect(card()!.textContent).toContain(tup.ready)
    expect(card()!.textContent).toContain(tup.version('1.1.0'))
    expect(made('update.restart')).toBe(0)
  })

  it('is put off until the next start, with its dot', async () => {
    await boot({ shell: shell(ready()) })
    await settle(() => card() !== null, 'the card')
    await click($('[data-slot="update-later"]'))
    await settle(() => card() === null, 'put off')
    await emit(ready())
    expect(card()).toBeNull()
    expect($('[data-slot="update-dot"]')).toBeNull()
  })

  it('has its dot on the button of a sidebar that is shut', async () => {
    await boot({ shell: shell(ready()) })
    await settle(() => card() !== null, 'the card')
    expect($('[data-slot="update-dot"]')).toBeNull()
    await click($('[data-slot="sidebar-trigger"]'))
    await settle(() => $('[data-slot="update-dot"]') !== null, 'the dot')
    expect($('[data-slot="update-dot"]')!.closest('button')!.getAttribute('aria-label')).toContain(tup.ready)
  })

  it('on a narrow window is on "Me", with a dot on its entry', async () => {
    await boot({ shell: shell(ready()), phone: true, path: '/me' })
    await settle(() => card() !== null, 'the card')
    expect($('[data-nav="me"] [data-slot="update-dot"]')).not.toBeNull()
  })

  it("is at the foot of the administration's sidebar too", async () => {
    await boot({ shell: shell(ready()), path: '/admin' })
    await settle(() => card() !== null, 'the card')
  })

  it('restarts when asked', async () => {
    await boot({ shell: shell(ready()) })
    await settle(() => card() !== null, 'the card')
    await click($('[data-slot="update-restart"]'))
    await settle(() => made('update.restart') === 1, 'the restart')
  })

  it('waits for an upload under way, names it, and can be called off', async () => {
    await boot({ shell: shell(ready()) })
    await settle(() => card() !== null, 'the card')
    const { exchange } = await import('@/api/exchange')
    let done!: () => void
    const real = globalThis.fetch
    globalThis.fetch = ((url: string, init?: RequestInit) =>
      String(url) === '/api/slow'
        ? new Promise<Response>(
            (r) => (done = () => r(new Response(null, { status: 204, headers: { 'PetalBook-API': '1' } }))),
          )
        : real(url, init)) as typeof fetch
    const upload = exchange('/api/slow', { method: 'POST', headers: {}, body: 'x', kind: 'upload' })
    // Held open, a window refuses to close.
    const leaving = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(leaving)
    expect(leaving.defaultPrevented).toBe(true)

    await click($('[data-slot="update-restart"]'))
    await settle(() => $('[data-slot="update-waiting"]') !== null, 'the wait')
    expect($('[data-slot="update-waiting"]')!.textContent).toContain(tup.work.upload)
    expect(made('update.restart')).toBe(0)
    await act(async () => {
      done()
      await upload
    })
    await settle(() => made('update.restart') === 1, 'the restart')
    const after = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(after)
    expect(after.defaultPrevented).toBe(false)
  })
})

describe('after the restart', () => {
  it('says once that the app is updated, with what is new', async () => {
    localStorage.setItem('pb.update.seen', '1.0.0')
    localStorage.setItem('pb.update.news', JSON.stringify({ version: '1.1.0', news: 'https://example.com/new' }))
    await boot({ shell: shell(state({ version: '1.1.0' })) })
    await settle(() => document.body.textContent!.includes(tup.updated('1.1.0')), 'the message')
    expect(document.body.textContent).toContain(tup.news)
    expect(localStorage.getItem('pb.update.seen')).toBe('1.1.0')
  })

  it.each([
    ['the first start', null, '1.0.0'],
    ['the same version', '1.0.0', '1.0.0'],
    ['a way back', '1.1.0', '1.0.0'],
  ])('says nothing at %s', async (_name, seen, version) => {
    if (seen) localStorage.setItem('pb.update.seen', seen)
    await boot({ shell: shell(state({ version })) })
    await settle(() => localStorage.getItem('pb.update.seen') === version, 'the state')
    expect(document.body.textContent).not.toContain(tup.updated(version))
  })

  it('goes back to where the page was scrolled to', async () => {
    const scrolled = vi.fn()
    vi.stubGlobal('scrollTo', scrolled)
    Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: 5000 })
    localStorage.setItem('pb.update.place:/settings/about', JSON.stringify({ y: 700, at: Date.now() }))
    await boot({ shell: shell(state()), path: '/settings/about' })
    await settle(() => scrolled.mock.calls.some(([to]) => to?.top === 700), 'the place')
    expect(localStorage.getItem('pb.update.place:/settings/about')).toBeNull()
    delete (document.documentElement as { scrollHeight?: number }).scrollHeight
  })
})

describe('the place kept', () => {
  // As React's strict mode does, and a page that is drawn anew.
  it('is still gone back to when the following is stopped and started again at once', async () => {
    const scrolled = vi.fn()
    vi.stubGlobal('scrollTo', scrolled)
    Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: 5000 })
    localStorage.setItem('pb.update.place:/', JSON.stringify({ y: 700, at: Date.now() }))
    window.history.pushState({}, '', '/')
    const { restorePlace } = await import('@/lib/appUpdate')
    restorePlace()()
    const stop = restorePlace()
    await settle(() => scrolled.mock.calls.some(([to]) => to?.top === 700), 'the place')
    stop()
    expect(localStorage.getItem('pb.update.place:/')).toBeNull()
    delete (document.documentElement as { scrollHeight?: number }).scrollHeight
  })
})

describe('Settings, About', () => {
  const open = async (s: object) => {
    await boot({ shell: shell(s), path: '/settings/about' })
    await settle(() => about() !== null, 'the updates')
  }
  const view = () => about()!.dataset.view

  it('goes through the states', async () => {
    await open(state())
    expect(about()!.textContent).toContain(tup.neverChecked)
    await emit(state({ step: 'checking' }))
    expect(view()).toBe('checking')
    await emit(state({ checkedAt: Date.UTC(2026, 11, 23, 12) }))
    expect(about()!.textContent).toContain(tup.upToDate)
    expect($('[data-slot="update-checked"]')!.textContent).toContain('2026')
    await emit(state({ step: 'downloading', next: '1.1.0', progress: 0.4 }))
    expect($('[role="progressbar"]')!.getAttribute('aria-valuenow')).toBe('40')
    expect($('[data-slot="update-check"]')).toBeNull()
    await emit(ready({ news: 'https://example.com/new' }))
    expect(view()).toBe('ready')
    expect($('[data-slot="about-update"] [data-slot="update-restart"]')).not.toBeNull()
    expect($('[data-slot="about-update"] a[href="https://example.com/new"]')!.textContent).toBe(tup.news)
  })

  it('looks when asked', async () => {
    await open(state())
    await click($('[data-slot="update-check"]'))
    await settle(() => made('update.check') === 1, 'the look')
  })

  it.each(['offline', 'refused', 'space', 'failed'] as const)('says why it failed: %s', async (problem) => {
    await open(state({ problem }))
    expect(about()!.textContent).toContain(tup.problems[problem])
    expect(about()!.querySelector('a[href^="https://github.com/"]')!.textContent).toBe(tup.manual)
  })

  it('says that the installation does not update itself, and how to get the version', async () => {
    await open(state({ mode: 'tell', step: 'available', next: '1.1.0' }))
    expect(about()!.textContent).toContain(tup.tellOnly)
    expect(about()!.textContent).toContain(tup.available('1.1.0'))
    expect(about()!.querySelector('a')!.textContent).toBe(tup.manual)
  })

  it('offers the download on a metered network', async () => {
    await open(state({ step: 'available', next: '1.1.0', metered: true }))
    await click($('[data-slot="update-download"]'))
    await settle(() => made('update.download') === 1, 'the download')
  })

  it('names the version that did not start', async () => {
    await open(state({ returnedFrom: '1.1.0' }))
    expect(about()!.textContent).toContain(tup.returned('1.1.0'))
  })
})
