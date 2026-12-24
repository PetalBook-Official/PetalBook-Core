// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { KEYBOARD_MS, keyboardMove, keyboardTold, onKeyboardMove } from './keyboardMove'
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
      { height: 336, duration: 383, curve: 'system' },
      { height: 0, duration: 200, curve: [0.4, 0, 0.2, 1] },
      { height: 10, duration: 0, curve: 'system' },
      { height: 10, duration: 2000, curve: 'system' },
    ])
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
