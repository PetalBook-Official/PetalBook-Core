// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MS, ROOM } from '@/lib/motion'
import { comesUp } from '@/lib/rise'
import { exitGhostSwitch } from './exitGhost'
import { followHeight } from './sheetHeight'
import { withKeyboard } from '@/lib/keyboardMove'

vi.mock(import('@/lib/keyboardMove'), async (real) => ({ ...(await real()), withKeyboard: vi.fn(() => null) }))

// A sheet whose height changes goes to its new place from where it was. jsdom lays nothing out: the sizes are given, and
// what is played is recorded.

interface Played {
  el: HTMLElement
  from: number
  ms: number
  canceled: boolean
  end: () => void
}
let played: Played[] = []
let notify: () => void
let less = false
let sheet: HTMLElement
let foot: HTMLElement
let stop: () => void
const size = { width: 375, height: 300, inner: 266 }
const live = () => played.filter((p) => !p.canceled)
const on = (el: HTMLElement) => live().find((p) => p.el === el)

beforeAll(() => {
  exitGhostSwitch.off = false
  Object.assign(Element.prototype, {
    animate(this: HTMLElement, frames: Keyframe[], { duration }: KeyframeAnimationOptions) {
      const from = parseFloat(/-?[\d.]+/.exec(String(frames[0]!.transform))![0])
      const a = { el: this, from, ms: Number(duration), canceled: false, onfinish: null as (() => void) | null }
      const mine = Object.assign(a, { cancel: () => void (a.canceled = true), end: () => a.onfinish?.() })
      played.push(mine)
      return mine
    },
  })
})
afterAll(() => {
  exitGhostSwitch.off = true
  delete (Element.prototype as { animate?: unknown }).animate
})
beforeEach(() => {
  played = []
  less = false
  Object.assign(size, { width: 375, height: 300, inner: 266 })
  vi.stubGlobal('matchMedia', () => ({ matches: less }))
  vi.stubGlobal(
    'DOMMatrixReadOnly',
    class {
      m42: number
      constructor(text: string) {
        this.m42 = parseFloat(/-?[\d.]+/.exec(text)![0])
      }
    },
  )
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(look: () => void) {
        notify = look
      }
      observe() {}
      disconnect() {}
    },
  )
  sheet = document.body.appendChild(document.createElement('div'))
  sheet.style.setProperty('--rises', '1')
  sheet.style.backgroundColor = 'rgb(1, 2, 3)'
  sheet.innerHTML = '<div data-slot="dialog-footer"></div>'
  foot = sheet.firstElementChild as HTMLElement
  for (const [name, get] of [
    ['offsetWidth', () => size.width],
    ['offsetHeight', () => size.height],
    ['clientHeight', () => size.inner],
    ['scrollHeight', () => size.inner],
  ] as const)
    Object.defineProperty(sheet, name, { configurable: true, get })
  // It stands on the window's edge, and its foot on what it keeps clear.
  sheet.getBoundingClientRect = () => ({ bottom: 800 }) as DOMRect
  foot.getBoundingClientRect = () => ({ bottom: 800 - (size.height - size.inner) }) as DOMRect
  stop = followHeight(sheet)
  notify()
})
afterEach(() => {
  stop()
  sheet.remove()
  vi.unstubAllGlobals()
})
const becomes = (next: Partial<typeof size>) => {
  Object.assign(size, next)
  notify()
}

describe('a sheet whose height changes', () => {
  it('plays nothing as it opens', () => expect(live()).toEqual([]))

  it('grows from where its top was, over a foot that stands', () => {
    becomes({ height: 400, inner: 366 })
    expect(on(sheet)).toMatchObject({ from: 100, ms: MS.grow })
    expect(on(foot)).toMatchObject({ from: -100, ms: MS.grow })
    // Nothing shows under it: it needs no fill.
    expect(sheet.style.boxShadow).toBe('')
  })

  it('gets lower with its ground under it, and leaves nothing behind', () => {
    becomes({ height: 120, inner: 86 })
    expect(on(sheet)!.from).toBe(-180)
    expect(on(foot)!.from).toBe(180)
    // More than its own height: more than one shadow.
    expect(sheet.style.boxShadow).toContain('120px')
    expect(sheet.style.boxShadow).toContain('180px')
    expect(sheet.style.overflow).toBe('visible')
    on(sheet)!.end()
    expect(live()).toEqual([])
    expect(sheet.style.boxShadow + sheet.style.overflow + foot.style.backgroundColor + foot.style.boxShadow).toBe('')
  })

  it('keeps the ground of its foot, down to the edge', () => {
    foot.style.backgroundColor = 'rgb(9, 9, 9)'
    becomes({ height: 400, inner: 366 })
    expect(foot.style.backgroundColor).toBe('rgb(9, 9, 9)')
    // What it keeps clear under its foot goes with the foot.
    expect(foot.style.boxShadow).toBe('rgb(9, 9, 9) 0px 34px')
    expect(sheet.style.boxShadow).toBe('')
    on(sheet)!.end()
    expect(foot.style.boxShadow).toBe('')
    expect(foot.style.backgroundColor).toBe('rgb(9, 9, 9)')
  })

  it('has the ground of its foot under it where the foot goes with it', () => {
    foot.style.backgroundColor = 'rgb(9, 9, 9)'
    // The keyboard goes.
    becomes({ height: 602 })
    on(sheet)!.end()
    becomes({ height: 300 })
    expect(on(foot)).toBeUndefined()
    expect(sheet.style.boxShadow).toContain('rgb(9, 9, 9)')
    expect(sheet.style.boxShadow).not.toContain('rgb(1, 2, 3)')
  })

  it('goes up with the keyboard, its foot with it', () => {
    becomes({ height: 602 })
    expect(on(sheet)!.from).toBe(302)
    expect(on(foot)).toBeUndefined()
  })

  it('takes the time of the keyboard for that, and its own for all else', () => {
    vi.mocked(withKeyboard).mockReturnValue({ ms: 383, ease: 'linear', delay: 50 })
    becomes({ height: 602 })
    expect(on(sheet)!.ms).toBe(383)
    becomes({ height: 702, inner: 366 })
    expect(on(sheet)!.ms).toBe(MS.grow)
    vi.mocked(withKeyboard).mockReturnValue(null)
  })

  describe('while somebody types', () => {
    const type = () => {
      const field = sheet.appendChild(document.createElement('input'))
      field.dispatchEvent(new InputEvent('input', { bubbles: true }))
    }
    // (A press ends it.)
    const press = () => window.dispatchEvent(new Event('pointerdown'))
    afterEach(press)

    it('is at its new height at once', () => {
      type()
      becomes({ height: 200, inner: 166 })
      expect(live()).toEqual([])
      expect(sheet.style.boxShadow).toBe('')
    })

    it('goes there after a press', () => {
      type()
      press()
      becomes({ height: 200, inner: 166 })
      expect(on(sheet)!.from).toBe(-100)
    })

    it('goes along with the keyboard', () => {
      type()
      becomes({ height: 602 })
      expect(on(sheet)!.from).toBe(302)
    })
  })

  it('goes on from where it is when it changes again', () => {
    becomes({ height: 400, inner: 366 })
    sheet.style.transform = 'translateY(40px)'
    becomes({ height: 420, inner: 386 })
    expect(live().filter((p) => p.el === sheet)).toHaveLength(1)
    expect(on(sheet)!.from).toBe(60)
  })

  it('does not jump for what comes while it is still on its way in', () => {
    // Half of its height down: half of what it grew by is under the window's edge.
    const real = window.getComputedStyle
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el, p) => {
      const style = real(el, p)
      return el === sheet
        ? new Proxy(style, {
            get: (s, k) => {
              if (k === 'translate') return '0px calc(50% + 8px)'
              const v = Reflect.get(s, k) as unknown
              return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(s) : v
            },
          })
        : style
    })
    becomes({ height: 400, inner: 366 })
    vi.restoreAllMocks()
    expect(on(sheet)!.from).toBe(50)
  })

  it('plays nothing of its own while it closes: it has one motion, its way down', () => {
    sheet.setAttribute('data-ending-style', '')
    becomes({ height: 100, inner: 66 })
    expect(live()).toEqual([])
    expect(sheet.style.boxShadow + sheet.style.overflow).toBe('')
  })

  it.each([
    ['with less motion', () => void (less = true)],
    ['where it is no sheet', () => sheet.style.removeProperty('--rises')],
    ['when the window was turned', () => void (size.width = 812)],
    [
      'while something in it opens its room step by step',
      () => Object.assign(sheet, { getAnimations: () => [{ id: ROOM, playState: 'running' }] }),
    ],
  ])('plays nothing %s', (_, change) => {
    change()
    becomes({ height: 400, inner: 366 })
    expect(live()).toEqual([])
  })
})

describe('what is in a sheet as it comes up', () => {
  const comes = (more: { delay?: number; endTime?: number; rises?: boolean } = {}) => {
    const el = document.body.appendChild(document.createElement('div'))
    if (more.rises !== false) el.style.setProperty('--rises', '1')
    const inner = el.appendChild(document.createElement('p'))
    const finish = vi.fn()
    const effect = (target: Element) => ({
      target,
      getComputedTiming: () => ({ delay: more.delay ?? 0, endTime: more.endTime ?? 150 }),
    })
    const own = vi.fn()
    Object.assign(el, {
      getAnimations: () => [
        { animationName: 'pb-fade', effect: effect(inner), finish },
        { animationName: 'other', effect: effect(el), finish: own },
      ],
    })
    comesUp(el)
    comesUp(el)
    el.remove()
    expect(own).not.toHaveBeenCalled()
    return finish.mock.calls.length
  }
  it('is there from the first frame, once', () => expect(comes()).toBe(1))
  it.each([
    ['a placeholder that waits', { delay: 150 }],
    ['what turns all the time', { endTime: Infinity }],
    ['what is in no sheet', { rises: false }],
  ])('leaves %s alone', (_, more) => expect(comes(more)).toBe(0))
})
