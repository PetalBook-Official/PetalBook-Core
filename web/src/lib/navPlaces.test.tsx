// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, use, useEffect, useLayoutEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { createRoot, type Root } from 'react-dom/client'
import { createBrowserRouter, createMemoryRouter, Outlet, RouterProvider, useLocation } from 'react-router'
import {
  adminReturn,
  forgetAdminReturn,
  forgetPlaces,
  restoreScroll,
  returnTo,
  useNavPlaces,
  usePlaceGone,
} from './navPlaces'
import type { NavPlace } from './navEntries'
import { Skeleton } from '@/components/ui/skeleton'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import * as pageBack from './pageBack'
import { forgetBack, pictureGone, underPicture } from './pageBack'
import { stepTo } from './pageMotion'
import type { NavBackResult, NavPage } from './shell'
import { throughLayers } from './layers'
import { createOrgRouter } from './orgAddress'
import { LEFT_MS, usePrivate } from './privateEntry'
import { installWindowEdges, keepBarRoom } from './windowEdges'

// Where a press on the phone's bar goes, and what is on the screen then. The window's scroll is made up: jsdom has none.

// No page is drawn here, so none slides: what the slide would say of itself is made up.
const slid = vi.hoisted(() => ({
  now: null as { how: 'open' | 'back'; began: number; ms: number; curve: number[] } | null,
}))
vi.mock('@/components/ui/slide', async (real) => ({
  ...(await real<typeof import('@/components/ui/slide')>()),
  slideNow: () => slid.now,
}))

let y = 0
// What the shell of the app last drew with.
const now: {
  press?: (p: NavPlace, root: string) => void
  setSpace?: (s: string) => void
  setLook?: (s: string) => void
  setSecret?: (on: boolean) => void
} = {}
// Whether the screen is narrow enough for the bar, whose places are kept only there.
let narrow = true
let root: Root
let router: ReturnType<typeof createMemoryRouter>
let resized: () => void
const scrolls = vi.fn()

const scrollBy = (to: number) => {
  y = to
  window.dispatchEvent(new Event('scroll'))
}
const at = () => router.state.location.pathname + router.state.location.search
const go = (to: string | number) => act(async () => void (await router.navigate(to as string)))
const ROOTS = { home: '/s/a/', notifications: '/notifications', me: '/me' }
const tap = (p: NavPlace) => act(async () => now.press!(p, ROOTS[p]))

function Gone() {
  usePlaceGone()
  return <p>gone</p>
}
function Secret() {
  usePrivate()
  return <code>secret</code>
}
function Shell() {
  const [secret, setSecret] = useState(false)
  const [space, setSpace] = useState('a')
  const [look, setLook] = useState('light')
  const press = useNavPlaces({ places: narrow, person: 'U1', tenant: 'T1', space, home: `/s/${space}/`, look })
  useEffect(() => void Object.assign(now, { press, setSpace, setLook, setSecret }), [press])
  const { pathname } = useLocation()
  return (
    <>
      {pathname.endsWith('/gone') ? <Gone /> : <Outlet />}
      {/* It goes with the page it is on. */}
      {secret && !pathname.endsWith('/away') && <Secret />}
    </>
  )
}

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
beforeEach(async () => {
  y = 0
  narrow = true
  scrolls.mockClear()
  forgetPlaces()
  forgetBack()
  forgetAdminReturn()
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => y })
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(9000)
  window.scrollTo = ((o: { top: number; behavior?: string }) => {
    scrolls(o)
    y = o.top
  }) as unknown as typeof window.scrollTo
  vi.stubGlobal(
    'ResizeObserver',
    class {
      fn: () => void
      constructor(fn: () => void) {
        this.fn = resized = fn
      }
      observe() {}
      disconnect() {
        if (resized === this.fn) resized = () => {}
      }
    },
  )
  router = createMemoryRouter([{ element: <Shell />, children: [{ path: '*', element: <p>page</p> }] }], {
    initialEntries: ['/s/a/'],
  })
  root = createRoot(document.createElement('div'))
  await act(async () => root.render(<RouterProvider router={router} />))
})
afterEach(async () => {
  await act(async () => root.unmount())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.useRealTimers()
  window.history.replaceState(null, '')
})

describe('a press on another entry', () => {
  it('opens its root the first time, at the top', async () => {
    scrollBy(300)
    await tap('me')
    expect(at()).toBe('/me')
    expect(y).toBe(0)
  })

  it('comes back to where the person was in it, as far down as they were', async () => {
    await go('/s/a/recent?sort=title')
    scrollBy(900)
    await tap('notifications')
    expect(y).toBe(0)
    scrollBy(40)
    await tap('home')
    expect(at()).toBe('/s/a/recent?sort=title')
    expect(y).toBe(900)
    await tap('notifications')
    expect(y).toBe(40)
  })

  it('is level with where the person was, and what is opened after a press that went nowhere is not', async () => {
    await tap('me')
    expect(stepTo('PUSH', false, 1)).toBe('level')
    await tap('home')
    stepTo('PUSH', false, 2)
    await tap('home')
    expect(stepTo('PUSH', false, 3)).toBe('deeper')
  })

  it('goes to the root when the place is gone', async () => {
    await go('/s/a/p/gone')
    await tap('me')
    await tap('home')
    expect(at()).toBe('/s/a/')
  })

  it('leaves an address the person gave themselves where it is, though it is gone', async () => {
    await go('/s/a/p/gone')
    expect(at()).toBe('/s/a/p/gone')
  })
})

describe('a press on the entry that is on', () => {
  it('goes to its root, and there to the top', async () => {
    await go('/s/a/f/x')
    scrollBy(500)
    await tap('home')
    expect(at()).toBe('/s/a/')
    expect(y).toBe(0)
    scrollBy(700)
    await tap('home')
    expect(at()).toBe('/s/a/')
    expect(scrolls).toHaveBeenLastCalledWith({ top: 0, behavior: 'smooth' })
  })

  it('stays at the top when the page grows after it, and is come back to there', async () => {
    scrollBy(285)
    await go('/s/a/p/1')
    await go(-1)
    expect(y).toBe(285)
    await tap('home')
    window.dispatchEvent(new Event('scroll'))
    resized()
    expect(y).toBe(0)
    await go('/s/a/p/1')
    scrollBy(500)
    await go(-1)
    expect(y).toBe(0)
  })

  it('jumps to the top where motion is reduced', async () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce') }))
    await tap('home')
    expect(scrolls).toHaveBeenLastCalledWith({ top: 0, behavior: 'instant' })
  })
})

describe('what is kept', () => {
  it('is forgotten with the space', async () => {
    await go('/s/a/recent')
    await tap('me')
    await act(async () => now.setSpace!('b'))
    await tap('home')
    expect(at()).toBe('/s/a/')
  })

  it('does not take the settings for a place, nor touch the page under them', async () => {
    await tap('me')
    scrollBy(120)
    scrolls.mockClear()
    await act(async () => void (await router.navigate('/settings/profile', { state: { from: '/me' } })))
    scrollBy(5)
    y = 120
    await go(-1)
    expect(at()).toBe('/me')
    expect(scrolls).not.toHaveBeenCalled()
    await tap('home')
    await tap('me')
    expect(at()).toBe('/me')
    expect(y).toBe(120)
  })
})

describe('the browser’s back', () => {
  it('does not take the place of the page behind such settings for that of the page before them', async () => {
    vi.useFakeTimers()
    await go('/s/a/p/1')
    scrollBy(640)
    await go('/s/a/p/2')
    await go(-1)
    // It is still being put back.
    await go('/settings/profile')
    const long = vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(900)
    y = 100
    await act(async () => vi.advanceTimersByTime(3000))
    long.mockReturnValue(9000)
    await go(-1)
    expect(at()).toBe('/s/a/p/1')
    expect(y).toBe(640)
    vi.useRealTimers()
  })

  it('puts the page back that was not kept under the settings: they were opened by their address', async () => {
    await go('/s/a/p/1')
    scrollBy(640)
    await go('/settings/profile')
    // Another page was behind them.
    y = 0
    await go(-1)
    expect(at()).toBe('/s/a/p/1')
    expect(y).toBe(640)
  })

  it('goes back a page, to where it was scrolled', async () => {
    scrollBy(640)
    await go('/s/a/p/1')
    expect(y).toBe(0)
    scrollBy(80)
    await go(-1)
    expect(at()).toBe('/s/a/')
    expect(y).toBe(640)
    await go(1)
    expect(y).toBe(80)
  })
})

describe('a page that was never scrolled', () => {
  it('is come back to at its top, however far down the page after it was', async () => {
    await go('/s/a/p/1')
    scrollBy(3000)
    await go(-1)
    expect(y).toBe(0)
    await go(1)
    expect(y).toBe(3000)
    await go('/s/a/recent')
    await go('/s/a/p/2')
    scrollBy(900)
    await go(-1)
    expect(y).toBe(0)
  })
})

describe('into the administration and back', () => {
  const back = () =>
    act(async () => {
      const ret = adminReturn('U1', 'T1')!
      returnTo(ret, ROOTS.home)
      await router.navigate(ret.to)
    })

  it('leads to the page that was left, with its query, at its scroll', async () => {
    await go('/s/a/recent?sort=title')
    scrollBy(500)
    await go('/admin')
    expect(y).toBe(0)
    scrollBy(60)
    await go('/admin/users')
    expect(adminReturn('U1', 'T1')).toEqual({ to: '/s/a/recent?sort=title', y: 500 })
    await back()
    expect(at()).toBe('/s/a/recent?sort=title')
    expect(y).toBe(500)
  })

  it('takes the page under the settings for the page left', async () => {
    await go('/s/a/recent')
    scrollBy(200)
    await go('/settings/profile')
    await go('/admin/users')
    expect(adminReturn('U1', 'T1')).toEqual({ to: '/s/a/recent', y: 200 })
  })

  it('survives a reload, and is not another person’s or organization’s', async () => {
    await go('/s/a/recent')
    scrollBy(300)
    await go('/admin')
    forgetPlaces()
    expect(sessionStorage.getItem('pb.admin.return')).toContain('/s/a/recent')
    expect(adminReturn('U1', 'T1')).toEqual({ to: '/s/a/recent', y: 300 })
    expect(adminReturn('u2', 'T1')).toBeNull()
    expect(adminReturn('U1', 't2')).toBeNull()
  })

  it('has nothing to return to when the administration is where the person came in', async () => {
    await act(async () => root.unmount())
    router = createMemoryRouter([{ element: <Shell />, children: [{ path: '*', element: <p>page</p> }] }], {
      initialEntries: ['/admin/users'],
    })
    root = createRoot(document.createElement('div'))
    await act(async () => root.render(<RouterProvider router={router} />))
    await go('/admin/groups')
    expect(adminReturn('U1', 'T1')).toBeNull()
  })

  it('opens a new page at the top on a wide screen too, and Back restores', async () => {
    narrow = false
    await act(async () => now.setSpace!('b'))
    scrollBy(640)
    await go('/s/a/p/1')
    expect(y).toBe(0)
    await go(-1)
    expect(y).toBe(640)
    // No place is kept there: the bar is not.
    await go('/s/a/recent')
    await tap('me')
    await tap('home')
    expect(at()).toBe('/s/a/')
  })
})

describe('putting a scroll back', () => {
  // The page has another length: the browser leaves it at its end where it stood further down.
  const isLong = (height: number) => {
    vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(height)
    y = Math.min(y, height - window.innerHeight)
    window.scrollTo = ((o: { top: number }) =>
      void (y = Math.min(o.top, height - window.innerHeight))) as typeof scrollTo
  }

  it('goes on while the page grows, until a second is over', () => {
    vi.useFakeTimers()
    isLong(968)
    restoreScroll(800)
    expect(y).toBe(200)
    isLong(3000)
    resized()
    expect(y).toBe(800)
    // It got shorter, and long again.
    isLong(900)
    window.dispatchEvent(new Event('scroll'))
    resized()
    isLong(3000)
    resized()
    expect(y).toBe(800)
    vi.advanceTimersByTime(1000)
    y = 10
    resized()
    expect(y).toBe(10)
  })

  it('ends when the window gets another width, where that scroll is another place', () => {
    const width = vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(411)
    restoreScroll(800)
    // Only a scrollbar.
    width.mockReturnValue(396)
    isLong(900)
    resized()
    isLong(3000)
    resized()
    expect(y).toBe(800)
    vi.stubGlobal('innerWidth', 914)
    y = 10
    resized()
    expect(y).toBe(10)
    width.mockRestore()
    vi.unstubAllGlobals()
  })

  const finger = (type: string, clientY: number) =>
    window.dispatchEvent(Object.assign(new Event(type), { touches: [{ clientY }] }))

  it('is not ended by a tap, a finger that lies on the page or a key, where nothing scrolls', () => {
    isLong(968)
    restoreScroll(800)
    finger('touchstart', 300)
    finger('touchmove', 303)
    finger('touchend', 303)
    document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift' }))
    isLong(3000)
    resized()
    expect(y).toBe(800)
  })

  it('ends when the person scrolls', () => {
    vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(5000)
    for (const hand of [() => finger('touchmove', 200), () => window.dispatchEvent(new Event('wheel'))]) {
      restoreScroll(800)
      finger('touchstart', 300)
      hand()
      scrollBy(700)
      resized()
      expect(y).toBe(700)
    }
  })

  it('ends when a press scrolls the page, and not for one that scrolls nothing', () => {
    const press = () => document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    restoreScroll(800)
    press()
    // The page got shorter, and the browser moved it: not the press.
    isLong(1408)
    window.dispatchEvent(new Event('scroll'))
    resized()
    isLong(5000)
    resized()
    expect(y).toBe(800)
    press()
    scrollBy(120)
    resized()
    expect(y).toBe(120)
  })

  it('ends for a finger that was on the page before it began', () => {
    vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(5000)
    finger('touchstart', 300)
    restoreScroll(800)
    finger('touchmove', 290)
    finger('touchmove', 200)
    scrollBy(890)
    resized()
    expect(y).toBe(890)
  })

  // Find in page, a selection that is dragged to the edge, a script: nothing says how long after what the page scrolls.
  it.each([
    ['a key', () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true }))],
    ['a pointer that is held', () => document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))],
    ['nothing that is told', () => {}],
  ])('ends for a scroll that comes late, after %s', (_, hand) => {
    vi.useFakeTimers()
    const wait = document.body.appendChild(document.createElement('p'))
    wait.dataset.placeholder = ''
    wait.getBoundingClientRect = () => ({ top: 0, bottom: 20 }) as DOMRect
    restoreScroll(800)
    hand()
    vi.advanceTimersByTime(2500)
    scrollBy(1300)
    wait.remove()
    resized()
    expect(y).toBe(1300)
  })

  it('ends for a scroll the page is not told of before it grows', () => {
    restoreScroll(800)
    y = 700
    vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(9500)
    resized()
    expect(y).toBe(700)
  })

  it('lets the browser not move the page meanwhile, and lets it again afterwards', () => {
    const { documentElement: html, body } = document
    const stop = restoreScroll(800)
    expect([html.style.minHeight, body.style.overflowAnchor]).toEqual(['9000px', 'none'])
    scrollBy(700)
    expect([html.style.minHeight, body.style.overflowAnchor]).toEqual(['', ''])
    stop()
    restoreScroll(800)()
    expect([html.style.minHeight, body.style.overflowAnchor]).toEqual(['', ''])
  })

  it('ends when something is written', () => {
    restoreScroll(800)
    const field = document.body.appendChild(document.createElement('input'))
    field.dispatchEvent(new Event('input', { bubbles: true }))
    y = 10
    resized()
    expect(y).toBe(10)
    field.remove()
  })
})

// The page is 1000 px and the room its shell asks for at the bottom, which is the bar's again once the shell has heard.
describe('coming back to the end of a page from one without the bar of a shell', () => {
  const BAR = { top: 0, right: 0, bottom: 83, left: 0 }
  const NONE = { ...BAR, bottom: 34 }
  const most = () =>
    1000 + (parseFloat(document.documentElement.style.getPropertyValue('--shell-bottom')) || 0) - window.innerHeight
  let shell: FakeShell
  let stop: () => void
  let end = () => {}
  beforeEach(() => {
    vi.useFakeTimers()
    shell = installFakeShell({ platform: 'ios', calls: ['nav.bar'], events: ['insets'], insets: BAR })
    stop = installWindowEdges()
    keepBarRoom(true)
    vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockImplementation(() => most() + window.innerHeight)
    window.scrollTo = ((o: { top: number }) => void (y = Math.min(o.top, most()))) as typeof scrollTo
    y = most()
    end = () => {}
  })
  afterEach(() => {
    end()
    stop()
    shell.remove()
  })
  // The document is opened, and left again.
  const comeBack = (from: number) => {
    keepBarRoom(false)
    shell.emit('insets', NONE)
    y = 0
    keepBarRoom(true)
    end = restoreScroll(from)
  }

  it('is there at once, and does not move as the shell says its bar is back', () => {
    const left = y
    comeBack(left)
    expect(y).toBe(left)
    shell.emit('insets', BAR)
    resized()
    vi.advanceTimersByTime(1000)
    resized()
    expect(y).toBe(left)
  })

  it('is there also where the page reports a scroll of before, which ends the putting back', () => {
    const left = y
    comeBack(left)
    const put = y
    scrollBy(0)
    // What was asked for comes after all.
    scrollBy(put)
    shell.emit('insets', BAR)
    resized()
    expect(y).toBe(left)
  })

  it('leaves the page to a person who scrolls', () => {
    comeBack(y)
    scrollBy(120)
    shell.emit('insets', BAR)
    resized()
    expect(y).toBe(120)
  })
})

describe('coming back to a page whose content is read again', () => {
  // The page is as long as what is in it: a placeholder is a screen and a little.
  let tall = 5000
  let show: (on: boolean) => void
  function Late() {
    const [on, set] = useState(false)
    useEffect(() => void (show = set), [])
    useLayoutEffect(() => {
      tall = on ? 5000 : 1000
      return () => void (tall = 5000)
    }, [on])
    return on ? <p>content</p> : <Skeleton />
  }
  const clamp = () => {
    const most = tall - window.innerHeight
    if (y > most) scrollBy(most)
  }
  beforeEach(async () => {
    await act(async () => root.unmount())
    window.scrollTo = ((o: { top: number }) => {
      y = Math.min(o.top, tall - window.innerHeight)
    }) as unknown as typeof window.scrollTo
    router = createMemoryRouter(
      [
        {
          element: <Shell />,
          children: [
            { path: '/late', element: <Late /> },
            { path: '*', element: <p>page</p> },
          ],
        },
      ],
      { initialEntries: ['/late'] },
    )
    const host = document.body.appendChild(document.createElement('div'))
    root = createRoot(host)
    await act(async () => root.render(<RouterProvider router={router} />))
    await act(async () => show(true))
    scrollBy(3000)
    await go('/s/a/p/1')
    vi.useFakeTimers()
  })
  const back = async () => {
    await go(-1)
    // The browser says that the page, shorter now, is at its end.
    clamp()
    window.dispatchEvent(new Event('scroll'))
  }

  it('ends at its place, however late the content is', async () => {
    await back()
    expect(y).toBeLessThan(300)
    await act(async () => vi.advanceTimersByTime(5000))
    await act(async () => show(true))
    resized()
    expect(y).toBe(3000)
    // From then on it has a second.
    await act(async () => vi.advanceTimersByTime(1100))
    y = 10
    resized()
    expect(y).toBe(10)
  })

  it('does so also when the person has touched the page meanwhile, which was too short to scroll', async () => {
    await back()
    for (const [type, clientY] of [
      ['touchstart', 300],
      ['touchmove', 200],
    ] as const)
      window.dispatchEvent(Object.assign(new Event(type), { touches: [{ clientY }] }))
    await act(async () => vi.advanceTimersByTime(2000))
    await act(async () => show(true))
    resized()
    expect(y).toBe(3000)
  })

  it('keeps the place where it was left again before its content was there', async () => {
    await back()
    await go('/s/a/p/2')
    await back()
    await act(async () => show(true))
    resized()
    expect(y).toBe(3000)
  })
})

describe('an address that is given another part of the page by hand', () => {
  it('is left where the browser went, not taken for a page that is come back to', async () => {
    await act(async () => root.unmount())
    window.history.replaceState(null, '', '/s/a/')
    throughLayers(window)
    const browser = createBrowserRouter([{ element: <Shell />, children: [{ path: '*', element: <p>page</p> }] }])
    root = createRoot(document.createElement('div'))
    await act(async () => root.render(<RouterProvider router={browser} />))
    await act(async () => void (await browser.navigate('/s/a/p/doc')))
    await act(async () => {
      window.location.hash = 'part'
      scrollBy(900)
      await new Promise((r) => setTimeout(r, 20))
    })
    expect(browser.state.location.hash).toBe('#part')
    resized()
    expect(y).toBe(900)
    browser.dispose()
    window.history.replaceState(null, '', '/')
  })

  it('goes there again when it was there before, and each is come back to where it was left', async () => {
    await act(async () => root.unmount())
    window.history.replaceState(null, '', '/s/a/')
    throughLayers(window)
    const browser = createBrowserRouter([{ element: <Shell />, children: [{ path: '*', element: <p>page</p> }] }])
    root = createRoot(document.createElement('div'))
    await act(async () => root.render(<RouterProvider router={browser} />))
    await act(async () => void (await browser.navigate('/s/a/p/doc')))
    scrollBy(500)
    const part = (hash: string, top: number) =>
      act(async () => {
        window.location.hash = hash
        // The browser goes there at once, and the router hears of it later.
        scrollBy(top)
        await new Promise((r) => setTimeout(r, 20))
        resized()
      })
    await part('a', 1000)
    scrollBy(1700)
    await part('b', 2000)
    await part('a', 1000)
    expect(y).toBe(1000)
    const back = () =>
      act(async () => {
        window.history.back()
        await new Promise((r) => setTimeout(r, 30))
      })
    await back()
    expect(y).toBe(2000)
    await back()
    expect(y).toBe(1700)
    await back()
    expect(y).toBe(500)
    browser.dispose()
    window.history.replaceState(null, '', '/')
  })
})

describe('a shell that keeps pictures of pages', () => {
  let shell: FakeShell
  const start = async (calls: string[], events = ['nav.back']) => {
    await act(async () => root.unmount())
    shell = installFakeShell({ platform: 'android', calls, events })
    root = createRoot(document.createElement('div'))
    await act(async () => root.render(<RouterProvider router={router} />))
    vi.useFakeTimers()
  }
  const all = ['nav.layers', 'nav.back.state', 'nav.page', 'nav.back.done']
  const finger = (type: string, clientY: number) =>
    window.dispatchEvent(Object.assign(new Event(type), { touches: [{ clientY }] }))
  const pages = () => shell.calls.filter((c) => c.name === 'nav.page').map((c) => c.payload as NavPage)
  const done = () => shell.calls.filter((c) => c.name === 'nav.back.done').map((c) => c.payload)
  // What lib/layers does with a `nav.back` with a finger, for a router whose history is in memory.
  let last: pageBack.Back | null
  const backAsked = () => (last = pageBack.backAsked({ page: true, swiped: true }))
  const backLeft = () => {
    pageBack.backLeft(last)
    pageBack.backTaken()
  }
  const backDone = (result: NavBackResult) => pageBack.backDone(last, result)
  afterEach(() => {
    shell.remove()
    slid.now = null
  })

  it('is told the entry that is on the screen, and its scroll when that has come to rest', async () => {
    await start(all)
    shell.calls.length = 0
    await go('/s/a/recent')
    const { key } = router.state.location
    expect(pages()).toEqual([{ key, index: expect.any(Number), scroll: 0, scope: expect.any(String), how: 'none' }])
    const { how, ...first } = pages()[0]!
    expect(how).toBe('none')
    scrollBy(200)
    scrollBy(300.4)
    expect(pages()).toHaveLength(1)
    vi.advanceTimersByTime(200)
    expect(pages().at(-1)).toEqual({ ...first, scroll: 300 })
    await go('/s/a/p/1')
    await go(-1)
    expect(pages().at(-1)).toEqual({ ...first, scroll: 300, how: 'none' })
  })

  it('is told of the pages that the gesture back does not lead away from', async () => {
    await start(all)
    const at = async (to: string) => {
      await go(to)
      return pages().at(-1)!.first
    }
    for (const to of ['/notifications', '/s/a/', '/me', '/s/a']) expect(await at(to), to).toBe(true)
    for (const to of [
      '/settings',
      '/s/a/recent',
      '/s/a/f/Work',
      '/s/a/p/1',
      '/settings/security',
      '/settings/security/add',
      '/admin',
      '/s/a/search',
    ])
      expect(await at(to), to).toBeUndefined()
  })

  it('is told so of every page in a wide window, unless its system has a back of its own', async () => {
    narrow = false
    await start(['nav.layers', 'nav.page'])
    for (const to of ['/s/a/p/1', '/settings', '/s/a/']) {
      await go(to)
      expect(pages().at(-1)!.first, to).toBe(true)
    }
    await start(all)
    await go('/s/a/p/1')
    expect(pages().at(-1)!.first).toBeUndefined()
  })

  it("leads Android's back from Notifications and Me to Home, and from there out of the app", async () => {
    await act(async () => root.unmount())
    shell = installFakeShell({ platform: 'android', calls: all, events: ['nav.back'] })
    window.history.replaceState(null, '', '/s/a/')
    const browser = createOrgRouter([{ element: <Shell />, children: [{ path: '*', element: <p>page</p> }] }])
    root = createRoot(document.createElement('div'))
    await act(async () => root.render(<RouterProvider router={browser} />))
    const does = () => (shell.calls.findLast((c) => c.name === 'nav.back.state')?.payload as { does: string }).does
    const wait = () => act(async () => void (await new Promise((r) => setTimeout(r, 30))))
    const to = async (path: string) => {
      await act(async () => void (await browser.navigate(path)))
      await wait()
    }
    const back = async () => {
      await act(async () => shell.emit('nav.back', { n: 1 }))
      await wait()
    }
    await wait()
    expect(does()).toBe('none')
    await to('/s/a/recent')
    expect(does()).toBe('shell')
    for (const path of ['/notifications', '/me']) {
      await to('/s/a/recent')
      await to(path)
      expect(does(), path).toBe('web')
      await back()
      expect([browser.state.location.pathname, does()], path).toEqual(['/s/a/', 'none'])
    }
    browser.dispose()
    window.history.replaceState(null, '', '/')
  })

  const PHONES = {
    iPhone:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 CriOS/143.0 Mobile Safari/604.1',
    Android: 'Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36 Chrome/143.0 Mobile Safari/537.36',
  }
  it.each([
    ['the app on iOS', 'ios', undefined, 'auto'],
    ['the app on Android', 'android', undefined, 'manual'],
    ['a browser on an iPhone', undefined, PHONES.iPhone, 'auto'],
    ['a browser on Android', undefined, PHONES.Android, 'manual'],
  ] as const)('leaves the system its own picture of a page: %s', async (_, platform, ua, leaves) => {
    await act(async () => root.unmount())
    if (platform) shell = installFakeShell({ platform, calls: ['nav.layers', 'nav.page'], events: ['nav.back'] })
    else shell.remove()
    if (ua) vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(ua)
    let mode = 'auto'
    Object.defineProperty(window.history, 'scrollRestoration', {
      configurable: true,
      get: () => mode,
      set: (to: string) => (mode = to),
    })
    const left: string[] = []
    const { pushState } = window.history
    window.history.pushState = function (this: History, ...args) {
      left.push(mode)
      return pushState.apply(this, args)
    }
    window.history.replaceState(null, '', '/s/a/')
    const browser = createOrgRouter([{ element: <Shell />, children: [{ path: '*', element: <p>page</p> }] }])
    root = createRoot(document.createElement('div'))
    await act(async () => root.render(<RouterProvider router={browser} />))
    await act(async () => void (await browser.navigate('/s/a/p/1')))
    // The entry that is left has what holds as the next one is made.
    expect([left, mode]).toEqual([[leaves], 'manual'])
    // Come back to, it is the page's again before anything is drawn.
    mode = 'auto'
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }))
    expect(mode).toBe('manual')
    // No picture of a secret.
    await act(async () => now.setSecret!(true))
    await act(async () => void (await browser.navigate('/s/a/p/2')))
    expect(left.at(-1)).toBe('manual')
    await act(async () => now.setSecret!(false))
    await act(async () => void (await new Promise((r) => setTimeout(r, LEFT_MS + 50))))
    delete (window.history as Partial<History>).pushState
    delete (window.history as Partial<History>).scrollRestoration
    browser.dispose()
    window.history.replaceState(null, '', '/')
  })

  it('is told how another entry comes, and when that began, as its motion starts', async () => {
    await start(all)
    shell.calls.length = 0
    slid.now = { how: 'open', began: 1000, ms: 400, curve: [0.4, 0, 0.2, 1] }
    await go('/s/a/recent')
    expect(pages()).toEqual([expect.objectContaining({ how: 'open', began: 1000, ms: 400, curve: [0.4, 0, 0.2, 1] })])
    // The scroll comes to rest while it still moves: that is no other entry.
    scrollBy(200)
    vi.advanceTimersByTime(200)
    expect(pages().at(-1)!.scroll).toBe(200)
    expect(pages().at(-1)).not.toHaveProperty('how')
    expect(pages().at(-1)).not.toHaveProperty('began')
    // Told again as it is: nothing is sent.
    const sent = pages().length
    scrollBy(200)
    vi.advanceTimersByTime(200)
    expect(pages()).toHaveLength(sent)
    slid.now = { how: 'back', began: 2000, ms: 400, curve: [0.4, 0, 0.2, 1] }
    await go(-1)
    expect(pages().at(-1)).toMatchObject({ how: 'back', began: 2000 })
    slid.now = null
    await go('/s/a/away')
    expect(pages().at(-1)!.how).toBe('none')
    expect(pages().at(-1)).not.toHaveProperty('began')
  })

  describe('is told the place of an entry in the history', () => {
    const index = () => pages().at(-1)!.index
    let browser: ReturnType<typeof createOrgRouter>
    let sign: (inside: boolean) => void
    const never = new Promise<string>(() => {})
    const Late = () => <>{use(never)}</>
    // The app is drawn once it is known who the person is.
    function Signed() {
      const [inside, set] = useState(false)
      useEffect(() => void (sign = set), [])
      return inside ? <Shell /> : <Outlet />
    }
    const load = async () => {
      await act(async () => root.unmount())
      browser?.dispose()
      browser = createOrgRouter([
        {
          element: <Signed />,
          children: [
            { path: '/s/a/late', element: <Late /> },
            { path: '*', element: <p>page</p> },
          ],
        },
      ])
      root = createRoot(document.createElement('div'))
      await act(async () => root.render(<RouterProvider router={browser} />))
    }
    const open = (to: string, replace = false) => act(async () => void (await browser.navigate(to, { replace })))
    const back = () =>
      act(async () => {
        const come = new Promise((r) => window.addEventListener('popstate', r, { once: true }))
        window.history.back()
        await come
      })
    beforeEach(async () => {
      shell = installFakeShell({ platform: 'android', calls: all, events: ['nav.back'] })
      window.history.replaceState(null, '', '/s/a/')
      await load()
      await act(async () => sign(true))
    })
    afterEach(() => browser.dispose())

    it('from 0, one more with each step, and the same where one takes the place of another', async () => {
      expect(index()).toBe(0)
      await open('/s/a/recent')
      await open('/s/a/p/1')
      expect(index()).toBe(2)
      await back()
      expect(index()).toBe(1)
      await open('/s/a/away', true)
      expect(index()).toBe(1)
      await back()
      expect(index()).toBe(0)
    })

    it.each([
      // (Which is never drawn here, and of the one on the screen nothing is told any more.)
      ['another page', (): Promise<void> => open('/s/a/late'), null, 3],
      ['back', async (): Promise<void> => (await open('/s/a/late', true), back()), 2, 1],
    ])('also loaded again, when the browser has gone on to %s as it is drawn', async (_, on, index, after) => {
      for (const to of ['/s/a/recent', '/s/a/p/1']) await open(to)
      const { key } = window.history.state as { key: string }
      await load()
      shell.calls.length = 0
      await on()
      expect(window.history.state).toMatchObject({ idx: after })
      await act(async () => sign(true))
      if (index === null) return expect(pages()).toEqual([])
      const first = pages()[0]!
      if (first.key === key) expect(first.index).toBe(index)
      else expect(first).toMatchObject({ key: (window.history.state as { key: string }).key, index: after })
    })
  })

  it('is told another scope, that says nothing, when whose the page is or how it looks changes', async () => {
    await start(all)
    const scopes = () => pages().map((p) => p.scope)
    const first = scopes().at(-1)!
    await go('/s/a/recent')
    expect(scopes().at(-1)).toBe(first)
    await act(async () => now.setSpace!('b'))
    const second = scopes().at(-1)!
    expect(second).not.toBe(first)
    await act(async () => now.setLook!('dark'))
    const third = scopes().at(-1)!
    expect(third).not.toBe(second)
    // The app is left (the person signs out).
    await act(async () => root.unmount())
    expect(new Set([first, second, third, scopes().at(-1)]).size).toBe(4)
    // Capitals: the name is made of random small letters and digits, which could spell a small u1.
    for (const s of scopes()) expect(s).not.toMatch(/U1|T1|dark/)
    root = createRoot(document.createElement('div'))
  })

  it('is told of a secret before that is painted, and that it is gone only when nothing of it is left', async () => {
    await start(all)
    await go('/s/a/recent')
    const { how, ...page } = pages().at(-1)!
    expect(how).toBe('none')
    expect(page).not.toHaveProperty('private')
    shell.calls.length = 0
    // Drawn, and no task has begun since: nothing was painted.
    flushSync(() => now.setSecret!(true))
    await Promise.resolve()
    expect(pages()).toEqual([{ ...page, private: true }])
    // Whatever else is told of the page meanwhile.
    scrollBy(300)
    vi.advanceTimersByTime(200)
    expect(pages().at(-1)).toEqual({ ...page, scroll: 300, private: true })
    await act(async () => now.setSecret!(false))
    expect(pages().at(-1)!.private).toBe(true)
    await act(async () => vi.advanceTimersByTime(LEFT_MS))
    expect(pages().at(-1)).toEqual({ ...page, scroll: 300 })
  })

  it('is never told that the page with the secret is an ordinary one because it was left', async () => {
    await start(all)
    await go('/s/a/recent')
    const { key } = router.state.location
    await act(async () => now.setSecret!(true))
    shell.calls.length = 0
    await go('/s/a/away')
    await act(async () => vi.advanceTimersByTime(LEFT_MS))
    expect(pages().filter((p) => p.key === key)).toEqual([])
    // The page that is on now is an ordinary one once the secret has left the screen.
    expect(pages().map((p) => p.private)).toEqual([true, undefined])
  })

  it('hears nothing of a page the history has left already, and hears it once that is come back to', async () => {
    await start(all)
    await go('/s/a/recent')
    const { key } = router.state.location
    shell.calls.length = 0
    // On to the next one, which is not drawn yet: the app would take what is told for that one's.
    window.history.pushState({ idx: 7, key: 'next' }, '')
    await act(async () => now.setSecret!(true))
    scrollBy(300)
    vi.advanceTimersByTime(200)
    expect(pages()).toEqual([])
    window.history.replaceState({ idx: 6, key }, '')
    await act(async () => window.dispatchEvent(new PopStateEvent('popstate')))
    expect(pages().at(-1)).toMatchObject({ key, private: true })
  })

  it('is told nothing where it does not list it', async () => {
    await start(['nav.layers'])
    await go('/s/a/recent')
    scrollBy(300)
    vi.advanceTimersByTime(200)
    await go(-1)
    expect(shell.calls).toEqual([])
  })

  it('is told that a page it went back to has arrived once it is there, and once only', async () => {
    await start(all)
    await go('/s/a/recent')
    scrollBy(400)
    await go('/s/a/p/1')
    backAsked()
    expect(underPicture()).toBe(true)
    backLeft()
    await go(-1)
    // (The browser's own entry, which a router in memory does not write.)
    window.history.replaceState({ key: router.state.location.key }, '')
    expect(done()).toEqual([])
    await act(async () => vi.advanceTimersByTime(300))
    expect(done()).toEqual([{ result: 'arrived' }])
    expect(y).toBe(400)
    expect(underPicture()).toBe(false)
    await go(-1)
    await act(async () => vi.advanceTimersByTime(300))
    expect(done()).toHaveLength(1)
  })

  const settle = (key = router.state.location.key) => {
    window.history.replaceState({ key }, '')
    return act(async () => vi.advanceTimersByTime(300))
  }
  const settings = () => {
    const el = document.body.appendChild(document.createElement('div'))
    el.dataset.slot = 'settings-dialog'
    return el
  }

  it('is told that the settings have arrived, once they are drawn', async () => {
    await start(all)
    await go('/settings/general')
    await go('/s/a/check')
    backAsked()
    backLeft()
    await go(-1)
    await settle()
    expect(at()).toBe('/settings/general')
    expect(done()).toEqual([])
    const el = settings()
    const wait = el.appendChild(document.createElement('p'))
    wait.dataset.placeholder = ''
    wait.getBoundingClientRect = () => ({ top: 0, bottom: 20 }) as DOMRect
    await settle()
    expect(done()).toEqual([])
    wait.remove()
    resized()
    await settle()
    expect(done()).toEqual([{ result: 'arrived' }])
    expect(underPicture()).toBe(false)
    el.remove()
  })

  it('has its answer also when the settings are opened while the page is waited for', async () => {
    await start(all)
    await go('/s/a/p/1')
    backAsked()
    backLeft()
    await go(-1)
    await go('/settings/general')
    const el = settings()
    await settle()
    expect(done()).toEqual([{ result: 'arrived' }])
    el.remove()
  })

  it('leaves the page to a finger that came down under its picture, once that is gone', async () => {
    vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(5000)
    await start(all)
    scrollBy(3000)
    await go('/s/a/p/1')
    backAsked()
    finger('touchstart', 600)
    backLeft()
    await go(-1)
    finger('touchmove', 500)
    await settle()
    expect(done()).toHaveLength(1)
    // What it did under the picture was not a scroll of the person's.
    resized()
    expect(y).toBe(3000)
    window.history.replaceState(null, '')
    finger('touchmove', 495)
    finger('touchmove', 200)
    scrollBy(3375)
    resized()
    expect(y).toBe(3375)
    vi.advanceTimersByTime(200)
    expect(pages().at(-1)!.scroll).toBe(3375)
  })

  it('leaves the page to a finger the browser scrolls with, of which it tells no moves', async () => {
    await start(all)
    backAsked()
    backLeft()
    restoreScroll(3000)
    finger('touchstart', 600)
    // It begins under the picture, where nothing of it counts,
    window.dispatchEvent(new Event('pointercancel'))
    scrollBy(3010)
    resized()
    expect(y).toBe(3000)
    // and goes on when that has gone.
    backDone('arrived')
    scrollBy(3375)
    resized()
    expect(y).toBe(3375)
  })

  it('has its picture taken away from a page that stands at its place, also if a finger has just moved it', async () => {
    await start(all)
    scrollBy(3000)
    await go('/s/a/p/1')
    backAsked()
    backLeft()
    await go(-1)
    window.history.replaceState({ key: router.state.location.key }, '')
    // The browser has not told of it yet.
    y = 3040
    await act(async () => vi.advanceTimersByTime(300))
    expect(done()).toEqual([{ result: 'arrived' }])
    expect(y).toBe(3000)
  })

  describe('that says when its picture is gone', () => {
    const says = ['nav.back', 'nav.back.gone']

    it('has the page held still until then, also after the answer', async () => {
      await start(all, says)
      scrollBy(3000)
      await go('/s/a/p/1')
      backAsked()
      backLeft()
      await go(-1)
      await settle()
      expect(done()).toEqual([{ result: 'arrived' }])
      expect(underPicture()).toBe(true)
      // A finger under what is still there of the picture.
      scrollBy(3100)
      expect(y).toBe(3000)
      pictureGone()
      expect(underPicture()).toBe(false)
      window.history.replaceState(null, '')
      scrollBy(3100)
      resized()
      expect(y).toBe(3100)
      vi.advanceTimersByTime(200)
      expect(pages().at(-1)!.scroll).toBe(3100)
    })

    it('gives the page back at once, before the answer too, which still comes', async () => {
      await start(all, says)
      await go('/s/a/p/1')
      backAsked()
      backLeft()
      pictureGone()
      expect(underPicture()).toBe(false)
      await go(-1)
      await settle()
      expect(done()).toEqual([{ result: 'arrived' }])
      expect(underPicture()).toBe(false)
    })

    it('says it once for two pictures, of which the second came while the first faded', async () => {
      await start(all, says)
      await go('/s/a/recent')
      scrollBy(700)
      await go('/s/a/p/1')
      await go('/s/a/p/2')
      backAsked()
      backLeft()
      await go(-1)
      await settle()
      expect(done()).toHaveLength(1)
      vi.advanceTimersByTime(3000)
      // The first is still fading, so nothing is said of it.
      backAsked()
      backLeft()
      await go(-1)
      await settle()
      expect(done()).toEqual([{ result: 'arrived' }, { result: 'arrived' }])
      vi.advanceTimersByTime(3000)
      expect(underPicture()).toBe(true)
      scrollBy(750)
      expect(y).toBe(700)
      pictureGone()
      expect(underPicture()).toBe(false)
    })

    it('does no harm by saying it once too often', async () => {
      await start(all, says)
      await go('/s/a/recent')
      scrollBy(700)
      // With no back at all.
      pictureGone()
      await go('/s/a/p/1')
      pictureGone()
      expect(done()).toEqual([])
      expect(at()).toBe('/s/a/p/1')
      // While the next one waits for its page: that is still brought to its place and answered, once.
      backAsked()
      pictureGone()
      pictureGone()
      backLeft()
      await go(-1)
      await settle()
      pictureGone()
      expect(done()).toEqual([{ result: 'arrived' }])
      expect(y).toBe(700)
      // And the one after that has its 4 s in full.
      backAsked()
      vi.advanceTimersByTime(3900)
      expect(underPicture()).toBe(true)
      vi.advanceTimersByTime(100)
      expect(underPicture()).toBe(false)
    })

    it('is not waited for longer than the 4 s, nor after a page that stayed or asked', async () => {
      await start(all, says)
      backAsked()
      backDone('arrived')
      vi.advanceTimersByTime(3900)
      expect(underPicture()).toBe(true)
      vi.advanceTimersByTime(100)
      expect(underPicture()).toBe(false)
      for (const result of ['stayed', 'asking'] as const) {
        backAsked()
        backDone(result)
        expect(underPicture()).toBe(false)
      }
    })
  })

  it('has its 4 s again with another back', async () => {
    await start(all)
    backAsked()
    vi.advanceTimersByTime(3000)
    backAsked()
    vi.advanceTimersByTime(3900)
    expect(underPicture()).toBe(true)
    vi.advanceTimersByTime(100)
    expect(underPicture()).toBe(false)
  })

  it('is not listened to by a hand while its picture lies over the page', async () => {
    await start(all)
    backAsked()
    restoreScroll(800)
    window.dispatchEvent(new Event('wheel'))
    scrollBy(10)
    resized()
    expect(y).toBe(800)
    // It is gone by then, whatever becomes of the page.
    vi.advanceTimersByTime(4000)
    expect(underPicture()).toBe(false)
  })
})
