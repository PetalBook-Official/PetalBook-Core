// @vitest-environment jsdom
import { act, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { bringRow, useScrollCurrentIntoView, useScrollFade, useScrollFadeDown } from './scroll-fade'

// A strip of tabs keeps its current tab in view while the page loads: an entry that appears before it pushes it off the
// screen, on a phone the only thing that names the section.

const realObserver = window.ResizeObserver
const realRects = Element.prototype.getClientRects
const realScroll = Element.prototype.scrollTo
const realInto = Element.prototype.scrollIntoView
let paged = 0
let shown: string[] = []
let watched = new Map<Element, () => void>()
let host: HTMLElement
let root: Root

function Strip({ current, items }: { current: string; items: string[] }) {
  const ref = useRef<HTMLElement>(null)
  useScrollCurrentIntoView(ref)
  return (
    <nav ref={ref}>
      {items.map((x) => (
        <a key={x} href={`#${x}`} aria-current={x === current ? 'page' : undefined}>
          {x}
        </a>
      ))}
    </nav>
  )
}
const draw = (current: string, items: string[]) => act(() => root.render(<Strip current={current} items={items} />))
const grow = (el: Element) => watched.get(el)?.()

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  shown = []
  watched = new Map()
  Element.prototype.getClientRects = () => [{}] as unknown as DOMRectList
  paged = 0
  Element.prototype.scrollTo = function (this: Element) {
    shown.push(this.querySelector('[aria-current]')!.textContent)
  }
  Element.prototype.scrollIntoView = () => void paged++
  window.ResizeObserver = class {
    private readonly run: () => void
    constructor(run: ResizeObserverCallback) {
      this.run = () => run([], this as unknown as ResizeObserver)
    }
    observe(el: Element) {
      watched.set(el, this.run)
    }
    unobserve() {}
    disconnect() {
      for (const [el, run] of watched) if (run === this.run) watched.delete(el)
    }
  } as unknown as typeof ResizeObserver
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  window.ResizeObserver = realObserver
  Element.prototype.scrollTo = realScroll
  Element.prototype.scrollIntoView = realInto
  Element.prototype.getClientRects = realRects
})

describe('the current tab of a strip', () => {
  it('is brought back when the strip changes size, a part that came later included', () => {
    draw('b', ['a', 'b'])
    expect(shown).toEqual(['b'])
    grow(host.querySelector('a')!)
    expect(shown).toEqual(['b', 'b'])
    draw('b', ['late', 'a', 'b'])
    grow(host.querySelector('a')!)
    expect(shown).toEqual(['b', 'b', 'b'])
  })

  it('is left alone once the person has moved something', () => {
    draw('b', ['a', 'b'])
    document.dispatchEvent(new Event('touchmove'))
    expect(watched.size).toBe(0)
    // And stays so when the page is drawn again.
    draw('b', ['late', 'a', 'b'])
    expect(watched.size).toBe(0)
    expect(shown).toEqual(['b'])
    // Another tab is shown again.
    draw('a', ['late', 'a', 'b'])
    expect(shown).toEqual(['b', 'a'])
  })

  it('is brought to the middle of its strip, and the page is not scrolled for it', () => {
    const lefts: unknown[] = []
    Element.prototype.scrollTo = function (this: Element, o?: unknown) {
      lefts.push([this.tagName, o])
    } as typeof realScroll
    const rects = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return (
        this.tagName === 'NAV'
          ? { left: 10, width: 300, top: 0, bottom: 200 }
          : { left: 400, width: 80, top, bottom: top + 40 }
      ) as DOMRect
    })
    let top = 20
    draw('b', ['a', 'b'])
    expect(lefts).toEqual([['NAV', { left: 280, top: 0, behavior: 'auto' }]])
    // A list that scrolls down (the settings on a wide screen) goes as far as it has to.
    top = 300
    draw('a', ['a', 'b'])
    expect(lefts[1]).toEqual(['NAV', { left: 280, top: 140, behavior: 'auto' }])
    // The page may have been put back to where it was, which another scroll would undo.
    expect(paged).toBe(0)
    rects.mockRestore()
  })

  it('stops watching when the strip goes', () => {
    draw('b', ['a', 'b'])
    expect(watched.size).toBeGreaterThan(0)
    act(() => root.render(null))
    expect(watched.size).toBe(0)
  })
})

describe('the faded edge of a strip', () => {
  it('is worked out as the page is laid out, not each time the strip is drawn', () => {
    const asked = vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockReturnValue(300)
    function Fading() {
      const ref = useRef<HTMLDivElement>(null)
      useScrollFade(ref)
      return <div ref={ref} />
    }
    act(() => root.render(<Fading />))
    act(() => root.render(<Fading />))
    expect(asked).not.toHaveBeenCalled()
    const strip = host.firstElementChild as HTMLElement
    grow(strip)
    expect(strip.style.getPropertyValue('--fade-right')).toBe('24px')
    asked.mockRestore()
  })
})

describe('a list that scrolls down', () => {
  const List = () => {
    const ref = useRef<HTMLUListElement>(null)
    useScrollFadeDown(ref)
    return <ul ref={ref} />
  }

  it('fades at each end where there is more, and at neither when all is shown', async () => {
    await act(() => root.render(<List />))
    const el = host.querySelector('ul')!
    const at = (scrollTop: number, scrollHeight = 500) => {
      Object.defineProperties(el, {
        scrollHeight: { configurable: true, value: scrollHeight },
        clientHeight: { configurable: true, value: 200 },
        scrollTop: { configurable: true, value: scrollTop },
      })
      el.dispatchEvent(new Event('scroll'))
      return ['--fade-top', '--fade-bottom'].map((x) => el.style.getPropertyValue(x))
    }
    expect(at(0)).toEqual(['0px', '24px'])
    expect(at(150)).toEqual(['24px', '24px'])
    // What is left of the way is what fades: at the end nothing is, and nothing jumps before it.
    expect(at(290)).toEqual(['24px', '10px'])
    expect(at(300)).toEqual(['24px', '0px'])
    expect(at(0, 200)).toEqual(['0px', '0px'])
  })

  it('is watched from when it is there, with the rows that come later', async () => {
    const Late = ({ rows }: { rows: number }) => {
      const ref = useRef<HTMLUListElement>(null)
      useScrollFadeDown(ref)
      return rows ? (
        <ul ref={ref}>
          {Array.from({ length: rows }, (_, i) => (
            <li key={i} />
          ))}
        </ul>
      ) : null
    }
    await act(() => root.render(<Late rows={0} />))
    expect(watched.size).toBe(0)
    await act(() => root.render(<Late rows={1} />))
    expect(watched.size).toBe(2)
    await act(async () => root.render(<Late rows={3} />))
    expect(watched.size).toBe(4)
    await act(() => root.render(<Late rows={0} />))
    expect(watched.size).toBe(0)
  })
})

describe('the chosen row of a list', () => {
  it('is brought into view, but for the one under the pointer: the list would go on under it', () => {
    const row = document.createElement('div')
    bringRow(row)
    expect(paged).toBe(1)
    vi.spyOn(row, 'matches').mockImplementation((css: string) => css === ':hover')
    document.dispatchEvent(new MouseEvent('mousemove'))
    bringRow(row)
    bringRow(null)
    expect(paged).toBe(1)
    // The next key brings it whole into view, also where the pointer rests on it.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }))
    bringRow(row)
    expect(paged).toBe(2)
  })

  it('is brought into view that way by every list with a row under the pointer', () => {
    const files = import.meta.glob(['/src/**/*.tsx', '!/src/**/*.test.tsx'], {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>
    // A fading list whose row is chosen by the pointer as well.
    const own = Object.entries(files).filter(
      ([, text]) => /<ScrollDown\b/.test(text) && /onMouse(Move|Enter)=/.test(text) && /\.scrollIntoView\b/.test(text),
    )
    expect(own.map(([file]) => file)).toEqual([])
  })
})
