// @vitest-environment jsdom
import { act, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { installTitleBar, titleBarState } from './titleBar'
import { edgePadding, installWindowEdges, keepBarRoom, useLayerEdges } from './windowEdges'

// The insets a shell sends and the keyboard, as the variables of <html> the stylesheet lays the page out by (edges.css).

const root = document.documentElement
const v = (name: string) => root.style.getPropertyValue(name)
const CLOSED = { top: 24, right: 84, bottom: 34, left: 0 }
const OPEN = { top: 82, right: 0, bottom: 34, left: 0, row: { top: 20, height: 56, right: 144 }, corner: 26 }
const APP = { calls: ['statusbar.share'], events: ['insets'], controls: 'none' as const, platform: 'ios' as const }

let shell: FakeShell | undefined
let stop: (() => void) | undefined
let ui: Root | undefined
const start = (options?: Parameters<typeof installFakeShell>[0]) => {
  if (options) shell = installFakeShell(options)
  stop = installWindowEdges()
}

// A phone of 402 by 874 whose keyboard opens, and whose view the browser may push up.
const view = Object.assign(new EventTarget(), { height: 874, width: 402, offsetTop: 0, scale: 1 })
const see = (next: Partial<{ height: number; offsetTop: number; scale: number }>, event = 'resize') => {
  Object.assign(view, next)
  view.dispatchEvent(new Event(event))
}
beforeEach(() => {
  Object.assign(view, { height: 874, width: 402, offsetTop: 0, scale: 1 })
  Object.defineProperty(window, 'visualViewport', { value: view, configurable: true })
  Object.defineProperty(root, 'clientHeight', { value: 874, configurable: true })
  vi.stubGlobal('innerHeight', 874)
})
afterEach(async () => {
  await act(async () => ui?.unmount())
  stop?.()
  shell?.remove()
  ui = stop = shell = undefined
  document.body.innerHTML = ''
  vi.unstubAllGlobals()
  Reflect.deleteProperty(window, 'visualViewport')
  Reflect.deleteProperty(root, 'clientHeight')
})

describe('the room for the bar of a shell', () => {
  const BAR = { ...CLOSED, bottom: 83 }
  const leave = () => {
    start({ ...APP, insets: BAR })
    keepBarRoom(true)
    keepBarRoom(false)
    shell!.emit('insets', CLOSED)
    expect(v('--shell-bottom')).toBe('34px')
  }
  afterEach(() => void vi.useRealTimers())

  it('is what it was, from the moment a page has it again, and then what the shell says', () => {
    leave()
    keepBarRoom(true)
    expect(v('--shell-bottom')).toBe('83px')
    shell!.emit('insets', { ...CLOSED, bottom: 76 })
    expect(v('--shell-bottom')).toBe('76px')
  })

  it('is given up where the shell says nothing for a second, or the page goes again', () => {
    vi.useFakeTimers()
    leave()
    keepBarRoom(true)
    vi.advanceTimersByTime(999)
    expect(v('--shell-bottom')).toBe('83px')
    vi.advanceTimersByTime(1)
    expect(v('--shell-bottom')).toBe('34px')
    keepBarRoom(false)
    keepBarRoom(true)
    // (What it was then was no bar's.)
    expect(v('--shell-bottom')).toBe('34px')
  })

  it('is not guessed in a window of another shape, for a bar at the side or under a keyboard', () => {
    leave()
    vi.stubGlobal('innerHeight', 402)
    keepBarRoom(true)
    expect(v('--shell-bottom')).toBe('34px')
    vi.stubGlobal('innerHeight', 874)
    stop!()
    shell!.remove()
    leave()
    shell!.emit('insets', { ...CLOSED, bar: 'side' })
    keepBarRoom(true)
    expect(v('--shell-bottom')).toBe('34px')
    stop!()
    shell!.remove()
    leave()
    see({ height: 500 })
    keepBarRoom(true)
    expect(v('--shell-bottom')).toBe('34px')
  })
})

describe('the insets', () => {
  it('asks a shell that offers it for the whole window, once, and takes all it is told', () => {
    start({ ...APP, insets: CLOSED })
    expect(shell!.calls.filter((c) => c.name === 'statusbar.share')).toEqual([
      { name: 'statusbar.share', payload: { on: true } },
    ])
    expect(['top', 'right', 'bottom', 'left'].map((side) => v(`--shell-${side}`))).toEqual([
      '24px',
      '84px',
      '34px',
      '0px',
    ])
    expect(root.hasAttribute('data-status-row')).toBe(false)
    expect(root.hasAttribute('data-edges')).toBe(true)
  })

  it('takes the shared row and the corner as they come, and gives them up when they are gone', () => {
    start({ ...APP, insets: OPEN })
    expect(root.hasAttribute('data-status-row')).toBe(true)
    expect(['--status-top', '--status-h', '--status-right', '--corner'].map(v)).toEqual([
      '20px',
      '56px',
      '144px',
      '26px',
    ])
    shell!.emit('insets', { ...OPEN, row: { top: 18, height: 60, right: 151 }, corner: 30 })
    expect(['--status-top', '--status-h', '--status-right', '--corner'].map(v)).toEqual([
      '18px',
      '60px',
      '151px',
      '30px',
    ])
    shell!.emit('insets', CLOSED)
    expect(root.hasAttribute('data-status-row')).toBe(false)
    expect(root.hasAttribute('data-corner')).toBe(false)
    expect(['--status-top', '--status-h', '--status-right', '--corner'].map(v)).toEqual(['', '', '', ''])
  })

  it('takes a part that makes no sense as not there, and nothing from an event without a bottom', () => {
    start({ ...APP, insets: OPEN })
    shell!.emit('insets', { bottom: 10, top: -4, right: NaN, row: { top: 2, height: 0, right: 9 }, corner: '3' })
    expect(['top', 'right', 'bottom', 'left'].map((side) => v(`--shell-${side}`))).toEqual([
      '0px',
      '0px',
      '10px',
      '0px',
    ])
    expect(root.hasAttribute('data-status-row')).toBe(false)
    shell!.emit('insets', { top: 50 })
    expect(v('--shell-top')).toBe('0px')
  })

  it('keeps the bottom that the sidebar stands on while a keyboard lies over it', () => {
    start({ ...APP, events: ['insets', 'keyboard'], insets: OPEN })
    const bottoms = () => ['--shell-bottom', '--shell-rest'].map(v)
    expect(bottoms()).toEqual(['34px', '34px'])
    shell!.emit('keyboard', { height: 400, duration: 300, curve: 7 })
    shell!.emit('insets', { ...OPEN, bottom: 0 })
    expect(bottoms()).toEqual(['0px', '34px'])
    shell!.emit('keyboard', { height: 0, duration: 300, curve: 7 })
    shell!.emit('insets', OPEN)
    expect(bottoms()).toEqual(['34px', '34px'])
    // Nothing is at the bottom any more, and no keyboard is why.
    shell!.emit('insets', { ...OPEN, bottom: 0 })
    expect(bottoms()).toEqual(['0px', '0px'])
  })

  it('takes only the bottom from an older shell, whose page is inside the safe area', () => {
    start({ ...APP, calls: ['nav.bar'], insets: CLOSED })
    expect(shell!.calls).toEqual([])
    shell!.emit('insets', OPEN)
    expect(v('--shell-bottom')).toBe('34px')
    expect(['--shell-top', '--shell-right', '--shell-left', '--status-top', '--corner'].map(v)).toEqual([
      '',
      '',
      '',
      '',
      '',
    ])
    expect(root.hasAttribute('data-status-row')).toBe(false)
    expect(edgePadding()).toBeUndefined()
  })

  it('does not ask a shell that would not say the insets, and sets nothing in a browser', () => {
    start({ ...APP, events: [] })
    expect(shell!.calls).toEqual([])
    stop!()
    shell!.remove()
    start()
    expect(root.getAttribute('style') ?? '').toBe('')
  })

  it('keeps menus and popovers clear of them too', () => {
    start({ ...APP, insets: CLOSED })
    expect(edgePadding()).toEqual({ top: 29, right: 89, bottom: 39, left: 5 })
  })
})

describe("the system's window buttons", () => {
  const WINDOW = { top: 53, right: 0, bottom: 20, left: 0, controls: { top: 10, height: 43, left: 66, right: 0 } }
  const FULL = { top: 32, right: 0, bottom: 20, left: 0, corner: 9 }
  const vars = ['--tb-l', '--tb-r', '--controls-top', '--controls-h', '--shell-top']

  it('make the first row their own, with the top as it was, and leave nothing behind', () => {
    start({ ...APP, insets: WINDOW })
    expect(vars.map(v)).toEqual(['74px', '', '10px', '43px', '53px'])
    expect([root.hasAttribute('data-window-controls'), root.hasAttribute('data-status-row')]).toEqual([true, true])
    expect(titleBarState()).toMatchObject({ on: false, start: true, end: false })
    // Menus keep below the buttons.
    expect(edgePadding()!.top).toBe(58)
    shell!.emit('insets', { ...WINDOW, top: 75, controls: { top: 32, height: 43, left: 0, right: 66 } })
    expect(vars.map(v)).toEqual(['', '74px', '32px', '43px', '75px'])
    expect(titleBarState()).toMatchObject({ start: false, end: true })
    shell!.emit('insets', FULL)
    expect(vars.map(v)).toEqual(['', '', '', '', '32px'])
    expect([root.hasAttribute('data-window-controls'), root.hasAttribute('data-status-row')]).toEqual([false, false])
    expect(titleBarState()).toMatchObject({ start: false, end: false })
  })

  it('are not asked for in a window without a title bar, whose free area says it', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    shell = installFakeShell({ ...APP, calls: ['statusbar.share', 'titlebar.set'], controls: 'right', insets: WINDOW })
    const stopBar = installTitleBar()
    start()
    expect(vars.slice(0, 4).map(v)).toEqual(['', '', '', ''])
    expect(root.hasAttribute('data-window-controls')).toBe(false)
    expect(titleBarState()).toMatchObject({ on: true, start: false, end: true })
    stopBar()
    vi.restoreAllMocks()
  })

  it('have the row run to its new place when they come or go, and only then', async () => {
    const runs: { el: Element; from: string }[] = []
    let x = 16
    const frame = () => new Promise((done) => requestAnimationFrame(done))
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    vi.spyOn(exitGhostSwitch, 'off', 'get').mockReturnValue(false)
    Element.prototype.animate = function (this: Element, frames: Keyframe[]) {
      runs.push({ el: this, from: String(frames[0]!.transform) })
      return {} as Animation
    } as typeof Element.prototype.animate
    document.body.innerHTML =
      '<main data-slot="sidebar-inset"><header class="bar-strip"><button></button></header></main>'
    const button = document.querySelector('button')!
    button.getBoundingClientRect = () => new DOMRect(x, 10, 44, 44)
    start({ ...APP, insets: FULL })
    await frame()
    expect(runs).toEqual([])
    shell!.emit('insets', WINDOW)
    x = 74
    await frame()
    expect(runs).toEqual([{ el: button, from: 'translate(-58px, 0px)' }])
    // The window is resized by hand, or comes under the status.
    shell!.emit('insets', { ...WINDOW, top: 75, controls: { ...WINDOW.controls, top: 32 } })
    x = 80
    await frame()
    expect(runs).toHaveLength(1)
    // With less motion it is simply there.
    vi.stubGlobal('matchMedia', () => ({ matches: true }))
    shell!.emit('insets', FULL)
    x = 16
    await frame()
    expect(runs).toHaveLength(1)
    Reflect.deleteProperty(Element.prototype, 'animate')
    vi.restoreAllMocks()
  })
})

describe('the line under a shared row', () => {
  it('is said to be wanted once the page is scrolled', () => {
    start({ ...APP, insets: OPEN })
    const scroll = (y: number) => {
      vi.stubGlobal('scrollY', y)
      window.dispatchEvent(new Event('scroll'))
      return root.hasAttribute('data-scrolled')
    }
    expect([scroll(0), scroll(3), scroll(0)]).toEqual([false, true, false])
    // A page that scrolls in a box of its own, and says so by a scroll of the window's.
    const page = document.body.appendChild(document.createElement('div'))
    page.innerHTML = '<div data-own-scroll><div data-keyboard-scroller></div></div>'
    page.querySelector('[data-keyboard-scroller]')!.scrollTop = 5
    expect(scroll(0)).toBe(true)
    page.remove()
    expect(scroll(0)).toBe(false)
    // The insets that come with a keyboard have the page not laid out for that.
    const asked = vi.fn(() => 0)
    Object.defineProperty(window, 'scrollY', { configurable: true, get: asked })
    shell!.emit('insets', { ...OPEN, bottom: 0 })
    expect(asked).not.toHaveBeenCalled()
    scroll(9)
    shell!.emit('insets', CLOSED)
    expect(root.hasAttribute('data-scrolled')).toBe(false)
    vi.unstubAllGlobals()
  })
})

function Layer({ bottom }: { bottom?: string }) {
  useLayerEdges()
  const field = useRef<HTMLInputElement>(null)
  return (
    <div data-layer="dialog" data-bottom={bottom}>
      <div id="box" style={{ overflowY: 'auto' }}>
        <input ref={field} id="field" />
      </div>
    </div>
  )
}
const openLayer = async () => {
  const host = document.body.appendChild(document.createElement('div'))
  ui = createRoot(host)
  await act(async () => ui!.render(<Layer />))
}

describe('the keyboard', () => {
  it('is told by the part of the page in view, as it opens, changes and closes', () => {
    start()
    see({ height: 790 })
    expect(root.hasAttribute('data-keyboard')).toBe(false)
    see({ height: 538 })
    expect(root.hasAttribute('data-keyboard')).toBe(true)
    expect([v('--keyboard'), v('--view-h')]).toEqual(['336px', '538px'])
    see({ height: 490 })
    expect([v('--keyboard'), v('--view-h')]).toEqual(['384px', '490px'])
    see({ height: 874 })
    expect(root.hasAttribute('data-keyboard')).toBe(false)
    expect([v('--keyboard'), v('--view-h'), v('--view-top')]).toEqual(['', '', ''])
  })

  it('is measured from the bottom of the window, which a hidden bar of the browser moves down', () => {
    start()
    vi.stubGlobal('innerHeight', 930)
    see({ height: 930 })
    expect(root.hasAttribute('data-keyboard')).toBe(false)
    see({ height: 594 })
    expect([v('--keyboard'), v('--view-h')]).toEqual(['336px', '594px'])
  })

  it('is not a zoom with two fingers', () => {
    start()
    see({ height: 437, scale: 2 })
    expect(root.hasAttribute('data-keyboard')).toBe(false)
  })

  it('goes by the window as it is once turned', () => {
    start()
    see({ height: 538 })
    Object.defineProperty(root, 'clientHeight', { value: 402, configurable: true })
    vi.stubGlobal('innerHeight', 402)
    see({ height: 202 })
    expect([v('--keyboard'), v('--view-h')]).toEqual(['200px', '202px'])
  })

  it('is what a shell says, where it says it', () => {
    start({ ...APP, events: ['insets', 'keyboard.frame'], insets: CLOSED })
    shell!.emit('keyboard.frame', { bottom: 300, duration: 0.25 })
    expect([v('--keyboard'), v('--view-h')]).toEqual(['300px', '574px'])
    see({ height: 500 })
    expect(v('--keyboard')).toBe('300px')
    shell!.emit('keyboard.frame', { bottom: 0, duration: 0.25 })
    expect(root.hasAttribute('data-keyboard')).toBe(false)
  })

  it('says how it moves, for what the stylesheet moves with it', () => {
    shell = installFakeShell({ platform: 'ios', events: ['keyboard'] })
    stop = installWindowEdges()
    shell.emit('keyboard', { height: 336, duration: 383, curve: 'system' })
    const said = (name: string) => document.documentElement.style.getPropertyValue(name)
    expect(said('--keyboard-ms')).toBe('383ms')
    expect(said('--keyboard-ease')).toBe('cubic-bezier(0.38, 0.7, 0.125, 1)')
    // It comes up a little after the message.
    expect(parseFloat(said('--keyboard-delay'))).toBeGreaterThan(0)
    stop()
    stop = undefined
    expect(said('--keyboard-ms')).toBe('')
  })

  it('is known from the start where it is up before the page listens', () => {
    shell = installFakeShell({ ...APP, events: ['keyboard'] })
    shell.emit('keyboard', { height: 336, duration: 383, curve: 'system' })
    start()
    expect([v('--keyboard'), v('--view-h')]).toEqual(['336px', '538px'])
  })

  it('follows a view pushed up only while something lies over the page', async () => {
    start()
    see({ height: 538 })
    see({ offsetTop: 120 }, 'scroll')
    expect(v('--view-top')).toBe('')
    await openLayer()
    expect(v('--view-top')).toBe('120px')
    see({ offsetTop: 60 }, 'scroll')
    expect(v('--view-top')).toBe('60px')
    await act(async () => ui!.unmount())
    ui = undefined
    expect(v('--view-top')).toBe('')
  })
})

describe('what lies over the page', () => {
  const rect = (el: Element, top: number, height: number) =>
    vi
      .spyOn(el, 'getBoundingClientRect')
      .mockImplementation(() => new DOMRect(0, top - el.parentElement!.scrollTop, 300, height))

  it('has the field that is written in scrolled into view when the keyboard covers it, and when it changes', async () => {
    start()
    await openLayer()
    const box = document.getElementById('box')!
    const field = document.getElementById('field')!
    const size = (client: number) => {
      Object.defineProperty(box, 'clientHeight', { value: client, configurable: true })
      Object.defineProperty(box, 'scrollHeight', { value: 700, configurable: true })
      vi.spyOn(box, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, client))
    }
    size(700)
    rect(field, 400, 40)
    field.focus()
    expect(box.scrollTop).toBe(0)
    size(300)
    see({ height: 538 })
    expect(box.scrollTop).toBe(152)
    size(200)
    see({ height: 438 })
    expect(box.scrollTop).toBe(252)
  })

  it('has a field that takes the focus later brought into view as well', async () => {
    start()
    await openLayer()
    const box = document.getElementById('box')!
    const field = document.getElementById('field')!
    Object.defineProperty(box, 'clientHeight', { value: 300, configurable: true })
    Object.defineProperty(box, 'scrollHeight', { value: 700, configurable: true })
    vi.spyOn(box, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 300, 300))
    rect(field, 400, 40)
    see({ height: 538 })
    expect(box.scrollTop).toBe(0)
    field.focus()
    expect(box.scrollTop).toBe(152)
  })

  it('holds the room at the bottom of the page behind it, so that the page does not jump', async () => {
    const sheet = document.head.appendChild(document.createElement('style'))
    sheet.textContent = ':root { --bottom-inset: 90px }'
    start()
    expect(v('--bottom-inset')).toBe('')
    await openLayer()
    expect(v('--bottom-inset')).toBe('90px')
    await act(async () => ui!.unmount())
    ui = undefined
    expect(v('--bottom-inset')).toBe('')
    sheet.remove()
  })

  it('holds it again after a turn with the keyboard up, once the keyboard has gone and the bar is back', async () => {
    const sheet = document.head.appendChild(document.createElement('style'))
    sheet.textContent = ':root { --bottom-inset: 90px } :root[data-away] { --bottom-inset: 0px }'
    vi.stubGlobal('innerWidth', 402)
    start()
    await openLayer()
    see({ height: 538 })
    root.setAttribute('data-away', '')
    vi.useFakeTimers()
    vi.stubGlobal('innerWidth', 874)
    window.dispatchEvent(new Event('resize'))
    vi.advanceTimersByTime(2000)
    expect(v('--bottom-inset')).toBe('')
    see({ height: 874 })
    root.removeAttribute('data-away')
    vi.advanceTimersByTime(2000)
    expect(v('--bottom-inset')).toBe('90px')
    // The keyboard comes again: the page behind keeps its room.
    root.setAttribute('data-away', '')
    see({ height: 538 })
    vi.advanceTimersByTime(2000)
    expect(v('--bottom-inset')).toBe('90px')
    root.removeAttribute('data-away')
    vi.useRealTimers()
    sheet.remove()
  })
})
