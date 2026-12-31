// @vitest-environment jsdom
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import type { Notice } from '@/lib/shell'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { Route, Routes } from 'react-router'
import { NotificationSettings } from '@/components/notifications/NotificationSettings'
import { BrowserNotifier } from '@/components/notifications/BrowserNotifier'
import { browserNotifyState, disableBrowserNotify, enableBrowserNotify } from '@/lib/browserNotify'
import { tn } from '@/i18n/notify'
import { addProblems } from '@/api/fixtures/data/area'
import { invitedBy } from '@/api/fixtures/data/scenes'
import { addNotification } from '@/api/fixtures/data/area'
import { useSession, useSpaces, useUnreadCount } from '@/api/hooks'
import { click, installDomShims, mount, settle, type FxMounted } from '@/testing/harness'
import { browserPrefs, setPrefsStore, type PrefsStore } from '@/lib/prefsStore'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  vi.unstubAllGlobals()
})

// A stand-in for the Notifications API: what the browser would say, and the notices it was asked to show.
function fakeNotification(permission: NotificationPermission, asked: NotificationPermission = 'granted') {
  const shown: { title: string; body?: string }[] = []
  const requests: number[] = []
  class FakeNotification {
    static permission = permission
    static requestPermission = vi.fn(async () => {
      requests.push(1)
      FakeNotification.permission = asked
      return asked
    })
    onclick: (() => void) | null = null
    title: string
    constructor(title: string, opts?: NotificationOptions) {
      this.title = title
      shown.push({ title, body: opts?.body })
    }
    close() {}
  }
  vi.stubGlobal('Notification', FakeNotification)
  Object.defineProperty(window, 'Notification', { value: FakeNotification, configurable: true, writable: true })
  return { shown, requests, Fake: FakeNotification }
}

describe('the state of the browser notifications', () => {
  it('is off until the person opts in, and the browser is asked only then', async () => {
    const f = fakeNotification('default')
    expect(browserNotifyState()).toBe('off')
    expect(f.requests).toHaveLength(0)
    expect(await enableBrowserNotify()).toBe('on')
    expect(f.requests).toHaveLength(1)
    expect(browserNotifyState()).toBe('on')
    expect(disableBrowserNotify()).toBe('off')
    // Allowed already: switching on again does not ask again.
    expect(await enableBrowserNotify()).toBe('on')
    expect(f.requests).toHaveLength(1)
  })

  it('is denied when the browser refuses, and stays off', async () => {
    fakeNotification('default', 'denied')
    expect(await enableBrowserNotify()).toBe('denied')
    expect(browserNotifyState()).toBe('denied')
  })

  it('knows a browser without them', () => {
    vi.stubGlobal('Notification', undefined)
    delete (window as { Notification?: unknown }).Notification
    expect(browserNotifyState()).toBe('unsupported')
  })
})

describe('the opt-in in the settings, where nothing is pushed', () => {
  const routes = (
    <Routes>
      <Route path="*" element={<NotificationSettings />} />
    </Routes>
  )
  const buttonNamed = (name: string) => [...document.querySelectorAll('button')].find((b) => b.textContent === name)
  const text = () => document.body.textContent!

  it('asks the browser only after the press, and turns off again', async () => {
    const f = fakeNotification('default')
    m = await mount(routes, { fixtures: { mode: 'single' } })
    await settle(() => !!buttonNamed(tn.push.enable), 'the section')
    expect(text()).toContain(tn.push.off)
    expect(f.requests).toHaveLength(0)
    await click(buttonNamed(tn.push.enable))
    await settle(() => !!buttonNamed(tn.push.disable), 'on')
    expect(f.requests).toHaveLength(1)
    expect(text()).toContain(tn.browser.onWhileOpen)
    // Whether a notice says who and what is asked where it is shown.
    expect(document.getElementById('pref-notify-details')).not.toBeNull()
    await click(buttonNamed(tn.push.disable))
    await settle(() => !!buttonNamed(tn.push.enable), 'off again')
    expect(localStorage.getItem('pb.notify.browser')).toBe('false')
  })

  it('is not there in an app, where no notice can be shown', async () => {
    fakeNotification('denied')
    const shell = installFakeShell()
    try {
      m = await mount(routes, { fixtures: { mode: 'single' } })
      await settle(() => m!.qc.getQueryData(['session']) !== undefined, 'the session')
      expect(text()).not.toContain(tn.browser.heading)
      expect(text()).not.toContain(tn.push.denied)
    } finally {
      shell.remove()
    }
  })

  it('explains a refusal and a browser that has none, with nothing to press', async () => {
    fakeNotification('denied')
    m = await mount(routes, { fixtures: { mode: 'single' } })
    await settle(() => text().includes(tn.push.denied), 'the refusal')
    expect(buttonNamed(tn.push.enable)).toBeUndefined()
    await m.unmount()
    m = undefined
    vi.stubGlobal('Notification', undefined)
    delete (window as { Notification?: unknown }).Notification
    m = await mount(routes, { fixtures: { mode: 'single' } })
    await settle(() => text().includes(tn.browser.unsupported), 'the state')
  })
})

describe('the switching off follows the person', () => {
  it('is kept in the person’s preferences, not in this browser alone', async () => {
    fakeNotification('granted')
    const kept: Record<string, unknown> = {}
    const store: PrefsStore = {
      read: (k) => (k in kept ? kept[k] : null),
      write: (k, v) => void (kept[k] = v),
      remove: (k) => void delete kept[k],
    }
    setPrefsStore(store)
    try {
      expect(disableBrowserNotify()).toBe('off')
      expect(kept['pb.notify.browser']).toBe(false)
      expect(localStorage.getItem('pb.notify.browser')).toBeNull()
      // Another person signs in on this browser: their preferences say nothing, so it is on for them.
      for (const k of Object.keys(kept)) delete kept[k]
      expect(browserNotifyState()).toBe('on')
    } finally {
      setPrefsStore(browserPrefs)
    }
  })
})

// The account says that a notice is not to name anybody.
async function unnamed() {
  m!.fx.data.push.prefs[m!.fx.data.auth.signedIn!] = { groups: {}, details: false }
  await act(() => m!.qc.invalidateQueries({ queryKey: ['account', 'notifications'] }))
  await settle(
    () => m!.qc.getQueryData<{ details: boolean }>(['account', 'notifications'])?.details === false,
    'unnamed',
  )
}

describe('the notice itself', () => {
  const scene = async () => {
    const f = fakeNotification('granted')
    browserPrefs.write('pb.notify.browser', true)
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    m = await mount(
      <>
        <BrowserNotifier />
        <p data-testid="x" />
      </>,
      { signIn: true, fixtures: { mode: 'accounts' } },
    )
    await settle(() => m!.qc.getQueryData(['notifications', 'unread']) !== undefined, 'the first count')
    // The notifier has taken the first count in (its effect runs after the render that brings it), so the next one is
    // a rise and not the first it sees, however slow the machine.
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50))
    })
    return f
  }

  it('says only how many came where the person wants no details', async () => {
    const f = await scene()
    await unnamed()
    expect(f.shown).toHaveLength(0)
    invitedBy(m!.fx, 'sharer', 'editor', '团队')
    await m!.qc.invalidateQueries({ queryKey: ['notifications', 'unread'] })
    await settle(() => f.shown.length === 1, 'the notice')
    expect(f.shown[0].title).toBe(tn.browser.count(1))
    expect(f.shown[0].title).not.toContain('团队')
    expect(f.shown[0].body ?? '').not.toContain('团队')
    expect(f.shown[0].body ?? '').not.toContain('sharer')
  })

  it('shows the newest event, with its details when the person asked for them, not an older problem', async () => {
    browserPrefs.write('pb.notify.details', true)
    const f = await scene()
    // A problem in a space the person writes in, there before.
    const own = invitedBy(m!.fx, 'first', 'editor', '旧的', '2026-11-25T09:00:00Z')
    addProblems(m!.fx.data, own.data.info, { no_id: 1 })
    await m!.qc.invalidateQueries({ queryKey: ['notifications', 'unread'] })
    await settle(() => f.shown.length === 1, 'the first notice')
    invitedBy(m!.fx, 'sharer', 'editor', '团队')
    await m!.qc.invalidateQueries({ queryKey: ['notifications', 'unread'] })
    await settle(() => f.shown.length === 2, 'the notice')
    expect(f.shown[1].title).toContain('将你加入「团队」')
    expect(f.shown[1].body).toContain('编辑者')
  })

  it('is not shown without the opt-in, nor while the page is in front', async () => {
    const f = fakeNotification('granted')
    m = await mount(<BrowserNotifier />, { signIn: true, fixtures: { mode: 'accounts' } })
    await settle(() => m!.qc.getQueryData(['notifications', 'unread']) !== undefined, 'the first count')
    invitedBy(m.fx, 'sharer', 'editor', '团队')
    await m.qc.invalidateQueries({ queryKey: ['notifications', 'unread'] })
    await settle(() => m!.qc.getQueryData(['notifications', 'unread']) === 1, 'the count')
    expect(f.shown).toHaveLength(0)
    browserPrefs.write('pb.notify.browser', true)
    invitedBy(m.fx, 'third', 'viewer', '另一个')
    await m.qc.invalidateQueries({ queryKey: ['notifications', 'unread'] })
    await settle(() => m!.qc.getQueryData(['notifications', 'unread']) === 2, 'two')
    // jsdom's document is visible and has focus: nothing is shown over a page that is being looked at.
    expect(f.shown).toHaveLength(0)
  })

  it('reads the list of spaces again, with or without the opt-in: what came may be an invitation', async () => {
    function Names() {
      const names = useSpaces().data?.spaces.map((s) => s.name)
      // Counted once the session is known, as the notifier does: its first count is what later ones are held against.
      return (
        <p data-testid="names" data-count={useUnreadCount(!!useSession().data?.user).data}>
          {names?.join()}
        </p>
      )
    }
    m = await mount(
      <>
        <BrowserNotifier />
        <Names />
      </>,
      { signIn: true, fixtures: { mode: 'accounts' } },
    )
    const names = () => document.querySelector('[data-testid="names"]')!.textContent ?? ''
    await settle(() => names() !== '', 'the spaces')
    // Drawn, not only read: the notifier counts from what it has been drawn with.
    await settle(() => document.querySelector('[data-testid="names"][data-count]') !== null, 'the first count')
    invitedBy(m.fx, 'sharer', 'editor', '团队')
    await m.qc.invalidateQueries({ queryKey: ['notifications', 'unread'] })
    await settle(() => names().includes('团队'), 'the shared space in the list')
  })
})

describe('the notices of an app whose shell shows them', () => {
  let shell: FakeShell
  const shown = () => shell.calls.filter((c) => c.name === 'notify.show').map((c) => c.payload as Notice)
  const watched = () => shell.calls.filter((c) => c.name === 'notify.watch').at(-1)?.payload
  const count = () => m!.qc.getQueryData(['notifications', 'unread'])
  const open = async (calls = ['notify.show', 'notify.watch']) => {
    shell = installFakeShell({ calls, place: 'account' })
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    m = await mount(<BrowserNotifier />, { signIn: true, fixtures: { mode: 'accounts' } })
    await settle(() => count() !== undefined, 'the first count')
    await act(() => new Promise((r) => setTimeout(r, 50)))
  }
  const comes = async () => {
    const was = shown().length
    await m!.qc.invalidateQueries({ queryKey: ['notifications', 'unread'] })
    await settle(() => shown().length > was, 'the notice')
  }
  const due = (title: string, more: object = {}) =>
    addNotification(m!.fx.data, 'todo', 'SPACE1', {
      todo: 'T',
      title,
      space: '家',
      page: 'P1',
      at: '2026-12-22T09:00:00Z',
      ...more,
    })
  afterEach(() => shell.remove())

  it('are on without a question, say how many came, and name a to-do and its space', async () => {
    await open()
    await unnamed()
    expect(watched()).toEqual({ on: true, unread: 0 })
    invitedBy(m!.fx, 'sharer', 'editor', '团队')
    await comes()
    expect(shown()).toMatchObject([{ title: tn.browser.count(1), body: '', path: '/notifications' }])
    due('交房租')
    await comes()
    expect(shown()[1]).toMatchObject({ title: '交房租', body: '家', path: '/s/SPACE1/p/P1' })
    expect(watched()).toEqual({ on: true, unread: 2 })
    expect(new Set(shown().map((n) => n.id)).size).toBe(2)
  })
  it('are none once the person turned them off, and the shell is told', async () => {
    browserPrefs.write('pb.notify.app', false)
    await open()
    expect(watched()).toEqual({ on: false, unread: 0 })
    due('交房租')
    await m!.qc.invalidateQueries({ queryKey: ['notifications', 'unread'] })
    await settle(() => count() === 1, 'the count')
    expect(shown()).toEqual([])
  })
  it('leave out the to-dos where the shell shows their reminders itself', async () => {
    await open(['notify.show', 'notify.watch', 'reminders.set', 'reminders.settings'])
    await unnamed()
    due('交房租')
    invitedBy(m!.fx, 'sharer', 'editor', '团队')
    await comes()
    expect(shown().map((n) => n.title)).toEqual([tn.browser.count(1)])
  })
  it('are switched in the shell as soon as they are in the settings', async () => {
    shell = installFakeShell({ calls: ['notify.show', 'notify.watch'] })
    const both = (
      <>
        <BrowserNotifier />
        <NotificationSettings />
      </>
    )
    m = await mount(both, { signIn: true, fixtures: { mode: 'accounts' } })
    await settle(() => watched() !== undefined, 'the first count')
    await click(document.getElementById('pref-app-notify'))
    expect(watched()).toEqual({ on: false, unread: 0 })
    await click(document.getElementById('pref-app-notify'))
    expect(watched()).toEqual({ on: true, unread: 0 })
  })
  // The settings of a desktop app whose shell says what became of its last notice.
  const told = async (answers: () => unknown, calls = ['notify.show', 'notify.watch', 'notices.state']) => {
    shell = installFakeShell({
      calls,
      events: ['notices.stateChanged', 'app.focus'],
      answers: { 'notices.state': answers },
    })
    m = await mount(<NotificationSettings />, { signIn: true, fixtures: { mode: 'accounts' } })
    await settle(() => !!document.getElementById('pref-app-notify'), 'the switch')
  }
  const says = () => document.body.textContent!.includes(tn.push.refused)
  const asked = () => shell.calls.filter((c) => c.name === 'notices.state').length

  it('say so where the system has them off, and follow what the shell tells', async () => {
    let state = 'off'
    await told(() => ({ state }))
    await settle(says, 'the sentence')
    await act(async () => shell.emit('notices.stateChanged', { state: 'on' }))
    expect(says()).toBe(false)
    await act(async () => shell.emit('notices.stateChanged', { state: 'off' }))
    expect(says()).toBe(true)
    // It comes to the front again, and asks.
    state = 'on'
    const before = asked()
    await act(async () => shell.emit('app.focus', { focused: false }))
    expect(asked()).toBe(before)
    await act(async () => shell.emit('app.focus', { focused: true }))
    await settle(() => !says(), 'the sentence gone')
  })
  it('take the answer that was asked for last, whichever comes first', async () => {
    const waits: ((a: unknown) => void)[] = []
    await told(() => new Promise((done) => waits.push(done)))
    await act(async () => shell.emit('app.focus', { focused: true }))
    expect(waits).toHaveLength(2)
    await act(async () => waits[1]!({ state: 'on' }))
    await act(async () => waits[0]!({ state: 'off' }))
    expect(says()).toBe(false)
    expect(localStorage.getItem('pb.notify.system')).toBe('on')
  })
  it('say nothing before any notice was sent', async () => {
    await told(() => ({ state: 'unknown' }))
    await act(() => new Promise((r) => setTimeout(r, 20)))
    expect(says()).toBe(false)
  })
  it('say it at once from what was said last', async () => {
    localStorage.setItem('pb.notify.system', 'off')
    await told(() => new Promise(() => {}))
    expect(says()).toBe(true)
  })
  it('keep what was said for the next time', async () => {
    await told(() => ({ state: 'off' }))
    await settle(says, 'the sentence')
    expect(localStorage.getItem('pb.notify.system')).toBe('off')
  })
  it('are as before with a shell that does not say', async () => {
    localStorage.setItem('pb.notify.system', 'off')
    await told(() => ({ state: 'off' }), ['notify.show', 'notify.watch'])
    expect(says()).toBe(false)
    expect(asked()).toBe(0)
  })
  it('have a switch in the settings', async () => {
    shell = installFakeShell({ calls: ['notify.show', 'notify.watch'] })
    const routes = (
      <Routes>
        <Route path="*" element={<NotificationSettings />} />
      </Routes>
    )
    m = await mount(routes, { fixtures: { mode: 'single' } })
    await settle(() => !!document.getElementById('pref-app-notify'), 'the section')
    const row = () => document.getElementById('pref-app-notify')!.closest('[data-slot="settings-row"]')!
    const sw = () => row().querySelector<HTMLElement>('[role="switch"]')!
    expect(document.body.textContent).toContain(tn.app.heading)
    expect(sw().getAttribute('aria-checked')).toBe('true')
    await click(sw())
    await settle(() => sw().getAttribute('aria-checked') === 'false', 'off')
    expect(browserPrefs.read('pb.notify.app')).toBe(false)
    await click(sw())
    expect(browserPrefs.read('pb.notify.app')).toBeNull()
  })
})
