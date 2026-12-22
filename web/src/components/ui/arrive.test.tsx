// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, lazy, StrictMode, Suspense, type ComponentType, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { installDomShims } from '@/testing/harness'
import { PanelSkeleton, SectionSkeleton } from '@/components/skeletons'
import { chunk } from '@/lib/chunk'
import { exitGhostSwitch } from './exitGhost'
import { Arrive, Reveal, Rows, useOpening } from './motion'
import { Skeleton } from './skeleton'

// What was waited for, and rows that come and go, with a recorded `animate`: what fades and what stands still, and that
// nothing of the content is made anew for it. No test waits for real time.

interface Played {
  el: HTMLElement
  frames: Keyframe[]
  cut: boolean
  end: () => void
}
let played: Played[] = []
let less = false
function fakeAnimate(this: HTMLElement, frames: Keyframe[]) {
  let over: () => void
  const finished = new Promise<void>((resolve) => (over = resolve))
  const p: Played = { el: this, frames, cut: false, end: () => over() }
  played.push(p)
  const cancel = () => {
    p.cut = true
    over()
  }
  return { id: '', onfinish: null, effect: null, finished, cancel, finish: () => over() }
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
  // A row is 40 px tall, at its place in the list; a list is as tall as its rows.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const row = this.tagName === 'LI'
    const all = row ? [...this.parentElement!.children] : [...this.children]
    const own = all.filter((el) => !el.hasAttribute('data-motion-ghost'))
    const top = row ? own.indexOf(this) * 40 : 0
    const height = row ? 40 : own.length * 40
    return { left: 0, top, width: 300, height, right: 300, bottom: top + height, x: 0, y: top } as DOMRect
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
const names = () => played.map((p) => p.el.id || p.el.dataset.slot || p.el.tagName)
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
    window.dispatchEvent(new Event('input'))
    await show(<Answer data="a" />)
    expect(names()).toEqual([])
    await show(<Answer />)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    await show(<Answer data="a" />)
    expect(names()).toEqual(['answer'])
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
    expect(played).toHaveLength(1)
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
    window.dispatchEvent(new Event('input'))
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
