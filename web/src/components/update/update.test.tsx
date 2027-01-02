// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { tup } from '@/i18n/update'
import { click, installDomShims, settle } from '@/testing/harness'
import { bootApp } from '@/testing/shellApp'
import type { PetalbookShell } from '@/lib/shell'

// An app's own updates, in the whole app with a stand-in shell (docs/design/apps.md §7.9).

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
    // The app lists all four (PetalBook-Desktop): without one there would be a button that does nothing.
    ['an app without the download call', shell(ready(), { calls: CALLS.filter((c) => c !== 'update.download') })],
    ["a phone's app from a store", { platform: 'android' as const, calls: ['update.store'], events: [] }],
    ['a build with no updater', shell(ready({ mode: 'off' }))],
  ])('not in %s', async (_name, options) => {
    await boot({ shell: options })
    await act(async () => new Promise((r) => setTimeout(r, 50)))
    expect(card()).toBeNull()
    expect($('[data-slot="update-dot"]')).toBeNull()
  })
})

// The build of the Android app that comes from the website has the calls of the desktop's, and `update.store` too: it is
// the calls that decide, not the platform.
describe("in a phone's app that updates itself", () => {
  const phone = (answer: object) => shell(answer, { platform: 'android' as const, calls: [...CALLS, 'update.store'] })

  it('has its card on "Me" and its dot, and restarts', async () => {
    await boot({ shell: phone(ready()), phone: true, path: '/me' })
    await settle(() => card() !== null, 'the card')
    expect($('[data-nav="me"] [data-slot="update-dot"]')).not.toBeNull()
    await click($('[data-slot="update-restart"]'))
    await settle(() => made('update.restart') === 1, 'the restart')
  })

  it('has its state in Settings, About, with the download page for a version got by hand', async () => {
    await boot({ shell: phone(state({ problem: 'failed' })), phone: true, path: '/settings/about' })
    await settle(() => about() !== null, 'the updates')
    expect(about()!.querySelector('a')!.getAttribute('href')).toBe('https://petalbook.app/download/')
    expect(made('update.store')).toBe(0)
  })

  it('says nothing of a window, a browser or a computer', async () => {
    const { updateEn } = await import('@/i18n/update/en-US')
    const { updateZhCN } = await import('@/i18n/update/zh-CN')
    for (const words of [updateEn, updateZhCN]) {
      const all = Object.values(words).flatMap((v) =>
        typeof v === 'function'
          ? [(v as (...a: string[]) => string)('x', 'y')]
          : typeof v === 'string'
            ? [v]
            : Object.values(v),
      )
      for (const text of all)
        expect(text).not.toMatch(/window|browser|desktop|computer|disk|窗口|浏览器|桌面|电脑|磁盘/i)
    }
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

// Typed as a person does: React hears the value's own setter and the input event.
const type = (el: Element | null, value: string) =>
  act(async () => {
    const field = el as HTMLTextAreaElement
    field.focus()
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, value)
    field.dispatchEvent(new Event('input', { bubbles: true }))
  })
const closing = () => {
  const e = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(e)
  return e.defaultPrevented
}
// A fetch whose `/api/slow…` requests are answered by hand.
const held = () => {
  const real = globalThis.fetch
  const sent: { answer: () => void; lose: () => void }[] = []
  globalThis.fetch = ((url: string, init?: RequestInit) =>
    String(url).startsWith('/api/slow')
      ? new Promise<Response>((ok, no) =>
          sent.push({
            answer: () => ok(new Response(null, { status: 204, headers: { 'PetalBook-API': '1' } })),
            lose: () => no(new TypeError('gone')),
          }),
        )
      : real(url, init)) as typeof fetch
  return sent
}

describe('a restart the app refuses', () => {
  it('is asked for again when the window is in front again', async () => {
    await boot({ shell: shell(ready(), { events: ['update.changed', 'app.focus'] }) })
    await settle(() => card() !== null, 'the card')
    const stand = (window as unknown as { petalbookShell: PetalbookShell }).petalbookShell
    const call = stand.call
    let front = false
    stand.call = (name, payload) => {
      const answer = call(name, payload)
      return name === 'update.restart' && !front ? Promise.reject({ code: 'denied', message: 'not in front' }) : answer
    }
    await act(async () => app!.fake!.emit('app.focus', { focused: false }))
    await click($('[data-slot="update-restart"]'))
    await settle(() => made('update.restart') === 1, 'the first try')
    await settle(() => $('[data-slot="update-front"]') !== null, 'the wait for the window')
    expect($('[data-slot="update-front"]')!.textContent).toContain(tup.front)
    front = true
    await act(async () => app!.fake!.emit('app.focus', { focused: true }))
    await settle(() => made('update.restart') === 2, 'the second try')
  })
})

describe('text that was typed and not sent', () => {
  const onDrop = async () => {
    await boot({ shell: shell(ready()), path: '/drop' })
    await settle(() => card() !== null && $('main textarea') !== null, 'the drop box')
    await type($('main textarea'), 'UNSENT WORDS')
  }

  it('is named before a restart, which then waits for a yes', async () => {
    await onDrop()
    expect(closing()).toBe(true)
    await click($('[data-slot="update-restart"]'))
    await settle(() => $('[data-slot="update-unsent"]') !== null, 'the question')
    expect($('[data-slot="update-unsent"]')!.textContent).toContain(tup.unsent)
    expect(made('update.restart')).toBe(0)
    await click($('[data-slot="update-anyway"]'))
    await settle(() => made('update.restart') === 1, 'the restart')
    // The app closes the window now: the page does not hold it open.
    expect(closing()).toBe(false)
  })

  it('stays when the person goes back to it', async () => {
    await onDrop()
    await click($('[data-slot="update-restart"]'))
    await settle(() => $('[data-slot="update-unsent"]') !== null, 'the question')
    await click($('[data-slot="update-back"]'))
    await settle(() => $('[data-slot="update-restart"]') !== null, 'the button')
    expect(made('update.restart')).toBe(0)
    expect(($('main textarea') as HTMLTextAreaElement).value).toBe('UNSENT WORDS')
  })

  it('is not asked about once the field is empty again', async () => {
    await onDrop()
    await type($('main textarea'), '')
    expect(closing()).toBe(false)
    await click($('[data-slot="update-restart"]'))
    await settle(() => made('update.restart') === 1, 'the restart')
  })
})

describe('a request between an attempt and its repeat', () => {
  it('is still work under way', async () => {
    await boot({ shell: shell(ready()) })
    await settle(() => card() !== null, 'the card')
    const sent = held()
    const { request } = await import('@/api/client')
    const { workUnderWay } = await import('@/api/exchange')
    const { connection } = await import('@/api/exchange')
    let back!: (reached: boolean) => void
    vi.spyOn(connection, 'decided').mockImplementation(() => new Promise<boolean>((r) => (back = r)))
    const change = request('/slow/import', { method: 'POST' }).catch(() => {})
    await settle(() => sent.length === 1, 'the request')
    await act(async () => sent[0].lose())
    await settle(() => back !== undefined, 'the wait for the server')
    expect(workUnderWay()).toEqual(['import'])
    await act(async () => {
      back(false)
      await change
    })
    expect(workUnderWay()).toEqual([])
  })
})

describe('the place noted', () => {
  it('is not noted when the page is only asked whether it may close', async () => {
    await boot({ shell: shell(ready()), path: '/settings/about' })
    await settle(() => card() !== null || about() !== null, 'the updates')
    vi.stubGlobal('scrollY', 800)
    closing()
    expect(localStorage.getItem('pb.update.place:/settings/about')).toBeNull()
  })

  it('is noted when the window really closes', async () => {
    const added = vi.spyOn(window, 'addEventListener')
    await boot({ shell: shell(ready()), path: '/settings/about' })
    await settle(() => about() !== null, 'the updates')
    vi.stubGlobal('scrollY', 800)
    for (const [name, listener] of added.mock.calls)
      if (name === 'beforeunload' && String(listener).includes('isTrusted'))
        (listener as (e: object) => void)({ isTrusted: true, preventDefault: () => {} })
    expect(localStorage.getItem('pb.update.place:/settings/about')).toContain('800')
  })

  it('does not pull a link to a heading away', async () => {
    const scrolled = vi.fn()
    vi.stubGlobal('scrollTo', scrolled)
    Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: 5000 })
    localStorage.setItem('pb.update.place:/', JSON.stringify({ y: 700, at: Date.now() }))
    window.history.pushState({}, '', '/#heading')
    const { restorePlace } = await import('@/lib/appUpdate')
    const stop = restorePlace()
    await new Promise((r) => setTimeout(r, 250))
    stop()
    expect(scrolled).not.toHaveBeenCalled()
    window.history.pushState({}, '', '/')
    delete (document.documentElement as { scrollHeight?: number }).scrollHeight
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
    expect(about()!.querySelector('a[href="https://petalbook.app/download/"]')!.textContent).toBe(tup.manual)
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

  it.each([
    ['on a metered network', { metered: true }, 'update-download'],
    ['in an app that only tells', { mode: 'tell' }, 'update-check'],
  ])('keeps a known version when a later look fails, %s', async (_name, more, button) => {
    await open(state({ step: 'available', next: '1.1.0', problem: 'offline', ...more }))
    expect(about()!.textContent).toContain(tup.available('1.1.0').slice(0, 9))
    expect(about()!.textContent).toContain(tup.problems.offline)
    expect($(`[data-slot="${button}"]`)).not.toBeNull()
  })

  it('names the version that did not start', async () => {
    await open(state({ returnedFrom: '1.1.0' }))
    expect(about()!.textContent).toContain(tup.returned('1.1.0'))
  })
})
