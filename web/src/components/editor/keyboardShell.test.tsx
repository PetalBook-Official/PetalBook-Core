// @vitest-environment jsdom
import { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { useKeyboardOpen } from '@/hooks/use-visual-viewport'
import { SHELL_ATTR, useKeyboardShell } from './keyboardShell'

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
  useKeyboardShell(shell, scroller, true, withHost ? host : undefined)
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
    useKeyboardShell(shell, scroller, on && keyboard)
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
})
