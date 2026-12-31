// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { askStill } from './pageStill'
import { installStillBehind } from './stillBehind'
import { installWindowEdges } from './windowEdges'

// The page behind a sheet stays where it is as the keyboard comes. There is no WebKit here: this is what its source says it
// does with a focus (WebPage::elementDidFocus and completeSyntheticClick, WKContentView _zoomToRevealFocusedElement, branch
// 7625.2.8 of Safari 27.2), with the view as an object. A window of 440 by 956 and a keyboard of 336.

const root = document.documentElement
const HEIGHT = 956
const KEYBOARD = 336
const view = Object.assign(new EventTarget(), { height: HEIGHT, width: 440, offsetTop: 0, scale: 1 })

// ---- WebKit ----
let known: Element | null = null
let pending: { el: Element; preventScroll: boolean } | null = null
let showsInput = false
let pans = 0
function didFocus(el: Element, preventScroll: boolean) {
  // One it knows, with its keyboard up: nothing new.
  if (known === el && showsInput) return
  known = el
  pending = { el, preventScroll }
}
const plain = HTMLElement.prototype.focus
let finger = false
function focus(this: HTMLElement, options?: FocusOptions) {
  // (WebKit is told before the page hears `focusin`.)
  didFocus(this, !!options?.preventScroll)
  if (document.activeElement !== this) plain.call(this)
}
function pan(by: number) {
  pans++
  view.offsetTop = by
  view.dispatchEvent(new Event('scroll'))
}
function flush() {
  const it = pending
  pending = null
  if (!it) return
  if (!showsInput && !finger) return
  showsInput = true
  view.height = HEIGHT - KEYBOARD
  view.dispatchEvent(new Event('resize'))
  if (!it.preventScroll) pan(KEYBOARD)
}
function tap(el: HTMLElement, pointerType = 'touch') {
  finger = true
  const fire = (type: string) => el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true }))
  el.dispatchEvent(Object.assign(new Event('pointerdown', { bubbles: true }), { pointerType }))
  if (fire('mousedown')) focus.call(el)
  fire('mouseup')
  fire('click')
  flush()
  finger = false
}
function hide() {
  ;(document.activeElement as HTMLElement).blur()
  known = null
  showsInput = false
  view.height = HEIGHT
  view.dispatchEvent(new Event('resize'))
}

const undo: (() => void)[] = []
let shell: FakeShell | undefined
let scrolls: ReturnType<typeof vi.fn>
const el = (id: string) => document.getElementById(id) as HTMLElement
const start = () => undo.push(installWindowEdges(), installStillBehind())

beforeEach(() => {
  Object.assign(view, { height: HEIGHT, width: 440, offsetTop: 0, scale: 1 })
  known = pending = null
  showsInput = finger = false
  pans = 0
  Object.defineProperty(window, 'visualViewport', { value: view, configurable: true })
  Object.defineProperty(root, 'clientHeight', { value: HEIGHT, configurable: true })
  vi.stubGlobal('innerHeight', HEIGHT)
  vi.stubGlobal('innerWidth', 440)
  vi.stubGlobal('scrollY', 0)
  scrolls = vi.fn(({ top }: ScrollToOptions) => {
    vi.stubGlobal('scrollY', top)
    view.offsetTop = 0
    view.dispatchEvent(new Event('scroll'))
  })
  vi.stubGlobal('scrollTo', scrolls)
  HTMLElement.prototype.focus = focus
  document.body.innerHTML = `
    <textarea id="note"></textarea>
    <div data-layer="dialog"><input id="name"><input id="other"><div id="text" contenteditable="true"></div>
      <input id="box" type="checkbox"></div>`
})
afterEach(() => {
  undo.splice(0).forEach((f) => f())
  shell?.remove()
  shell = undefined
  HTMLElement.prototype.focus = plain
  document.body.innerHTML = ''
  vi.useRealTimers()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(window, 'visualViewport')
  Reflect.deleteProperty(root, 'clientHeight')
})

describe('the view, as the keyboard comes', () => {
  it('goes up for a field of a sheet where nothing is done (what WebKit does)', () => {
    tap(el('name'))
    expect([pans, view.offsetTop]).toEqual([1, KEYBOARD])
  })

  it('stays for a field of a sheet that is tapped', () => {
    start()
    tap(el('name'))
    expect(document.activeElement).toBe(el('name'))
    expect(root.hasAttribute('data-keyboard')).toBe(true)
    expect([pans, scrolls.mock.calls.length]).toEqual([0, 0])
  })

  it('stays where the field had the focus since the sheet opened, without a keyboard', () => {
    start()
    el('name').focus()
    flush()
    expect(showsInput).toBe(false)
    tap(el('name'))
    expect([showsInput, pans]).toEqual([true, 0])
  })

  it('stays where a script gives the focus and the keyboard comes for it', () => {
    start()
    finger = true
    el('name').focus()
    flush()
    expect([showsInput, pans]).toEqual([true, 0])
  })

  it('stays from one field to another, and as the keyboard comes again', () => {
    start()
    tap(el('name'))
    tap(el('other'))
    expect(document.activeElement).toBe(el('other'))
    hide()
    tap(el('other'))
    expect([showsInput, pans]).toEqual([true, 0])
  })

  it('stays for a text with an editor of its own', () => {
    start()
    tap(el('text'))
    expect([showsInput, pans]).toEqual([true, 0])
  })

  it('goes up for a field of the page itself, and is left there', () => {
    start()
    tap(el('note'))
    expect([pans, view.offsetTop, scrolls.mock.calls.length]).toEqual([1, KEYBOARD, 0])
    // Also as a sheet opens over it with the keyboard up.
    tap(el('name'))
    expect([view.offsetTop, scrolls.mock.calls.length]).toEqual([KEYBOARD, 0])
  })
})

describe('a view that went up all the same', () => {
  it('is put back to where the page behind was, also one that is scrolled', () => {
    vi.stubGlobal('scrollY', 480)
    start()
    tap(el('name'))
    // A script goes on to the next field.
    el('other').focus()
    flush()
    expect(pans).toBe(1)
    expect(scrolls).toHaveBeenCalledWith({ left: 0, top: 480, behavior: 'instant' })
    expect([view.offsetTop, window.scrollY]).toEqual([0, 480])
  })

  it('is left to a finger, to a zoom, and once the keyboard has come', () => {
    vi.useFakeTimers()
    start()
    tap(el('name'))
    window.dispatchEvent(new Event('touchmove'))
    pan(40)
    expect(scrolls).not.toHaveBeenCalled()
    view.offsetTop = 0
    hide()
    tap(el('name'))
    view.scale = 1.5
    pan(40)
    expect(scrolls).not.toHaveBeenCalled()
    view.scale = 1
    vi.advanceTimersByTime(1001)
    pan(40)
    expect(scrolls).not.toHaveBeenCalled()
  })

  it('is not put back to the place of before a turn', () => {
    start()
    tap(el('name'))
    vi.stubGlobal('innerWidth', 956)
    pan(40)
    expect(scrolls).not.toHaveBeenCalled()
  })

  it('is no matter where no keyboard is on the screen', () => {
    start()
    el('name').focus()
    pan(40)
    expect(scrolls).not.toHaveBeenCalled()
  })
})

describe('the word to the shell that it may hold its view', () => {
  const still = () => root.hasAttribute('data-page-still')
  const open = (platform: 'ios' | 'desktop') => {
    shell = installFakeShell({ platform, events: ['keyboard'] })
    start()
  }

  it('is there from the focus on a field of a layer until the focus leaves the layer', () => {
    vi.useFakeTimers()
    open('ios')
    el('name').focus()
    expect(still()).toBe(true)
    el('name').blur()
    el('other').focus()
    vi.runAllTimers()
    expect(still()).toBe(true)
    el('other').blur()
    vi.runAllTimers()
    expect(still()).toBe(false)
    el('note').focus()
    expect(still()).toBe(false)
  })

  it('is not given over a page that is scrolled, for the shell would hold it at 0', () => {
    vi.stubGlobal('scrollY', 480)
    open('ios')
    el('name').focus()
    expect(still()).toBe(false)
  })

  it('is not given by a browser or a desktop, or for what is not typed in', () => {
    open('desktop')
    el('name').focus()
    expect(still()).toBe(false)
    undo.splice(0).forEach((f) => f())
    shell!.remove()
    open('ios')
    el('box').focus()
    expect(still()).toBe(false)
  })

  it('stays for as long as anyone gives it', () => {
    open('ios')
    askStill('own', true)
    el('name').focus()
    el('note').focus()
    expect(still()).toBe(true)
    askStill('own', false)
    expect(still()).toBe(false)
  })
})
