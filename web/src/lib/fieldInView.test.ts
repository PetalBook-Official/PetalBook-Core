// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { installFieldInView } from './fieldInView'
import { installStillBehind } from './stillBehind'
import { installWindowEdges } from './windowEdges'

// A field of the page itself as the keyboard comes. There is no WebKit here: what it does with a focus is written down from
// its source (WKWebViewIOS _zoomToFocusRect: the field goes to the middle of what is left), and the page is a list of heights.
// The window and the keyboard are those of the phone it was measured on: 956 high, the keyboard's top at 653.

const root = document.documentElement
const HEIGHT = 956
const KEYBOARD = 303
const TOP = HEIGHT - KEYBOARD
const GAP = 12
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1'
const view = Object.assign(new EventTarget(), { height: HEIGHT, width: 440, offsetTop: 0, scale: 1 })

// ---- the page ----
// Where things are on the page, from its top. In a box, from the top of what the box holds.
let places: Record<string, [top: number, height: number]>
let page = 2000
const el = <T extends HTMLElement = HTMLInputElement>(id: string) => document.getElementById(id) as T
const seen = (id: string) => Math.round(el(id).getBoundingClientRect().top)
const ends = (id: string) => Math.round(el(id).getBoundingClientRect().bottom)
const roomBelow = () => parseFloat(root.style.getPropertyValue('--field-room')) || 0
function rect(this: Element): DOMRect {
  const [top, height] = places[this.id] ?? [0, 0]
  const box = this.parentElement?.closest('#box')
  const y = box
    ? box.getBoundingClientRect().top + top - box.scrollTop
    : top - (this.closest('[data-fixed]') ? 0 : window.scrollY)
  return { top: y, bottom: y + height, height, left: 0, right: 400, width: 400, x: 0, y, toJSON: () => '' }
}

// ---- WebKit ----
let known: Element | null = null
let pending: { el: Element; preventScroll: boolean } | null = null
let showsInput = false
let pans = 0
let finger = false
const plain = HTMLElement.prototype.focus
function didFocus(el: Element, preventScroll: boolean) {
  // One it knows, with its keyboard up: nothing new.
  if (known === el && showsInput) return
  known = el
  pending = { el, preventScroll }
}
function focus(this: HTMLElement, options?: FocusOptions) {
  didFocus(this, !!options?.preventScroll)
  if (document.activeElement !== this) plain.call(this)
}
// Whether the size of the view is told (an app's shell says the keyboard first).
function flush(covers = KEYBOARD) {
  const it = pending
  pending = null
  if (!it || (!showsInput && !finger)) return
  showsInput = true
  if (covers) resize(covers)
  if (it.preventScroll) return
  pans++
  const r = it.el.getBoundingClientRect()
  window.scrollTo({ top: window.scrollY + r.top - (HEIGHT - covers - r.height) / 2 })
}
function resize(covers: number) {
  view.height = HEIGHT - covers
  view.dispatchEvent(new Event('resize'))
}
function tap(id: string, { covers = KEYBOARD, pointerType = 'touch' } = {}) {
  const at = el(id)
  finger = true
  const fire = (type: string) => at.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }))
  at.dispatchEvent(Object.assign(new Event('pointerdown', { bubbles: true }), { pointerType }))
  if (fire('mousedown')) focus.call(at)
  fire('mouseup')
  fire('click')
  flush(covers)
  finger = false
}
function hide() {
  ;(document.activeElement as HTMLElement).blur()
  known = null
  showsInput = false
  resize(0)
}

let scrolls: ReturnType<typeof vi.fn>
let shell: FakeShell | undefined
const undo: (() => void)[] = []
const start = () => undo.push(installWindowEdges(), installStillBehind(), installFieldInView())
const app = () => (shell = installFakeShell({ platform: 'ios', events: ['keyboard'] }))
const saysKeyboard = (height: number, duration = 383) =>
  shell!.emit('keyboard', { height, duration, curve: [0.3, 0.54, 0.09, 0.99] })

beforeEach(() => {
  vi.useFakeTimers()
  Object.assign(view, { height: HEIGHT, width: 440, offsetTop: 0, scale: 1 })
  known = pending = null
  showsInput = finger = false
  pans = 0
  page = 2000
  places = { note: [414, 80], save: [502, 32], low: [800, 40], last: [1940, 40], box: [300, 400], inner: [600, 40] }
  Object.defineProperty(window, 'visualViewport', { value: view, configurable: true })
  Object.defineProperty(root, 'clientHeight', { value: HEIGHT, configurable: true })
  Object.defineProperty(root, 'scrollHeight', { get: () => page + roomBelow(), configurable: true })
  vi.stubGlobal('innerHeight', HEIGHT)
  vi.stubGlobal('innerWidth', 440)
  vi.stubGlobal('scrollY', 0)
  vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(IPHONE)
  scrolls = vi.fn(({ top = 0 }: ScrollToOptions) =>
    vi.stubGlobal('scrollY', Math.max(0, Math.min(top, root.scrollHeight - HEIGHT))),
  )
  vi.stubGlobal('scrollTo', scrolls)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(rect)
  HTMLElement.prototype.focus = focus
  document.body.innerHTML = `<main>
    <form><textarea id="note"></textarea><button id="save" type="submit"></button></form>
    <input id="low"><input id="last">
    <div id="box" style="overflow-y: auto"><input id="inner"></div>
    <div id="text" contenteditable="true"></div></main>
    <div style="position: fixed" data-fixed><input id="fixed"></div>
    <div data-layer="dialog"><input id="name"></div>`
  Object.defineProperties(el('box'), { clientHeight: { value: 400 }, scrollHeight: { value: 900 } })
})
afterEach(() => {
  undo.splice(0).forEach((f) => f())
  shell?.remove()
  shell = undefined
  HTMLElement.prototype.focus = plain
  document.body.innerHTML = ''
  exitGhostSwitch.off = true
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(window, 'visualViewport')
  Reflect.deleteProperty(root, 'clientHeight')
  Reflect.deleteProperty(root, 'scrollHeight')
  Reflect.deleteProperty(Element.prototype, 'animate')
})

describe('a field that is in view above the keyboard', () => {
  it('is moved to the middle where nothing is done (what WebKit does: 414 to about 283 on the phone)', () => {
    tap('note')
    expect([pans, seen('note')]).toEqual([1, 287])
  })

  it.each(['a browser', 'an app'])('stays where it is in %s, and with it the page', (where) => {
    if (where === 'an app') app()
    start()
    tap('note', { covers: where === 'an app' ? 0 : KEYBOARD })
    if (where === 'an app') saysKeyboard(KEYBOARD)
    resize(KEYBOARD)
    vi.runAllTimers()
    expect(document.activeElement).toBe(el('note'))
    expect(root.hasAttribute('data-keyboard')).toBe(true)
    expect([pans, scrolls.mock.calls.length, seen('note')]).toEqual([0, 0, 414])
    hide()
    vi.runAllTimers()
    expect(scrolls).not.toHaveBeenCalled()
  })

  it('stays with a keyboard on the desk, and for a mouse', () => {
    start()
    tap('low', { covers: 0 })
    tap('note', { covers: 0, pointerType: 'mouse' })
    vi.runAllTimers()
    expect([pans, scrolls.mock.calls.length]).toEqual([0, 0])
  })

  it('stays from one field to another', () => {
    start()
    tap('note')
    places.low = [560, 40]
    tap('low')
    vi.runAllTimers()
    expect(document.activeElement).toBe(el('low'))
    expect([pans, scrolls.mock.calls.length]).toEqual([0, 0])
  })
})

describe('a field that the keyboard would hide', () => {
  it('goes up by what that takes, and stays there as the keyboard goes', () => {
    start()
    tap('low')
    expect([pans, ends('low')]).toEqual([0, TOP - GAP])
    hide()
    vi.runAllTimers()
    expect(ends('low')).toBe(TOP - GAP)
  })

  it('goes up at the word of the shell, before the view says anything', () => {
    app()
    start()
    tap('low', { covers: 0 })
    expect(scrolls).not.toHaveBeenCalled()
    saysKeyboard(KEYBOARD)
    expect(ends('low')).toBe(TOP - GAP)
    expect(root.hasAttribute('data-page-still')).toBe(false)
  })

  it('takes the button that sends it along', () => {
    places.note = [560, 80]
    places.save = [648, 32]
    start()
    tap('note')
    expect(ends('save')).toBe(TOP - GAP)
  })

  it('goes alone where another field is between it and the button, or the button is too far', () => {
    places.save = [1500, 32]
    start()
    tap('note')
    expect(scrolls).not.toHaveBeenCalled()
    hide()
    places.save = [660, 32]
    el('save').before(Object.assign(document.createElement('input'), { id: 'between' }))
    tap('note')
    expect(scrolls).not.toHaveBeenCalled()
  })

  it('goes on from one field to the next', () => {
    start()
    tap('note')
    tap('low')
    vi.runAllTimers()
    expect([pans, ends('low')]).toEqual([0, TOP - GAP])
  })

  it('is shown again as the keyboard gets higher, also a row of keys only', () => {
    places.low = [900, 40]
    start()
    tap('low', { covers: 60 })
    expect(ends('low')).toBe(HEIGHT - 60 - GAP)
    resize(KEYBOARD + 50)
    expect(ends('low')).toBe(TOP - 50 - GAP)
  })

  it('goes as high as the list needs that it opens', () => {
    Object.assign(el('low').dataset, { listRoom: '200' })
    start()
    tap('low')
    expect(ends('low')).toBe(TOP - GAP)
    el('low').setAttribute('aria-expanded', 'true')
    resize(KEYBOARD)
    expect(ends('low')).toBe(TOP - GAP - 200)
  })

  it('has room at the end of the page, which goes afterwards without a jump', () => {
    vi.stubGlobal('scrollY', page - HEIGHT)
    start()
    tap('last')
    expect(ends('last')).toBe(TOP - GAP)
    expect(roomBelow()).toBeGreaterThan(0)
    hide()
    expect(window.scrollY).toBe(page - HEIGHT)
    vi.runAllTimers()
    expect([roomBelow(), window.scrollY]).toEqual([0, page - HEIGHT])
  })

  it('is brought into view in the box that scrolls it, and with that box', () => {
    start()
    tap('inner')
    // In the box down to its end, which is hidden itself.
    expect(el('box').scrollTop).toBe(600 + 40 + GAP - 400)
    expect(ends('inner')).toBe(TOP - GAP)
  })
})

describe('what is written', () => {
  const type = () => {
    document.activeElement!.dispatchEvent(new Event('input', { bubbles: true }))
    vi.advanceTimersByTime(20)
  }

  it('stays in view as the field gets longer', () => {
    start()
    tap('note')
    places.note = [414, 220]
    places.save = [642, 32]
    type()
    expect(ends('save')).toBe(TOP - GAP)
  })

  it('keeps the line with the cursor and the button where the whole field and the button are too much for the room', () => {
    start()
    tap('note')
    // As it is on the phone after ten lines, with the row of candidates over the keyboard: the field fits, not both.
    places.note = [100, 610]
    places.save = [718, 32]
    let line = 580
    vi.mocked(Element.prototype.getBoundingClientRect).mockImplementation(function (this: Element) {
      if (this.tagName === 'SPAN') return { top: line, bottom: line + 24, height: 24 } as DOMRect
      return this.id ? rect.call(this) : ({ top: 0, bottom: line + 24, height: line + 24 } as DOMRect)
    })
    type()
    expect(ends('save')).toBe(TOP - GAP)
    // The cursor goes to the first line, too far from the button: the field, which fits by itself.
    line = 0
    document.dispatchEvent(new Event('selectionchange'))
    vi.advanceTimersByTime(20)
    expect(seen('note')).toBeGreaterThanOrEqual(0)
    expect(ends('note')).toBeLessThanOrEqual(TOP - GAP)
  })

  // Measured: a moment after a letter WebKit scrolls for the cursor alone, and takes the page back from where it was put.
  it('is put right again when the system scrolls after what was written, and not when a person does', () => {
    const system = (top: number) => {
      vi.stubGlobal('scrollY', top)
      window.dispatchEvent(new Event('scroll'))
    }
    start()
    tap('note')
    places.note = [414, 350]
    places.save = [772, 36]
    type()
    const there = window.scrollY
    expect(ends('save')).toBe(TOP - GAP)
    for (let i = 0; i < 3; i++) {
      vi.advanceTimersByTime(60)
      system(there - 48)
      vi.advanceTimersByTime(40)
      expect(ends('save')).toBe(TOP - GAP)
    }
    // Long after the last letter it is somebody's scroll.
    vi.advanceTimersByTime(2000)
    system(there - 48)
    vi.advanceTimersByTime(1000)
    expect(window.scrollY).toBe(there - 48)
  })

  it('looks once more when the writing has come to rest, where no scroll was told', () => {
    start()
    tap('note')
    places.note = [414, 350]
    places.save = [772, 36]
    type()
    vi.stubGlobal('scrollY', window.scrollY - 48)
    vi.advanceTimersByTime(400)
    expect(ends('save')).toBe(TOP - GAP)
  })

  // WebKit brings the line of a letter into view, and not that of a line break.
  it('scrolls the text to the line with the cursor where the field is as high as it gets', () => {
    places.note = [100, 340]
    places.save = [448, 32]
    let line = 0
    vi.mocked(Element.prototype.getBoundingClientRect).mockImplementation(function (this: Element) {
      if (this.tagName === 'SPAN') return { top: line, bottom: line + 24, height: 24 } as DOMRect
      return this.id ? rect.call(this) : ({ top: 0, bottom: line + 24, height: line + 24 } as DOMRect)
    })
    Object.defineProperties(el('note'), { clientHeight: { value: 340 }, scrollHeight: { value: 400 } })
    start()
    tap('note')
    expect(el('note').scrollTop).toBe(0)
    line = 368
    type()
    expect(el('note').scrollTop).toBe(52)
    // A person looks at an earlier line: only what is written, or the cursor, takes the text along.
    el('note').scrollTop = 10
    resize(KEYBOARD + 45)
    vi.advanceTimersByTime(1000)
    expect(el('note').scrollTop).toBe(10)
    line = 0
    document.dispatchEvent(new Event('selectionchange'))
    vi.advanceTimersByTime(20)
    expect(el('note').scrollTop).toBe(0)
  })

  it('counts by the line with the cursor in a text taller than the room, far from the button', () => {
    places.note = [100, 1500]
    places.save = [1608, 32]
    start()
    // The copy of the text up to the cursor: that is 700 px down.
    vi.mocked(Element.prototype.getBoundingClientRect).mockImplementation(function (this: Element) {
      if (this.tagName === 'SPAN') return { top: 700, bottom: 724, height: 24 } as DOMRect
      return this.id ? rect.call(this) : ({ top: 0, bottom: 724, height: 724 } as DOMRect)
    })
    tap('note')
    expect(seen('note') + 724).toBe(TOP - GAP)
    expect(document.body.children.length).toBe(3)
  })
})

describe('a page that is left for another', () => {
  it('leaves no room behind, and the scroll of the next one alone', () => {
    vi.stubGlobal('scrollY', page - HEIGHT)
    start()
    tap('last')
    document.querySelector('main')!.innerHTML = ''
    page = 3000
    vi.stubGlobal('scrollY', 120)
    known = null
    showsInput = false
    resize(0)
    vi.runAllTimers()
    expect([roomBelow(), window.scrollY]).toEqual([0, 120])
  })
})

describe('what is left to the system', () => {
  it.each(['fixed', 'text'])('is a field that the page cannot show itself: %s', (id) => {
    places[id] = [800, 40]
    start()
    tap(id)
    expect(pans).toBe(1)
  })

  it('is any field on another system, in a zoomed page, or where the page is laid out for the keyboard', () => {
    start()
    view.scale = 1.5
    tap('low')
    expect(pans).toBe(1)
    view.scale = 1
    hide()
    document.querySelector('main')!.toggleAttribute('data-own-scroll')
    tap('low')
    expect(pans).toBe(2)
    hide()
    document.querySelector('main')!.removeAttribute('data-own-scroll')
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Linux; Android 16) Chrome/143.0')
    tap('low')
    expect(pans).toBe(3)
  })
})

describe('the movement', () => {
  beforeEach(() => {
    // Moves evenly, so that the numbers can be told.
    exitGhostSwitch.off = false
    Element.prototype.animate = (() => {}) as never
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
    vi.stubGlobal(
      'KeyframeEffect',
      class {
        at = 0
        timing: { duration: number }
        constructor(_: null, __: null, timing: { duration: number }) {
          this.timing = timing
        }
        getComputedTiming = () => ({ progress: this.at / this.timing.duration })
      },
    )
    vi.stubGlobal(
      'Animation',
      class {
        effect: { at: number }
        constructor(effect: { at: number }) {
          this.effect = effect
        }
        pause() {}
        set currentTime(at: number) {
          this.effect.at = at
        }
      },
    )
  })

  it('goes with the keyboard, and is not begun anew by the view that says the same', () => {
    app()
    start()
    tap('low', { covers: 0 })
    saysKeyboard(KEYBOARD, 400)
    expect(window.scrollY).toBe(0)
    vi.advanceTimersByTime(50 + 200)
    const half = window.scrollY
    expect(half).toBeGreaterThan(70)
    expect(half).toBeLessThan(130)
    resize(KEYBOARD)
    vi.advanceTimersByTime(220)
    expect(ends('low')).toBe(TOP - GAP)
  })

  it('is one step for whoever asked for less motion', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }))
    start()
    tap('low')
    expect(ends('low')).toBe(TOP - GAP)
  })

  it('is left to a finger that drags the page', () => {
    start()
    tap('low')
    vi.advanceTimersByTime(60)
    const touch = (type: string, y: number) =>
      el('note').dispatchEvent(
        Object.assign(new Event(type, { bubbles: true }), { touches: [{ clientX: 0, clientY: y }] }),
      )
    touch('touchstart', 100)
    touch('touchmove', 130)
    const there = window.scrollY
    resize(KEYBOARD + 40)
    vi.advanceTimersByTime(1000)
    expect(window.scrollY).toBe(there)
  })

  // Measured on iOS 27: with the keyboard up `scrollY`, `offsetTop` and `pageTop` all say how far the page went, and what
  // getBoundingClientRect answers is where a thing is on the glass.
  it('stays where it went on an iPhone, whose view says the same way a second time', () => {
    const moved = () => {
      Object.assign(view, { offsetTop: window.scrollY, pageTop: window.scrollY })
      view.dispatchEvent(new Event('scroll'))
    }
    places.note = [414, 250]
    places.save = [672, 32]
    start()
    tap('note')
    vi.advanceTimersByTime(1000)
    const there = window.scrollY
    expect(ends('save')).toBe(TOP - GAP)
    moved()
    // The row of words over a Chinese keyboard, and a letter.
    resize(KEYBOARD + 45)
    vi.advanceTimersByTime(1000)
    expect(ends('save')).toBe(TOP - 45 - GAP)
    moved()
    el('note').dispatchEvent(new Event('input', { bubbles: true }))
    vi.advanceTimersByTime(1000)
    expect(ends('save')).toBe(TOP - 45 - GAP)
    expect(window.scrollY).toBe(there + 45)
    // A line more.
    places.note[1] += 24
    places.save[0] += 24
    el('note').dispatchEvent(new Event('input', { bubbles: true }))
    vi.advanceTimersByTime(1000)
    expect(ends('save')).toBe(TOP - 45 - GAP)
  })
})
