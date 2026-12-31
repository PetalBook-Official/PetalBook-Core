// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, StrictMode, useState, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
// Node's own module: the web app has no Node typings, and the test runs in Node.
// @ts-expect-error TS2591
import { readFileSync } from 'node:fs'
import { EASE, MS, ROOM } from '@/lib/motion'
import { installDomShims } from '@/testing/harness'
import { Field } from '@/components/auth/Field'
import { Button } from './button'
import { exitGhostSwitch } from './exitGhost'
import { Reveal, Steps, Swap } from './motion'

// The shared pieces of the motion, with a recorded `animate`: what moves and which way, that the page is finished under
// it from the first frame, and that nothing is left when it ends or is cut short. No test waits for real time.

interface Played {
  el: HTMLElement
  frames: Keyframe[]
  id: string
  // How far the clock of it was put.
  at?: number
  cut: boolean
  end: () => void
}
let played: Played[] = []
let less = false
// How far the page is scrolled down.
let scrolled = 0

function fakeAnimate(this: HTMLElement, frames: Keyframe[]) {
  let over: () => void
  const finished = new Promise<void>((resolve) => (over = resolve))
  const p: Played = { el: this, frames, id: '', cut: false, end: () => {} }
  const a = {
    set id(v: string) {
      p.id = v
    },
    get id() {
      return p.id
    },
    get currentTime() {
      return p.at ?? 200
    },
    set currentTime(v: number) {
      p.at = v
    },
    onfinish: null as (() => void) | null,
    effect: { getComputedTiming: () => ({ progress: 0.5 }) },
    finished,
    cancel() {
      p.cut = true
      over()
    },
    finish() {
      p.end()
    },
  }
  p.end = () => {
    over()
    a.onfinish?.()
  }
  played.push(p)
  return a
}

let root: Root | undefined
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
  scrolled = 0
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (media: string) => ({ matches: less && media.includes('reduced-motion'), media }) as MediaQueryList,
  )
  // An element has the place its `data-box` gives it, "top height", as the page stands at that moment.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const [y, h] = (this.getAttribute('data-box') ?? '0 40').split(' ').map(Number)
    const top = y - scrolled
    return { left: 0, top, width: 300, height: h, right: 300, bottom: top + h, x: 0, y: top } as DOMRect
  })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root!.unmount())
  host.remove()
  vi.restoreAllMocks()
})
const show = (ui: ReactNode) => act(async () => root!.render(ui))
const of = (at: string) => played.filter((p) => p.el.getAttribute('data-at') === at)
const copies = () => [...document.querySelectorAll<HTMLElement>('[data-motion-ghost]')]

function Card({ step, depth }: { step: string; depth: number }) {
  return (
    <Steps step={step} depth={depth} data-at="card">
      <h1 data-at="head">Sign in</h1>
      {step === 'address' && (
        <form data-at="form">
          <label data-at="label">Address</label>
          <input data-at="field" id="address" data-carry="address" data-box="80 40" autoFocus defaultValue="a@b.c" />
        </form>
      )}
      {step !== 'address' && (
        <p data-at="row" data-box="60 40" data-carry="address">
          a@b.c
        </p>
      )}
      {step !== 'address' && (
        <section data-at={step} key={step} role="group" id={step}>
          <input data-at={`${step}-field`} type="password" name="password" autoFocus key={step} />
          <iframe title="captcha" src="about:blank" width="300" height="65" />
        </section>
      )}
      <p data-at="foot" data-box={step === 'address' ? '100 20' : '160 20'}>
        Register
      </p>
    </Steps>
  )
}

describe('a step', () => {
  it('forward: what is new comes from the right, what is gone leaves to the left, what stays moves', async () => {
    await show(<Card step="address" depth={0} />)
    expect(played).toHaveLength(0)
    await show(<Card step="password" depth={1} />)
    // Already usable: the new field has the focus in the first frame.
    expect(document.activeElement).toBe(document.querySelector('[data-at="password-field"]'))
    expect(of('password')[0].frames[0]).toMatchObject({ opacity: 0, transform: 'translateX(8px)' })
    expect(of('foot')[0].frames[0]).toEqual({ transform: 'translate(0px, -60px)' })
    expect(of('head')).toHaveLength(0)
    const label = copies()[0].querySelector('[data-at="label"]')!
    expect(of('label').find((p) => p.el === label)!.frames[1]).toMatchObject({
      opacity: 0,
      transform: 'translateX(-8px)',
    })
  })

  it('back: the other way; and between two steps of one depth, no way at all', async () => {
    await show(<Card step="password" depth={1} />)
    await show(<Card step="code" depth={1} />)
    expect(of('code')[0].frames[0]).toMatchObject({ opacity: 0, transform: 'translateX(0px)' })
    await show(<Card step="address" depth={0} />)
    expect(of('label')[0].frames[0]).toMatchObject({ opacity: 0, transform: 'translateX(-8px)' })
  })

  it('one whose steps are pages of their own travels further, both ways', async () => {
    const Page = ({ n }: { n: number }) => (
      <Steps step={`${n}`} depth={n} shift={64}>
        <p key={n} data-at={`page-${n}`} data-box="0 100">
          {n}
        </p>
      </Steps>
    )
    await show(<Page n={0} />)
    await show(<Page n={1} />)
    expect(of('page-1')[0].frames[0]).toMatchObject({ opacity: 0, transform: 'translateX(64px)' })
    expect(of('page-0')[0].frames[1]).toMatchObject({ opacity: 0, transform: 'translateX(-64px)' })
    played.length = 0
    await show(<Page n={0} />)
    expect(of('page-0')[0].frames[0]).toMatchObject({ opacity: 0, transform: 'translateX(-64px)' })
    expect(of('page-1')[0].frames[1]).toMatchObject({ opacity: 0, transform: 'translateX(64px)' })
  })

  // Frames come when a test says so, each with the time since the one before.
  function byHand() {
    let now = 1000
    let due = new Map<number, FrameRequestCallback>()
    let id = 0
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => (due.set(++id, cb), id))
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((n) => void due.delete(n))
    return (...gaps: number[]) => {
      for (const gap of gaps) {
        now += gap
        const run = [...due.values()]
        due = new Map()
        run.forEach((cb) => cb(now))
      }
    }
  }

  it('on a phone the steps of a page go the whole width without a fade, and only the mark stands', async () => {
    const Page = ({ n }: { n: number }) => (
      <Steps step={`${n}`} depth={n} pages data-at="card">
        <p data-at="mark" data-carry="mark">
          mark
        </p>
        <p data-at="both">{`on ${n}`}</p>
        <p key={n} data-at={`page-${n}`}>
          {n}
        </p>
      </Steps>
    )
    await show(<Page n={0} />)
    await show(<Page n={1} />)
    expect(of('page-1')[0].frames[0]).toMatchObject({ opacity: 0, transform: 'translateX(8px)' })
    vi.mocked(window.matchMedia).mockImplementation(
      (media: string) => ({ matches: media.includes('max-width'), media }) as MediaQueryList,
    )
    const frames = byHand()
    await show(<Page n={0} />)
    played.length = 0
    await show(<Page n={1} />)
    const w = window.innerWidth
    // Until the step was drawn once, everything stands where the motion begins: the clock is not running yet.
    const next = document.querySelector<HTMLElement>('[data-at="page-1"]')!
    expect(next.style.transform).toBe(`translateX(${w}px)`)
    expect(next.style.transition).toBe('none')
    frames(60, 90)
    expect(played).toHaveLength(0)
    frames(16)
    expect(next.style.transform).toBe('')
    expect(next.style.transition).toBe('')
    expect(of('page-1')[0].frames[0]).toEqual({ transform: `translateX(${w}px)` })
    expect(of('page-0')[0].frames.map((f) => f.transform)).toEqual(['none', `translateX(${-w}px)`])
    expect(new Set(of('page-0')[0].frames.map((f) => f.opacity)).size).toBe(1)
    expect(of('mark')).toHaveLength(0)
    // What both steps have goes with its page, and the copy says what it said.
    const both = of('both').map((p) => [p.el.textContent, p.frames.at(-1)?.transform])
    expect(both).toHaveLength(2)
    expect(both).toContainEqual(['on 0', `translateX(${-w}px)`])
    const card = document.querySelector<HTMLElement>('[data-at="card"]')!
    expect(card.style.overflowX).toBe('clip')
    await act(async () => played.forEach((p) => p.end()))
    expect(card.style.overflowX).toBe('')
  })

  // The card stands in the middle of its page: half of a change of height moves all that stays.
  it('a page’s card whose height changes much goes there gently, both ways; one that changes little, as fast as any', async () => {
    const Page = ({ n, h }: { n: number; h: number }) => (
      <Steps step={`${n}`} depth={n} pages data-at="card" data-box={`0 ${h}`}>
        <p key={n} data-at={`page-${n}`}>
          {n}
        </p>
      </Steps>
    )
    const height = () => played.filter((p) => p.el.hasAttribute('data-motion-room')).at(-1)!
    const times: unknown[] = []
    const { animate } = Element.prototype
    Element.prototype.animate = function (this: HTMLElement, frames: Keyframe[], how: KeyframeAnimationOptions) {
      if (this.hasAttribute('data-motion-room')) times.push([how.duration, how.easing])
      return (fakeAnimate as (this: HTMLElement, f: Keyframe[]) => unknown).call(this, frames) as Animation
    } as typeof animate
    const frames = byHand()
    await show(<Page n={0} h={500} />)
    for (const [n, h] of [
      [1, 250],
      [0, 500],
      [1, 440],
    ] as const) {
      await show(<Page n={n} h={h} />)
      // (A calm step begins once it was drawn.)
      frames(16, 16, 16)
    }
    Element.prototype.animate = animate
    expect(height()).toBeTruthy()
    expect(times).toEqual([
      [MS.page, EASE.page],
      [MS.page, EASE.page],
      [MS.base, EASE.move],
    ])
  })

  it('an answer that comes while a page slides joins it: one way for all of it, and the page before goes on', async () => {
    const Page = ({ n, more = false }: { n: number; more?: boolean }) => (
      <Steps step={`${n}${more}`} depth={n} pages data-at="card">
        <p key={n} data-at={`page-${n}`}>
          {n}
        </p>
        {more && <p data-at="more">more</p>}
      </Steps>
    )
    vi.mocked(window.matchMedia).mockImplementation(
      (media: string) => ({ matches: media.includes('max-width'), media }) as MediaQueryList,
    )
    const frames = byHand()
    await show(<Page n={0} />)
    await show(<Page n={1} />)
    frames(16, 16)
    const left = of('page-0')[0]
    expect(left.cut).toBe(false)
    played.length = 0
    await show(<Page n={1} more />)
    // Halfway (the clock of the recorded motions stands at 200 ms), both are at the same place of the same way.
    const x = { transform: `translateX(${window.innerWidth}px)` }
    expect(of('page-1').map((p) => [p.frames[0], p.at])).toContainEqual([x, 200])
    expect(of('more').map((p) => [p.frames[0], p.at])).toEqual([[x, 200]])
    expect(left.cut).toBe(false)
    expect(copies()).toHaveLength(1)
    await act(async () => [left, ...played].forEach((p) => p.end()))
    expect(copies()).toHaveLength(0)
  })

  it('one that takes over from another begins and ends in strict mode too, which takes it out and puts it back', async () => {
    const Page = ({ n }: { n: number }) => (
      <StrictMode>
        <Steps key={n} step={`${n}`} join="strict" pages data-at="card">
          <p data-at={`page-${n}`}>{n}</p>
        </Steps>
      </StrictMode>
    )
    await show(<Page n={0} />)
    await act(async () => played.forEach((p) => p.end()))
    const frames = byHand()
    played.length = 0
    await show(<Page n={1} />)
    const next = document.querySelector<HTMLElement>('[data-at="page-1"]')!
    expect(next.style.opacity).toBe('0')
    frames(16, 16)
    expect(next.style.opacity).toBe('')
    expect(of('page-1')).toHaveLength(1)
    await act(async () => played.forEach((p) => p.end()))
    expect(copies()).toEqual([])
  })

  it('keeps the keyboard of a phone as it is until the slide is over, and gives the new field the focus then', async () => {
    vi.mocked(window.matchMedia).mockImplementation(
      (media: string) => ({ matches: media.includes('max-width'), media }) as MediaQueryList,
    )
    document.documentElement.toggleAttribute('data-keyboard', true)
    let said = ''
    const Page = ({ n }: { n: number }) => (
      <Steps step={`${n}`} depth={n} pages>
        <div key={n}>
          <Field
            label={`${n}`}
            type={n ? 'password' : 'text'}
            onInput={(e) => (said = e.currentTarget.value)}
            autoFocus
          />
        </div>
      </Steps>
    )
    const at = () => document.activeElement as HTMLInputElement
    const over = () => act(async () => played.forEach((p) => p.end()))
    try {
      await show(<Page n={0} />)
      expect(host.contains(at())).toBe(true)
      const frames = byHand()
      await show(<Page n={1} />)
      frames(16, 16)
      expect(at().dataset.keyboardKeeper).toBe('')
      expect(at().type).toBe('text')
      expect(played.length).toBeGreaterThan(0)
      await over()
      expect(host.contains(at())).toBe(true)
      expect(at().type).toBe('password')
      expect(document.querySelector('[data-keyboard-keeper]')).toBeNull()
      // What is typed during the slide is not lost.
      await show(<Page n={0} />)
      at().value = 'a'
      await act(async () => void at().dispatchEvent(new InputEvent('input', { bubbles: true })))
      expect(host.contains(at())).toBe(true)
      expect(said).toBe('a')
    } finally {
      document.documentElement.removeAttribute('data-keyboard')
    }
  })

  it('the address is one thing on both steps: it goes from the field to its row without fading', async () => {
    await show(<Card step="address" depth={0} />)
    await show(<Card step="password" depth={1} />)
    expect(of('row')[0].frames[0]).toEqual({ transform: 'translate(0px, 20px)' })
  })

  it('the copies that leave are for the eye alone: inert, no ids, names or roles, no password, no frame', async () => {
    await show(<Card step="password" depth={1} />)
    const typed = document.querySelector<HTMLInputElement>('[data-at="password-field"]')!
    typed.value = 'hunter2'
    await show(<Card step="address" depth={0} />)
    const [layer] = copies()
    expect(layer.hasAttribute('inert')).toBe(true)
    expect(layer.getAttribute('aria-hidden')).toBe('true')
    expect(layer.querySelector('[id], [name], [role], iframe, input[type="password"]')).toBeNull()
    for (const f of layer.querySelectorAll('input')) expect(f.value).not.toBe('hunter2')
    expect(document.querySelectorAll('#address')).toHaveLength(1)
  })

  it('there and back at once: one set of copies, the step asked for last, and nothing left at the end', async () => {
    await show(<Card step="address" depth={0} />)
    await show(<Card step="password" depth={1} />)
    const first = [...played]
    await show(<Card step="address" depth={0} />)
    expect(first.every((p) => p.cut)).toBe(true)
    expect(copies()).toHaveLength(1)
    expect(document.activeElement?.id).toBe('address')
    await act(async () => played.forEach((p) => p.end()))
    expect(copies()).toHaveLength(0)
    expect(document.querySelector<HTMLElement>('[data-at="card"]')!.style.overflow).toBe('')
  })

  it('a message that opens while the height moves has its room: the height is not held to one number', async () => {
    const At = ({ step, open }: { step: string; open: boolean }) => (
      <Steps step={step} data-at="card" data-box={step === 'a' ? '0 400' : '0 300'} className="flex flex-col">
        <p key={step}>{step}</p>
        <Reveal open={open}>
          <p>Wrong code</p>
        </Reveal>
      </Steps>
    )
    await show(<At step="a" open={false} />)
    await show(<At step="b" open={false} />)
    // The card itself keeps its own height. What moves is the room after its content, from the difference to nothing.
    expect(of('card')).toHaveLength(0)
    const room = document.querySelector<HTMLElement>('[data-motion-room]')!
    // By this name a sheet knows that its height is on its way already (ui/sheetHeight).
    expect(played.find((p) => p.el === room)!.id).toBe(ROOM)
    expect(played.find((p) => p.el === room)!.frames).toEqual([{ marginTop: '100px' }, { marginTop: '0px' }])
    await show(<At step="b" open />)
    expect(played.find((p) => p.el.dataset.slot === 'reveal')!.cut).toBe(false)
    // It is the last thing in the card, wherever React puts what comes later.
    expect(Number(room.style.order)).toBeGreaterThan(0)
    await act(async () => played.forEach((p) => p.end()))
    expect(document.querySelector('[data-motion-room]')).toBeNull()
  })

  it('cuts nothing off at the sides: a field as wide as the card keeps its focus ring', async () => {
    const At = ({ step }: { step: string }) => (
      <Steps step={step} data-at="card" data-box={step === 'a' ? '0 400' : '0 300'}>
        <p key={step}>{step}</p>
      </Steps>
    )
    await show(<At step="a" />)
    await show(<At step="b" />)
    const { style } = document.querySelector<HTMLElement>('[data-at="card"]')!
    expect(style.overflowY).toBe('clip')
    expect(style.overflowX).not.toBe('clip')
  })

  describe('on a page that is scrolled', () => {
    const page = document.documentElement
    const At = ({ step }: { step: string }) => (
      <Steps step={step} data-at="card" data-box={step === 'a' ? '0 600' : '0 300'}>
        {/* As the browser does while it lays out the new step. */}
        <p key={step} ref={(el) => void (el && step === 'b' && (page.scrollTop = scrolled = after))}>
          {step}
        </p>
      </Steps>
    )
    let after = 0
    const go = async (max: number) => {
      Object.defineProperty(page, 'scrollHeight', { configurable: true, value: 500 + max })
      Object.defineProperty(page, 'clientHeight', { configurable: true, value: 500 })
      await show(<At step="a" />)
      page.scrollTop = scrolled = 170
      // Scrolling moves what is on the page.
      let at = 170
      Object.defineProperty(page, 'scrollTop', {
        configurable: true,
        get: () => at,
        set: (v: number) => void (at = scrolled = v),
      })
      await show(<At step="b" />)
    }
    afterEach(() => {
      for (const k of ['scrollHeight', 'clientHeight', 'scrollTop'])
        delete (page as unknown as Record<string, unknown>)[k]
      page.scrollTop = 0
    })

    it('that gets too short, it starts from where it was and follows the height', async () => {
      after = 142
      await go(142)
      expect(page.scrollTop).toBe(170)
      expect(of('card')).toHaveLength(0)
    })

    it('that the new field scrolled, it goes there from where it was', async () => {
      after = 100
      await go(142)
      expect(page.scrollTop).toBe(100)
      expect(of('card')[0].frames[0]).toEqual({ transform: 'translateY(-70px)' })
    })
  })

  it('measures nothing while the step is the same', async () => {
    await show(<Card step="address" depth={0} />)
    vi.mocked(Element.prototype.getBoundingClientRect).mockClear()
    await show(<Card step="address" depth={0} />)
    expect(Element.prototype.getBoundingClientRect).not.toHaveBeenCalled()
  })

  it('with less motion asked for, the page changes at once: nothing plays and no copy is made', async () => {
    less = true
    await show(<Card step="address" depth={0} />)
    await show(<Card step="password" depth={1} />)
    expect(played).toHaveLength(0)
    expect(copies()).toHaveLength(0)
    expect(document.activeElement).toBe(document.querySelector('[data-at="password-field"]'))
  })
})

describe('from one page to the next', () => {
  const Page = ({ name, height }: { name: string; height: number }) => (
    <Steps join="auth" data-at={`${name}-card`} data-box={`0 ${height}`}>
      <span data-carry="mark" data-at="mark">
        mark
      </span>
      <p data-at={name}>{name}</p>
    </Steps>
  )

  it('the card goes on from the height of the one before, the mark stands, and no way is shown', async () => {
    await show(<Page key="a" name="login" height={400} />)
    played = []
    await show(<Page key="b" name="register" height={600} />)
    const room = document.querySelector('[data-motion-room]')
    expect(played.find((p) => p.el === room)!.frames).toEqual([{ marginTop: '-200px' }, { marginTop: '0px' }])
    expect(of('register')[0].frames[0]).toMatchObject({ opacity: 0, transform: 'translateX(0px)' })
    expect(of('login')).toHaveLength(1)
    expect(of('mark')).toHaveLength(0)
  })

  it('a surface that is no part of it (a dialog) neither takes over nor hands on', async () => {
    await show(<Page key="a" name="login" height={400} />)
    played = []
    await show(
      <Steps key="b" step="choose">
        <p data-at="choose">choose</p>
      </Steps>,
    )
    expect(played).toHaveLength(0)
  })
})

describe('a message that opens and closes', () => {
  const Line = ({ text }: { text: string }) => (
    <Reveal open={text !== ''}>
      <p role="alert">{text}</p>
    </Reveal>
  )
  const reveal = () => document.querySelector<HTMLElement>('[data-slot="reveal"]')

  it('is there from the first frame, and closing is gone to a screen reader at once', async () => {
    await show(<Line text="" />)
    expect(reveal()).toBeNull()
    await show(<Line text="Wrong code" />)
    expect(document.querySelector('[role="alert"]')!.textContent).toBe('Wrong code')
    expect(played[0].frames.map((f) => f.gridTemplateRows)).toEqual(['0fr', '1fr'])
    await act(async () => played[0].end())
    await show(<Line text="" />)
    expect(reveal()!.getAttribute('aria-hidden')).toBe('true')
    expect(reveal()!.hasAttribute('inert')).toBe(true)
    // Its last words, not an empty box.
    expect(reveal()!.textContent).toBe('Wrong code')
    await act(async () => played[1].end())
    expect(reveal()).toBeNull()
  })

  it('turned round halfway goes back from where it is', async () => {
    await show(<Line text="" />)
    await show(<Line text="Wrong code" />)
    await show(<Line text="" />)
    expect(played[0].cut).toBe(true)
    expect(played[1].frames.map((f) => f.gridTemplateRows)).toEqual(['0.5fr', '0fr'])
  })

  it('in a grid of one column brings its gap along: the row before gives it back', async () => {
    const Form = ({ text }: { text: string }) => (
      <div style={{ display: 'grid', gridTemplateColumns: '300px', rowGap: '12px' }}>
        <div id="before">Name</div>
        <Line text={text} />
      </div>
    )
    const gap = () => played.filter((p) => (p.el as HTMLElement).id === 'before').map((p) => p.frames)
    await show(<Form text="" />)
    await show(<Form text="Wrong code" />)
    expect(gap()).toEqual([[{ marginBottom: '-12px' }, { marginBottom: '0px' }]])
    await show(<Form text="" />)
    expect(gap()[1]?.[1]).toEqual({ marginBottom: '-12px' })
    // Closed for good, nothing holds the row before.
    const last = played.findLast((p) => p.frames.some((f) => 'gridTemplateRows' in f))!
    await act(async () => last.end())
    expect(reveal()).toBeNull()
    expect(played.findLast((p) => (p.el as HTMLElement).id === 'before')!.cut).toBe(true)
  })

  it('open from the start does not move, and with less motion it opens and closes at once', async () => {
    await show(<Line text="Wrong code" />)
    expect(played).toHaveLength(0)
    less = true
    await show(<Line text="" />)
    expect(reveal()).toBeNull()
  })
})

describe('a change in place', () => {
  it('fades in what is new, in the element that was there', async () => {
    await show(<Swap on="a">Sign in</Swap>)
    const el = host.querySelector('span')!
    await show(<Swap on="b">Register</Swap>)
    expect(host.querySelector('span')).toBe(el)
    expect(played.map((p) => p.el)).toEqual([el])
  })
})

describe('a waiting button', () => {
  it('takes no second press, says it is busy, and keeps its words', async () => {
    const pressed = vi.fn()
    function Send() {
      const [busy, setBusy] = useState(false)
      return (
        <Button busy={busy} onClick={() => (pressed(), setBusy(true))}>
          {busy ? 'Sending…' : 'Send'}
        </Button>
      )
    }
    await show(<Send />)
    const b = host.querySelector('button')!
    expect(b.hasAttribute('aria-busy')).toBe(false)
    await act(async () => b.click())
    await act(async () => b.click())
    expect(pressed).toHaveBeenCalledTimes(1)
    expect(b.getAttribute('aria-busy')).toBe('true')
    expect(b.disabled).toBe(true)
    expect(b.textContent).toBe('Sending…')
  })

  it('as wide as its words keeps them and its width: what the wait is called is only said', async () => {
    await show(<Button busy={false}>Agree</Button>)
    await show(<Button busy="Saving…">Agree</Button>)
    const b = host.querySelector('button')!
    expect(b.getAttribute('aria-busy')).toBe('true')
    expect(b.disabled).toBe(true)
    // In the room they had, seen but not read out; the other way round for the wait.
    expect(b.querySelector('[data-slot="button-words"][aria-hidden="true"]')!.textContent).toBe('Agree')
    expect(b.querySelector('.sr-only')!.textContent).toBe('Saving…')
    expect(b.querySelector('[data-slot="button-spinner"]')!.classList).toContain('absolute')
  })
})

describe('the tokens', () => {
  const css: string = readFileSync('src/motion.css', 'utf8')
  const tokens = Object.fromEntries(
    [...css.matchAll(/--transition-duration-(\w+): (\d+)ms/g)].map(([, name, ms]) => [name, Number(ms)]),
  )
  it('are the same in the stylesheet and in the script', () => {
    expect(tokens).toEqual(MS)
    for (const [name, curve] of Object.entries(EASE)) expect(css).toContain(`--ease-${name}: ${curve};`)
  })
  it('a spinner beside words that change comes with them, and one in their place waits a tenth of a second', () => {
    expect(css).toMatch(/\.pb-spinner,\s*\.pb-words-wait \{\s*--pb-wait: 100ms;/)
    expect(css).toMatch(/\[data-busy="beside"\] > \.pb-spinner \{\s*--pb-wait: 0ms;/)
  })
  it('less motion takes the movement away, not the wait before a spinner or a placeholder', () => {
    const calm = css.slice(css.indexOf('prefers-reduced-motion'))
    expect(calm).toMatch(/\.pb-spinner[^}]*animation-delay: var\(--pb-wait\) !important/)
    expect(calm).toMatch(/\.pb-late[^}]*animation-delay: var\(--pb-late, 150ms\) !important/)
  })
  it('lie between 150 and 250 ms, but for the release of a press and what is as large as a sheet or a page', () => {
    for (const [name, ms] of Object.entries(tokens)) {
      if (['press', 'grow', 'rise', 'sink', 'page'].includes(name)) continue
      expect(ms, name).toBeGreaterThanOrEqual(150)
      expect(ms, name).toBeLessThanOrEqual(250)
    }
  })
})
