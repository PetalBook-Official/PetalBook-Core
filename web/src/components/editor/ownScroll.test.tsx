// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FixtureServer } from '@/api/fixtures/server'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { settle } from '@/testing/harness'
import { openApp, type PhoneApp } from '@/testing/phoneApp'

// In a phone app a page that can be written in scrolls in a box of its own from the moment it is opened (ownScroll.ts).

let app: PhoneApp | null = null
let shell: FakeShell | null = null
beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  window.scrollTo = (() => {}) as typeof window.scrollTo
  // (What keeps the place asks what is where: nothing is laid out here.)
  document.elementFromPoint = () => null
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => null)
})
afterEach(async () => {
  await app?.close()
  app = null
  shell?.remove()
  shell = null
})
const page = (fx: FixtureServer, n = 0) => `/s/${fx.data.spaces[0]!.info.id}/p/${fx.data.spaces[0]!.pages[n]!.id}`
const own = () => document.querySelector('[data-own-scroll]')
const box = () => document.querySelector<HTMLElement>('[data-keyboard-scroller]')!
const there = () => settle(() => !!document.querySelector('.ProseMirror'), 'the page')

async function open(platform: 'ios' | 'android' | 'desktop' | null) {
  if (platform) shell = installFakeShell({ platform, events: [] })
  app = await openApp((fx) => page(fx), { coarse: true })
  await there()
}

describe('a page that can be written in', () => {
  it.each(['ios', 'android'] as const)('scrolls in its own box in an app on %s', async (platform) => {
    await open(platform)
    expect(own()).not.toBeNull()
    expect(box().className).toContain('overflow-y-auto')
  })

  it.each([null, 'desktop'] as const)(
    'scrolls with the document in a browser and on a desktop (%s)',
    async (platform) => {
      await open(platform)
      expect(own()).toBeNull()
    },
  )

  it('is where it was left when it is come back to, and a page that is opened is at its top', async () => {
    await open('ios')
    const scroll = (y: number) =>
      act(async () => {
        box().scrollTop = y
        box().dispatchEvent(new Event('scroll'))
      })
    await scroll(740)
    const first = window.location.pathname
    const second = page(app!.fx, 1)
    await act(async () => {
      window.history.pushState({ key: 'second', idx: 1 }, '', second)
      window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }))
    })
    await settle(() => window.location.pathname === second && !!own() && box().scrollTop === 0, 'the second page')
    await act(async () => window.history.back())
    await settle(() => window.location.pathname === first && !!own() && box().scrollTop === 740, 'the first page again')
  })
})

// The document does not scroll, and the shell may keep the system from moving the page: so the page makes room for every field.
describe('a field of such a page, with the keyboard up', () => {
  const root = document.documentElement
  const laidOut = () => own()!.hasAttribute('data-keyboard-shell')
  const still = () => root.hasAttribute('data-page-still')
  const say = (height: number) =>
    act(async () => shell!.emit('keyboard', { height, duration: 0, curve: [0.3, 0.54, 0.09, 0.99] }))
  const focus = (el: HTMLElement) => act(async () => el.focus())
  beforeEach(() => {
    Object.defineProperty(root, 'clientHeight', { configurable: true, value: 812 })
    Object.defineProperty(window, 'visualViewport', {
      configurable: true,
      value: Object.assign(new EventTarget(), { height: 812, width: 390, scale: 1, offsetTop: 0, pageTop: 0 }),
    })
  })
  afterEach(() => {
    Reflect.deleteProperty(root, 'clientHeight')
    Reflect.deleteProperty(window, 'visualViewport')
  })
  async function openTold() {
    shell = installFakeShell({ platform: 'ios', events: ['keyboard'], calls: ['nav.page'] })
    app = await openApp((fx) => page(fx), { coarse: true })
    await there()
    // The tour of a first sign-in takes the focus.
    const skip = () => [...document.querySelectorAll('button')].find((b) => b.textContent === '跳过')
    await settle(() => !!skip(), 'the tour')
    await act(async () => skip()!.click())
    await settle(() => !document.querySelector('[data-layer]') && !own()!.closest('[inert]'), 'the tour gone')
  }

  it.each(['.pb-title', '.pb-subtitle', 'input[role="combobox"]'])(
    'has the page laid out inside what the keyboard leaves: %s',
    async (field) => {
      await openTold()
      await focus(own()!.querySelector<HTMLElement>(field)!)
      expect(laidOut()).toBe(false)
      await say(336)
      expect(laidOut()).toBe(true)
      expect(root.style.getPropertyValue('--vvh')).toBe('476px')
      expect(still()).toBe(true)
      await say(0)
      await settle(() => !laidOut(), 'the page without the keyboard')
    },
  )

  it('goes with the keyboard where the page itself takes the focus, and not before it', async () => {
    await openTold()
    await focus(own()!.querySelector<HTMLElement>('.pb-title')!)
    await say(336)
    const main = document.querySelector<HTMLElement>('main[tabindex="-1"]')!
    await focus(main)
    expect(document.activeElement).toBe(main)
    expect(laidOut()).toBe(true)
    await say(0)
    await settle(() => !laidOut(), 'the page without the keyboard')
  })

  it('is left to the system in a popover, which nothing of the page scrolls', async () => {
    await openTold()
    expect(still()).toBe(true)
    const other = document.body.appendChild(document.createElement('input'))
    await focus(other)
    await say(336)
    expect([laidOut(), still()]).toEqual([false, false])
    other.remove()
  })

  it('and the shell is told how far down the page is, whichever box scrolls', async () => {
    await openTold()
    await act(async () => {
      box().scrollTop = 740
      box().dispatchEvent(new Event('scroll'))
    })
    const last = () => shell!.calls.filter((c) => c.name === 'nav.page').at(-1)?.payload
    await settle(() => (last() as { scroll?: number })?.scroll === 740, 'its place')
  })
})
