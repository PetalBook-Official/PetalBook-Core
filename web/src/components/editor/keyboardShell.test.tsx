// @vitest-environment jsdom
import { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { useKeyboardOpen } from '@/hooks/use-visual-viewport'
import type { Editor } from '@tiptap/core'
import { wayOf } from '@/lib/keyboardMove'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { revealCaret, SHELL_ATTR, useCaretInView, useKeyboardShell } from './keyboardShell'

// Where the keyboard shell is placed: across the room the page has in the flow (its parent), or, for an editor in a
// panel, across the panel that hosts it.

const listeners = new Set<() => void>()

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  Object.defineProperty(window, 'visualViewport', {
    configurable: true,
    value: {
      height: 400,
      width: 1024,
      offsetTop: 0,
      pageTop: 0,
      offsetLeft: 0,
      scale: 1,
      addEventListener: (_: string, f: () => void) => void listeners.add(f),
      removeEventListener: (_: string, f: () => void) => void listeners.delete(f),
    },
  })
  window.scrollTo = (() => {}) as typeof window.scrollTo
})

let unmount: (() => void) | undefined
afterEach(() => {
  unmount?.()
  unmount = undefined
  document.body.innerHTML = ''
})

const rect = (left: number, width: number) => () => new DOMRect(left, 0, width, 800)

function Page({ withHost, contents }: { withHost: boolean; contents?: boolean }) {
  const host = useRef<HTMLDivElement>(null)
  const shell = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  useKeyboardShell(shell, scroller, true, false, withHost ? host : undefined)
  return (
    <div
      data-testid="host"
      ref={(el) => {
        host.current = el
        if (el) el.getBoundingClientRect = rect(600, 420)
      }}
    >
      <div
        data-testid="column"
        ref={(el) => {
          if (el) el.getBoundingClientRect = rect(640, 380)
        }}
      >
        {/* A wrapper with `display: contents` has no box: it measures 0 by 0 at the corner of the window. */}
        <div
          style={{ display: contents ? 'contents' : 'block' }}
          ref={(el) => {
            if (el) el.getBoundingClientRect = contents ? rect(0, 0) : rect(640, 380)
          }}
        >
          <div ref={shell} data-testid="shell">
            <div ref={scroller} />
          </div>
        </div>
      </div>
    </div>
  )
}

async function render(withHost: boolean, contents = false) {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el)
  await act(async () => root.render(<Page withHost={withHost} contents={contents} />))
  unmount = () => act(() => root.unmount())
  return document.querySelector<HTMLElement>('[data-testid="shell"]')!
}

describe('the keyboard shell', () => {
  it('takes the place of the page in the flow', async () => {
    const shell = await render(false)
    expect(shell.hasAttribute(SHELL_ATTR)).toBe(true)
    expect(shell.style.getPropertyValue('--kb-left')).toBe('640px')
    expect(shell.style.getPropertyValue('--kb-width')).toBe('380px')
  })

  it('in a wrapper that has no box of its own, takes the place of the nearest element that has one', async () => {
    const shell = await render(false, true)
    expect(shell.style.getPropertyValue('--kb-left')).toBe('640px')
    expect(shell.style.getPropertyValue('--kb-width')).toBe('380px')
  })

  it('in a panel, takes the place of the panel that hosts it', async () => {
    const shell = await render(true)
    expect(shell.hasAttribute(SHELL_ATTR)).toBe(true)
    expect(shell.style.getPropertyValue('--kb-left')).toBe('600px')
    expect(shell.style.getPropertyValue('--kb-width')).toBe('420px')
    expect(document.documentElement.style.getPropertyValue('--vvh')).toBe('400px')
  })

  it('keeps out of the sides its place keeps clear: a column of the shell, a camera, a line', async () => {
    const sheet = document.head.appendChild(document.createElement('style'))
    sheet.textContent =
      '[data-testid="column"] > div { padding: 0 84px 0 10px } [data-testid="host"] { padding: 24px 62px 0 0; border-left: 1px solid }'
    const page = await render(false)
    expect([page.style.getPropertyValue('--kb-left'), page.style.getPropertyValue('--kb-width')]).toEqual([
      '650px',
      '286px',
    ])
    unmount?.()
    document.body.innerHTML = ''
    const panel = await render(true)
    expect([panel.style.getPropertyValue('--kb-left'), panel.style.getPropertyValue('--kb-width')]).toEqual([
      '601px',
      '357px',
    ])
    sheet.remove()
  })
})

// What was on the screen before is there after, wherever the browser has moved the view meanwhile. The numbers are
// those of an iPhone simulator: the page scrolled by 514, the keyboard opening, the top bar 56 high.
describe('the page as the keyboard shell takes it in', () => {
  const root = document.documentElement
  const vv = () => window.visualViewport as unknown as Record<'height' | 'offsetTop' | 'pageTop', number>
  let top = 0

  function Scrolled({ on }: { on: boolean }) {
    const shell = useRef<HTMLDivElement>(null)
    const scroller = useRef<HTMLDivElement>(null)
    const keyboard = useKeyboardOpen()
    useKeyboardShell(shell, scroller, on && keyboard, false)
    return (
      <div ref={shell}>
        <div
          data-testid="scroller"
          ref={(el) => {
            scroller.current = el
            if (el) el.getBoundingClientRect = () => new DOMRect(0, root.hasAttribute(SHELL_ATTR) ? 56 : top, 400, 2459)
          }}
        />
      </div>
    )
  }

  async function show(on: boolean) {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const reactRoot = createRoot(el)
    await act(async () => reactRoot.render(<Scrolled on={on} />))
    unmount = () => act(() => reactRoot.unmount())
    return (next: boolean) => act(async () => reactRoot.render(<Scrolled on={next} />))
  }
  // Where the view is: the document scrolled by `scrollY`, the pan, and the scroller's place in client coordinates.
  function look(at: { height: number; scrollY: number; pageTop: number; offsetTop: number; top: number }) {
    Object.assign(vv(), { height: at.height, pageTop: at.pageTop, offsetTop: at.offsetTop })
    window.scrollY = at.scrollY
    top = at.top
    act(() => listeners.forEach((f) => f()))
  }
  const scrolled = () => document.querySelector('[data-testid="scroller"]')!.scrollTop
  const before = { height: 812, scrollY: 514, pageTop: 514, offsetTop: 0, top: -458 }

  beforeEach(() => {
    Object.defineProperty(root, 'clientHeight', { configurable: true, value: 812 })
    look(before)
  })
  afterEach(() => {
    unmount?.()
    unmount = undefined
    look({ height: 400, scrollY: 0, pageTop: 0, offsetTop: 0, top: 0 })
    Reflect.deleteProperty(root, 'clientHeight')
  })

  it('does not move when the keyboard opens', async () => {
    await show(true)
    look({ ...before, height: 484 })
    expect(scrolled()).toBe(514)
  })

  it('does not take over the pan iOS makes as the keyboard opens, which is in the client coordinates too', async () => {
    await show(true)
    look({ height: 484, scrollY: 522, pageTop: 522, offsetTop: 8, top: -466 })
    expect(scrolled()).toBe(514)
  })

  it('does not take over that pan where the client coordinates are without it', async () => {
    await show(true)
    look({ height: 484, scrollY: 514, pageTop: 522, offsetTop: 8, top: -458 })
    expect(scrolled()).toBe(514)
  })

  it('stays where the person looks when the keyboard was up before, in the title', async () => {
    const turn = await show(false)
    look({ height: 484, scrollY: 0, pageTop: 0, offsetTop: 0, top: 56 })
    look({ height: 484, scrollY: 510, pageTop: 510, offsetTop: 328, top: -454 })
    await turn(true)
    expect(scrolled()).toBe(510)
  })

  // Chrome on Android, and its web view: the pan is no part of what `window.scrollTo` moves.
  describe('where window.scrollTo leaves the pan', () => {
    const panned = { ...before, height: 484, pageTop: 514 + 273, offsetTop: 273 }
    const frame = () => act(() => new Promise<void>((done) => requestAnimationFrame(() => done())))
    // Longer than the pan is watched.
    const settle = async () => {
      for (let i = 0; i < 12; i++) await frame()
    }
    // The pan each call leaves; the browser says so when it changed.
    function shows(...left: number[]) {
      const asked: Element[] = []
      Element.prototype.scrollIntoView = function (this: Element) {
        asked.push(this)
        const now = left.shift() ?? vv().offsetTop
        if (now === vv().offsetTop) return
        vv().offsetTop = now
        listeners.forEach((f) => f())
      }
      return asked
    }
    // A browser of its own for each test: what one has shown is remembered.
    beforeEach(
      () =>
        void Object.defineProperty(window, 'visualViewport', {
          configurable: true,
          value: { ...window.visualViewport },
        }),
    )
    afterEach(() => Reflect.deleteProperty(Element.prototype, 'scrollIntoView'))

    it('shows the top of the shell again', async () => {
      const asked = shows(0)
      await show(true)
      look(panned)
      await settle()
      expect(asked).toEqual([document.querySelector(`div[${SHELL_ATTR}]`)])
      expect(vv().offsetTop).toBe(0)
      expect(scrolled()).toBe(514)
    })

    it('does so again when the view is panned with the keyboard up', async () => {
      const asked = shows(0, 0)
      await show(true)
      look({ ...before, height: 484 })
      await settle()
      expect(asked).toHaveLength(0)
      for (const times of [1, 2]) {
        look(panned)
        await settle()
        expect(asked).toHaveLength(times)
        expect(vv().offsetTop).toBe(0)
      }
    })

    it('stops when that does not help either', async () => {
      const asked = shows(100, 200, 100, 200)
      await show(true)
      look(panned)
      await settle()
      await settle()
      expect(asked).toHaveLength(1)
    })

    it('leaves the view to a person who has zoomed in', async () => {
      const asked = shows(0)
      await show(true)
      Object.assign(vv(), { scale: 2 })
      look({ ...panned, height: 242 })
      await settle()
      Object.assign(vv(), { scale: 1 })
      expect(asked).toHaveLength(0)
    })

    // On an iPhone the pan still reads as it was for some frames after `window.scrollTo` has taken it back.
    it.each([0, 1, 2, 3])(
      'is not needed where window.scrollTo takes the pan back %i frames later, as on iOS',
      async (late) => {
        const asked = shows()
        const scrollTo = window.scrollTo
        const back = (left: number) => {
          if (left > 0) requestAnimationFrame(() => back(left - 1))
          else vv().offsetTop = 0
        }
        window.scrollTo = (() => back(late)) as typeof window.scrollTo
        await show(true)
        look(panned)
        await settle()
        window.scrollTo = scrollTo
        expect(asked).toHaveLength(0)
      },
    )

    it('waits only the first time where the pan is always left', async () => {
      const asked = shows(0, 0)
      const turn = await show(true)
      look(panned)
      await frame()
      expect(asked).toHaveLength(0)
      await settle()
      expect(asked).toHaveLength(1)
      await turn(false)
      await turn(true)
      look(panned)
      await frame()
      expect(asked).toHaveLength(2)
      expect(vv().offsetTop).toBe(0)
    })

    it('waits while the pan is still changing', async () => {
      const asked = shows(0)
      await show(true)
      look(panned)
      for (let i = 0; i < 8; i++) {
        await frame()
        vv().offsetTop -= 10
        expect(asked).toHaveLength(0)
      }
      look({ ...panned, offsetTop: vv().offsetTop })
      await settle()
      expect(asked).toHaveLength(1)
      expect(vv().offsetTop).toBe(0)
    })

    it('does nothing more once the keyboard is away', async () => {
      const asked = shows(0)
      const turn = await show(true)
      look(panned)
      await frame()
      await turn(false)
      await settle()
      expect(asked).toHaveLength(0)
    })
  })
})

describe('the line with the cursor', () => {
  // A scroller from 0 to 400 with the format bar stuck under its top, 56 to 100, and an editor whose cursor is at `at`.
  type Sides = { top: number; bottom: number }
  let props: { scrollMargin?: Sides | number; scrollThreshold?: Sides | number } = {}
  const heard = new Map<string, () => void>()
  let move: (to: number) => Promise<number>
  let scrollerNow: HTMLElement

  async function caret(at: number, on: boolean, shown = true) {
    let top = 500
    props = {}
    heard.clear()
    const scroller = document.createElement('div')
    scroller.setAttribute('data-keyboard-scroller', '')
    scroller.getBoundingClientRect = () => new DOMRect(0, 0, 800, 400)
    Object.defineProperty(scroller, 'scrollTop', { get: () => top, set: (n: number) => void (top = n) })
    const toolbar = document.createElement('div')
    toolbar.setAttribute('data-editor-toolbar', '')
    toolbar.style.visibility = shown ? '' : 'hidden'
    toolbar.getBoundingClientRect = () => new DOMRect(0, 56, 800, 44)
    const dom = document.createElement('div')
    scroller.append(toolbar, dom)
    document.body.append(scroller)
    const editor = {
      isDestroyed: false,
      isFocused: true,
      view: {
        dom,
        coordsAtPos: () => ({ top: at, bottom: at + 20, left: 0, right: 0 }),
        setProps: (next: object) => void Object.assign(props, next),
      },
      state: { selection: { head: 1 } },
      on: (name: string, f: () => void) => void heard.set(name, f),
      off: (name: string) => void heard.delete(name),
    } as unknown as Editor
    // The cursor moves (the browser's own arrow keys, typing), and the editor says so.
    move = async (to: number) => {
      at = to
      await act(async () => {
        heard.get('selectionUpdate')?.()
        await new Promise((r) => requestAnimationFrame(r))
      })
      return top
    }
    scrollerNow = scroller
    function Probe() {
      useCaretInView(editor, on)
      return null
    }
    const root = createRoot(document.body.appendChild(document.createElement('div')))
    await act(async () => root.render(<Probe />))
    unmount = () => act(() => root.unmount())
    await act(async () => {
      revealCaret(editor)
      await new Promise((r) => requestAnimationFrame(r))
    })
    return top
  }

  it('is brought from under the format bar at the top of the page', async () => {
    expect(await caret(70, true)).toBe(500 - (100 + 8 - 70))
  })

  it('is left where it is below that bar, and where the bar is out of sight', async () => {
    expect(await caret(150, true)).toBe(500)
    unmount!()
    document.body.innerHTML = ''
    expect(await caret(70, true, false)).toBe(500)
  })

  it('stays below that bar as the cursor moves up to it, by keys or by typing', async () => {
    await caret(150, true)
    expect(await move(70)).toBe(500 - (100 + 8 - 70))
  })

  it('is given that room by the editor’s own scrolling and by the browser’s, while the bar is there', async () => {
    await caret(150, true)
    expect((props.scrollMargin as Sides).top).toBe(108)
    expect((props.scrollThreshold as Sides).top).toBe(108)
    expect((props.scrollMargin as Sides).bottom).toBe(5)
    expect(scrollerNow.style.scrollPaddingTop).toBe('108px')
    await unmount!()
    unmount = undefined
    expect(props).toEqual({ scrollMargin: 5, scrollThreshold: 0 })
    expect(scrollerNow.style.scrollPaddingTop).toBe('')
  })

  it('needs no room where the bar is out of sight', async () => {
    await caret(150, true, false)
    expect((props.scrollThreshold as Sides).top).toBe(0)
    expect((props.scrollMargin as Sides).top).toBe(5)
    expect(scrollerNow.style.scrollPaddingTop).toBe('')
  })

  it('has the room of both bars at the top on a computer, and the browser only while the text has the focus', async () => {
    const bar = (top: number, height: number) => {
      const el = document.body.appendChild(document.createElement('div'))
      el.className = 'bar-strip'
      el.style.cssText = `position: sticky; top: ${top}px`
      el.getBoundingClientRect = () => new DOMRect(0, top, 800, height)
    }
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(800)
    bar(0, 56)
    bar(56, 37)
    const root = document.documentElement
    await caret(150, false)
    expect((props.scrollMargin as Sides).top).toBe(93 + 8)
    expect((props.scrollThreshold as Sides).top).toBe(93 + 8)
    expect(root.style.scrollPaddingTop).toBe('101px')
    heard.get('blur')!()
    expect(root.style.scrollPaddingTop).toBe('')
    heard.get('focus')!()
    expect(root.style.scrollPaddingTop).toBe('101px')
    await unmount!()
    unmount = undefined
    vi.restoreAllMocks()
    expect(props).toEqual({ scrollMargin: 5, scrollThreshold: 0 })
    expect(root.style.scrollPaddingTop).toBe('')
  })

  it('is not moved while the page is not laid out for the keyboard', async () => {
    expect(await caret(390, false)).toBe(500)
  })
})

// A browser that moves things, and a person who wants it to. Animations are only taken: what goes with the keyboard has none.
function moves() {
  const had = Element.prototype.animate
  const media = window.matchMedia
  window.matchMedia ??= (() => ({ matches: false })) as unknown as typeof window.matchMedia
  exitGhostSwitch.off = false
  Element.prototype.animate = function () {
    return { cancel() {}, currentTime: 0, effect: { target: this } } as unknown as Animation
  }
  return () => {
    Element.prototype.animate = had
    window.matchMedia = media
    exitGhostSwitch.off = true
  }
}

// The page is laid out twice for each movement of the keyboard, at its beginning and its end, and what is seen of it is not
// cut before the end. (Nothing is animated here: that is measured in a browser, scripts/keyboard-frames.js.)
describe('the page while the keyboard moves', () => {
  const root = document.documentElement
  let shellApp: FakeShell | null = null
  const vv = () => window.visualViewport as unknown as { height: number }
  const px = (name: string) => shell().style.getPropertyValue(name)
  const shell = () => document.querySelector<HTMLElement>('[data-testid="shell"]')!
  const box = () => document.querySelector<HTMLElement>('[data-testid="box"]')!
  const slot = () => document.querySelector<HTMLElement>('[data-bar-slot]')!
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
  const resize = (height: number) =>
    act(async () => {
      vv().height = height
      listeners.forEach((f) => f())
    })
  const say = (height: number) =>
    act(async () => shellApp!.emit('keyboard', { height, duration: 383, curve: 'system' }))

  // Whether the bar is to stay at the bottom of the window as the keyboard goes.
  let stays = false
  // How high that bar is.
  const bar = { height: 48 }
  const barStays = () => stays
  function Moving({ own, on }: { own: boolean; on: boolean }) {
    const ref = useRef<HTMLDivElement>(null)
    const scroller = useRef<HTMLDivElement>(null)
    const keyboard = useKeyboardOpen()
    useKeyboardShell(ref, scroller, on && keyboard, false, undefined, barStays)
    return (
      <div ref={ref} data-testid="shell">
        <div ref={scroller} data-testid="box" style={own ? { overflowY: 'auto' } : undefined}>
          <input />
        </div>
        <div
          data-bar-slot
          ref={(el) => {
            if (el) Object.defineProperty(el, 'offsetHeight', { configurable: true, get: () => bar.height })
          }}
        />
      </div>
    )
  }
  async function open(events: string[] | null, own = false, on = true) {
    if (events) shellApp = installFakeShell({ platform: 'ios', events })
    const el = document.body.appendChild(document.createElement('div'))
    const reactRoot = createRoot(el)
    await act(async () => reactRoot.render(<Moving own={own} on={on} />))
    unmount = () => act(() => reactRoot.unmount())
    return () => act(async () => reactRoot.render(<Moving own={own} on />))
  }

  beforeEach(() => {
    vi.useFakeTimers()
    Object.defineProperty(root, 'clientHeight', { configurable: true, value: 812 })
    vi.stubGlobal('innerHeight', 812)
    vv().height = 812
  })
  afterEach(() => {
    unmount?.()
    unmount = undefined
    shellApp?.remove()
    shellApp = null
    vv().height = 400
    stays = false
    bar.height = 48
    Reflect.deleteProperty(root, 'clientHeight')
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })
  // As tall as the window, with the bar below that; the text can be scrolled no further than it will be.
  const uncut = () => {
    expect(root.style.getPropertyValue('--vvh')).toBe('476px')
    expect(px('--kb-more')).toBe('336px')
    expect(shell().hasAttribute('data-bar-out')).toBe(true)
    expect(box().style.paddingBottom).toBe(`${336 + 48}px`)
    expect(shell().hasAttribute('data-moving')).toBe(true)
  }
  const final = () => {
    expect([px('--kb-more'), box().style.paddingBottom, slot().style.translate]).toEqual(['', '', ''])
    expect(shell().hasAttribute('data-moving')).toBe(false)
  }

  it('goes on under the keyboard as it rises, and is cut when it is up: by the visual viewport', async () => {
    await open(null)
    await resize(476)
    uncut()
    await wait(249)
    uncut()
    await wait(100)
    final()
    expect(root.style.getPropertyValue('--vvh')).toBe('476px')
  })

  it('does so from the message on, and the resize that follows changes nothing', async () => {
    await open(['keyboard'])
    await say(336)
    uncut()
    await wait(80)
    await resize(476)
    uncut()
    await wait(302)
    uncut()
    await wait(150)
    final()
    await wait(1000)
    final()
    expect(root.style.getPropertyValue('--vvh')).toBe('476px')
  })

  it('does so too where the page hears that it is written in only when the keyboard is on its way', async () => {
    const write = await open(['keyboard'], false, false)
    await say(336)
    await wait(100)
    await write()
    uncut()
    await wait(282)
    uncut()
    await wait(150)
    final()
  })

  it('ends right where a message never gets its resize, and where a resize comes with no message', async () => {
    await open(['keyboard'])
    await say(336)
    await wait(3000)
    final()
    expect(root.style.getPropertyValue('--vvh')).toBe('476px')
    // The system's own way down, not told.
    await resize(812)
    await wait(3000)
    expect(shell().hasAttribute(SHELL_ATTR)).toBe(false)
    expect(root.style.getPropertyValue('--vvh')).toBe('')
    await resize(476)
    await wait(3000)
    final()
    expect(root.style.getPropertyValue('--vvh')).toBe('476px')
  })

  it('ends right where the keyboard turns back on its way up', async () => {
    await open(['keyboard'])
    await say(336)
    await wait(100)
    await say(0)
    await resize(476)
    await resize(812)
    await wait(3000)
    expect(shell().hasAttribute(SHELL_ATTR)).toBe(false)
    expect(box().style.paddingBottom).toBe('')
    expect(root.style.getPropertyValue('--vvh')).toBe('')
  })

  it('follows a keyboard that gets higher and lower', async () => {
    await open(['keyboard'])
    await say(336)
    await wait(1000)
    await say(380)
    // Down to where it was cut until the higher keyboard is there.
    expect(px('--kb-more')).toBe('44px')
    await wait(1000)
    final()
    expect(root.style.getPropertyValue('--vvh')).toBe('432px')
    await say(336)
    await wait(1000)
    final()
    expect(root.style.getPropertyValue('--vvh')).toBe('476px')
  })

  it('goes at once where the field is left for nothing, before the message', async () => {
    await open(['keyboard'])
    await say(336)
    await resize(476)
    await wait(1000)
    final()
    document.querySelector('input')!.focus()
    await act(async () => document.querySelector('input')!.blur())
    // Nothing of the keyboard's is told yet, and the page is laid out for the whole window.
    expect(root.style.getPropertyValue('--vvh')).toBe('812px')
    expect(shell().hasAttribute('data-moving')).toBe(true)
    await wait(30)
    await say(0)
    await resize(812)
    await wait(3000)
    expect(shell().hasAttribute(SHELL_ATTR)).toBe(false)
  })

  it('goes at once too where the page itself takes the focus', async () => {
    await open(['keyboard'])
    await say(336)
    await resize(476)
    await wait(1000)
    document.querySelector('input')!.focus()
    const main = document.body.appendChild(document.createElement('main'))
    main.tabIndex = -1
    await act(async () => main.focus())
    expect(root.style.getPropertyValue('--vvh')).toBe('812px')
    expect(shell().hasAttribute('data-moving')).toBe(true)
  })

  it('scrolls a field clear of the format bar at the top, as the keyboard comes and from field to field', async () => {
    await open(['keyboard'], true)
    const bar = document.createElement('div')
    bar.className = 'bar-strip sticky'
    bar.getBoundingClientRect = () => new DOMRect(0, 0, 800, 45)
    box().prepend(bar)
    const input = document.querySelector('input')!
    // Its place in the text, and how high it is.
    let [y, high] = [334, 43]
    input.getBoundingClientRect = () => new DOMRect(0, y - box().scrollTop, 300, high)
    const top = () => input.getBoundingClientRect().top
    box().scrollTop = 300
    input.focus()
    expect(top()).toBe(34)
    await say(336)
    expect(top()).toBe(45 + 8)
    await wait(1000)
    expect(top()).toBe(45 + 8)
    // Another field, with the keyboard at rest.
    input.blur()
    y = 310
    input.focus()
    expect(top()).toBe(45 + 8)
    // Taller than the room, with its end in sight: that stays.
    input.blur()
    ;[y, high] = [box().scrollTop - 200, 620]
    input.focus()
    expect(top()).toBe(-200)
    // A bar that is out of sight covers nothing.
    input.blur()
    bar.style.visibility = 'hidden'
    ;[y, high] = [box().scrollTop + 20, 43]
    input.focus()
    expect(top()).toBe(20)
  })

  it('scrolls a field so far up that the list it opens fits above the keyboard, but not out of view', async () => {
    await open(['keyboard'], true)
    const input = document.querySelector('input')!
    input.getBoundingClientRect = () => new DOMRect(0, 400 - box().scrollTop, 300, 36)
    // How high its list is, with the gap: lib/listRoom.
    input.dataset.listRoom = '244'
    input.focus()
    await say(336)
    await wait(1000)
    const { top, bottom } = input.getBoundingClientRect()
    expect(bottom + 244).toBeLessThanOrEqual(812 - 336 - 48)
    // Too little room for both: the field stands at the top.
    await say(620)
    await wait(1000)
    expect(top).toBeGreaterThan(8)
    expect(input.getBoundingClientRect().top).toBe(8)
  })

  it('says when a transform moves the text, whose cursor is not drawn meanwhile, and not where the text stands', async () => {
    const said = () => shell().hasAttribute('data-text-moving')
    const still = moves()
    try {
      await open(['keyboard'])
      const input = document.querySelector('input')!
      let top = 700
      input.getBoundingClientRect = () => new DOMRect(0, top - box().scrollTop, 300, 24)
      input.focus()
      await say(336)
      expect(box().scrollTop).toBeGreaterThan(0)
      expect(said()).toBe(true)
      await wait(1000)
      expect(said()).toBe(false)
      await say(0)
      await wait(3000)
      top = 100
      box().scrollTop = 0
      await say(336)
      expect(shell().hasAttribute('data-moving')).toBe(true)
      expect(said()).toBe(false)
    } finally {
      still()
    }
  })

  // Asked for a size after a write, the browser works out the styles of the whole text at once: once is what it takes.
  it('asks the page for its sizes before it writes and after, and never in between', async () => {
    await open(['keyboard'])
    document.querySelector('input')!.focus()
    const log: string[] = []
    const note = (what: string) => what !== log.at(-1) && log.push(what)
    const undo: (() => void)[] = []
    const watch = (on: object, name: string, what: string) => {
      let at = on
      while (!Object.getOwnPropertyDescriptor(at, name)) at = Object.getPrototypeOf(at) as object
      const had = Object.getOwnPropertyDescriptor(at, name)!
      const told = (f: unknown) =>
        f &&
        function (this: unknown, ...a: unknown[]) {
          note(what)
          return (f as (...a: unknown[]) => unknown).apply(this, a)
        }
      const next = had.get ? { ...had, get: told(had.get) } : { ...had, value: told(had.value) }
      Object.defineProperty(at, name, next as PropertyDescriptor)
      undo.push(() => Object.defineProperty(at, name, had))
    }
    watch(window, 'getComputedStyle', 'read')
    watch(Element.prototype, 'getBoundingClientRect', 'read')
    watch(Element.prototype, 'scrollTop', 'read')
    Object.defineProperty(slot(), 'offsetHeight', { configurable: true, get: () => (note('read'), 48) })
    Object.defineProperty(root, 'clientHeight', { configurable: true, get: () => (note('read'), 812) })
    watch(CSSStyleDeclaration.prototype, 'setProperty', 'write')
    watch(Element.prototype, 'setAttribute', 'write')
    try {
      await say(336)
    } finally {
      undo.forEach((f) => f())
    }
    uncut()
    expect(log).toEqual(['read', 'write', 'read'])
  })

  it('lays out the room behind the keyboard as the focus goes, and takes it back if the keyboard stays', async () => {
    await open(null)
    await resize(476)
    await wait(1000)
    final()
    document.querySelector('input')!.focus()
    await act(async () => document.querySelector('input')!.blur())
    uncut()
    // The bar stands where it stood.
    expect(slot().style.translate).toMatch(/^0(px)? -384px$/)
    await wait(1000)
    final()
  })

  it('keeps the place of a page that scrolls in this box all along, and scrolls no document', async () => {
    await open(['keyboard'], true)
    box().scrollTop = 740
    const scrollTo = vi.spyOn(window, 'scrollTo')
    await say(336)
    expect(box().scrollTop).toBe(740)
    await wait(1000)
    await say(0)
    await wait(1000)
    expect(shell().hasAttribute(SHELL_ATTR)).toBe(false)
    expect(box().scrollTop).toBe(740)
    expect(scrollTo.mock.calls.every(([x, y]) => (x as unknown as number) === 0 && y === 0)).toBe(true)
    scrollTo.mockRestore()
  })

  // A box whose text has an end, and a browser that lays the page out when a script asks for a size: what the box can be
  // scrolled to is that of this moment.
  describe('near the end of the text', () => {
    const TEXT = 6000
    let at = 0
    let barHeight = 48
    beforeEach(() => void (barHeight = 48))
    const layOut = () => {
      const el = box()
      const vvh = root.style.getPropertyValue('--vvh')
      const inShell = shell().hasAttribute(SHELL_ATTR)
      // Without a height it is as high as its text.
      const row = shell().hasAttribute('data-bar-out') ? 0 : barHeight
      const high = !inShell ? 812 : vvh ? parseFloat(vvh) + (parseFloat(px('--kb-more')) || 0) - row : TEXT
      const most = TEXT + (parseFloat(el.style.paddingBottom) || 0) - high
      at = Math.max(0, Math.min(at, most))
      return high
    }
    const line = { top: 0, bottom: 0 }
    async function atEnd(events: string[] | null) {
      await open(events, true)
      shell().setAttribute('data-own-scroll', '')
      const el = box()
      Object.defineProperty(el, 'scrollTop', { get: () => (layOut(), at), set: (y: number) => ((at = y), layOut()) })
      Object.defineProperty(el, 'clientHeight', { get: () => layOut() })
      Object.defineProperty(el, 'scrollHeight', { get: () => TEXT + (parseFloat(el.style.paddingBottom) || 0) })
      Object.defineProperty(slot(), 'offsetHeight', { configurable: true, get: () => (layOut(), barHeight) })
      el.getBoundingClientRect = () => new DOMRect(0, 0, 375, layOut())
      // The last field of the page, 20 px above its end.
      const input = document.querySelector('input')!
      input.getBoundingClientRect = () => {
        layOut()
        Object.assign(line, { top: TEXT - 40 - at, bottom: TEXT - 20 - at })
        return new DOMRect(0, line.top, 100, 20)
      }
      input.focus()
      el.scrollTop = 1e6
      return input
    }

    it.each([[['keyboard']], [null]])('the line that is written in stands above the bar (%s)', async (events) => {
      const input = await atEnd(events)
      expect(input.getBoundingClientRect().bottom).toBe(812 - 20)
      if (events) await say(336)
      else await resize(476)
      // From the beginning, so that nothing is left to do when the movement ends.
      expect(input.getBoundingClientRect().bottom).toBe(476 - 48 - 8)
      const there = at
      await wait(1000)
      final()
      expect(at).toBe(there)
      expect(input.getBoundingClientRect().bottom).toBe(476 - 48 - 8)
    })

    it('and so it does where the keyboard is there without a movement', async () => {
      const input = await atEnd(['keyboard'])
      await act(async () => shellApp!.emit('keyboard', { height: 336, duration: 0, curve: 'system' }))
      final()
      expect(input.getBoundingClientRect().bottom).toBe(476 - 48 - 8)
    })

    it('a place the person has scrolled to is kept as the keyboard goes', async () => {
      await atEnd(['keyboard'])
      await say(336)
      await wait(1000)
      box().scrollTop = 1000
      await say(0)
      await wait(1000)
      expect(at).toBe(1000)
    })

    // The bar goes with the keyboard, and is taken away when that is down: before the shell is, on a page of an app.
    async function up() {
      await atEnd(['keyboard'])
      await say(336)
      await wait(1000)
      box().scrollTop = 1e6
      return at
    }
    const barTaken = () => {
      barHeight = 0
      layOut()
    }
    const END = TEXT - 812 - 48

    describe('where things move', () => {
      const undo: (() => void)[] = []
      beforeEach(() => void undo.push(moves()))
      afterEach(() => undo.splice(0).forEach((f) => f()))
      const drawn = () => parseFloat(document.querySelector('input')!.style.translate.split(' ')[1] ?? '') || 0

      it('goes the whole way with the keyboard, and stands still as the bar is taken away', async () => {
        const was = await up()
        await say(0)
        expect(at).toBe(END)
        // Where it was seen, and from there on its way.
        expect(drawn()).toBe(END - was)
        await wait(100)
        expect(drawn()).toBeGreaterThan((END - was) * 0.7)
        expect(drawn()).toBeLessThan(0)
        barTaken()
        expect(at).toBe(END)
        await wait(1000)
        expect(shell().hasAttribute(SHELL_ATTR)).toBe(false)
        expect(at).toBe(END)
        expect(drawn()).toBe(0)
        expect(shell().hasAttribute('data-bar-out')).toBe(false)
      })

      it('goes on from where it is seen where the focus goes only on the way, and with it a bar that was to stay', async () => {
        await up()
        const input = document.querySelector('input')!
        stays = true
        await say(0)
        // Above the bar for now.
        expect(at).toBe(TEXT - 812 + 48)
        await wait(100)
        const seen = drawn() - at
        stays = false
        await act(async () => input.blur())
        expect(at).toBe(TEXT - 812)
        expect(drawn() - at).toBeCloseTo(seen, 1)
        barTaken()
        await wait(1000)
        expect(at).toBe(TEXT - 812)
        expect(drawn()).toBe(0)
      })
    })

    it('stands still until the keyboard is down with less motion, and goes there in one step', async () => {
      const was = await up()
      await say(0)
      expect(at).toBe(was)
      await wait(300)
      expect(at).toBe(was)
      await wait(170)
      expect(at).toBe(END)
      barTaken()
      await wait(1000)
      expect(at).toBe(END)
      expect(box().style.paddingBottom).toBe('')
    })
  })

  // What is seen in each frame, of a line of the text and of the bar.
  describe('in one movement', () => {
    let resized: (() => void)[] = []
    let frames: ((t: number) => void)[] = []
    let still = () => {}
    beforeEach(() => {
      still = moves()
      bar.height = 60
      resized = []
      frames = []
      vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => frames.push(f))
      vi.stubGlobal('cancelAnimationFrame', (n: number) => void (frames[n - 1] &&= () => {}))
      vi.stubGlobal(
        'ResizeObserver',
        class {
          told: () => void
          constructor(told: () => void) {
            this.told = told
          }
          observe(el: Element) {
            if (el.hasAttribute('data-bar-slot')) resized.push(this.told)
          }
          disconnect() {}
        },
      )
    })
    afterEach(() => still())
    const shift = (el: HTMLElement) => parseFloat(el.style.translate.split(' ')[1] ?? '') || 0
    const line = () => document.querySelector('input')!.getBoundingClientRect().bottom
    const barTop = () => {
      const more = parseFloat(px('--kb-more')) || 0
      const end = parseFloat(root.style.getPropertyValue('--vvh')) + more
      return end + shift(slot()) - (shell().hasAttribute('data-bar-out') ? 0 : bar.height)
    }
    // A frame after so many ms, and what it shows.
    const frame = async (ms = 16) => {
      await wait(ms)
      act(() => frames.splice(0).forEach((f) => f(performance.now())))
      return { line: line(), bar: barTop() }
    }
    // A page with something at the start of its scroller that is not displayed, and a line whose lower end is at `y`.
    async function page(y: number, text = 6000) {
      await open(['keyboard'], true)
      shell().setAttribute('data-own-scroll', '')
      const input = document.querySelector('input')!
      const none = document.createElement('span')
      none.hidden = true
      box().prepend(none)
      input.getBoundingClientRect = () => new DOMRect(0, y - 24 - box().scrollTop + shift(input), 300, 24)
      Object.defineProperty(box(), 'scrollHeight', { get: () => text + (parseFloat(box().style.paddingBottom) || 0) })
      Object.defineProperty(box(), 'clientHeight', { get: () => 812 })
      input.focus()
      return input
    }
    const moved = () => act(async () => void document.dispatchEvent(new Event('selectionchange')))
    const grows = (height: number) =>
      act(async () => {
        bar.height = height
        resized.forEach((f) => f())
      })
    // The most that the keyboard's curve goes in so many ms.
    const most = (way: number, ms: number) => (Math.abs(way) * 3.4 * ms) / 383
    // One way, in no greater steps than that.
    const smooth = (seen: number[], way: number, ms = 17) => {
      seen.slice(1).forEach((to, i) => {
        const step = (to - seen[i]!) * Math.sign(way)
        expect(step).toBeGreaterThanOrEqual(-0.01)
        expect(step).toBeLessThanOrEqual(most(way, ms) + 0.5)
      })
    }

    it('the line is brought up once, also when the cursor is looked at again on the way', async () => {
      await page(700)
      await say(336)
      const to = 476 - 60 - 8
      expect(box().scrollTop).toBe(700 - to)
      const seen = [line()]
      expect(seen).toEqual([700])
      for (let i = 0; i < 28; i++) {
        seen.push((await frame()).line)
        await moved()
        expect(line()).toBe(seen.at(-1))
        expect(box().scrollTop).toBe(700 - to)
      }
      smooth(seen, to - 700)
      await wait(100)
      expect(line()).toBe(to)
    })

    it('a line that nothing will hide does not move', async () => {
      await page(400)
      await say(336)
      for (let i = 0; i < 28; i++) expect((await frame()).line).toBe(400)
      await wait(100)
      expect(line()).toBe(400)
      await say(0)
      await grows(94)
      for (let i = 0; i < 28; i++) expect((await frame()).line).toBe(400)
    })

    it('a cursor put lower halfway has the way go on from there', async () => {
      const input = await page(500)
      await say(336)
      const seen: number[] = []
      for (let i = 0; i < 8; i++) seen.push((await frame()).line)
      const now = line()
      input.getBoundingClientRect = () => new DOMRect(0, now + 100 - 24 - by() + shift(input), 300, 24)
      const was = box().scrollTop
      const drawn = shift(input)
      const by = () => box().scrollTop - was + drawn
      await moved()
      expect(line()).toBeCloseTo(now + 100, 1)
      const then = [line()]
      for (let i = 0; i < 20; i++) then.push((await frame()).line)
      smooth(then, -400)
      expect(then.at(-1)).toBeCloseTo(476 - 60 - 8, 0)
    })

    it.each([0, 40, 100, 200, 330])(
      'the bar goes down in one way where it grows %i ms after it began',
      async (after) => {
        await page(400)
        await say(336)
        for (let i = 0; i < 28; i++) await frame()
        await wait(100)
        await say(0)
        const seen = [barTop()]
        expect(seen).toEqual([476 - 60])
        for (let t = 0; t < 530; t += 16) {
          if (t >= after && bar.height === 60) {
            await grows(94)
            expect(barTop()).toBe(seen.at(-1))
          }
          seen.push((await frame()).bar)
        }
        smooth(seen, 812 - 416)
        expect(seen.at(-1)).toBeCloseTo(812, 0)
      },
    )

    it('a bar that stays goes to its place at the bottom in one way, and higher as it grows', async () => {
      await page(400)
      await say(336)
      for (let i = 0; i < 28; i++) await frame()
      await wait(100)
      stays = true
      await say(0)
      const seen = [barTop()]
      for (let i = 0; i < 28; i++) {
        if (i === 4) await grows(94)
        seen.push((await frame()).bar)
      }
      smooth(seen, 812 - 416)
      // (At rest, and the shell still there.)
      await wait(20)
      expect(barTop()).toBe(812 - 94)
    })

    // Both ways: the page is busy as the keyboard begins to move, and draws nothing for that long. The way ends later then.
    it.each([
      [70, 'before its first frame', 0],
      [70, 'after its first frame', 1],
      [70, 'a little later', 3],
      [225, 'before its first frame', 0],
      [225, 'after its first frame', 1],
      [225, 'halfway', 6],
      [600, 'after its first frame', 1],
    ])('takes no step for a pause of %i ms %s', async (pause, _, first) => {
      await page(5990)
      box().scrollTop = 6000 - 812
      const run = async (lines: number, bars: number, frames = 24) => {
        const seen = [{ line: line(), bar: barTop() }]
        for (let i = 0; i < frames; i++) seen.push(await frame(i === first ? pause : 16))
        smooth(
          seen.map((s) => s.line),
          lines,
        )
        smooth(
          seen.map((s) => s.bar),
          bars,
        )
        // There, in as many frames as without it.
        expect(Math.abs(seen.at(-1)!.line - seen[0]!.line - lines)).toBeLessThan(1.5)
        expect(Math.abs(seen.at(-1)!.bar - seen[0]!.bar - bars)).toBeLessThan(1.5)
        await wait(100)
      }
      const at = line()
      await say(336)
      expect(line()).toBe(at)
      await run(476 - 60 - 8 - at, 476 - 60 - 812)
      const up = box().scrollTop
      await say(0)
      // At its end: down with the keyboard, as far as there is text.
      // (The bar goes further than the keyboard, and takes longer for it.)
      await run(up - (6000 - 812 - 60), 812 - 416, 34)
      expect(box().scrollTop).toBe(6000 - 812 - 60)
    })

    // The bar goes further than the keyboard does, by its own height. On the same curve it was up to 38 px behind it.
    it.each([
      [0, 60],
      [225, 60],
      [0, 94],
    ])(
      'is never behind the keyboard as that goes, and does not stop on the way (pause %i ms, row %i)',
      async (pause, row) => {
        await page(400)
        await say(336)
        for (let i = 0; i < 28; i++) await frame()
        await wait(100)
        await say(0)
        const spring = wayOf('linear(')
        const from = performance.now()
        const edge = () => 476 + 336 * spring(Math.min(1, (performance.now() - from) / 383))
        const seen = [barTop()]
        for (let i = 0; i < 60 && seen.at(-1)! < 811.5; i++) {
          if (i === 3) await grows(row)
          seen.push((await frame(i === 2 ? pause || 16 : 16)).bar)
          // (The capsule ends 6 px above the end of its row of 60.)
          expect(Math.min(812, seen.at(-1)! + 54) - edge()).toBeLessThan(3)
        }
        expect(seen.at(-1)).toBeCloseTo(812, 0)
        const steps = seen.slice(1).map((y, i) => y - seen[i]!)
        const most = steps.indexOf(Math.max(...steps))
        const end = seen.length - 1
        // Slower and slower from its fastest on, and never as good as still before its end.
        steps.slice(most + 1, end - 1).forEach((step, i) => {
          expect(step).toBeLessThanOrEqual(steps[most + i]! + 0.2)
          expect(step).toBeGreaterThan(2)
        })
      },
    )

    // The page knows it first, as the focus goes. The text under the bar is no hole, and a bar ahead of the keyboard is behind it.
    it('waits for the word of the app that the keyboard goes', async () => {
      const input = await page(400)
      await say(336)
      for (let i = 0; i < 28; i++) await frame()
      await wait(100)
      await act(async () => input.blur())
      for (let i = 0; i < 4; i++) expect((await frame()).bar).toBe(416)
      await say(0)
      const first = (await frame()).bar - 416
      expect(first).toBeGreaterThan(0)
      expect(first).toBeLessThan(most(396, 17))
    })

    it.each([0, 225])('its ground fades in as many frames as it takes, after a pause of %i ms too', async (pause) => {
      await page(400)
      await say(336)
      for (let i = 0; i < 28; i++) await frame()
      await wait(100)
      const fade = () => parseFloat(slot().style.getPropertyValue('--bar-fade') || '1')
      expect(fade()).toBe(1)
      await say(0)
      const seen = [fade()]
      for (let i = 0; i < 14; i++) {
        await frame(i === 0 ? pause || 16 : 16)
        seen.push(fade())
      }
      seen.slice(1).forEach((f, i) => {
        expect(f).toBeLessThanOrEqual(seen[i]!)
        expect(seen[i]! - f).toBeLessThan(0.12)
      })
      expect(seen.at(-1)).toBe(0)
      // It comes back: so does the ground, in the same way.
      await say(336)
      const back = [fade()]
      for (let i = 0; i < 14; i++) {
        await frame()
        back.push(fade())
      }
      back.slice(1).forEach((f, i) => expect(f - back[i]!).toBeLessThan(0.12))
      expect(back.at(-1)).toBe(1)
    })

    it('the text is behind the bar and the keyboard before that goes, from the press on its button on', async () => {
      await page(400)
      await say(336)
      for (let i = 0; i < 28; i++) await frame()
      await wait(100)
      // (How far down the page is laid out, and whether the bar has no ground.)
      const down = () => parseFloat(root.style.getPropertyValue('--vvh')) + (parseFloat(px('--kb-more')) || 0)
      const below = () => [down(), shell().hasAttribute('data-text-below')]
      expect(below()).toEqual([476, false])
      const button = slot().appendChild(document.createElement('button'))
      const press = () => act(async () => void button.dispatchEvent(new Event('pointerdown', { bubbles: true })))
      await press()
      expect(below()).toEqual([476, false])
      button.setAttribute('data-keyboard-down', '')
      const at = { line: line(), bar: barTop() }
      await press()
      expect(below()).toEqual([812, true])
      expect({ line: line(), bar: barTop() }).toEqual(at)
      // (Let go elsewhere, all is as it was.)
      await wait(500)
      expect(below()).toEqual([476, false])
      expect({ line: line(), bar: barTop() }).toEqual(at)
      await press()
      await say(0)
      expect(below()).toEqual([812, true])
      expect(line()).toBe(at.line)
      for (let i = 0; i < 10; i++) expect((await frame()).line).toBe(at.line)
      // It comes back: the bar has its ground again.
      await say(336)
      expect(below()[1]).toBe(false)
    })

    it('turns back from where it is where the keyboard does', async () => {
      await page(700)
      await say(336)
      for (let i = 0; i < 10; i++) await frame()
      const now = { line: line(), bar: barTop() }
      await say(0)
      expect({ line: line(), bar: barTop() }).toEqual(now)
      const seen = [now.bar]
      for (let i = 0; i < 40 && seen.at(-1)! < 811; i++) seen.push((await frame()).bar)
      smooth(seen, 812 - 416)
      expect(seen.at(-1)).toBeCloseTo(812, 0)
    })
  })

  it('stands still while the app is away and as it comes back, whatever the system does with the keyboard', async () => {
    await open(['keyboard'], true)
    document.querySelector('input')!.focus()
    await say(336)
    await wait(1000)
    const see = (state: string) =>
      act(async () => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: state })
        document.dispatchEvent(new Event('visibilitychange'))
      })
    const same = () => {
      expect(shell().hasAttribute(SHELL_ATTR)).toBe(true)
      expect(root.style.getPropertyValue('--vvh')).toBe('476px')
      final()
    }
    // The page as a whole loses the focus, and the field keeps its own.
    await act(async () => document.querySelector('input')!.dispatchEvent(new FocusEvent('focusout', { bubbles: true })))
    same()
    await see('hidden')
    await say(0)
    await resize(812)
    await wait(3000)
    same()
    await see('visible')
    same()
    await wait(60)
    await say(336)
    same()
    await resize(476)
    await wait(3000)
    same()
    Reflect.deleteProperty(document, 'visibilityState')
  })
})
