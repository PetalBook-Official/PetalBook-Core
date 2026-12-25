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
import { prepareSlide, slideNow, sliding, startSlide, stopSlide, useSliding, whenBegun } from './slide'

// Whole pages on a phone: which moves which way, and that nothing is left of the copy, whatever becomes of the motion.

interface Played {
  el: HTMLElement
  frames: Keyframe[]
  ms: number
  finish: () => void
  // Whether it moves, and since when.
  runs: () => boolean
  at: () => number
  since: () => number | null
}
let played: Played[] = []
let less = false
let phone = true
function fakeAnimate(this: HTMLElement, frames: Keyframe[], { duration }: { duration: number }) {
  const m = {
    onfinish: null as (() => void) | null,
    currentTime: 0,
    from: null as number | null,
    playState: 'running',
    get startTime() {
      return m.from
    },
    // (As a browser: one that is given a start runs.)
    set startTime(at: number | null) {
      m.from = at
      m.playState = at === null ? 'paused' : 'running'
    },
    ready: Promise.resolve(),
    finished: new Promise(() => {}),
    finish() {},
    cancel: () => void (m.playState = 'idle'),
    pause: () => void ((m.playState = 'paused'), (m.startTime = null)),
    play: () => {
      m.playState = 'running'
      m.startTime = performance.now() - m.currentTime
    },
  }
  m.play()
  played.push({
    el: this,
    frames,
    ms: duration,
    finish: () => m.playState !== 'idle' && m.onfinish?.(),
    runs: () => m.playState === 'running',
    at: () => m.currentTime,
    since: () => m.startTime,
  })
  return m
}
const copies = () => [...document.querySelectorAll<HTMLElement>('[data-page-copy]')]
const ghosts = () => document.querySelectorAll('[data-motion-ghost]').length
const W = window.innerWidth
// The page that comes is drawn where it starts, and goes.
const drawn = () => vi.advanceTimersByTimeAsync(60)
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

  it('says which way it goes and when its motion began, for as long as it runs', async () => {
    document.body.innerHTML = '<div id="wrap"><main><p>one</p></main></div>'
    const main = document.querySelector('main')!
    vi.setSystemTime(5000)
    prepareSlide(main, false)
    startSlide(main)
    // Not before it moves.
    expect(slideNow()).toBeNull()
    await drawn()
    const { since } = played.find((p) => p.el === main)!
    const began = Math.round(Date.now() - (performance.now() - since()!))
    expect(began).toBeGreaterThan(5000)
    expect(slideNow()).toEqual({ how: 'open', began, ms: MS.page, curve: [0.4, 0, 0.2, 1] })
    await vi.advanceTimersByTimeAsync(100)
    expect(slideNow()).toEqual({ how: 'open', began, ms: MS.page, curve: [0.4, 0, 0.2, 1] })
    finish()
    expect(slideNow()).toBeNull()
  })

  describe('wait to be drawn', () => {
    const still = () => played.filter((p) => !p.runs())

    it('all at the first frame, with the edge of the page in the window, and then go together', async () => {
      const main = slide(false)
      expect(still()).toHaveLength(4)
      expect(new Set(played.map((p) => p.at()))).toEqual(new Set([16]))
      expect(sliding()).toBe(true)
      // The frame that hands the page over, and the one that Chrome asks for before it has drawn that.
      await vi.advanceTimersByTimeAsync(33)
      expect(still()).toHaveLength(4)
      // Something new in the second, or the third would be asked for too soon.
      expect(played[0]!.at()).toBe(17)
      await vi.advanceTimersByTimeAsync(20)
      expect(still()).toEqual([])
      expect(new Set(played.map((p) => p.since())).size).toBe(1)
      expect(wayOf(main)).toEqual([x(W), x(0)])
    })

    it('not for long: a page that is slow to draw goes after 100 ms', async () => {
      const frames: FrameRequestCallback[] = []
      vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((f) => frames.push(f))
      slide(false)
      frames.shift()!(0)
      await vi.advanceTimersByTimeAsync(90)
      expect(still()).toHaveLength(4)
      await vi.advanceTimersByTimeAsync(15)
      expect(still()).toEqual([])
      expect(slideNow()).toMatchObject({ how: 'open' })
    })

    it('on the way back too, and one that waits as Back is pressed again goes out by itself', async () => {
      const main = slide(true, '<p>three</p>')
      expect(still()).toHaveLength(4)
      const [out] = played.filter((p) => p.el === copies()[0])
      prepareSlide(main, true)
      startSlide(main)
      expect(out!.runs()).toBe(true)
      expect(copies()).toHaveLength(2)
      await drawn()
      expect(slideNow()).toMatchObject({ how: 'back' })
      finish()
      clean()
    })

    it('and what tells an app of it waits with them, in its order', async () => {
      const told: string[] = []
      const tell = (what: 'page' | 'bar' | 'back', text: string = what) =>
        whenBegun(what, () => told.push(`${text} ${slideNow()?.how}`))
      tell('bar')
      expect(told).toEqual(['bar undefined'])
      told.length = 0
      slide(false)
      tell('back')
      tell('bar')
      tell('page', 'left again')
      tell('page')
      expect(told).toEqual([])
      await drawn()
      expect(told).toEqual(['page open', 'bar open', 'back open'])
      tell('page')
      expect(told).toHaveLength(4)
    })

    it.each([
      [
        'the tab is hidden',
        () => {
          vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
          document.dispatchEvent(new Event('visibilitychange'))
        },
      ],
      ['the page changes in another way', () => stopSlide()],
    ])('and is there at once, and told of, when %s', async (_, happens) => {
      const told: unknown[] = []
      slide(false)
      whenBegun('page', () => told.push(slideNow()))
      happens()
      clean()
      await vi.advanceTimersByTimeAsync(0)
      expect(told).toEqual([null])
      await drawn()
      expect(told).toHaveLength(1)
    })

    it('and turn round where they stand when Back is pressed meanwhile', async () => {
      const told: unknown[] = []
      const main = slide(false)
      whenBegun('page', () => told.push('the one never seen'))
      main.style.transform = `translateX(${W - 1}px)`
      copies()[0]!.style.transform = 'translateX(-0.5px)'
      prepareSlide(main, true)
      main.style.transform = ''
      startSlide(main)
      whenBegun('page', () => told.push(slideNow()?.how))
      expect(wayOf(main)).toEqual([x(-0.5), x(0)])
      expect(wayOf(copies()[0]!)).toEqual([x(W - 1), x(W)])
      await drawn()
      expect(told).toEqual(['back'])
      finish()
      clean()
    })

    it('and another opened meanwhile comes over the page that is still seen', async () => {
      const main = slide(false)
      prepareSlide(main, false)
      main.innerHTML = '<p>three</p>'
      startSlide(main)
      // Not the one between, which nobody saw.
      expect(copies().map((c) => c.textContent)).toEqual(['one'])
      expect(wayOf(main)).toEqual([x(W), x(0)])
      await drawn()
      expect(slideNow()).toMatchObject({ how: 'open' })
      expect(wayOf(copies()[0]!)).toEqual([x(0), x(-W / 3)])
      finish()
      clean()
    })
  })

  it('keep the mark of what was pressed on the page that goes', () => {
    // (As `:active`, this does not go for a copy, which has no ids.)
    const mark = '<style>#wrap li:first-child { background-color: rgb(9, 9, 9) }</style>'
    const main = page(`${mark}<ul><li><a>row</a></li><li><a>other</a></li></ul>`)
    main.querySelector('a')!.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    prepareSlide(main, false)
    startSlide(main)
    const [pressed, other] = copies()[0]!.querySelectorAll('li')
    expect(pressed!.style.transition).toContain('none')
    expect(pressed!.style.backgroundColor).toBe('rgb(9, 9, 9)')
    expect(other!.getAttribute('style')).toBeNull()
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
  const begun = () => vi.waitFor(() => expect(slideNow()).not.toBeNull())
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
    await begun()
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
    await begun()
    expect(slideNow()).toMatchObject({ how: 'open' })
    expect(copies()).toHaveLength(1)
    finish()
    clean()
    ownStep()
    window.dispatchEvent(new PopStateEvent('popstate'))
    await go(-1)
    expect(wayOf(main())).toEqual([x(-W / 3), x(0)])
    await begun()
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
    await begun()
    const began = slideNow()
    expect(began).toMatchObject({ how: 'open' })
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
