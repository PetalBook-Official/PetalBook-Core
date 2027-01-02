// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import {
  BACK_MS,
  KEYBOARD_COMES_MS,
  KEYBOARD_MS,
  keyboardMove,
  keyboardTold,
  moves,
  onKeyboardMove,
  wayOf,
  whenStill,
  withKeyboard,
} from './keyboardMove'
import { onKeyboard } from './shell'

let shell: FakeShell | null = null
let view: EventTarget
let heard: ReturnType<typeof vi.fn<() => void>>
let stop = () => {}

beforeEach(() => {
  vi.useFakeTimers()
  view = new EventTarget()
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: view })
  heard = vi.fn()
})
afterEach(() => {
  stop()
  stop = () => {}
  shell?.remove()
  shell = null
  Reflect.deleteProperty(window, 'visualViewport')
  vi.useRealTimers()
})
function listen(events: string[] = ['keyboard']) {
  shell = installFakeShell({ platform: 'ios', events })
  stop = onKeyboardMove(heard)
}
const say = (height: number, duration = 383) => shell!.emit('keyboard', { height, duration, curve: 'system' })
const resize = () => view.dispatchEvent(new Event('resize'))

describe('the message of a shell', () => {
  it('is asked for only where the shell lists it', () => {
    expect(onKeyboard(() => {})).toBeNull()
    listen(['insets'])
    say(336)
    expect(heard).not.toHaveBeenCalled()
    expect(keyboardTold()).toBeNull()
  })

  it('is taken as it is described, and nothing of another shape', () => {
    shell = installFakeShell({ platform: 'ios', events: ['keyboard'] })
    const got = vi.fn()
    const off = onKeyboard(got)!
    shell.emit('keyboard', { height: 336, duration: 383, curve: 'system' })
    shell.emit('keyboard', { height: 0, duration: 200, curve: [0.4, 0, 0.2, 1] })
    shell.emit('keyboard', { height: 10, duration: -5, curve: [2, 0, 0.2, 1] })
    shell.emit('keyboard', { height: 10, duration: 1e6 })
    for (const wrong of [null, {}, { height: '336' }, { height: -1 }, { height: NaN }]) shell.emit('keyboard', wrong)
    off()
    say(5)
    expect(got.mock.calls.map(([m]) => m)).toEqual([
      { height: 336, duration: 383, curve: 'system', age: 0 },
      { height: 0, duration: 200, curve: [0.4, 0, 0.2, 1], age: 0 },
      { height: 10, duration: 0, curve: 'system', age: 0 },
      { height: 10, duration: 2000, curve: 'system', age: 0 },
    ])
  })

  it('says how old it is where the shell says when it was announced, by the same clock', () => {
    shell = installFakeShell({ platform: 'ios', events: ['keyboard'] })
    const ages: number[] = []
    onKeyboard(({ age }) => ages.push(age))
    for (const began of [Date.now() - 33, Date.now() + 5, Date.now() - 5000, '1', NaN])
      shell.emit('keyboard', { height: 0, duration: 383, curve: 'system', began })
    expect(ages).toEqual([33, 0, 0, 0, 0])
  })
})

describe('where the keyboard is going', () => {
  it('is what the shell says, while it moves, whatever the visual viewport tells meanwhile', () => {
    listen()
    say(336)
    expect(keyboardTold()).toBe(336)
    expect(keyboardMove().ms).toBe(383)
    vi.advanceTimersByTime(80)
    resize()
    expect(keyboardTold()).toBe(336)
    expect(keyboardMove().ms).toBe(383)
  })

  it('is what the visual viewport says again once that is over, and who listens is told', () => {
    listen()
    say(336)
    resize()
    heard.mockClear()
    vi.advanceTimersByTime(600)
    expect(keyboardTold()).toBeNull()
    expect(heard).toHaveBeenCalledTimes(1)
  })

  it('stays what the shell said where no resize follows, until one does', () => {
    listen()
    say(336)
    vi.advanceTimersByTime(5000)
    expect(keyboardTold()).toBe(336)
    resize()
    expect(keyboardTold()).toBeNull()
  })

  it('is the last word where the keyboard turns back on its way', () => {
    listen()
    say(336)
    vi.advanceTimersByTime(100)
    say(0, 250)
    resize()
    expect(keyboardTold()).toBe(0)
    // The time of the first message is over, and the second still counts.
    vi.advanceTimersByTime(449)
    expect(keyboardTold()).toBe(0)
    vi.advanceTimersByTime(1)
    expect(keyboardTold()).toBeNull()
  })

  it('is the visual viewport’s alone in a browser, with a time of the page’s own', () => {
    stop = onKeyboardMove(heard)
    resize()
    expect(keyboardTold()).toBeNull()
    expect(keyboardMove()).toMatchObject({ ms: KEYBOARD_MS, at: performance.now() })
  })
})

// The keyboard draws over the page: the bar may be behind its edge, and never leave a hole between them.
describe('when a movement begins', () => {
  it('is a moment after the message on the way up, for the keyboard comes up later than it is announced', () => {
    Object.assign(view, { height: 0, scale: 1 })
    listen()
    say(336)
    expect(keyboardMove()).toMatchObject({ at: performance.now() + KEYBOARD_COMES_MS, ms: 383 })
    vi.advanceTimersByTime(2000)
    say(380)
    expect(keyboardMove().at).toBe(performance.now() + KEYBOARD_COMES_MS)
  })

  it('is when the system announced it on the way down', () => {
    listen()
    say(336)
    vi.advanceTimersByTime(2000)
    say(0)
    expect(keyboardMove().at).toBe(performance.now())
    say(336)
    vi.advanceTimersByTime(2000)
    shell!.emit('keyboard', { height: 0, duration: 383, curve: 'system', began: Date.now() - 33 })
    expect(keyboardMove().at).toBe(performance.now() - 33)
  })

  it('is once where the visual viewport is ahead of the message', () => {
    Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: 812 })
    const height = (now: number) => {
      Object.assign(view, { height: now, scale: 1 })
      resize()
    }
    Object.assign(view, { height: 812, scale: 1 })
    listen()
    for (const [covers, left] of [
      [336, 476],
      [0, 812],
    ] as const) {
      say(covers)
      height(left)
      vi.advanceTimersByTime(2000)
    }
    heard.mockClear()
    height(476)
    const began = keyboardMove()
    expect(began).toMatchObject({ at: performance.now(), ms: 383 })
    vi.advanceTimersByTime(12)
    say(336)
    expect(keyboardMove()).toBe(began)
    expect(heard).not.toHaveBeenCalled()
    Reflect.deleteProperty(document.documentElement, 'clientHeight')
  })

  it('is now where nothing moves', () => {
    listen()
    say(336, 0)
    expect(keyboardMove()).toMatchObject({ at: performance.now(), ms: 0 })
  })
})

describe('the curve', () => {
  const IOS: [number, number, number, number] = [0.3, 0.54, 0.09, 0.99]
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('is the spring itself where the four numbers that are nearest to it come', async () => {
    vi.stubGlobal('CSS', { supports: (_: string, value: string) => value.startsWith('linear(') })
    vi.resetModules()
    const { easeOf } = await import('./keyboardMove')
    const points = /^linear\((.*)\)$/.exec(easeOf(IOS))![1]!.split(', ').map(Number)
    expect([points[0], points.at(-1)]).toEqual([0, 1])
    points.slice(0, -1).forEach((y, i) => {
      const s = i / (points.length - 1)
      expect(y).toBeCloseTo(1 - (1 + 9.03 * s) * Math.exp(-9.03 * s), 3)
    })
    // Between two points it is off by less than a pixel of a keyboard.
    for (let s = 0; s < 1; s += 0.001) {
      const at = s * (points.length - 1)
      const [a, b] = [points[Math.floor(at)]!, points[Math.ceil(at)]!]
      const spring = 1 - (1 + 9.03 * s) * Math.exp(-9.03 * s)
      expect(Math.abs(a + (b - a) * (at % 1) - spring) * 346).toBeLessThan(1)
    }
    expect(easeOf([0.4, 0, 0.2, 1])).toBe('cubic-bezier(0.4, 0, 0.2, 1)')
  })

  it('is those numbers in a browser without linear()', async () => {
    vi.stubGlobal('CSS', { supports: () => false })
    vi.resetModules()
    const { easeOf } = await import('./keyboardMove')
    expect(easeOf(IOS)).toBe('cubic-bezier(0.3, 0.54, 0.09, 0.99)')
  })
})

// Locked, or another app in front, with the keyboard up: the system takes it away and brings it back.
describe('a return to the page', () => {
  let height = 812
  let field: HTMLInputElement
  const root = document.documentElement
  const see = (state: 'visible' | 'hidden') => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: state })
    document.dispatchEvent(new Event('visibilitychange'))
  }
  const signs = {
    visibilitychange: () => see('visible'),
    pageshow: () => window.dispatchEvent(new Event('pageshow')),
    focus: () => window.dispatchEvent(new Event('focus')),
  }
  const goes = (covered: number) => {
    height = 812 - covered
    resize()
  }
  // What the page goes by: the shell's word or what is held, else the visual viewport.
  const covered = () => keyboardTold() ?? 812 - height

  beforeEach(() => {
    height = 812
    Object.defineProperty(view, 'height', { configurable: true, get: () => height })
    Object.assign(view, { scale: 1 })
    Object.defineProperty(root, 'clientHeight', { configurable: true, value: 812 })
    field = document.body.appendChild(document.createElement('input'))
    field.focus()
  })
  afterEach(() => {
    field.remove()
    Reflect.deleteProperty(root, 'clientHeight')
    Reflect.deleteProperty(document, 'visibilityState')
  })

  describe.each([true, false])('with the message: %s', (told) => {
    // As the system does it: the message, and the resize a moment later.
    const keyboard = (to: number, ms = 383) => {
      if (told) shell!.emit('keyboard', { height: to, duration: ms, curve: 'system' })
      vi.advanceTimersByTime(40)
      goes(to)
    }
    beforeEach(() => {
      listen(told ? ['keyboard'] : [])
      keyboard(336)
      vi.advanceTimersByTime(2000)
      heard.mockClear()
    })
    // Every news from here on finds the keyboard where it was, and nothing that moves.
    const steady = () => heard.mockImplementation(() => expect([covered(), keyboardMove().ms]).toEqual([336, 0]))

    it.each([
      ['visibilitychange', 'pageshow', 'focus'],
      ['focus', 'visibilitychange'],
      ['pageshow', 'visibilitychange'],
    ] as (keyof typeof signs)[][])('changes nothing where the keyboard is still up (%s first)', (...order) => {
      steady()
      see('hidden')
      vi.advanceTimersByTime(5000)
      order.forEach((sign) => signs[sign]())
      vi.advanceTimersByTime(5000)
      expect(covered()).toBe(336)
    })

    it.each([30, 700])('changes nothing where it is taken away and comes up anew, %i ms after the return', (late) => {
      steady()
      see('hidden')
      keyboard(0, 0)
      vi.advanceTimersByTime(5000)
      expect(covered()).toBe(336)
      signs.visibilitychange()
      signs.focus()
      vi.advanceTimersByTime(late)
      keyboard(336)
      expect(covered()).toBe(336)
      heard.mockImplementation(() => expect(covered()).toBe(336))
      vi.advanceTimersByTime(5000)
      expect(covered()).toBe(336)
    })

    it('nor where it is on its way down before the page hears that it is not seen, nor where that comes after', () => {
      keyboard(0)
      vi.advanceTimersByTime(50)
      steady()
      see('hidden')
      expect(covered()).toBe(336)
      signs.visibilitychange()
      vi.advanceTimersByTime(30)
      keyboard(336)
      // The system does it once more.
      keyboard(0)
      keyboard(336)
      vi.advanceTimersByTime(5000)
      expect(covered()).toBe(336)
    })

    it('takes another height at once, without a movement', () => {
      see('hidden')
      keyboard(0, 0)
      signs.visibilitychange()
      keyboard(291)
      expect([covered(), keyboardMove().ms]).toEqual([291, 0])
    })

    it('is without the keyboard from the first moment where nothing is written in any more', () => {
      see('hidden')
      field.blur()
      keyboard(0, 0)
      signs.visibilitychange()
      expect([covered(), keyboardMove().ms]).toEqual([0, 0])
      expect(heard).toHaveBeenCalled()
    })

    it('takes the keyboard for gone when it has had its time to come, in one step', () => {
      see('hidden')
      keyboard(0, 0)
      signs.visibilitychange()
      vi.advanceTimersByTime(BACK_MS - 1)
      expect(covered()).toBe(336)
      heard.mockClear()
      vi.advanceTimersByTime(1)
      expect([covered(), keyboardMove().ms]).toEqual([0, 0])
      expect(heard).toHaveBeenCalledTimes(1)
    })

    it('moves with the keyboard again after that, and as soon as the person touches the page', () => {
      see('hidden')
      signs.visibilitychange()
      window.dispatchEvent(new Event('pointerdown'))
      keyboard(0)
      expect([covered(), keyboardMove().ms]).toEqual([0, told ? 383 : KEYBOARD_MS])
    })
  })

  it('is none where only the focus of the window or of a field changes', () => {
    listen()
    signs.focus()
    field.dispatchEvent(new Event('focus'))
    say(336)
    expect(keyboardMove().ms).toBe(383)
  })
})

// Where a field loses the focus to nothing, the keyboard goes, and the page knows it before the system says so.
describe('a field that is left for nothing', () => {
  const IOS = { duration: 383, curve: [0.3, 0.54, 0.09, 0.99] }
  let fields: HTMLInputElement[]
  const height = (now: number) => Object.assign(view, { height: now, scale: 1 })
  const settled = async () => void (await vi.advanceTimersByTimeAsync(0))
  const up = async (events?: string[]) => {
    listen(events)
    fields[0]!.focus()
    shell!.emit('keyboard', { height: 336, ...IOS })
    height(476)
    resize()
    await vi.advanceTimersByTimeAsync(2000)
    heard.mockClear()
  }
  beforeEach(() => {
    Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: 812 })
    height(812)
    fields = [0, 1].map(() => document.body.appendChild(document.createElement('input')))
  })
  afterEach(() => {
    fields.forEach((f) => f.remove())
    Reflect.deleteProperty(document.documentElement, 'clientHeight')
  })

  it('has the keyboard going at once, as it moved last', async () => {
    const { easeOf } = await import('./keyboardMove')
    await up()
    fields[0]!.blur()
    await settled()
    expect(keyboardTold()).toBe(0)
    expect(keyboardMove()).toMatchObject({ at: performance.now(), ms: 383, ease: easeOf([0.3, 0.54, 0.09, 0.99]) })
    expect(heard).toHaveBeenCalledTimes(1)
  })

  it.each(['main', 'button'])('has it going too where the focus is on what is not typed in: %s', async (tag) => {
    await up()
    const other = document.body.appendChild(document.createElement(tag))
    other.tabIndex = -1
    other.focus()
    await settled()
    expect(document.activeElement).toBe(other)
    expect(keyboardTold()).toBe(0)
    expect(keyboardMove()).toMatchObject({ at: performance.now(), ms: 383 })
    other.remove()
  })

  it('goes on as it began where the message says the same, and as the message says where it does not', async () => {
    await up()
    fields[0]!.blur()
    await settled()
    const began = keyboardMove()
    await vi.advanceTimersByTimeAsync(30)
    shell!.emit('keyboard', { height: 0, ...IOS })
    expect(keyboardMove()).toBe(began)
    expect(heard).toHaveBeenCalledTimes(1)
    shell!.emit('keyboard', { height: 0, duration: 200, curve: 'system' })
    expect(keyboardMove()).toMatchObject({ at: performance.now(), ms: 200 })
    height(812)
    resize()
    await vi.advanceTimersByTimeAsync(3000)
    expect(keyboardTold()).toBeNull()
  })

  it('comes back where nothing says that the keyboard goes', async () => {
    await up()
    fields[0]!.blur()
    await vi.advanceTimersByTimeAsync(1000)
    expect(keyboardTold()).toBe(336)
    expect(heard).toHaveBeenCalledTimes(2)
  })

  it('is believed where only the visual viewport says it', async () => {
    await up()
    fields[0]!.blur()
    await vi.advanceTimersByTimeAsync(60)
    height(812)
    resize()
    await vi.advanceTimersByTimeAsync(3000)
    expect(keyboardTold()).toBeNull()
    expect(heard.mock.calls.length).toBeLessThanOrEqual(2)
  })

  it('has the keyboard where it was as soon as another field is written in', async () => {
    await up()
    fields[0]!.blur()
    fields[1]!.focus()
    await settled()
    expect(heard).not.toHaveBeenCalled()
    fields[1]!.blur()
    await settled()
    expect(keyboardTold()).toBe(0)
    fields[0]!.focus()
    expect(keyboardTold()).toBe(336)
  })

  it('is no sign without a keyboard, on its way down already, in the background, or where no shell tells', async () => {
    listen()
    fields[0]!.focus()
    fields[0]!.blur()
    await settled()
    expect(heard).not.toHaveBeenCalled()
    stop()
    shell!.remove()
    await up()
    shell!.emit('keyboard', { height: 0, ...IOS })
    const down = keyboardMove()
    fields[0]!.blur()
    await settled()
    expect(keyboardMove()).toBe(down)
    stop()
    shell!.remove()
    await up(['insets'])
    fields[0]!.blur()
    await settled()
    expect(keyboardTold()).toBeNull()
    expect(heard).not.toHaveBeenCalled()
  })
})

describe('what goes along by an animation of its own', () => {
  it('begins as the keyboard does, in its time, and in a curve of four numbers', () => {
    vi.stubGlobal('CSS', { supports: () => true })
    Object.assign(view, { height: document.documentElement.clientHeight, scale: 1 })
    listen()
    expect(withKeyboard()).toBeNull()
    shell!.emit('keyboard', { height: 336, duration: 383, curve: [0.3, 0.54, 0.09, 0.99] })
    expect(withKeyboard()).toEqual({
      ms: 383,
      ease: 'cubic-bezier(0.3, 0.54, 0.09, 0.99)',
      delay: expect.closeTo(KEYBOARD_COMES_MS, 1) as number,
    })
    vi.advanceTimersByTime(200)
    expect(withKeyboard()).toBeNull()
    vi.unstubAllGlobals()
  })
})

describe('a movement that the page began by itself', () => {
  it('goes by the time of the keyboard once the shell says it', () => {
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(812)
    Object.assign(view, { height: 812, scale: 1 })
    listen()
    const field = document.body.appendChild(document.createElement('input'))
    field.focus()
    shell!.emit('keyboard', { height: 336, duration: 383, curve: 'system' })
    vi.advanceTimersByTime(1000)
    field.blur()
    // (What the page does after the task that took the focus away.)
    return Promise.resolve().then(() => {
      const move = keyboardMove()
      const began = move.at
      expect(keyboardTold()).toBe(0)
      vi.advanceTimersByTime(40)
      shell!.emit('keyboard', { height: 0, duration: 383, curve: 'system' })
      expect(keyboardMove()).toBe(move)
      expect(move.at - began).toBeCloseTo(40, 0)
      expect(move.told).toBe(true)
      field.remove()
      vi.restoreAllMocks()
    })
  })
})

describe('what waits for the end of a movement', () => {
  it('waits its time, and then for all that still moves', () => {
    const [text, done, never] = [{}, vi.fn(), vi.fn()]
    whenStill(done, 400)
    const cancel = whenStill(never, 400)
    moves(text, true)
    vi.advanceTimersByTime(600)
    expect(done).not.toHaveBeenCalled()
    cancel()
    moves(text, false)
    vi.advanceTimersByTime(20)
    expect(done).toHaveBeenCalledOnce()
    whenStill(done, 400)
    vi.advanceTimersByTime(399)
    expect(done).toHaveBeenCalledOnce()
    vi.advanceTimersByTime(1)
    expect(done).toHaveBeenCalledTimes(2)
    expect(never).not.toHaveBeenCalled()
  })
})

describe('the curve for a script', () => {
  it('is the one the stylesheet has', () => {
    const ease = wayOf('cubic-bezier(0.25, 0.1, 0.25, 1)')
    expect(ease(0)).toBeCloseTo(0, 3)
    expect(ease(0.5)).toBeCloseTo(0.8024, 3)
    expect(ease(1)).toBeCloseTo(1, 3)
    expect(wayOf('cubic-bezier(0, 0, 1, 1)')(0.3)).toBeCloseTo(0.3, 3)
  })

  it('is the spring of iOS where that is drawn', () => {
    const spring = wayOf('linear(0, 1)')
    expect(spring(0)).toBe(0)
    expect(spring(0.5)).toBeCloseTo(0.9396, 3)
    expect(spring(1)).toBeGreaterThan(0.998)
  })
})

// A tap on a button takes the focus from the field with its mousedown, and its mouseup and click are aimed at what lies
// under the finger by then: were the page to move with the keyboard in between, they would miss the button.
describe('a tap while the keyboard is up', () => {
  const on = (type: string) => window.dispatchEvent(new MouseEvent(type, { bubbles: true }))
  const microtasks = () => Promise.resolve()
  let field: HTMLInputElement
  beforeEach(() => {
    field = document.createElement('input')
    document.body.append(field)
    listen()
    field.focus()
    say(336)
    vi.advanceTimersByTime(1500)
    heard.mockClear()
  })
  afterEach(() => field.remove())

  it('moves nothing before the click, though the field has lost the focus', async () => {
    on('mousedown')
    field.blur()
    await microtasks()
    expect(keyboardTold()).toBe(336)
    vi.advanceTimersByTime(12)
    on('mouseup')
    on('click')
    expect(keyboardTold()).toBe(336)
    expect(heard).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(keyboardTold()).toBe(0)
    expect(heard).toHaveBeenCalledTimes(1)
  })

  it('nor by the word of the shell, which counts from when it was said', () => {
    on('mousedown')
    field.blur()
    say(0, 250)
    expect(keyboardTold()).toBe(336)
    vi.advanceTimersByTime(12)
    const said = performance.now() - 12
    on('click')
    vi.advanceTimersByTime(1)
    expect(keyboardTold()).toBe(0)
    expect(keyboardMove().ms).toBe(250)
    expect(keyboardMove().at).toBeCloseTo(said, 0)
    expect(heard).toHaveBeenCalledTimes(1)
  })

  it('and the keyboard stays where the click gives the focus to another field', async () => {
    on('mousedown')
    field.blur()
    await microtasks()
    on('click')
    field.focus()
    vi.advanceTimersByTime(1)
    expect(keyboardTold()).toBe(336)
    expect(heard).not.toHaveBeenCalled()
  })

  it('goes on where no click comes of it', async () => {
    on('mousedown')
    field.blur()
    await microtasks()
    vi.advanceTimersByTime(501)
    expect(keyboardTold()).toBe(0)
  })

  it('takes a keyboard that grows at once', () => {
    on('mousedown')
    say(380)
    expect(keyboardTold()).toBe(380)
    on('click')
    vi.advanceTimersByTime(1)
    expect(keyboardTold()).toBe(380)
  })
})
