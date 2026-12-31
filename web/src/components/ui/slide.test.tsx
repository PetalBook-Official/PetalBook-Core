// @vitest-environment jsdom
import { MS } from '@/lib/motion'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, StrictMode, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router'
import { AppPages } from '@/components/layout/AppPages'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { goLevel, goUp } from '@/lib/pageMotion'
import { ownStep } from '@/lib/swiped'
import { backAsked, forgetBack } from '@/lib/pageBack'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { installDomShims } from '@/testing/harness'
import { exitGhostSwitch } from './exitGhost'
import { arrive } from './arrive'
import { prepareSlide, slideNow, sliding, startSlide, stopSlide, useSliding } from './slide'

// Whole pages on a phone: which moves which way, and that nothing is left of the copy, whatever becomes of the motion.

interface Played {
  el: HTMLElement
  frames: Keyframe[]
  ms: number
  finish: () => void
}
let played: Played[] = []
let less = false
let phone = true
function fakeAnimate(this: HTMLElement, frames: Keyframe[], { duration }: { duration: number }) {
  const m = { onfinish: null as (() => void) | null, currentTime: 0, playState: 'running', cancel: () => {} }
  played.push({ el: this, frames, ms: duration, finish: () => m.onfinish?.() })
  return Object.assign(m, { finish: () => {}, finished: new Promise(() => {}) })
}
const copies = () => [...document.querySelectorAll<HTMLElement>('[data-page-copy]')]
const ghosts = () => document.querySelectorAll('[data-motion-ghost]').length
const W = window.innerWidth
const x = (px: number) => ({ transform: `translateX(${px}px)` })
const wayOf = (el: Element | null) => played.filter((p) => p.el === el).at(-1)?.frames
const finish = () => [...played].forEach((p) => p.finish())
const clean = () => {
  expect(ghosts()).toBe(0)
  expect(sliding()).toBe(false)
  for (const el of document.querySelectorAll<HTMLElement>('main, #wrap, [data-slot="bottom-bar"]'))
    expect(el.getAttribute('style') ?? '').toBe('')
}

beforeAll(() => {
  installDomShims()
  exitGhostSwitch.off = false
  Object.assign(Element.prototype, { animate: fakeAnimate })
  vi.stubGlobal(
    'DOMMatrixReadOnly',
    class {
      m41: number
      constructor(t: string) {
        this.m41 = parseFloat(/translateX\((.*)px\)/.exec(t)![1])
      }
    },
  )
})
afterAll(() => {
  exitGhostSwitch.off = true
  delete (Element.prototype as { animate?: unknown }).animate
  vi.unstubAllGlobals()
})
beforeEach(() => {
  vi.useFakeTimers()
  played = []
  less = false
  phone = true
  window.dispatchEvent(new Event('pointerdown'))
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (media: string) =>
      ({
        matches: media.includes('reduced-motion') ? less : phone && media.includes('767'),
        media,
        addEventListener() {},
        removeEventListener() {},
      }) as unknown as MediaQueryList,
  )
})
afterEach(() => {
  stopSlide()
  forgetBack()
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

describe('the two pages', () => {
  const page = (inside = '<p>one</p>') => {
    document.body.innerHTML = `<div id="wrap"><main>${inside}</main><nav data-slot="bottom-bar"></nav></div>`
    return document.querySelector('main')!
  }
  const slide = (back: boolean, inside?: string, next = '<p>two</p>') => {
    const main = page(inside)
    prepareSlide(main, back)
    main.innerHTML = next
    startSlide(main)
    return main
  }

  it('go the width of the screen, the one below a third, opened and back the same way round', () => {
    const main = slide(false)
    const bar = document.querySelector('#wrap > nav')
    expect(wayOf(main)).toEqual([x(W), x(0)])
    expect(wayOf(bar)).toEqual([x(W), x(0)])
    expect(wayOf(copies()[0])).toEqual([x(0), x(-W / 3)])
    expect(new Set(played.map((p) => p.ms))).toEqual(new Set([MS.page]))
    finish()
    clean()
    played = []
    const again = slide(true)
    expect(wayOf(again)).toEqual([x(-W / 3), x(0)])
    expect(wayOf(copies()[0])).toEqual([x(0), x(W)])
    // No page fades: only the shade between the two has an opacity.
    expect(played.filter((p) => p.frames[0].opacity !== undefined)).toHaveLength(1)
    finish()
    clean()
  })

  it('says which way it goes and when its motion began, for as long as it runs', () => {
    vi.setSystemTime(5000)
    document.body.innerHTML = '<div id="wrap"><main><p>one</p></main></div>'
    const main = document.querySelector('main')!
    prepareSlide(main, false)
    // Not before it moves.
    expect(slideNow()).toBeNull()
    vi.setSystemTime(5040)
    startSlide(main)
    expect(slideNow()).toEqual({ how: 'open', began: 5040, ms: MS.page, curve: [0.4, 0, 0.2, 1] })
    vi.setSystemTime(5100)
    expect(slideNow()).toEqual({ how: 'open', began: 5040, ms: MS.page, curve: [0.4, 0, 0.2, 1] })
    finish()
    expect(slideNow()).toBeNull()
    prepareSlide(main, true)
    startSlide(main)
    expect(slideNow()).toEqual({ how: 'back', began: 5100, ms: MS.page, curve: [0.4, 0, 0.2, 1] })
  })

  it('stand at once: nothing fades in on the one that comes until it stands', () => {
    const main = slide(false)
    const root = main.parentElement!
    expect(root.hasAttribute('data-sliding')).toBe(true)
    const moves = played.length
    const come = main.appendChild(document.createElement('p'))
    arrive([come], performance.now() - 1000)
    expect(played).toHaveLength(moves)
    finish()
    expect(root.hasAttribute('data-sliding')).toBe(false)
    arrive([come], performance.now() - 1000)
    expect(wayOf(come)).toEqual([{ opacity: 0 }, {}])
  })

  it('are told to stand after the frame that shows them so, and not while another one moves', () => {
    const seen: boolean[] = []
    function Asks() {
      seen.push(useSliding())
      return null
    }
    const main = slide(false)
    const root = createRoot(document.body.appendChild(document.createElement('div')))
    act(() => root.render(<Asks />))
    expect(seen.at(-1)).toBe(true)
    finish()
    expect(seen.at(-1)).toBe(true)
    // The next one begins at once.
    prepareSlide(main, true)
    startSlide(main)
    act(() => void vi.advanceTimersByTime(100))
    expect(seen.at(-1)).toBe(true)
    finish()
    act(() => void vi.advanceTimersByTime(100))
    expect(seen.at(-1)).toBe(false)
    act(() => root.unmount())
  })

  it('are left alone by a wide window, less motion and a shell’s picture', () => {
    phone = false
    slide(false)
    phone = true
    less = true
    slide(false)
    less = false
    vi.spyOn(performance, 'now').mockReturnValue(10_000)
    slide(false)
    expect(played.length).toBeGreaterThan(0)
    stopSlide()
    played = []
    window.dispatchEvent(new Event('pointerdown'))
    ;(window as { petalbookShell?: unknown }).petalbookShell = {
      calls: ['nav.back.done', 'nav.back.state', 'nav.layers'],
      events: ['nav.back'],
      bridge: 1,
      platform: 'android',
      call: () => Promise.resolve(),
      on: () => () => {},
    }
    backAsked({ page: true, swiped: true })
    slide(true)
    delete (window as { petalbookShell?: unknown }).petalbookShell
    expect(played).toEqual([])
    clean()
  })

  it('is a copy nobody can reach: inert, with no id, name, dialog or hook of the app in it', () => {
    slide(
      false,
      `<h2 id="part">a</h2><form name="f"><input id="i" name="q" value="x" data-testid="t"></form>
       <div role="dialog" aria-live="polite" contenteditable="true" data-sort-id="1" data-place="p" data-setting-id="s"
         data-editor-bar data-keyboard-list data-placeholder></div>`,
    )
    const [copy] = copies()
    expect(copy.hasAttribute('inert')).toBe(true)
    expect(copy.getAttribute('aria-hidden')).toBe('true')
    expect(copy.style.pointerEvents).toBe('none')
    for (const hook of [
      '[id]',
      '[name]',
      '[role="dialog"]',
      '[aria-live]',
      '[contenteditable]',
      '[data-testid]',
      '[data-sort-id]',
      '[data-place]',
      '[data-setting-id]',
      '[data-editor-bar]',
      '[data-keyboard-list]',
      '[data-placeholder]',
    ])
      expect(copy.querySelector(hook), hook).toBeNull()
    // What the app looks for in the whole page is the live one's.
    expect(document.querySelector('main')!.closest('[data-page-copy]')).toBeNull()
    expect(document.querySelector('[data-slot="bottom-bar"]')!.closest('[data-page-copy]')).toBeNull()
    // It still looks the same.
    expect(copy.querySelector('input')!.value).toBe('x')
  })

  it('shows no secret, and loads and plays nothing again', () => {
    slide(
      false,
      '<input type="password" value="tulips"><input autocomplete="one-time-code" value="tulips"><input data-secret value="tulips"><iframe src="/a"></iframe><video src="/b"></video><embed src="/c">',
    )
    const [copy] = copies()
    expect([...copy.querySelectorAll('input')].map((el) => el.value)).toEqual(['••••••', '', ''])
    expect(copy.innerHTML).not.toContain('tulips')
    expect(copy.querySelector('iframe, video, embed, [src]')).toBeNull()
  })

  it('gives the parts of a drawing names of their own', () => {
    slide(
      false,
      '<svg id="m"><style>#m .a{fill:red}</style><marker id="end"></marker><path marker-end="url(#end)" fill="#fff"></path></svg>',
    )
    const svg = copies()[0].querySelector('svg')!
    const end = svg.querySelector('marker')!.id
    expect(end).not.toBe('end')
    expect(svg.querySelector('path')!.getAttribute('marker-end')).toBe(`url(#${end})`)
    expect(svg.querySelector('path')!.getAttribute('fill')).toBe('#fff')
    expect(svg.querySelector('style')!.textContent).toBe(`#${svg.id} .a{fill:red}`)
  })

  it('copies of a long page what is in the window, and stands as far down', () => {
    const rows = Array.from({ length: 1000 }, (_, i) => `<p>${i}</p>`).join('')
    const main = page(`<div id="text" style="display:block">${rows}</div>`)
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const i = this.tagName === 'P' ? Number(this.textContent) : -1
      return (i < 0 ? new DOMRect(0, -5000, W, 40_000) : new DOMRect(0, i * 40 - 5000, W, 40)) as DOMRect
    })
    prepareSlide(main, false)
    startSlide(main)
    const text = [...copies()[0].querySelectorAll('p')].map((p) => Number(p.textContent))
    expect(text[0]).toBe(124)
    expect(text.length).toBeLessThan(30)
    expect((copies()[0].querySelector('p')!.previousElementSibling as HTMLElement).style.height).toBe('4960px')
  })

  it.each([
    [
      'the window gets another width',
      () => {
        vi.stubGlobal('innerWidth', W + 100)
        window.dispatchEvent(new Event('resize'))
        vi.stubGlobal('innerWidth', W)
        window.dispatchEvent(new Event('resize'))
      },
    ],
    [
      'the tab is hidden',
      () => {
        vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
        document.dispatchEvent(new Event('visibilitychange'))
      },
    ],
    ['the page is left', () => window.dispatchEvent(new Event('pagehide'))],
    ['its motion never ends', () => vi.advanceTimersByTime(2 * MS.page)],
  ])('is gone when %s', (_, happens) => {
    for (const back of [true, false]) {
      slide(back)
      expect(copies()).toHaveLength(1)
      happens()
      clean()
    }
  })

  it('is gone where the page that was to come never did', () => {
    prepareSlide(page(), false)
    expect(sliding()).toBe(true)
    vi.advanceTimersByTime(600)
    expect(ghosts()).toBe(0)
  })

  it('goes on from where they are when Back is pressed again, with no copy of a copy', () => {
    const main = slide(true, '<p>three</p>')
    main.style.transform = 'translateX(-40px)'
    prepareSlide(main, true)
    main.style.transform = ''
    main.innerHTML = '<p>one</p>'
    startSlide(main)
    const [below, above] = copies()
    expect([below.textContent, above.textContent]).toEqual(['two', 'three'])
    expect(document.querySelector('[data-page-copy] [data-page-copy]')).toBeNull()
    expect(wayOf(below)).toEqual([x(-40), x(W)])
    expect(wayOf(main)).toEqual([x(-W / 3), x(0)])
    finish()
    clean()
  })

  it('turns round halfway', () => {
    const main = slide(false)
    main.style.transform = 'translateX(200px)'
    copies()[0].style.transform = 'translateX(-90px)'
    prepareSlide(main, true)
    main.style.transform = ''
    startSlide(main)
    expect(copies()).toHaveLength(1)
    expect(wayOf(copies()[0])).toEqual([x(200), x(W)])
    expect(wayOf(main)).toEqual([x(-90), x(0)])
    finish()
    clean()
  })
})

describe('the pages of the app', () => {
  let root: Root
  const Throws = (): ReactNode => {
    throw new Error('no page')
  }
  const Console = () => <p>{useLocation().pathname}</p>
  const start = async (first = '/one') => {
    vi.useRealTimers()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const routes = [
      { path: '/one', element: <p>one</p> },
      { path: '/two', element: <p>two</p> },
      { path: '/throws', element: <Throws /> },
      { path: '/admin/*', element: <Console /> },
    ]
    const router = createMemoryRouter(
      [
        {
          path: '*',
          element: (
            <div id="wrap">
              <main>
                <ErrorBoundary>
                  <AppPages routes={routes} dialog={null} />
                </ErrorBoundary>
              </main>
            </div>
          ),
        },
      ],
      { initialEntries: [first] },
    )
    const host = document.body.appendChild(document.createElement('div'))
    root = createRoot(host)
    await act(async () =>
      root.render(
        <StrictMode>
          <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { enabled: false } } })}>
            <RouterProvider router={router} />
          </QueryClientProvider>
        </StrictMode>,
      ),
    )
    return (to: string | number, o?: object) => act(async () => void (await router.navigate(to as string, o)))
  }
  const main = () => document.querySelector('main')
  afterEach(() => act(async () => root.unmount()))

  it('slide when one is opened and when it is left', async () => {
    const go = await start()
    expect(played).toEqual([])
    await go('/two')
    expect(wayOf(main())).toEqual([x(W), x(0)])
    expect(copies().map((c) => c.textContent)).toEqual(['one'])
    finish()
    clean()
    ownStep()
    window.dispatchEvent(new PopStateEvent('popstate'))
    await go(-1)
    expect(wayOf(main())).toEqual([x(-W / 3), x(0)])
    finish()
    clean()
  })

  it('do not slide after a step the browser has drawn', async () => {
    const go = await start()
    await go('/two')
    finish()
    played = []
    window.dispatchEvent(Object.assign(new PopStateEvent('popstate'), { hasUAVisualTransition: true }))
    await go(-1)
    expect(played).toEqual([])
    expect(copies()).toEqual([])
  })

  it('slide once through a redirect', async () => {
    const go = await start()
    await go('/two')
    const moves = played.length
    const began = slideNow()
    expect(began).toMatchObject({ how: 'open' })
    await go('/one', { replace: true })
    expect(slideNow()).toEqual(began)
    expect(played).toHaveLength(moves)
    expect(copies()).toHaveLength(1)
  })

  it.each([
    ['into the administration', '/one', '/admin'],
    ['to a section from its list', '/admin', '/admin/users/all'],
    ['to a person', '/admin/users/all', '/admin/user/u1'],
    ['to an organization', '/admin/tenants/tenants', '/admin/tenants/acme'],
    ['into the console of an organization', '/admin/tenants/acme', '/admin/t/acme/users/all'],
  ])('slide %s, and back from there', async (_what, from, to) => {
    const go = await start(from)
    await go(to)
    expect(wayOf(main())).toEqual([x(W), x(0)])
    expect(slideNow()).toMatchObject({ how: 'open' })
    expect(copies()).toHaveLength(1)
    finish()
    clean()
    ownStep()
    window.dispatchEvent(new PopStateEvent('popstate'))
    await go(-1)
    expect(wayOf(main())).toEqual([x(-W / 3), x(0)])
    expect(slideNow()).toMatchObject({ how: 'back' })
    finish()
    clean()
  })

  it('slide where one is peeked at, which covers its list, and not for another in its place', async () => {
    const go = await start()
    await go('/one?peek=a')
    expect(wayOf(main())).toEqual([x(W), x(0)])
    finish()
    played = []
    await go('/one?peek=b', { replace: true })
    await go('/one?peek=b&sort=name')
    expect(played).toEqual([])
    ownStep()
    window.dispatchEvent(new PopStateEvent('popstate'))
    await go(-2)
    expect(wayOf(main())).toEqual([x(-W / 3), x(0)])
  })

  it('go on through a redirect of the administration, once', async () => {
    const go = await start()
    await go('/admin/users')
    const began = slideNow()
    await go('/admin/users/all', { replace: true })
    expect(slideNow()).toEqual(began)
    expect(copies()).toHaveLength(1)
  })

  it('slide out of the administration where its own way out makes a new entry', async () => {
    const go = await start('/admin')
    goUp()
    await go('/one')
    expect(wayOf(main())).toEqual([x(-W / 3), x(0)])
  })

  it('do not slide between tabs and sections, in a wide window, or after a step the browser has drawn', async () => {
    const go = await start('/admin/users/all')
    goLevel()
    await go('/admin/users/requests')
    expect(sliding()).toBe(false)
    phone = false
    await go('/admin/user/u1')
    expect(sliding()).toBe(false)
    phone = true
    window.dispatchEvent(Object.assign(new PopStateEvent('popstate'), { hasUAVisualTransition: true }))
    played = []
    await go(-1)
    expect(played).toEqual([])
    expect(copies()).toEqual([])
  })

  it('leave no copy behind where the one that comes throws', async () => {
    const go = await start()
    await go('/throws')
    expect(copies()).toEqual([])
    expect(sliding()).toBe(false)
  })
})
