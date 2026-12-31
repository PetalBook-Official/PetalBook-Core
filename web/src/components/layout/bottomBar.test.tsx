// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { addNotification } from '@/api/fixtures/data/area'
import { SHELL_ATTR } from '@/components/editor/keyboardShell'
import { forgetPlaces } from '@/lib/navPlaces'
import { t } from '@/i18n'
import { tnav } from '@/i18n/nav'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { click, installDomShims, settle } from '@/testing/harness'
import { bar, barShown, entry, openApp, setWidth, where, type PhoneApp } from '@/testing/phoneApp'
import type { SessionInfo } from '@/api/types'
import type { FixtureServer } from '@/api/fixtures/server'

// The bar at the bottom of a phone in the whole app: where it is, which entry is on, what each does, and how it gives way.

beforeAll(installDomShims)

let app: PhoneApp | undefined
let shell: FakeShell | undefined
beforeEach(() => {
  localStorage.clear()
  forgetPlaces()
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
})
afterEach(async () => {
  await app?.close()
  shell?.remove()
  app = shell = undefined
  document.documentElement.removeAttribute(SHELL_ATTR)
})

const home = (fx: FixtureServer) => `/s/${fx.data.spaces[0].info.id}/`
const text = () => document.body.textContent ?? ''
const labels = () => [...(bar()?.querySelectorAll('[data-nav]') ?? [])].map((e) => e.textContent?.trim())
const on = () =>
  [...(bar()?.querySelectorAll('[aria-current="page"]') ?? [])].map((e) => e.getAttribute('data-nav')).join()
const dialog = () => document.querySelector('[role="dialog"]')
const choices = () => [...document.querySelectorAll<HTMLElement>('[data-new-menu] [role="menuitem"]')]
const choose = async (at: 'page' | 'note') => {
  await settle(() => choices().length === 2, 'what New offers')
  await click(choices()[at === 'page' ? 0 : 1]!)
}

describe('where the bar is', () => {
  it('has the five entries in their order, with names for a screen reader', async () => {
    app = await openApp(home)
    await barShown()
    expect(labels()).toEqual(['首页', '搜索', '新建', '通知', '我的'])
    expect(bar()!.tagName).toBe('NAV')
    expect(bar()!.getAttribute('aria-label')).toBe(tnav.label)
    expect(entry('search')!.getAttribute('aria-haspopup')).toBe('dialog')
    expect(entry('new')!.getAttribute('aria-haspopup')).toBe('menu')
    expect(document.documentElement.dataset.bottomBar).toBe('shown')
    // It is after the page, so the keyboard comes to it last; and the top bar has no bell beside it.
    const page = document.querySelector('[data-slot="sidebar-inset"]')!
    expect(page.compareDocumentPosition(bar()!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(document.querySelector('[data-slot="bell"]')).toBeNull()
  })

  it('is there under 768 px only, and comes and goes with the width', async () => {
    app = await openApp(home, { width: 768 })
    await settle(() => document.querySelector('[data-slot="home"]') !== null, 'home')
    expect(bar()).toBeNull()
    expect(document.documentElement.dataset.bottomBar).toBeUndefined()
    await act(async () => setWidth(767))
    expect(bar()).not.toBeNull()
    await act(async () => setWidth(1280))
    expect(bar()).toBeNull()
    expect(document.documentElement.dataset.bottomBar).toBeUndefined()
  })

  it.each([
    [(fx: FixtureServer) => `${home(fx)}recent`, 'home'],
    [() => '/todos', 'home'],
    [(fx: FixtureServer) => `${home(fx)}search?q=a`, 'search'],
    [() => '/notifications', 'notifications'],
    [() => '/me', 'me'],
    [() => '/admin', 'me'],
  ])('is on every page of the app, with its entry on (%#)', async (path, id) => {
    app = await openApp(path)
    await barShown()
    expect(on()).toBe(id)
  })

  it('is away on a document, whose room at the bottom keeps the home indicator’s alone', async () => {
    app = await openApp((fx) => `${home(fx)}p/${fx.data.spaces[0].pages[0].id}`)
    await barShown()
    expect(bar()!.dataset.state).toBe('away')
    expect(bar()!.hasAttribute('inert')).toBe(true)
    // Not "away", which says the keyboard is over the bottom and takes the safe area too (index.css).
    expect(document.documentElement.dataset.bottomBar).toBeUndefined()
    await act(async () => {
      document.documentElement.setAttribute(SHELL_ATTR, '')
      await Promise.resolve()
    })
    expect(document.documentElement.dataset.bottomBar).toBe('away')
  })

  it('stays away under the settings of a document, and is back on a list', async () => {
    app = await openApp((fx) => `${home(fx)}p/${fx.data.spaces[0].pages[0].id}`)
    await barShown()
    await act(async () => {
      window.history.pushState({}, '', '/settings')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    expect(bar()!.dataset.state).toBe('away')
    await act(async () => {
      window.history.pushState({}, '', `${home(app!.fx)}recent`)
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await settle(() => bar()!.dataset.state === 'shown', 'the bar on the list')
    expect(document.documentElement.dataset.bottomBar).toBe('shown')
  })

  it('is still away when the settings of a document were loaded again', async () => {
    app = await openApp(
      '/settings/profile',
      // What the history holds of the entry after a reload: the page under the settings.
      { state: (fx) => ({ usr: { from: `${home(fx)}p/${fx.data.spaces[0].pages[0].id}` }, key: 'settings', idx: 1 }) },
    )
    await barShown()
    expect(bar()!.dataset.state).toBe('away')
    expect(document.documentElement.dataset.bottomBar).toBeUndefined()
  })

  it('is away on a page that covers its list, and there again when Back leads to the list', async () => {
    const list = (fx: FixtureServer) => `${home(fx)}recent`
    app = await openApp((fx) => `${list(fx)}?peek=${fx.data.spaces[0].pages[0].id}`, { width: 1280 })
    await settle(() => document.querySelector('[data-slot="peek"]') !== null, 'the page beside the list')
    expect(bar()).toBeNull()
    await act(async () => setWidth(375))
    await barShown()
    expect(bar()!.dataset.state).toBe('away')
    // The settings over it: still that page under them.
    await act(async () => {
      window.history.pushState({}, '', '/settings')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    expect(bar()!.dataset.state).toBe('away')
    await act(async () => {
      window.history.pushState({}, '', list(app!.fx))
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    await settle(() => bar()!.dataset.state === 'shown', 'the bar on the list')
  })

  it('is not on the pages around the app', async () => {
    app = await openApp((fx) => `${home(fx)}p/${fx.data.spaces[0].pages[0].id}/print`)
    await settle(() => document.querySelector('[data-slot="print-bar"]') !== null, 'the print view')
    expect(bar()).toBeNull()
    await app.close()
    app = await openApp('/oauth/consent')
    await settle(() => document.querySelector('h1') !== null, 'the consent page')
    expect(bar()).toBeNull()
    await app.close()
    app = await openApp('/login', { signedOut: true })
    await settle(() => document.querySelector('input') !== null, 'the sign-in page')
    expect(bar()).toBeNull()
  })
})

describe('what the entries do', () => {
  it('Search opens the search, and New the quick note among what it offers, over the page', async () => {
    app = await openApp(home)
    await barShown()
    const at = where()
    await click(entry('search'))
    await settle(() => document.querySelector('[data-search-dialog]') !== null, 'the search')
    expect(where()).toBe(at)
    await click(
      [...document.querySelectorAll('[data-search-dialog] button')].find((b) => b.textContent === t.common.close),
    )
    await settle(() => dialog() === null, 'the search closed')
    entry('new')!.focus()
    await click(entry('new'))
    await settle(() => choices().length === 2, 'what New offers')
    expect(choices().map((c) => c.textContent)).toEqual([
      `${tnav.create.page}${tnav.create.pageIn(app!.fx.data.spaces[0].info.name)}`,
      `${t.nav.quickNote}${tnav.create.noteIn(t.nav.inbox)}`,
    ])
    expect(entry('new')!.getAttribute('aria-expanded')).toBe('true')
    await choose('note')
    await settle(() => dialog()?.textContent?.includes(t.capture.title) ?? false, 'the quick note')
    expect(where()).toBe(at)
    expect(on()).toBe('home')
    // Closed, the focus is where it was.
    await act(async () => {
      document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    await settle(() => dialog() === null, 'the quick note closed')
    await settle(() => document.activeElement === entry('new'), 'the focus on New')
  })

  it('New makes a page in the folder that is open, and opens it', async () => {
    const folderOf = (fx: FixtureServer) =>
      fx.data.spaces[0].pages.find((p) => p.folder && !/inbox/i.test(p.folder))!.folder
    app = await openApp((fx) => `${home(fx)}f/${folderOf(fx).split('/').map(encodeURIComponent).join('/')}`, {
      data: (d) => void (d.spaces[0].templates = []),
    })
    await barShown()
    const folder = folderOf(app.fx)
    await settle(() => document.querySelector('a[href*="/p/"]') !== null, 'the list')
    const before = app.fx.data.spaces[0].pages.length
    await click(entry('new'))
    await choose('page')
    await settle(() => where().includes('/p/'), 'the new page')
    const pages = app.fx.data.spaces[0].pages
    expect(pages).toHaveLength(before + 1)
    expect(where().endsWith(pages.find((p) => where().endsWith(p.id))!.id)).toBe(true)
    expect(pages.find((p) => where().endsWith(p.id))!.folder).toBe(folder)
    await settle(() => choices().length === 0, 'the choices closed')
  })

  it('Activity and Me lead to their pages', async () => {
    app = await openApp(home)
    await barShown()
    await click(entry('notifications'))
    await settle(() => where() === '/notifications', 'the notifications')
    expect(on()).toBe('notifications')
    await click(entry('me'))
    await settle(() => document.querySelector('[data-slot="me-page"]') !== null, 'me')
    expect(where()).toBe('/me')
    expect(on()).toBe('me')
  })

  it.each([
    [0, '', '通知'],
    [3, '3', '通知，3 条未读'],
    [120, '99+', '通知，99 条以上未读'],
  ])('counts what is unread: %i', async (n, shown, name) => {
    app = await openApp((fx) => {
      for (let i = 0; i < n; i++) addNotification(fx.data, 'invite', `ref${i}`, {})
      return home(fx)
    })
    await barShown()
    const count = () => bar()!.querySelector('[data-slot="nav-count"]')!
    await settle(() => count().textContent === shown, 'the count')
    expect(count().className.includes('opacity-100')).toBe(n > 0)
    expect(entry('notifications')!.getAttribute('aria-label') ?? entry('notifications')!.textContent).toBe(name)
  })

  it('New says why where the person may only read', async () => {
    app = await openApp(home, { data: (d) => void (d.spaces[0].info.permissions = ['read']) })
    await barShown()
    await settle(() => document.querySelector('[data-slot="home"]') !== null, 'home')
    await click(entry('new'))
    await settle(() => text().includes(tnav.readOnly), 'why')
    expect(dialog()).toBeNull()
  })

  it('New asks for a space first where there is none', async () => {
    app = await openApp('/', { mode: 'single', local: true, data: (d) => void (d.spaces = []) })
    await settle(() => text().includes(t.spaces.emptyTitle), 'the page of the first space')
    await click(entry('new'))
    await settle(() => text().includes(tnav.noSpace), 'why')
  })

  it('Activity says what it needs in the app without accounts', async () => {
    app = await openApp(home, { mode: 'single', local: true })
    await barShown()
    const at = where()
    await click(entry('notifications'))
    await settle(() => text().includes(tnav.needAccount), 'why')
    expect(where()).toBe(at)
  })

  it('in a view as a person, says why there is nothing to read, and has the way out on Me', async () => {
    const view = await import('@/lib/viewAs')
    try {
      app = await openApp((fx) => {
        sessionStorage.setItem('petalbook.viewAs', 'va_1')
        view.startViewAs()
        // The fixtures have no session of a view: this is what the server says in one.
        const { user } = fx.handle('GET', '/api/session').body as SessionInfo
        const until = new Date(Date.now() + 3_600_000).toISOString()
        const viewAs = { id: 'va_1', viewer: { name: 'admin' }, until, hidden: 0 }
        fx.reply('GET', '/api/session', { mode: 'accounts', user, viewAs })
        return home(fx)
      })
      await barShown()
      const at = where()
      await click(entry('notifications'))
      await settle(() => text().includes(tnav.notInView), 'why')
      expect(where()).toBe(at)
      await click(entry('me'))
      await settle(() => document.querySelector('[data-slot="me-page"]') !== null, 'me')
      const me = document.querySelector('[data-slot="me-page"]')!.textContent
      expect(me).toContain(t.viewAs.exitView)
      expect(me).not.toContain(t.userMenu.signOut)
    } finally {
      sessionStorage.clear()
      view.forgetViewAs()
    }
  })
})

describe('Home after a document', () => {
  it('is not the document: a press from Me leads to a page with the bar', async () => {
    let page = ''
    app = await openApp((fx) => {
      page = `${home(fx)}p/${fx.data.spaces[0].pages[0].id}`
      return '/me'
    })
    await barShown()
    await act(async () => {
      const idx = (window.history.state as { idx?: number } | null)?.idx ?? 0
      const state = { idx: idx + 1, key: 'document' }
      window.history.pushState(state, '', page)
      window.dispatchEvent(new PopStateEvent('popstate', { state }))
    })
    await settle(() => document.querySelector('.pb-title') !== null, 'the page')
    await click(document.querySelector('header [data-slot="bar-back"]'))
    await settle(() => where() === '/me', 'Me again')
    await click(entry('home'))
    await settle(() => where() === home(app!.fx), 'home')
    expect(bar()!.dataset.state).toBe('shown')
  })
})

describe('with the keyboard up', () => {
  it('goes away for the editor’s bar, cannot be reached then, and comes back', async () => {
    app = await openApp(home)
    await barShown()
    await act(async () => {
      document.documentElement.setAttribute(SHELL_ATTR, '')
      await Promise.resolve()
    })
    expect(bar()!.dataset.state).toBe('away')
    expect(bar()!.hasAttribute('inert')).toBe(true)
    expect(document.documentElement.dataset.bottomBar).toBe('away')
    await act(async () => {
      document.documentElement.removeAttribute(SHELL_ATTR)
      await Promise.resolve()
    })
    expect(bar()!.dataset.state).toBe('shown')
    expect(bar()!.hasAttribute('inert')).toBe(false)
  })

  // What a window says of itself, `covered` of it by a keyboard on the screen.
  const view = Object.assign(new EventTarget(), { width: 390, height: 800, scale: 1, offsetTop: 0 })
  function size(height: number, covered = 0) {
    return act(async () => {
      vi.stubGlobal('innerHeight', height)
      Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: height })
      view.height = height - covered
      window.dispatchEvent(new Event('resize'))
      view.dispatchEvent(new Event('resize'))
      await new Promise((r) => setTimeout(r, 5))
    })
  }
  async function withField(check: (field: HTMLTextAreaElement) => Promise<void>) {
    vi.stubGlobal('visualViewport', view)
    view.height = 800
    // (openApp installs the window's edges, which read this viewport.)
    const field = document.createElement('textarea')
    try {
      app = await openApp(home)
      await barShown()
      await size(800)
      document.body.append(field)
      await check(field)
    } finally {
      field.remove()
      Reflect.deleteProperty(document.documentElement, 'clientHeight')
    }
  }
  const focus = (field: HTMLElement) =>
    act(async () => {
      field.focus()
      await new Promise((r) => setTimeout(r, 5))
    })

  it('goes away for a field while a keyboard covers a part of the page, and for nothing else', () =>
    withField(async (field) => {
      await size(800, 350)
      expect(bar()!.dataset.state).toBe('shown')
      await focus(field)
      expect(bar()!.dataset.state).toBe('away')
      // A bar of the browser's own.
      await size(800, 60)
      expect(bar()!.dataset.state).toBe('shown')
      await size(800, 350)
      expect(bar()!.dataset.state).toBe('away')
      await size(800)
      expect(bar()!.dataset.state).toBe('shown')
    }))

  it('stays in a window made lower, with a field typed in', () =>
    withField(async (field) => {
      await focus(field)
      await size(450)
      expect(bar()!.dataset.state).toBe('shown')
      expect(bar()!.hasAttribute('inert')).toBe(false)
      await size(450, 200)
      expect(bar()!.dataset.state).toBe('away')
    }))
})

describe('in a shell that draws the bar', () => {
  const told = () => shell!.calls.filter((c) => c.name === 'nav.bar').map((c) => c.payload as Record<string, unknown>)

  it('draws none, says what to show, and does what the shell’s presses ask', async () => {
    shell = installFakeShell({ calls: ['nav.bar'], events: ['nav.select'], controls: 'none' })
    app = await openApp(home)
    await settle(() => told().at(-1)?.canCreate === true, 'the state')
    expect(bar()).toBeNull()
    expect(document.documentElement.dataset.bottomBar).toBeUndefined()
    expect(told().at(-1)).toEqual({
      active: 'home',
      visible: true,
      unread: 0,
      canCreate: true,
      room: true,
      updateReady: false,
    })
    // Its drawer has no button: what is in it is on Home and on Me.
    expect(document.querySelector(`[data-sidebar="trigger"]`)).toBeNull()
    await act(async () => shell!.emit('nav.select', { id: 'me' }))
    await settle(() => where() === '/me', 'me')
    expect(told().at(-1)).toMatchObject({ active: 'me', visible: true })
    await act(async () => shell!.emit('nav.select', { id: 'search' }))
    await settle(() => document.querySelector('[data-search-dialog]') !== null, 'the search')
    // The bar holds still beside it, also as the keyboard comes for its field.
    await settle(() => told().at(-1)?.active === 'search', 'the entry that is on')
    expect(told().at(-1)).toMatchObject({ visible: true, room: true })
    await act(async () => shell!.emit('nav.select', { id: 'nonsense' }))
    expect(where()).toBe('/me')
    await app.close()
    app = undefined
    expect(told().at(-1)?.visible).toBe(false)
  })

  // The shell draws the dot on "Me" that the web's own bar draws.
  it('is told while a new version of the app is ready and not put off', async () => {
    const ready = {
      mode: 'self',
      step: 'ready',
      version: '1.0.0',
      next: '1.1.0',
      progress: null,
      checkedAt: null,
      problem: null,
      metered: false,
      returnedFrom: null,
    }
    shell = installFakeShell({
      platform: 'android',
      calls: ['nav.bar', 'update.state', 'update.check', 'update.download', 'update.restart'],
      events: ['nav.select', 'update.changed'],
      answers: { 'update.state': { ...ready, step: 'none', next: null } },
      controls: 'none',
    })
    app = await openApp(home)
    await settle(() => told().at(-1)?.updateReady === false, 'the state')
    await act(async () => shell!.emit('update.changed', ready))
    await settle(() => told().at(-1)?.updateReady === true, 'ready')
    const { later } = await import('@/lib/appUpdate')
    await act(async () => later())
    await settle(() => told().at(-1)?.updateReady === false, 'put off')
    sessionStorage.clear()
  })

  const go = (path: string) =>
    act(async () => {
      window.history.pushState({}, '', path)
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
  const insets = (more: object) =>
    act(async () => shell!.emit('insets', { top: 0, right: 84, bottom: 34, left: 0, ...more }))
  const visible = () => told().at(-1)?.visible
  const document_ = () => `/s/${where().split('/')[2]}/p/01ANYPAGE`

  it('is to hide it in a document and in the settings while it is at the bottom', async () => {
    shell = installFakeShell({ calls: ['nav.bar'], events: ['nav.select', 'insets'], controls: 'none' })
    app = await openApp(home)
    await settle(() => visible() === true, 'the bar')
    const page = document_()
    // A shell that says nothing of the place has it at the bottom.
    await insets({})
    expect(visible()).toBe(true)
    await go(page)
    await settle(() => visible() === false, 'the document')
    await go('/me')
    await settle(() => visible() === true, 'the first page')
    await go('/settings/account')
    await settle(() => visible() === false, 'the settings')
  })

  it('has the room for it on the page that is come back to before the shell says so', async () => {
    shell = installFakeShell({ calls: ['nav.bar'], events: ['nav.select', 'insets'], controls: 'none' })
    app = await openApp(home)
    await settle(() => visible() === true, 'the bar')
    const page = document_()
    const room = () => document.documentElement.style.getPropertyValue('--shell-bottom')
    await insets({ bottom: 83 })
    await go(page)
    await settle(() => told().at(-1)?.room === false, 'the document')
    await insets({ bottom: 34 })
    expect(room()).toBe('34px')
    await go('/me')
    await settle(() => told().at(-1)?.room === true, 'the first page')
    expect(room()).toBe('83px')
  })

  it('is to keep it in both while it is at the side, but not under a dialog, and says so as the place changes', async () => {
    shell = installFakeShell({ calls: ['nav.bar'], events: ['nav.select', 'insets'], controls: 'none' })
    app = await openApp(home)
    await settle(() => visible() === true, 'the bar')
    await go(document_())
    await settle(() => visible() === false, 'the document')
    const before = told().length
    await insets({ bar: 'side' })
    expect(told().length).toBe(before + 1)
    expect(visible()).toBe(true)
    await insets({ bar: 'bottom' })
    expect(visible()).toBe(false)
    await insets({ bar: 'side' })
    await go('/me')
    await settle(() => told().at(-1)?.canCreate === true, 'the space')
    await act(async () => shell!.emit('nav.select', { id: 'new' }))
    await settle(() => choices().length === 2, 'what New offers')
    // The choices stand over the bar, which stays; pressed again it closes them.
    expect(visible()).toBe(true)
    await act(async () => shell!.emit('nav.select', { id: 'new' }))
    await settle(() => choices().length === 0, 'the choices closed')
    await act(async () => shell!.emit('nav.select', { id: 'new' }))
    await choose('note')
    await settle(() => visible() === false, 'the quick note over the page')
  })

  it('has New’s choices in the shell’s own menu where it has one, and does what was chosen', async () => {
    let answer: (a: unknown) => void = () => {}
    const asked = () => shell!.calls.filter((c) => c.name === 'menu.choose')
    shell = installFakeShell({
      calls: ['nav.bar', 'menu.choose'],
      events: ['nav.select'],
      controls: 'none',
      platform: 'ios',
      answers: { 'menu.choose': () => new Promise((done) => (answer = done)) },
    })
    app = await openApp(home)
    await settle(() => told().at(-1)?.canCreate === true, 'the state')
    const press = () => act(async () => shell!.emit('nav.select', { id: 'new' }))
    await press()
    await settle(() => asked().length === 1, 'the menu')
    expect(choices()).toHaveLength(0)
    const { entry: at, choices: said } = asked()[0].payload as { entry: string; choices: Record<string, unknown>[] }
    expect(at).toBe('new')
    expect(said).toEqual([
      {
        id: 'page',
        label: tnav.create.page,
        detail: tnav.create.pageIn(app.fx.data.spaces[0].info.name),
        icon: { ios: 'doc.badge.plus', android: 'note_add' },
        disabled: false,
      },
      {
        id: 'note',
        label: t.nav.quickNote,
        detail: tnav.create.noteIn(t.nav.inbox),
        icon: { ios: 'square.and.pencil', android: 'edit_note' },
        disabled: false,
      },
    ])
    // Closed without a choice, New asks again.
    await act(async () => answer({ id: null }))
    expect(dialog()).toBeNull()
    await press()
    await settle(() => asked().length === 2, 'the menu again')
    await act(async () => answer({ id: 'note' }))
    await settle(() => dialog()?.textContent?.includes(t.capture.title) ?? false, 'the quick note')
  })

  it('draws New’s choices itself where the shell’s menu fails, and asks the shell again the next time', async () => {
    let fails = true
    const asked = () => shell!.calls.filter((c) => c.name === 'menu.choose').length
    shell = installFakeShell({
      calls: ['nav.bar', 'menu.choose'],
      events: ['nav.select'],
      controls: 'none',
      answers: { 'menu.choose': () => (fails ? Promise.reject(new Error('no')) : new Promise(() => {})) },
    })
    app = await openApp(home)
    await settle(() => told().at(-1)?.canCreate === true, 'the state')
    await act(async () => shell!.emit('nav.select', { id: 'new' }))
    await settle(() => choices().length === 2, 'what New offers')
    fails = false
    await act(async () => shell!.emit('nav.select', { id: 'new' }))
    await settle(() => choices().length === 0, 'the choices closed')
    await act(async () => shell!.emit('nav.select', { id: 'new' }))
    await settle(() => asked() === 2, 'the shell asked again')
    expect(choices()).toHaveLength(0)
  })

  describe('at the side', () => {
    const open = async (path: string | ((fx: FixtureServer) => string)) => {
      shell = installFakeShell({ calls: ['nav.bar'], events: ['nav.select', 'insets'], controls: 'none' })
      app = await openApp(path)
      await insets({ bar: 'side' })
      await settle(() => visible() === true && told().at(-1)?.canCreate === true, 'the bar')
    }
    const select = (id: string) => act(async () => shell!.emit('nav.select', { id }))
    const searching = () => document.querySelector('[data-search-dialog]') !== null
    const settings = () => document.querySelector('[data-slot="settings-dialog"]') !== null
    const openSettings = async () => {
      const way = () =>
        [...document.querySelectorAll('main button')].find((b) => b.textContent?.trim() === t.userMenu.settings) ?? null
      await settle(() => way() !== null, 'the way in')
      await click(way())
      await settle(settings, 'the settings')
    }

    it('stays beside the settings and beside the search, which is then the entry that is on', async () => {
      await open('/me')
      await openSettings()
      await act(async () => {})
      expect(told().at(-1)).toMatchObject({ active: 'me', visible: true })
      await insets({ bar: 'bottom' })
      expect(visible()).toBe(false)
      await insets({ bar: 'side' })
      await select('me')
      await settle(() => !settings() && where() === '/me', 'the first page of Me')
      await select('search')
      await settle(searching, 'the search')
      expect(told().at(-1)).toMatchObject({ active: 'search', visible: true })
      // At the bottom too.
      await insets({ bar: 'bottom' })
      expect(told().at(-1)).toMatchObject({ active: 'search', visible: true })
    })

    it('from a page below a section, a search leaves all of the settings first', async () => {
      await open('/me')
      await openSettings()
      const press = async (find: () => Element | null | undefined, what: string) => {
        await settle(() => !!find(), what)
        await click(find())
      }
      await press(() => document.querySelector('a[data-section="security"]'), 'the row')
      await press(() => document.querySelector('[data-opens="add"]'), 'the button')
      await settle(() => where() === '/settings/security/add', 'the page')
      expect((window.history.state as { idx: number }).idx).toBe(3)
      await select('search')
      await settle(searching, 'the search')
      expect(where()).toBe('/me')
    })

    it('says nothing for the ground of settings, nor for what is left of it as they go', async () => {
      await open('/me')
      await insets({ bar: 'bottom' })
      expect(visible()).toBe(true)
      const sent = told().length
      const ground = document.createElement('div')
      ground.dataset.slot = 'dialog-overlay'
      ground.dataset.page = ''
      await act(async () => void document.body.appendChild(ground))
      const copy = ground.cloneNode() as HTMLElement
      copy.dataset.exitGhost = ''
      await act(async () => ground.replaceWith(copy))
      await act(async () => copy.remove())
      expect(told()).toHaveLength(sent)
    })

    it('goes for a dialog over the settings, and is back after it', async () => {
      await open('/me')
      await openSettings()
      const portal = document.querySelector('[data-slot="settings-dialog"]')!.parentElement!
      const over = document.createElement('div')
      over.innerHTML = '<div data-slot="dialog-overlay"></div>'
      await act(async () => void portal.appendChild(over))
      await settle(() => visible() === false, 'the dialog over the settings')
      await act(async () => over.remove())
      await settle(() => visible() === true, 'the settings alone')
    })

    it('stays beside a page of the settings whose picture has a layer of its own, also after a real dialog', async () => {
      await open('/me')
      await openSettings()
      await settle(() => document.querySelector('[data-section="profile"]') !== null, 'the list')
      await click(document.querySelector('[data-section="profile"]'))
      await settle(() => document.querySelector('[data-slot="avatar-overlay"]') !== null, 'the picture')
      const note = document.createElement('div')
      await act(async () => void document.body.appendChild(note))
      await act(async () => note.remove())
      expect(visible()).toBe(true)
    })

    it('a second press before the settings are gone takes the place of the first', async () => {
      await open('/me')
      await openSettings()
      await act(async () => {
        shell!.emit('nav.select', { id: 'search' })
        shell!.emit('nav.select', { id: 'home' })
      })
      await settle(() => !settings() && where() !== '/me', 'home')
      await act(async () => void (await new Promise((done) => setTimeout(done, 50))))
      expect(where()).toMatch(/^\/s\/[^/]+\/$/)
      expect(searching()).toBe(false)
    })

    it('Search again changes nothing, the page’s own entry closes it, and another one leaves it', async () => {
      await open(home)
      const at = where()
      await select('search')
      await settle(searching, 'the search')
      const dialog_ = document.querySelector('[data-search-dialog]')
      await select('search')
      expect(document.querySelector('[data-search-dialog]')).toBe(dialog_)
      await select('home')
      await settle(() => !searching(), 'the page under it')
      expect(where()).toBe(at)
      await select('search')
      await settle(searching, 'the search again')
      await select('me')
      await settle(() => !searching() && where() === '/me', 'Me')
      expect(told().at(-1)).toMatchObject({ active: 'me', visible: true })
    })

    it.each(['home', 'me'])('at the bottom it holds still while the search goes for %s', async (id) => {
      await open(home)
      await insets({ bar: 'bottom' })
      await select('search')
      await settle(searching, 'the search')
      const sent = told().length
      await select(id)
      await settle(() => !searching(), 'the page')
      // The ground of the search is a moment longer on the screen than the search.
      const ground = document.createElement('div')
      ground.dataset.slot = 'dialog-overlay'
      ground.dataset.page = ''
      await act(async () => void document.body.appendChild(ground))
      await act(async () => ground.remove())
      const since = told().slice(sent)
      expect(since.at(-1)).toMatchObject({ active: id, visible: true })
      expect(since.filter((b) => b.visible === false)).toEqual([])
    })

    it('New and Search leave the settings for the page under them first', async () => {
      await open('/me')
      await openSettings()
      await select('search')
      await settle(() => searching() && !settings(), 'the search alone')
      expect(where()).toBe('/me')
      await settle(() => document.activeElement?.closest('[data-search-dialog]') != null, 'the field')
      expect(document.activeElement?.tagName).toBe('INPUT')
      await select('new')
      await settle(() => !searching(), 'the search gone')
      await choose('note')
      await settle(() => dialog() !== null, 'the quick note alone')
      expect(settings()).toBe(false)
      expect(visible()).toBe(false)
    })
  })

  it('is not to show it on a document, and is to again on the list', async () => {
    shell = installFakeShell({ calls: ['nav.bar'], events: ['nav.select'], controls: 'none' })
    app = await openApp((fx) => `${home(fx)}recent`)
    await settle(() => told().at(-1)?.visible === true, 'on the list')
    await settle(() => document.querySelector('a[href*="/p/"]') !== null, 'the list')
    await click(document.querySelector('a[href*="/p/"]'))
    await settle(() => told().at(-1)?.visible === false, 'on the document')
    expect(told().at(-1)?.room).toBe(false)
    // The settings over it: still a document under them.
    await act(async () => {
      window.history.pushState({}, '', '/settings')
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    expect(told().at(-1)).toMatchObject({ visible: false, room: false })
    await act(async () => window.history.back())
    await settle(() => !where().startsWith('/settings'), 'the document again')
    await act(async () => window.history.back())
    await settle(() => told().at(-1)?.visible === true, 'on the list again')
    expect(told().at(-1)?.room).toBe(true)
  })

  it('is not to show it beside the sidebar of a wider page', async () => {
    shell = installFakeShell({ calls: ['nav.bar'], events: ['nav.select'], controls: 'none' })
    app = await openApp(home, { width: 1024 })
    await settle(() => told().length > 0, 'the state')
    expect(told().every((s) => s.visible === false)).toBe(true)
  })

  it('leaves the bar to the web when the shell does not list it', async () => {
    shell = installFakeShell({ calls: ['theme.set'], events: ['insets'], controls: 'none' })
    app = await openApp(home)
    await barShown()
    await act(async () => shell!.emit('insets', { top: 0, right: 0, bottom: 34, left: 0 }))
    expect(document.documentElement.style.getPropertyValue('--shell-bottom')).toBe('34px')
  })
})
