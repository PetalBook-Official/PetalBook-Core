// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installKeepPlace } from './keepPlace'

// A page of 40 blocks whose height follows the width of the window, laid out by hand: jsdom has no layout.
const BAR = 56
let width = 400
let height = 800
let scrollY = 0
let stop: () => void
let sized: () => void

let long = 1
const tall = () => (width < 700 ? 200 : 100) * long
const blocks = () => [...document.querySelectorAll<HTMLElement>('main > p, main > ul > li')]
const topOf = (el: Element) => 100 + blocks().indexOf(el as HTMLElement) * tall() - scrollY
const box = (top: number, h: number) => new DOMRect(0, top, width, h)

function draw(tag: 'p' | 'li', from = '') {
  const rows = Array.from({ length: 40 }, (_, i) =>
    tag === 'p' ? `<p>${'word '.repeat(20)}</p>` : `<li data-from="${from}"><a href="/p/${i}">row</a></li>`,
  ).join('')
  document.body.innerHTML = `<main><header class="bar-strip" style="position: sticky; top: 0px"></header>${tag === 'p' ? rows : `<ul>${rows}</ul>`}</main>`
}
const scrollTo = (y: number) => {
  scrollY = y
  window.dispatchEvent(new Event('scroll'))
}
const resize = (w: number, h = height) => {
  width = w
  height = h
  window.dispatchEvent(new Event('resize'))
}
const rest = () => vi.advanceTimersByTime(4000)

beforeEach(() => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'],
  })
  width = 400
  height = 800
  scrollY = 0
  long = 1
  history.replaceState(null, '', '/s/a/p/1')
  vi.spyOn(document.documentElement, 'clientWidth', 'get').mockImplementation(() => width)
  vi.spyOn(document.documentElement, 'clientHeight', 'get').mockImplementation(() => height)
  vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => scrollY)
  vi.spyOn(window, 'scrollBy').mockImplementation(((o: ScrollToOptions) => void (scrollY += o.top ?? 0)) as never)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (!this.isConnected) return new DOMRect()
    if (this.matches('header')) return box(0, BAR)
    const el = this.closest('p, li')
    return el ? box(topOf(el), tall()) : box(-scrollY, 100 + blocks().length * tall())
  })
  // Each character has a line of its own, 10 to a block.
  Range.prototype.getClientRects = function (this: Range) {
    const el = this.startContainer.parentElement!.closest('p')!
    const line = Math.floor(this.startOffset / 10)
    return [box(topOf(el) + (line * tall()) / 10, tall() / 10)] as unknown as DOMRectList
  }
  document.elementFromPoint = (_x, y) =>
    y < BAR
      ? document.querySelector('header')
      : (blocks().find((b) => topOf(b) <= y && topOf(b) + tall() > y) ?? document.querySelector('main'))
  draw('p')
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: () => void) {
        sized = cb
      }
      observe() {}
      disconnect() {}
    },
  )
  stop = installKeepPlace()
})
afterEach(() => {
  stop()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

describe('the place in a page whose width changes', () => {
  it('keeps the first block that was in view', () => {
    scrollTo(4000)
    rest()
    const seen = blocks()[20]
    expect(topOf(seen)).toBe(100)
    resize(900)
    rest()
    expect(topOf(seen)).toBe(100)
    resize(400)
    rest()
    expect(topOf(seen)).toBe(100)
  })

  it('leaves the start of a block where it was that is higher than the room below it, and there again when turned back', () => {
    long = 6
    // The 7th begins at 400 of 800, and is 1200 high, or 600 in the wide window.
    scrollTo(100 + 6 * 1200 - 400)
    rest()
    const seen = blocks()[6]
    expect(topOf(seen)).toBe(400)
    resize(900)
    rest()
    expect(topOf(seen)).toBe(400)
    // A window so low that it began below its end: its first line is there.
    resize(900, 300)
    resize(910, 300)
    rest()
    expect(topOf(seen)).toBeGreaterThan(BAR)
    expect(topOf(seen)).toBeLessThan(300 - 16)
    resize(400, 800)
    rest()
    expect(topOf(seen)).toBe(400)
  })

  it('keeps it under what lies over the page while it is turned: a menu, the search', () => {
    scrollTo(4000)
    rest()
    const over = document.body.appendChild(document.createElement('div'))
    const page = document.elementFromPoint
    document.elementFromPoint = () => over
    document.dispatchEvent(new Event('focusin'))
    rest()
    resize(900)
    rest()
    document.elementFromPoint = page
    over.remove()
    document.dispatchEvent(new Event('focusout'))
    rest()
    expect(topOf(blocks()[20])).toBe(100)
  })

  it('leaves the page to a finger that was on it before', () => {
    scrollTo(4000)
    rest()
    resize(900)
    vi.advanceTimersByTime(50)
    window.dispatchEvent(new Event('touchmove'))
    scrollTo(scrollY + 300)
    const y = scrollY
    rest()
    expect(scrollY).toBe(y)
  })

  it('does not drift in a run of many widths, also with rests between', () => {
    scrollTo(4030)
    rest()
    for (let w = 410; w <= 900; w += 40) {
      resize(w)
      vi.advanceTimersByTime(w % 3 ? 16 : 900)
    }
    resize(400)
    rest()
    expect(scrollY).toBe(4030)
  })

  it('follows a layout that settles over several frames', () => {
    scrollTo(4000)
    rest()
    resize(900)
    vi.advanceTimersByTime(50)
    document.querySelector('main')!.append(document.createElement('div'))
    blocks()[0].before(document.createElement('p'))
    rest()
    expect(topOf(blocks()[21])).toBe(100)
  })

  it('does nothing when only the height changes, or at the top of the page', () => {
    resize(900)
    rest()
    expect(scrollY).toBe(0)
    scrollTo(1500)
    rest()
    resize(900, 400)
    rest()
    expect(window.scrollBy).not.toHaveBeenCalled()
  })

  it('leaves the page to the person who scrolls', () => {
    scrollTo(4000)
    rest()
    resize(900)
    window.dispatchEvent(new Event('wheel'))
    scrollTo(500)
    rest()
    expect(scrollY).toBe(500)
  })

  it('finds a row by its link in a list that was drawn anew, and else does nothing', () => {
    draw('li', 'phone')
    scrollTo(4000)
    rest()
    resize(900)
    draw('li', 'wide')
    rest()
    expect(topOf(blocks()[20])).toBe(100)
    resize(400)
    draw('p')
    const y = scrollY
    rest()
    expect(scrollY).toBe(y)
  })

  it('waits for a list that is drawn a while later', () => {
    draw('li', 'phone')
    scrollTo(4000)
    rest()
    resize(900)
    document.body.innerHTML = '<main></main>'
    vi.advanceTimersByTime(1500)
    draw('li', 'wide')
    rest()
    expect(topOf(blocks()[20])).toBe(100)
  })

  it('puts it back when something above is read after the page had settled', () => {
    scrollTo(4000)
    rest()
    const seen = blocks()[20]
    resize(900)
    vi.advanceTimersByTime(1500)
    blocks()[0].before(document.createElement('p'))
    sized()
    vi.advanceTimersByTime(100)
    expect(topOf(seen)).toBe(100)
  })

  it('does so in a browser that tells of the new size before the page has it', () => {
    scrollTo(4000)
    rest()
    window.dispatchEvent(new Event('resize'))
    width = 900
    sized()
    rest()
    expect(topOf(blocks()[20])).toBe(100)
  })

  it('does not take a column that sticks to a side for a bar', () => {
    blocks().forEach((b) => b.insertAdjacentHTML('beforeend', '<b class="sticky" style="position: sticky"></b>'))
    scrollTo(4000)
    rest()
    resize(900)
    rest()
    expect(topOf(blocks()[20])).toBe(100)
  })

  it('does not take a place along to another page', () => {
    scrollTo(4000)
    rest()
    history.replaceState(null, '', '/s/a/p/2')
    resize(900)
    rest()
    expect(scrollY).toBe(4000)
  })

  it('keeps it under the settings, which lie over the page', () => {
    scrollTo(4000)
    rest()
    history.replaceState(null, '', '/settings/profile')
    resize(900)
    rest()
    expect(topOf(blocks()[20])).toBe(100)
  })

  describe('with a caret', () => {
    const write = (i: number, at: number) => {
      const main = document.querySelector('main')!
      Object.defineProperty(main, 'isContentEditable', { value: true })
      main.tabIndex = -1
      main.focus()
      document.getSelection()!.collapse(blocks()[i].firstChild, at)
      document.dispatchEvent(new Event('selectionchange'))
      rest()
    }
    const line = (i: number, at: number) => topOf(blocks()[i]) + (Math.floor(at / 10) * tall()) / 10

    it('keeps its line, not the first block', () => {
      scrollTo(4000)
      write(22, 50)
      expect(line(22, 50)).toBe(600)
      resize(900)
      rest()
      expect(line(22, 50)).toBe(600)
    })

    it('brings the line into a window that is lower now, and back where it was', () => {
      scrollTo(4000)
      write(22, 50)
      resize(900, 400)
      rest()
      expect(line(22, 50) + 10).toBe(400 - 8)
      resize(400, 800)
      rest()
      expect(line(22, 50)).toBe(600)
    })

    it('keeps the first block when the caret was out of view', () => {
      scrollTo(4000)
      write(2, 50)
      resize(900)
      rest()
      expect(topOf(blocks()[20])).toBe(100)
    })
  })
})
