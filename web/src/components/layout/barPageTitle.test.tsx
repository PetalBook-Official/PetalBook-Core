// @vitest-environment jsdom
import { act, useEffect, useRef, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { installDomShims } from '@/testing/harness'
import { BarPageTitle } from './BarPageTitle'

// The page's name beside Back, shown only while the big title has gone out of view. jsdom lays nothing out: the
// observers are stood in for, and say what a test tells them.

beforeAll(installDomShims)

class Seeing {
  static all: Seeing[] = []
  done = false
  say: IntersectionObserverCallback
  options: IntersectionObserverInit
  constructor(say: IntersectionObserverCallback, options: IntersectionObserverInit) {
    this.say = say
    this.options = options
    Seeing.all.push(this)
  }
  observe() {}
  disconnect() {
    this.done = true
  }
  unobserve() {}
}
class Sizing {
  static all: Sizing[] = []
  seen: Element[] = []
  say: () => void
  constructor(say: () => void) {
    this.say = say
    Sizing.all.push(this)
  }
  // (As a browser's: it says the sizes once, after what is running now.)
  observe(el: Element) {
    this.seen.push(el)
    if (this.seen.length === 1) queueMicrotask(() => this.seen.length > 0 && this.say())
  }
  disconnect() {
    this.seen = []
  }
  unobserve() {}
}

const real = { io: globalThis.IntersectionObserver, ro: globalThis.ResizeObserver }
let root: Root
let host: HTMLElement
let tall = 56
beforeEach(() => {
  Seeing.all = []
  Sizing.all = []
  tall = 56
  globalThis.IntersectionObserver = Seeing as unknown as typeof IntersectionObserver
  globalThis.ResizeObserver = Sizing as unknown as typeof ResizeObserver
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  globalThis.IntersectionObserver = real.io
  globalThis.ResizeObserver = real.ro
})

let type: (s: string) => void
function Page({ tool, inScroller }: { tool?: boolean; inScroller?: boolean }) {
  const scroller = useRef<HTMLDivElement>(null)
  const title = useRef<HTMLDivElement>(null)
  const [under, setUnder] = useState<HTMLElement | null>(null)
  const [text, setText] = useState('Old name')
  useEffect(() => void (type = setText), [])
  return (
    <>
      <header>
        <BarPageTitle of={title} under={under} within={inScroller ? scroller : null} text={text} />
      </header>
      {tool && <div data-tool ref={setUnder} />}
      <div data-scroller ref={scroller}>
        <div ref={title}>title</div>
      </div>
    </>
  )
}
async function mount(tool?: boolean, inScroller?: boolean) {
  host = document.createElement('div')
  document.body.append(host)
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return this.tagName === 'HEADER' ? tall : this.dataset.tool !== undefined ? 40 : 0
    },
  })
  root = createRoot(host)
  await act(async () => root.render(<Page tool={tool} inScroller={inScroller} />))
}
const name = () => host.querySelector('[data-slot="bar-page-title"]')!
const shown = () => !name().className.split(' ').includes('invisible')
const see = (isIntersecting: boolean, bottom: number) =>
  act(async () => {
    const o = Seeing.all.at(-1)!
    o.say(
      [{ isIntersecting, boundingClientRect: { bottom } } as IntersectionObserverEntry],
      o as unknown as IntersectionObserver,
    )
  })

describe('the page’s name beside Back', () => {
  it('is out of sight while the big title is in view, and comes when it has gone above the bar', async () => {
    await mount()
    expect(shown()).toBe(false)
    await see(true, 200)
    expect(shown()).toBe(false)
    await see(false, 30)
    expect(shown()).toBe(true)
    await see(true, 80)
    expect(shown()).toBe(false)
  })

  it('stays away while the big title is below the fold', async () => {
    await mount()
    await see(false, 2000)
    expect(shown()).toBe(false)
  })

  it('counts what lies under the bar, and looks again when the heights change', async () => {
    await mount(true)
    expect(Seeing.all.at(-1)!.options.rootMargin).toBe('-96px 0px 1000000px 0px')
    tall = 64
    await act(async () => Sizing.all.at(-1)!.say())
    expect(Seeing.all.at(-1)!.options.rootMargin).toBe('-104px 0px 1000000px 0px')
    expect(Seeing.all.slice(0, -1).every((o) => o.done)).toBe(true)
    // The big title is not drawn in the source view: a box of nothing, above the bar.
    await see(false, 0)
    expect(shown()).toBe(true)
  })

  // With the keyboard's shell open the page scrolls in a scroller of its own, which clips the title.
  it('watches inside the page’s own scroller while the page scrolls in one', async () => {
    await mount(false, true)
    const o = Seeing.all.at(-1)!
    const scroller = host.querySelector<HTMLElement>('[data-scroller]')!
    expect(o.options.root).toBe(scroller)
    expect(o.options.rootMargin).toBe('0px 0px 1000000px 0px')
    scroller.getBoundingClientRect = () => new DOMRect(0, 56, 0, 200)
    await see(false, 40)
    expect(shown()).toBe(true)
    await see(true, 90)
    expect(shown()).toBe(false)
  })

  it('is what is typed', async () => {
    await mount()
    expect(name().textContent).toBe('Old name')
    await act(async () => type('New name'))
    expect(name().textContent).toBe('New name')
  })

  it('comes and goes with a transition, and without one for less motion', async () => {
    await mount()
    const classes = name().className.split(' ')
    for (const c of [
      'transition-[opacity,translate,visibility]',
      'duration-base',
      'motion-reduce:transition-none',
      'truncate',
      'font-semibold',
      'text-[0.9375rem]/5',
    ])
      expect(classes).toContain(c)
  })
})

// With something at its end (the save state), the capsule stays for that, and the name opens out before it.
describe('the name with something at its end', () => {
  async function withEnd() {
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    const title = document.createElement('div')
    const of = { current: title }
    await act(async () =>
      root.render(
        <header>
          <BarPageTitle of={of} text="Name" end={<button data-end>state</button>} />
        </header>,
      ),
    )
    const capsule = host.querySelector<HTMLElement>('[data-slot="bar-page-title"]')!
    const words = () =>
      [...capsule.querySelectorAll('span')].find((s) => s.textContent === 'Name' && !s.children.length)!
    const scroll = (away: boolean) =>
      act(async () =>
        Seeing.all
          .at(-1)!
          .say(
            [{ isIntersecting: !away, boundingClientRect: { bottom: away ? 0 : 300 } } as IntersectionObserverEntry],
            {} as IntersectionObserver,
          ),
      )
    return { capsule, words, scroll, end: () => capsule.querySelector<HTMLElement>('[data-end]')! }
  }
  const classes = (el: Element) => el.className.split(' ')

  it('has the end seen before and after, and the words only after', async () => {
    const w = await withEnd()
    for (const away of [false, true]) {
      await w.scroll(away)
      expect(classes(w.capsule)).not.toContain('invisible')
      expect(w.end().closest('.invisible')).toBeNull()
      expect(classes(w.words()).includes('invisible')).toBe(!away)
    }
  })

  it('opens from the end to the name and the end, at once with less motion', async () => {
    const w = await withEnd()
    const column = w.words().parentElement!
    expect(classes(column)).toContain('grid-cols-[minmax(0,0fr)]')
    expect(classes(column)).toContain('motion-reduce:transition-none')
    await w.scroll(true)
    expect(classes(column)).toContain('grid-cols-[minmax(0,1fr)]')
  })

  it('cuts the name and never the end', async () => {
    const w = await withEnd()
    expect(classes(w.words())).toContain('truncate')
    expect(classes(w.capsule)).not.toContain('truncate')
    expect(w.words().contains(w.end())).toBe(false)
    expect(classes(w.end().parentElement!)).toContain('shrink-0')
  })

  it('leaves room for what the end reaches past itself to a finger, so that a full bar does not count as too full', async () => {
    const w = await withEnd()
    expect(classes(w.capsule)).toContain('mr-1')
  })
})
