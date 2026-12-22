// @vitest-environment jsdom
import { act, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { useScrollCurrentIntoView } from './scroll-fade'

// A strip of tabs keeps its current tab in view while the page loads: an entry that appears before it pushes it off the
// screen, on a phone the only thing that names the section.

const realObserver = window.ResizeObserver
const realRects = Element.prototype.getClientRects
const realScroll = Element.prototype.scrollIntoView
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
  Element.prototype.scrollIntoView = function (this: Element) {
    shown.push(this.textContent!)
  }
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
  Element.prototype.scrollIntoView = realScroll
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

  it('stops watching when the strip goes', () => {
    draw('b', ['a', 'b'])
    expect(watched.size).toBeGreaterThan(0)
    act(() => root.render(null))
    expect(watched.size).toBe(0)
  })
})
