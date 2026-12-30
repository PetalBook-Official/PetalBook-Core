// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { forgetPlaces } from '@/lib/navPlaces'
import { isDocumentPath, isHomePath, isInnerPath } from '@/lib/navEntries'
import { t } from '@/i18n'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { openApp, where, type PhoneApp } from '@/testing/phoneApp'
import type { FixtureServer } from '@/api/fixtures/server'
import { useLocation } from 'react-router'
import { useCanGoBack } from './BackButton'

// Below 768 px a document page has one way out at the top left, Back (docs/design/apps.md §7.6).

beforeAll(installDomShims)

let app: PhoneApp | undefined
let m: FxMounted | undefined
beforeEach(() => {
  localStorage.clear()
  forgetPlaces()
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
})
afterEach(async () => {
  await app?.close()
  await m?.unmount()
  app = m = undefined
  window.history.replaceState(null, '', '/')
})

const base = (fx: FixtureServer) => `/s/${fx.data.spaces[0].info.id}`
const inFolder = (fx: FixtureServer) => fx.data.spaces[0].pages.find((p) => p.folder !== '')!
const atTop = (fx: FixtureServer) => fx.data.spaces[0].pages.find((p) => p.folder === '')!
const backs = () => [...document.querySelectorAll<HTMLButtonElement>('header [data-slot="bar-back"]')]
const editor = () => settle(() => document.querySelector('.pb-title') !== null, 'the page')
const toggle = () => document.querySelector('header [data-slot="sidebar-trigger"]')
const idx = () => (window.history.state as { idx?: number } | null)?.idx ?? 0

describe('which addresses', () => {
  it('knows a document page, also not the print view', () => {
    expect(isDocumentPath('/s/a/p/1')).toBe(true)
    expect(isDocumentPath('/s/a/p/1/')).toBe(true)
    expect(isDocumentPath('/s/a/p/1/print')).toBe(false)
    expect(isDocumentPath('/s/a/f/p')).toBe(false)
  })

  it('knows home', () => {
    expect(isHomePath('/')).toBe(true)
    expect(isHomePath('/s/a/')).toBe(true)
    expect(isHomePath('/s/a')).toBe(true)
    expect(isHomePath('/s/a/recent')).toBe(false)
  })
})

describe('every page that the bar at the bottom does not lead to, on a phone', () => {
  it('is known by its address', () => {
    for (const path of ['/', '/s/a', '/s/a/search', '/search', '/notifications', '/me', '/admin', '/admin/users'])
      expect(isInnerPath(path), path).toBe(false)
    for (const path of ['/s/a/p/1', '/s/a/f/', '/s/a/tags', '/s/a/t/x', '/s/a/folders', '/s/a/recent', '/s/a/import'])
      expect(isInnerPath(path), path).toBe(true)
    for (const path of ['/s/a/check', '/s/a/none', '/spaces', '/todos', '/drop', '/shared', '/notifications/1'])
      expect(isInnerPath(path), path).toBe(true)
  })

  it.each(['tags', 'folders', 'recent', 'import', 'check'])('has Back: %s', async (name) => {
    app = await openApp((fx) => `${base(fx)}/${name}`)
    await settle(() => backs().length === 1, 'Back')
    expect(backs()[0].getAttribute('aria-label')).toBe(t.nav.backTo)
  })
})

describe('a document page on a phone', () => {
  it('has one Back, and neither the button of the sidebar nor a path in the bar', async () => {
    app = await openApp((fx) => `${base(fx)}/p/${inFolder(fx).id}`)
    await editor()
    expect(backs()).toHaveLength(1)
    expect(backs()[0].getAttribute('aria-label')).toBe(t.nav.backTo)
    expect(toggle()).toBeNull()
    expect(document.querySelector(`header nav[aria-label="${t.manage.trail}"]`)).toBeNull()
  })

  it('is three parts of their own: Back, the name, and the actions', async () => {
    app = await openApp((fx) => `${base(fx)}/p/${inFolder(fx).id}`)
    await editor()
    const part = (slot: string) => document.querySelector<HTMLElement>(`header [data-slot="${slot}"]`)!
    const [back, name, actions] = ['bar-back', 'bar-name', 'bar-actions'].map(part)
    for (const [a, b] of [
      [back, name],
      [name, actions],
      [back, actions],
    ])
      expect(a.contains(b) || b.contains(a)).toBe(false)
    expect(back.nextElementSibling).toBe(name)
    expect(name.parentElement!.nextElementSibling).toBe(actions)
  })

  it('has it while the page is loading', async () => {
    app = await openApp((fx) => `${base(fx)}/p/${inFolder(fx).id}`)
    await settle(() => document.querySelector('header') !== null, 'the bar')
    expect(backs()).toHaveLength(1)
    expect(toggle()).toBeNull()
  })

  it('has it on a page that is not there', async () => {
    app = await openApp((fx) => `${base(fx)}/p/nothing-here`)
    await settle(() => (document.body.textContent ?? '').includes(t.editor.notFound), 'the missing page')
    expect(backs()).toHaveLength(1)
    expect(toggle()).toBeNull()
    // Nothing says where it was: to the home of the space.
    window.history.replaceState({ ...window.history.state, idx: 0 }, '')
    await click(backs()[0])
    await settle(() => where() === `${base(app!.fx)}/`, 'home')
  })

  it('goes to the folder before the page has loaded, where a list already told it', async () => {
    app = await openApp((fx) => `${base(fx)}/recent`)
    const pages = app.fx.data.spaces[0].pages
    const listed = () =>
      [...document.querySelectorAll('a[href*="/p/"]')]
        .map((a) => pages.find((p) => a.getAttribute('href')!.endsWith(`/p/${p.id}`)))
        .find((p) => p && p.folder !== '')
    await settle(() => listed() !== undefined, 'the list')
    const page = listed()!
    const real = globalThis.fetch
    globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) =>
      String(input instanceof Request ? input.url : input).includes(`/pages/${page.id}`)
        ? new Promise<Response>(() => {})
        : real(input, init)) as typeof fetch
    await act(async () => {
      const state = { idx: 0, key: 'document' }
      window.history.pushState(state, '', `${base(app!.fx)}/p/${page.id}`)
      window.dispatchEvent(new PopStateEvent('popstate', { state }))
    })
    await settle(() => backs().length === 1, 'the loading page')
    expect(document.querySelector('textarea.pb-title')).toBeNull()
    await click(backs()[0])
    const folder = `${base(app.fx)}/f/${page.folder.split('/').map(encodeURIComponent).join('/')}`
    await settle(() => where() === folder, 'its folder')
  })

  it('does not open the sidebar with a second press where Back stood', async () => {
    app = await openApp((fx) => `${base(fx)}/recent`)
    await settle(() => document.querySelector('a[href*="/p/"]') !== null, 'the list')
    const from = where()
    await click(document.querySelector('a[href*="/p/"]'))
    await editor()
    let now = 1000
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now)
    const tap = (detail: number) =>
      act(
        async () => void toggle()!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail })),
      )
    const open = () => toggle()?.getAttribute('aria-expanded') === 'true' || document.querySelector('[data-mobile]')
    await click(backs()[0])
    await settle(() => where() === from && toggle() !== null, 'the list again')
    now += 150
    await tap(1)
    expect(open()).toBeFalsy()
    now += 400
    await tap(1)
    expect(open()).toBeTruthy()
    clock.mockRestore()
  })

  it('leaves the keyboard’s press of the sidebar’s button after Back as it is', async () => {
    app = await openApp((fx) => `${base(fx)}/recent`)
    await settle(() => document.querySelector('a[href*="/p/"]') !== null, 'the list')
    await click(document.querySelector('a[href*="/p/"]'))
    await editor()
    await click(backs()[0])
    await settle(() => toggle() !== null, 'the list again')
    await act(async () => void (toggle() as HTMLElement).click())
    await settle(() => document.querySelector('[data-mobile]') !== null, 'the drawer')
  })

  it('goes back to the page before in the app', async () => {
    app = await openApp((fx) => `${base(fx)}/recent`)
    await settle(() => document.querySelector('a[href*="/p/"]') !== null, 'the list')
    const from = where()
    await click(document.querySelector('a[href*="/p/"]'))
    await editor()
    const depth = idx()
    expect(depth).toBeGreaterThan(0)
    await click(backs()[0])
    await settle(() => where() === from, 'the list again')
    expect(idx()).toBe(depth - 1)
  })

  it('goes to its folder when nothing is before it, at the top of the list', async () => {
    let page!: ReturnType<typeof inFolder>
    app = await openApp((fx) => `${base(fx)}/p/${(page = inFolder(fx)).id}`)
    await editor()
    window.history.replaceState({ ...window.history.state, idx: 0 }, '')
    ;(window.scrollTo as unknown as ReturnType<typeof vi.fn>).mockClear()
    await click(backs()[0])
    const folder = `${base(app.fx)}/f/${page.folder.split('/').map(encodeURIComponent).join('/')}`
    await settle(() => where() === folder, 'its folder')
    expect(idx()).toBe(0)
    await settle(() => vi.mocked(window.scrollTo).mock.calls.length > 0, 'the scroll')
    expect(vi.mocked(window.scrollTo).mock.calls.at(-1)).toEqual([{ top: 0, behavior: 'instant' }])
  })

  it('goes to the home of the space from the top level', async () => {
    app = await openApp((fx) => `${base(fx)}/p/${atTop(fx).id}`)
    await editor()
    window.history.replaceState({ ...window.history.state, idx: 0 }, '')
    await click(backs()[0])
    await settle(() => where() === `${base(app!.fx)}/`, 'home')
  })

  it('closes the history first and stays on the page', async () => {
    app = await openApp((fx) => `${base(fx)}/p/${inFolder(fx).id}`)
    await editor()
    const at = where()
    await click(document.querySelector('header button[aria-label="' + t.editor.more + '"]'))
    await settle(() => document.querySelector('[role="option"]') !== null, 'the menu')
    await click([...document.querySelectorAll('[role="option"]')].find((o) => o.textContent === t.history.open))
    const gone = () => document.querySelector('header button[aria-label="' + t.editor.more + '"]') === null
    await settle(gone, 'the history')
    await click(backs()[0])
    await settle(() => !gone(), 'the page again')
    expect(where()).toBe(at)
  })

  it('draws it as a circle of 36 px, with the icon of the other buttons on a touch screen', async () => {
    app = await openApp((fx) => `${base(fx)}/p/${inFolder(fx).id}`)
    await editor()
    const classes = backs()[0].className.split(' ')
    expect(classes).toContain('size-9')
    expect(classes).toContain('touch-hit')
    expect(classes).toContain('bar-button')
    expect(classes).toContain('max-md:rounded-full')
    expect(classes.filter((c) => /(^|:)border/.test(c))).toEqual([])
    expect(backs()[0].querySelector('svg')!.getAttribute('class')).toContain('pointer-coarse:size-5')
  })
})

describe('a folder on a phone', () => {
  const path = (folder: string) => `/f${folder ? `/${folder.split('/').map(encodeURIComponent).join('/')}` : ''}`
  const nested = (fx: FixtureServer) => fx.data.spaces[0].pages.find((p) => p.folder.includes('/'))!.folder

  it.each([
    ['with a finger', true],
    ['with a mouse', false],
  ])('has Back alone, no path and no button of the sidebar, and its name over the list (%s)', async (_, coarse) => {
    let folder = ''
    app = await openApp((fx) => `${base(fx)}${path((folder = nested(fx)))}`, { coarse })
    await settle(() => document.querySelector('[data-slot="page-heading"] h1') !== null, 'the name')
    const name = folder.split('/').at(-1)
    expect(document.querySelector('[data-slot="page-heading"] h1')!.textContent).toBe(name)
    expect(document.querySelector('header [data-slot="bar-page-title"]')!.textContent).toBe(name)
    expect(backs()).toHaveLength(1)
    expect(toggle()).toBeNull()
    expect(document.querySelector(`nav[aria-label="${t.manage.trail}"]`)).toBeNull()
  })

  it('goes to the folder above when nothing is before it', async () => {
    let folder = ''
    app = await openApp((fx) => `${base(fx)}${path((folder = nested(fx)))}`)
    await settle(() => document.querySelector('[data-slot="page-heading"] h1') !== null, 'the folder')
    window.history.replaceState({ ...window.history.state, idx: 0 }, '')
    await click(backs()[0])
    const above = folder.slice(0, folder.lastIndexOf('/'))
    await settle(() => where() === `${base(app!.fx)}${path(above)}`, 'the folder above')
  })

  it('keeps its path on a wide screen', async () => {
    app = await openApp((fx) => `${base(fx)}${path(nested(fx))}`, { width: 1024 })
    await settle(() => document.querySelector(`header nav[aria-label="${t.manage.trail}"]`) !== null, 'the path')
    expect(document.querySelector('[data-slot="page-heading"] h1')).toBeNull()
  })
})

describe('the name in the bar of a document on a phone', () => {
  it('is the page’s title, and “Untitled” without one', async () => {
    let page!: ReturnType<typeof inFolder>
    app = await openApp((fx) => `${base(fx)}/p/${(page = inFolder(fx)).id}`)
    await editor()
    const name = () => document.querySelector('header [data-slot="bar-page-title"]')!.textContent
    expect(name()).toBe(page.meta.title)
    await type(document.querySelector<HTMLTextAreaElement>('textarea.pb-title')!, '')
    expect(name()).toBe(t.editor.untitled)
  })
})

describe('the name in the bar, in the real editor', () => {
  class Seeing {
    static all: Seeing[] = []
    done = false
    seen: Element[] = []
    say: IntersectionObserverCallback
    options: IntersectionObserverInit
    constructor(say: IntersectionObserverCallback, options: IntersectionObserverInit) {
      this.say = say
      this.options = options
      Seeing.all.push(this)
    }
    observe(el: Element) {
      this.seen.push(el)
    }
    unobserve() {}
    disconnect() {
      this.done = true
    }
  }

  it('watches the big title under the bar and the tools', async () => {
    const real = globalThis.IntersectionObserver
    globalThis.IntersectionObserver = Seeing as unknown as typeof IntersectionObserver
    // (As a browser's: it says the sizes once as it begins to watch.)
    const sizes = globalThis.ResizeObserver
    globalThis.ResizeObserver = class extends sizes {
      constructor(say: ResizeObserverCallback) {
        super(say)
        queueMicrotask(() => say([], this))
      }
    }
    const before = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight')
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get(this: HTMLElement) {
        if (this.tagName === 'HEADER') return 56
        return this.classList.contains('sticky') ? 40 : 0
      },
    })
    try {
      app = await openApp((fx) => `${base(fx)}/p/${inFolder(fx).id}`)
      await editor()
      const mine = () => Seeing.all.filter((o) => !o.done && o.seen.some((e) => e.matches('textarea.pb-title'))).at(-1)
      await settle(() => mine()?.options.rootMargin?.startsWith('-96px ') === true, 'the title watched')
      const o = mine()!
      await act(async () =>
        o.say(
          [{ isIntersecting: false, boundingClientRect: { bottom: 0 } } as IntersectionObserverEntry],
          o as unknown as IntersectionObserver,
        ),
      )
      expect(document.querySelector('header [data-slot="bar-page-title"]')!.className).not.toContain('invisible')
    } finally {
      globalThis.IntersectionObserver = real
      globalThis.ResizeObserver = sizes
      if (before) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', before)
      else delete (HTMLElement.prototype as { offsetHeight?: unknown }).offsetHeight
    }
  })
})

describe('a wide screen that is mainly touched', () => {
  const wide = { width: 1024, coarse: true }
  const after = () => [
    ...document.querySelectorAll('header [data-slot="sidebar-trigger"], header [data-slot="bar-back"]'),
  ]

  it('has Back after the sidebar’s button on a page that can go back, and keeps the path', async () => {
    app = await openApp((fx) => `${base(fx)}/p/${inFolder(fx).id}`, wide)
    await editor()
    await click(document.querySelector('[data-slot="sidebar-header"] [data-slot="sidebar-trigger"]'))
    await settle(() => toggle() !== null, 'the button in the bar')
    expect(backs()).toHaveLength(1)
    expect(after().map((e) => e.getAttribute('data-slot'))).toEqual(['sidebar-trigger', 'bar-back'])
    expect(document.querySelector(`header nav[aria-label="${t.manage.trail}"]`)).not.toBeNull()
  })

  it('has it on a list that was come to, and never on home', async () => {
    app = await openApp((fx) => `${base(fx)}/`, wide)
    await settle(() => document.querySelector('[data-slot="home"]') !== null, 'home')
    expect(backs()).toHaveLength(0)
    await click(document.querySelector('a[href$="/recent"]'))
    await settle(() => where().endsWith('/recent') && backs().length === 1, 'Back on the list')
  })

  it('has none on a list opened by its address', async () => {
    app = await openApp((fx) => `${base(fx)}/recent`, wide)
    await settle(() => document.querySelector('a[href*="/p/"]') !== null, 'the list')
    expect(backs()).toHaveLength(0)
  })

  it('is not so with a mouse', async () => {
    app = await openApp((fx) => `${base(fx)}/p/${inFolder(fx).id}`, { width: 1024 })
    await editor()
    expect(backs()).toHaveLength(0)
  })
})

describe('To-dos and Drop on a phone', () => {
  it.each([['/todos'], ['/drop']])('have the same Back, and keep the sidebar’s button (%s)', async (path) => {
    app = await openApp(path)
    await settle(() => document.querySelector('[data-slot="page-heading"] h1') !== null, 'the page')
    expect(backs()).toHaveLength(1)
    expect(document.querySelector('header a[href="/"]')).toBeNull()
    expect(toggle()).not.toBeNull()
    await click(backs()[0])
    await settle(() => where() !== path, 'somewhere else')
  })
})

describe('the bar’s title on a phone', () => {
  const header = () => document.querySelector('header[data-fold]')!.className.split(' ')
  const slot = () => document.querySelector('header [data-slot="bar-title"]')!.className.split(' ')

  it.each([
    ['home', 390, (fx: FixtureServer) => `${base(fx)}/`],
    ['a document', 390, (fx: FixtureServer) => `${base(fx)}/p/${inFolder(fx).id}`],
    ['To-dos', 390, () => '/todos'],
    ['a folder', 390, (fx: FixtureServer) => `${base(fx)}/f`],
    ['a list', 390, (fx: FixtureServer) => `${base(fx)}/recent`],
    ['a list on a wide screen', 768, (fx: FixtureServer) => `${base(fx)}/recent`],
  ])('is never in the middle of the whole bar (%s)', async (_, width, path) => {
    app = await openApp(path, { width })
    await settle(() => document.querySelector('header [data-slot="bar-title"]') !== null, 'the bar')
    // The title takes what the actions leave; nothing places it in the middle.
    expect(slot()).toContain('flex-1')
    expect(slot()).not.toContain('justify-center')
    expect(header().filter((c) => c === 'grid' || c.startsWith('grid-') || c === 'justify-center')).toEqual([])
  })
})

describe('the least widths on the bar’s last step', () => {
  it('keeps room for Back and the save state on a wide touch screen', async () => {
    app = await openApp((fx) => `${base(fx)}/p/${inFolder(fx).id}`, { width: 1024, coarse: true })
    await editor()
    expect(document.querySelector('header [data-slot="bar-title"]')!.className.split(' ')).toContain('fold-4:min-w-24')
  })

  it('does not let the room for a name beside Back grow with large text past what the screen has', async () => {
    app = await openApp((fx) => `${base(fx)}/p/${inFolder(fx).id}`)
    await editor()
    const slot = document.querySelector('header [data-slot="bar-title"]')!.className
    expect(slot.split(' ')).toContain('min-w-48')
    // On the last step: room for Back and the save state still, whatever the size of the text.
    expect(slot).toContain('fold-4:min-w-[min(7rem,max(calc(var(--bar-button,2.25rem)*2+0.75rem),30vw))]')
  })
})

// A bar without Back asks for little: home has no "…" menu, so what folds away there is gone, and Share would be.
describe('the title’s least width on a phone’s bar without Back', () => {
  it('leaves room for Share on home, with large text too', async () => {
    app = await openApp((fx) => `${base(fx)}/`)
    await settle(() => document.querySelector('header [data-slot="bar-title"]') !== null, 'the bar')
    const slot = document.querySelector('header [data-slot="bar-title"]')!.className.split(' ')
    expect(slot).toContain('min-w-16')
    expect(slot.filter((c) => c.includes('min-w-28'))).toEqual([])
  })
})

describe('whether there is a page before', () => {
  let said = false
  function Probe() {
    said = useCanGoBack()
    return <i data-key={useLocation().key} />
  }
  const at = async (state: unknown) => {
    window.history.replaceState(state, '')
    m = await mount(<Probe />, { entries: [{ pathname: '/a', key: 'k1' }], fixtures: true })
    return said
  }

  it('is so for the entry of this page with a position above the first', async () => {
    expect(await at({ key: 'k1', idx: 3 })).toBe(true)
  })
  it('is not so for the first entry', async () => {
    expect(await at({ key: 'k1', idx: 0 })).toBe(false)
  })
  // The settings are one entry above their page: its position is the one below theirs.
  it.each([
    [2, true],
    [1, false],
    // A first entry that was replaced has a key of its own, not “default”.
    [0, false],
  ])('is read from the position under the settings’ entry (%i)', async (position, before) => {
    expect(await at({ key: 'other', idx: position })).toBe(before)
  })
})
