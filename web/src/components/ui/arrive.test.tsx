// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, lazy, StrictMode, Suspense, type ComponentType, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { installDomShims } from '@/testing/harness'
import { PanelSkeleton, SectionSkeleton } from '@/components/skeletons'
import { chunk, CodeWait } from '@/lib/chunk'
import { arrive } from './arrive'
import { exitGhostSwitch } from './exitGhost'
import { Arrive, Reveal, Rows, Swap, useOpening } from './motion'
import { Skeleton } from './skeleton'

// What was waited for, and rows that come and go, with a recorded `animate`: what fades and what stands still, and that
// nothing of the content is made anew for it. No test waits for real time.

interface Played {
  el: HTMLElement
  frames: Keyframe[]
  motion: { currentTime: number; playState: string }
  cut: boolean
  end: () => void
}
let played: Played[] = []
let less = false
function fakeAnimate(this: HTMLElement, frames: Keyframe[]) {
  let over: () => void
  const finished = new Promise<void>((resolve) => (over = resolve))
  // A margin has its first value for as long as it runs, as in a browser: what is measured meanwhile sees it.
  const own = this.style.cssText
  for (const side of ['marginTop', 'marginBottom'] as const)
    if (frames[0][side] !== undefined) this.style[side] = String(frames[0][side])
  const end = () => {
    motion.playState = 'finished'
    this.style.cssText = own
    over()
  }
  const motion = { currentTime: 0, playState: 'running' }
  const p: Played = { el: this, frames, motion, cut: false, end }
  played.push(p)
  const cancel = () => {
    p.cut = true
    end()
  }
  return Object.assign(motion, { id: '', onfinish: null, effect: null, finished, cancel, finish: end })
}

let root: Root
let host: HTMLElement
beforeAll(() => {
  installDomShims()
  exitGhostSwitch.off = false
  Object.assign(Element.prototype, { animate: fakeAnimate })
})
afterAll(() => {
  exitGhostSwitch.off = true
  delete (Element.prototype as { animate?: unknown }).animate
})
beforeEach(() => {
  played = []
  less = false
  // What was typed in the test before is over.
  window.dispatchEvent(new Event('pointerdown'))
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (media: string) => ({ matches: less && media.includes('reduced-motion'), media }) as MediaQueryList,
  )
  // A column: a row (and what says so) is 40 px tall, anything else as tall as what is in it, each under the one before,
  // with the margins it is given.
  const px = (el: Element, side: 'marginTop' | 'marginBottom') => parseFloat((el as HTMLElement).style[side]) || 0
  const own = (el: Element) => [...el.children].filter((c) => !c.hasAttribute('data-motion-ghost'))
  const tall = (el: Element): number =>
    el.tagName === 'LI' || el.tagName === 'P'
      ? 40
      : Number((el as HTMLElement).dataset.tall ?? 0) ||
        own(el).reduce((sum, c) => sum + px(c, 'marginTop') + tall(c) + px(c, 'marginBottom'), 0)
  const topOf = (el: Element): number => {
    if (!el.parentElement || el === host) return 0
    const all = own(el.parentElement)
    return all
      .slice(0, all.indexOf(el))
      .reduce(
        (at, c) => at + px(c, 'marginTop') + tall(c) + px(c, 'marginBottom'),
        topOf(el.parentElement) + px(el, 'marginTop'),
      )
  }
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const [top, height] = [topOf(this) - (this.parentElement?.scrollTop ?? 0), tall(this)]
    const left = -(this.parentElement?.scrollLeft ?? 0)
    return { left, top, width: 300, height, right: left + 300, bottom: top + height, x: left, y: top } as DOMRect
  })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})
const show = (ui: ReactNode) => act(async () => root.render(ui))
// (Not the room that is handed over: that has tests of its own.)
const names = () =>
  played
    .filter((p) => p.frames[0].marginTop === undefined && p.frames[0].marginBottom === undefined)
    .map((p) => p.el.id || p.el.dataset.slot || p.el.tagName)
// A person writes in a field, or changes one that is not written in.
function change(html: string) {
  const box = document.createElement('div')
  box.innerHTML = html
  document.body.append(box)
  box.firstElementChild!.dispatchEvent(new Event('input', { bubbles: true }))
  box.remove()
}
const type = () => change('<input>')
const late = () => host.querySelector<HTMLElement>('[data-placeholder]')!.style.getPropertyValue('--pb-late')

function Answer({ data, wait = <PanelSkeleton /> }: { data?: string; wait?: ReactNode }) {
  if (!data) return wait
  return (
    <section id="answer">
      <input id="field" defaultValue={data} />
    </section>
  )
}

describe('what was waited for', () => {
  it('fades in where a shape was, though nothing tells it to', async () => {
    await show(<Answer />)
    expect(host.querySelectorAll('[data-placeholder]')).toHaveLength(1)
    expect(names()).toEqual([])
    await show(<Answer data="a" />)
    expect(names()).toEqual(['answer'])
    expect(played[0].frames[0]).toEqual({ opacity: 0 })
  })

  it('does the same for a bar alone, for words, and in strict mode', async () => {
    for (const wait of [<Skeleton key="b" />, <Arrive key="w" waiting={<p>Loading…</p>} />]) {
      played = []
      await show(<StrictMode key={wait.key}>{<Answer wait={wait} />}</StrictMode>)
      expect(names()).toEqual([])
      await show(<StrictMode key={wait.key}>{<Answer wait={wait} data="a" />}</StrictMode>)
      expect(names()).toEqual(['answer'])
    }
    played = []
    await show(<Arrive waiting={<p>Loading…</p>}>{null}</Arrive>)
    await show(
      <Arrive waiting={false}>
        <p id="words">Here</p>
      </Arrive>,
    )
    expect(names()).toEqual(['words'])
  })

  it('plays nothing for an answer that is there from the start, nor when it is read again', async () => {
    await show(<Answer data="a" />)
    const field = host.querySelector<HTMLInputElement>('#field')!
    field.focus()
    await show(<Answer data="b" />)
    expect(names()).toEqual([])
    expect(host.querySelector('#field')).toBe(field)
    expect(document.activeElement).toBe(field)
  })

  it('leaves what was there before alone', async () => {
    const page = (data?: string) => (
      <main>
        <h1 id="head">Title</h1>
        {data ? [<p id="one" key="1" />, <p id="two" key="2" />] : <Skeleton />}
        <footer id="foot" />
      </main>
    )
    await show(page())
    await show(page('a'))
    expect(names()).toEqual(['one', 'two'])
  })

  it('goes on with the same wait when one placeholder follows another', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000)
    await show(<SectionSkeleton key="chunk" />)
    now.mockReturnValue(1060)
    await show(
      <section key="page">
        <h2 id="title">Members</h2>
        <PanelSkeleton />
      </section>,
    )
    // 60 of its 150 ms are over; what came with it fades in, and the bars are not faded twice.
    expect(late()).toBe('90ms')
    expect(names()).toEqual(['title'])
  })

  it('does not take what is hidden for what was waited for: the wait goes on', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000)
    await show(<SectionSkeleton key="page" />)
    now.mockReturnValue(1060)
    // The mark of code that has not arrived, with no shape of its own.
    await show(<CodeWait key="code" />)
    expect(names()).toEqual([])
    now.mockReturnValue(1100)
    await show(<SectionSkeleton key="section" />)
    expect(late()).toBe('50ms')
  })

  it('fades the content of a bar that stands, and nothing that stands whole', async () => {
    await show(<PanelSkeleton />)
    await show(
      <header data-stands="frame">
        <b id="words">Page</b>
        <button id="bell" data-stands="all" />
      </header>,
    )
    expect(names()).toEqual(['words'])
  })

  it('works for what React.lazy waits for', async () => {
    let done: (m: { default: ComponentType }) => void
    const Late = lazy(() => new Promise<{ default: ComponentType }>((r) => (done = r)))
    await show(
      <Suspense fallback={<Skeleton />}>
        <Late />
      </Suspense>,
    )
    expect(names()).toEqual([])
    await act(async () => {
      done({ default: () => <p id="late" /> })
      await Promise.resolve()
    })
    await vi.waitFor(() => expect(host.querySelector('#late')).not.toBeNull())
    expect(names()).toEqual(['late'])
  })

  it('stays still while a person types, until they ask with Enter', async () => {
    await show(<Answer />)
    type()
    await show(<Answer data="a" />)
    expect(names()).toEqual([])
    await show(<Answer />)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    await show(<Answer data="a" />)
    expect(names()).toEqual(['answer'])
  })

  it('takes only what is written for typing, not a box that is ticked or a choice', async () => {
    for (const [html, still] of [
      ['<textarea></textarea>', true],
      ['<input type="search">', true],
      ['<div contenteditable="true"></div>', true],
      ['<input type="checkbox">', false],
      ['<input type="radio">', false],
      ['<select><option>a</option></select>', false],
    ] as const) {
      window.dispatchEvent(new Event('pointerdown'))
      await show(<Answer key={html} />)
      change(html)
      played = []
      await show(<Answer key={html} data="a" />)
      expect(names(), html).toEqual(still ? [] : ['answer'])
    }
  })

  it('is the same page without motion, and a wait that goes on still does', async () => {
    less = true
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000)
    await show(<SectionSkeleton key="chunk" />)
    now.mockReturnValue(1500)
    await show(<PanelSkeleton key="page" />)
    expect(late()).toBe('-350ms')
    await show(<Answer data="a" />)
    expect(host.querySelector('#answer')).not.toBeNull()
    expect(names()).toEqual([])
  })
})

describe('the room of a placeholder', () => {
  const rooms = () =>
    played
      .filter((p) => !p.cut)
      .flatMap((p) =>
        (['marginTop', 'marginBottom'] as const)
          .filter((side) => p.frames[0][side] !== undefined)
          .map((side) => [p.el.id || p.el.tagName, side, p.frames.map((f) => f[side])]),
      )
  const Wait = () => <Arrive waiting={<div data-tall="200">Loading…</div>} />

  it('goes over to that of the content: what is below it moves there', async () => {
    const page = (data?: number) => (
      <div>
        {data === undefined ? <Wait /> : <section id="answer" data-tall={data} />}
        <section id="below" data-tall="40" />
      </div>
    )
    for (const [height, from] of [
      [80, '120px'],
      [260, '-60px'],
    ] as const) {
      await show(<div key={height}>{page()}</div>)
      played = []
      await show(<div key={height}>{page(height)}</div>)
      expect(rooms()).toEqual([['below', 'marginTop', [from, '0px']]])
      // Nothing of it stays.
      played.forEach((p) => p.end())
      expect(host.querySelector<HTMLElement>('#below')!.style.marginTop).toBe('')
    }
  })

  it('does so too where what is below is outside of what waits, and lets a long way go', async () => {
    const page = (data?: number) => (
      <div>
        <div>{data === undefined ? <Wait /> : <section id="answer" data-tall={data} />}</div>
        <section data-tall="40" />
      </div>
    )
    await show(page())
    await show(page(120))
    expect(rooms()).toEqual([['answer', 'marginBottom', ['80px', '0px']]])
    await show(<div key="far">{page()}</div>)
    played = []
    await show(<div key="far">{page(900)}</div>)
    expect(rooms()).toEqual([])
  })

  it('is handed to a list that was empty, once: the list does not close its own', async () => {
    const page = (ids: string) => (
      <div>
        {ids === '' && <Wait />}
        <Rows>
          {[...ids].map((id) => (
            <li key={id} id={id} />
          ))}
        </Rows>
        <section id="below" data-tall="40" />
      </div>
    )
    await show(page(''))
    await show(page('ab'))
    expect(rooms()).toEqual([['below', 'marginTop', ['120px', '0px']]])
  })

  it('stays still for a person who types, and without motion', async () => {
    const page = (data?: number) => (
      <div>
        {data === undefined ? <Wait /> : <section id="answer" data-tall={data} />}
        <section id="below" data-tall="40" />
      </div>
    )
    await show(page())
    type()
    await show(page(80))
    window.dispatchEvent(new Event('pointerdown'))
    less = true
    await show(page())
    await show(page(80))
    expect(played).toEqual([])
  })
})

it('a view that becomes another in its place brings what is below it along', async () => {
  const page = (on: string, height: number) => (
    <div>
      <Swap on={on}>
        <div data-tall={height} />
      </Swap>
      <section data-tall="40" />
    </div>
  )
  await show(page('a', 100))
  await show(page('a', 90))
  expect(played).toEqual([])
  await show(page('b', 60))
  expect(played.map((p) => p.frames)).toEqual([
    [{ opacity: 0 }, {}],
    [{ marginTop: '30px' }, { marginTop: '0px' }],
  ])
})

describe('a page that is opened', () => {
  function Pages({ at, words }: { at: string; words: string }) {
    const root = useOpening<HTMLDivElement>(at)
    return (
      <div ref={root}>
        <main id={at}>{words}</main>
      </div>
    )
  }
  it('fades in though it is there at once, and not when only what it shows changes', async () => {
    await show(<Pages at="one" words="a" />)
    await show(<Pages at="one" words="b" />)
    expect(names()).toEqual([])
    await show(<Pages at="two" words="b" />)
    expect(names()).toEqual(['two'])
  })
})

describe('one surface', () => {
  function Part({ at }: { at: string }) {
    return (
      <div ref={useOpening<HTMLDivElement>(at)}>
        <p id={`in-${at}`}>{at}</p>
      </div>
    )
  }
  function Page({ at }: { at: string }) {
    return (
      <div ref={useOpening<HTMLDivElement>(at)}>
        <main id={at} key={at}>
          <Part at={at} />
        </main>
      </div>
    )
  }
  it('fades once, where a part of it and what is in it were both told to', async () => {
    await show(<Page at="one" />)
    await show(<Page at="two" />)
    const running = played.filter((p) => !p.cut)
    expect(running.map((p) => p.el.id)).toEqual(['two'])
    // The next change is another one.
    await show(<Page at="three" />)
    expect(played.filter((p) => !p.cut).map((p) => p.el.id)).toEqual(['two', 'three'])
  })

  it('fades a row once when it is told to twice before anything was seen, however long the frame takes', async () => {
    await show(<Page at="one" />)
    await show(<Page at="two" />)
    const now = performance.now()
    vi.spyOn(performance, 'now').mockReturnValue(now + 45)
    arrive([host.querySelector('#two')!])
    expect(played.map((p) => p.el.id)).toEqual(['two'])
  })

  it('gives what comes while the part around it still fades a fade of its own, and the rest goes on', async () => {
    function List({ at, data }: { at: string; data?: boolean }) {
      return (
        <div ref={useOpening<HTMLDivElement>(at)}>
          <main id={at} key={at}>
            <h1 id="name">{at}</h1>
            <div id="list">
              <p id="bar">bar</p>
              {data && <section id="answer" />}
            </div>
          </main>
        </div>
      )
    }
    await show(<List at="one" />)
    await show(<List at="two" />)
    const page = played[0]!
    expect(page.el.id).toBe('two')
    page.motion.currentTime = 80
    await show(<List at="two" data />)
    arrive([host.querySelector('#answer')!])
    expect(page.cut).toBe(true)
    expect(played.slice(1).map((p) => [p.el.id, p.motion.currentTime])).toEqual([
      ['bar', 80],
      ['name', 80],
      ['answer', 0],
    ])
    // One with a ground of its own would be there at once: it keeps its fade.
    await show(<List at="three" />)
    const next = played.at(-1)!
    expect(next.el.id).toBe('three')
    next.motion.currentTime = 80
    host.querySelector<HTMLElement>('#list')!.style.backgroundColor = 'white'
    await show(<List at="three" data />)
    arrive([host.querySelector('#answer')!])
    expect(next.cut).toBe(false)
    expect(played.at(-1)!.el.id).toBe('answer')
  })

  it('ends the fade a part of it begins with by itself, and not one that was already running', async () => {
    await show(<Page at="one" />)
    const ended: string[] = []
    const css = (id: string, currentTime: number) => {
      const target = document.createElement('p')
      target.className = 'pb-fade'
      return { animationName: 'pb-fade', currentTime, effect: { target }, finish: () => ended.push(id) }
    }
    const [fresh, old, outside] = [css('fresh', 0), css('old', 90), css('outside', 0)]
    const doc = document as unknown as { getAnimations?: () => unknown[] }
    const was = doc.getAnimations
    doc.getAnimations = () => [fresh, old, outside]
    const ref = (el: HTMLElement | null) => el?.append(fresh.effect.target, old.effect.target)
    function Fading({ at }: { at: string }) {
      return (
        <div ref={useOpening<HTMLDivElement>(at)}>
          <main key={at} ref={ref} />
        </div>
      )
    }
    await show(<Fading at="one" />)
    await show(<Fading at="two" />)
    doc.getAnimations = was
    expect(ended).toEqual(['fresh'])
  })
})

describe('code that is read when it is shown', () => {
  it('shows what waits, then the part, and draws it at once the second time', async () => {
    let done: () => void = () => {}
    const load = vi.fn(
      () =>
        new Promise<{ default: ComponentType<{ name: string }> }>(
          (r) => (done = () => r({ default: ({ name }) => <p id="part">{name}</p> })),
        ),
    )
    const Part = chunk(load)
    await show(<Part key="1" name="a" waiting={<PanelSkeleton />} />)
    expect(host.querySelector('[data-placeholder]')).not.toBeNull()
    await act(async () => done())
    expect(host.textContent).toBe('a')
    expect(names()).toEqual(['part'])
    await show(<Part key="2" name="b" waiting={<PanelSkeleton />} />)
    expect(host.textContent).toBe('b')
    expect(load).toHaveBeenCalledTimes(1)
    expect(names()).toHaveLength(1)
  })
})

describe('rows', () => {
  const list = (ids: string, still?: boolean) => (
    <Rows still={still} style={{ margin: 0 }}>
      {[...ids].map((id) => (
        <li key={id} id={id}>
          {id}
        </li>
      ))}
    </Rows>
  )
  const copies = () => [...host.querySelectorAll('[data-motion-ghost] > *')].map((el) => el.textContent)
  const moves = () =>
    played.filter((p) => p.frames[0].transform !== undefined).map((p) => [p.el.id, p.frames[0].transform])

  it('fades a new row in and moves the ones it pushes', async () => {
    await show(list('abc'))
    expect(played).toEqual([])
    await show(list('xabc'))
    expect(played.filter((p) => p.frames[0].opacity === 0).map((p) => p.el.id)).toEqual(['x'])
    expect(moves()).toEqual(['a', 'b', 'c'].map((id) => [id, 'translate(0px, -40px)']))
  })

  it('leaves a copy of a row that is gone where it was, for the eye alone, and nothing at the end', async () => {
    await show(list('abc'))
    const c = host.querySelector('#c')
    await show(list('ac'))
    expect(host.querySelector('#c')).toBe(c)
    expect(copies()).toEqual(['b'])
    const layer = host.querySelector('[data-motion-ghost]')!
    expect(layer.hasAttribute('inert') && layer.getAttribute('aria-hidden')).toBe('true')
    expect(layer.querySelector('[id]')).toBeNull()
    expect(moves()).toEqual([['c', 'translate(0px, 40px)']])
    // The end of the list follows.
    expect(played.find((p) => p.el.tagName === 'UL')?.frames[0]).toEqual({ marginBottom: '40px' })
    await act(async () => played.forEach((p) => p.end()))
    expect(copies()).toEqual([])
  })

  it('leaves the copy where it was in a list that is scrolled', async () => {
    await show(list('abc'))
    const ul = host.querySelector('ul')!
    Object.assign(ul, { scrollLeft: 70, scrollTop: 30 })
    await show(list('ab'))
    const copy = host.querySelector<HTMLElement>('[data-motion-ghost] > *')!
    expect([copy.style.left, copy.style.top]).toEqual(['0px', '80px'])
  })

  it('starts over from the finished list when it is cut short', async () => {
    await show(list('abc'))
    await show(list('ac'))
    const first = played
    played = []
    await show(list('a'))
    expect(first.every((p) => p.cut)).toBe(true)
    expect(copies()).toEqual(['c'])
  })

  it('moves one row that changed its place, and fades a list that is sorted anew or another one', async () => {
    await show(list('abcd'))
    await show(list('bcda'))
    expect(moves().map(([id]) => id)).toEqual(['b', 'c', 'd', 'a'])
    for (const next of ['dcba', 'xyz']) {
      played = []
      await show(list(next))
      expect(moves()).toEqual([])
      expect(names()).toEqual([...next])
      expect(copies()).toEqual([])
    }
  })

  it('measures nothing while its rows stay, and plays nothing when still, typed for, or without motion', async () => {
    await show(list('abc'))
    vi.mocked(Element.prototype.getBoundingClientRect).mockClear()
    await show(list('abc'))
    await show(list('ab', true))
    type()
    await show(list('b'))
    expect(Element.prototype.getBoundingClientRect).not.toHaveBeenCalled()
    window.dispatchEvent(new Event('pointerdown'))
    less = true
    await show(list('bc'))
    expect(played).toEqual([])
    expect(host.querySelectorAll('li')).toHaveLength(2)
  })

  it('keeps a table a table', async () => {
    const table = (ids: string) => (
      <table>
        <Rows as="tbody">
          {[...ids].map((id) => (
            <tr key={id} id={id} />
          ))}
        </Rows>
      </table>
    )
    await show(table('ab'))
    await show(table('b'))
    expect([...host.querySelector('tbody')!.children].map((el) => el.tagName)).toEqual(['TR'])
  })
})

it('a section that opens onto a placeholder hands over in it as well', async () => {
  await show(
    <Reveal open>
      <Answer />
    </Reveal>,
  )
  await show(
    <Reveal open>
      <Answer data="a" />
    </Reveal>,
  )
  expect(names()).toEqual(['answer'])
})

describe('a page that is opened', () => {
  const come = { from: '24px 0', still: false }
  function Pages({ page, ready }: { page: string; ready?: boolean }) {
    const root = useOpening<HTMLDivElement>(page, undefined, () => come)
    return (
      <div ref={root}>
        <header data-stands="frame" key={`bar ${page}`}>
          <p id="tools">tools</p>
        </header>
        {page === 'late' && !ready ? (
          <Skeleton key="s" />
        ) : (
          <section id={page} key={page}>
            {page === 'fixed' && <div id="over" className="fixed" style={{ position: 'fixed' }} />}
            {page === 'fixed' && <p id="text">text</p>}
          </section>
        )}
      </div>
    )
  }
  const travels = () =>
    played.filter((p) => p.frames[0].translate === '24px 0').map((p) => p.el.id || p.el.dataset.slot)
  beforeEach(() => Object.assign(come, { from: '24px 0', still: false }))

  it('travels, and what is in the bar only fades', async () => {
    await show(<Pages page="one" />)
    expect(played).toEqual([])
    await show(<Pages page="two" />)
    expect(names()).toEqual(['tools', 'two'])
    expect(travels()).toEqual(['two'])
    expect(played.find((p) => p.el.id === 'two')!.frames[0]).toEqual({ opacity: 0, translate: '24px 0' })
  })

  it('leaves in its place what is fixed to the window', async () => {
    await show(<Pages page="one" />)
    await show(<Pages page="fixed" />)
    expect(travels()).toEqual(['text'])
    expect(names()).toContain('over')
  })

  it('that waits: its content travels, and goes on with its placeholder where that was seen', async () => {
    const at = vi.spyOn(performance, 'now')
    for (const [ms, frames] of [
      // Before the placeholder shows it is the page that comes.
      [100, [[{ opacity: 0, translate: '24px 0' }, 0]]],
      // While that is on its way the content is where it is, and only fades.
      [
        210,
        [
          [{ opacity: 0 }, 0],
          [{ translate: '24px 0' }, 60],
        ],
      ],
      [400, [[{ opacity: 0 }, 0]]],
    ] as const) {
      at.mockReturnValue(10_000)
      await show(<Pages page="one" />)
      played = []
      await show(<Pages page="late" />)
      expect(travels()).toEqual(['skeleton'])
      at.mockReturnValue(10_000 + ms)
      // (It waits for 150 ms first.)
      const wait = played.find((p) => p.el.dataset.slot === 'skeleton')!.motion
      wait.currentTime = ms
      if (ms >= 350) wait.playState = 'finished'
      await show(<Pages page="late" ready />)
      expect(played.filter((p) => p.el.id === 'late').map((p) => [p.frames[0], p.motion.currentTime])).toEqual(frames)
    }
  })

  it('travels when it came before its placeholder was seen, however long it took to draw', async () => {
    const at = vi.spyOn(performance, 'now').mockReturnValue(10_000)
    await show(<Pages page="one" />)
    played = []
    await show(<Pages page="late" />)
    // The motion's clock stands still while the page is drawn.
    played.find((p) => p.el.dataset.slot === 'skeleton')!.motion.currentTime = 100
    at.mockReturnValue(10_300)
    await show(<Pages page="late" ready />)
    expect(played.filter((p) => p.el.id === 'late').map((p) => [p.frames[0], p.motion.currentTime])).toEqual([
      [{ opacity: 0, translate: '24px 0' }, 0],
    ])
  })

  it('has no part of the way of the page before it', async () => {
    const at = vi.spyOn(performance, 'now')
    for (const still of [true, false]) {
      at.mockReturnValue(10_000)
      Object.assign(come, { from: '24px 0', still: false })
      await show(<Pages page="one" />)
      await show(<Pages page="late" />)
      at.mockReturnValue(10_400)
      await show(<Pages page="late" ready />)
      // The next is level, or was drawn by the browser.
      Object.assign(come, { from: undefined, still })
      await show(<Pages page="one" />)
      played = []
      at.mockReturnValue(20_000)
      await show(<Pages page="late" />)
      at.mockReturnValue(20_100)
      await show(<Pages page="late" ready />)
      expect(travels()).toEqual([])
    }
  })

  it('travels the first time too, when its code is read', async () => {
    function Coded({ page, ready }: { page: string; ready?: boolean }) {
      const root = useOpening<HTMLDivElement>(page, undefined, () => come)
      return <div ref={root}>{ready ? <section id="read" /> : <CodeWait key={page} shape={<Skeleton />} />}</div>
    }
    const at = vi.spyOn(performance, 'now').mockReturnValue(10_000)
    await show(<Coded page="one" ready />)
    await show(<Coded page="two" />)
    expect(travels()).toEqual(['skeleton'])
    at.mockReturnValue(10_050)
    await show(<Coded page="two" ready />)
    expect(travels()).toEqual(['skeleton', 'read'])
  })

  it('takes along what stands in the page, and what comes while it is on its way, in step', async () => {
    function List({ page, rows }: { page: string; rows?: boolean }) {
      const root = useOpening<HTMLDivElement>(page, undefined, () => come)
      return (
        <div ref={root}>
          <header data-stands="frame" key={`bar ${page}`}>
            <p id="back" data-stands="all" />
          </header>
          <div key={page}>
            <h1 id="name">{page}</h1>
            <div id="views" data-stands="all" />
            {rows ? <ul id="rows" /> : <Skeleton />}
          </div>
        </div>
      )
    }
    await show(<List page="one" rows />)
    await show(<List page="two" />)
    expect(travels()).toEqual(['name', 'views', 'skeleton'])
    // What stood does not fade as well.
    expect(played.filter((p) => p.frames[0].opacity === 0).map((p) => p.el.id)).toEqual(['name'])
    played.find((p) => p.el.id === 'name')!.motion.currentTime = 80
    await show(<List page="two" rows />)
    const rows = played.filter((p) => p.el.id === 'rows')
    expect(rows.map((p) => [p.frames[0], p.motion.currentTime])).toEqual([
      [{ opacity: 0 }, 0],
      [{ translate: '24px 0' }, 80],
    ])
  })

  it('has no motion where the browser has drawn it, nor with less motion', async () => {
    await show(<Pages page="one" />)
    come.still = true
    await show(<Pages page="two" />)
    come.still = false
    less = true
    await show(<Pages page="one" />)
    expect(played).toEqual([])
  })
})
