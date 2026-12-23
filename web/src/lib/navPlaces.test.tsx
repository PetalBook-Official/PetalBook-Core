// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useEffect, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createMemoryRouter, Outlet, RouterProvider, useLocation } from 'react-router'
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

// Where a press on the phone's bar goes, and what is on the screen then. The window's scroll is made up: jsdom has none.

let y = 0
// What the shell of the app last drew with.
const now: { press?: (p: NavPlace, root: string) => void; setSpace?: (s: string) => void } = {}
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
function Shell() {
  const [space, setSpace] = useState('a')
  const press = useNavPlaces({ places: narrow, person: 'u1', tenant: 't1', space })
  useEffect(() => void Object.assign(now, { press, setSpace }), [press])
  const { pathname } = useLocation()
  return pathname.endsWith('/gone') ? <Gone /> : <Outlet />
}

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
beforeEach(async () => {
  y = 0
  narrow = true
  scrolls.mockClear()
  forgetPlaces()
  forgetAdminReturn()
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => y })
  window.scrollTo = ((o: { top: number; behavior?: string }) => {
    scrolls(o)
    y = o.top
  }) as unknown as typeof window.scrollTo
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(fn: () => void) {
        resized = fn
      }
      observe() {}
      disconnect() {
        resized = () => {}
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
  vi.useRealTimers()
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
    await go('/settings/profile')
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

describe('into the administration and back', () => {
  const back = () =>
    act(async () => {
      const ret = adminReturn('u1', 't1')!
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
    expect(adminReturn('u1', 't1')).toEqual({ to: '/s/a/recent?sort=title', y: 500 })
    await back()
    expect(at()).toBe('/s/a/recent?sort=title')
    expect(y).toBe(500)
  })

  it('takes the page under the settings for the page left', async () => {
    await go('/s/a/recent')
    scrollBy(200)
    await go('/settings/profile')
    await go('/admin/users')
    expect(adminReturn('u1', 't1')).toEqual({ to: '/s/a/recent', y: 200 })
  })

  it('survives a reload, and is not another person’s or organization’s', async () => {
    await go('/s/a/recent')
    scrollBy(300)
    await go('/admin')
    forgetPlaces()
    expect(sessionStorage.getItem('pb.admin.return')).toContain('/s/a/recent')
    expect(adminReturn('u1', 't1')).toEqual({ to: '/s/a/recent', y: 300 })
    expect(adminReturn('u2', 't1')).toBeNull()
    expect(adminReturn('u1', 't2')).toBeNull()
  })

  it('has nothing to return to when the administration is where the person came in', async () => {
    await act(async () => root.unmount())
    router = createMemoryRouter([{ element: <Shell />, children: [{ path: '*', element: <p>page</p> }] }], {
      initialEntries: ['/admin/users'],
    })
    root = createRoot(document.createElement('div'))
    await act(async () => root.render(<RouterProvider router={router} />))
    await go('/admin/groups')
    expect(adminReturn('u1', 't1')).toBeNull()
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
  it('goes on while the page grows, until a second is over', () => {
    vi.useFakeTimers()
    restoreScroll(800)
    y = 200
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
    y = 10
    resized()
    expect(y).toBe(800)
    vi.stubGlobal('innerWidth', 914)
    y = 10
    resized()
    expect(y).toBe(10)
    width.mockRestore()
    vi.unstubAllGlobals()
  })

  it('ends at once when the person does something', () => {
    restoreScroll(800)
    window.dispatchEvent(new Event('touchstart'))
    y = 10
    resized()
    expect(y).toBe(10)
  })
})
