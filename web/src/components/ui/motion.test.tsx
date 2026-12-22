// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useState, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
// Node's own module: the web app has no Node typings, and the test runs in Node.
// @ts-expect-error TS2591
import { readFileSync } from 'node:fs'
import { EASE, MS } from '@/lib/motion'
import { installDomShims } from '@/testing/harness'
import { Button } from './button'
import { exitGhostSwitch } from './exitGhost'
import { Reveal, Steps, Swap } from './motion'

// The shared pieces of the motion, with a recorded `animate`: what moves and which way, that the page is finished under
// it from the first frame, and that nothing is left when it ends or is cut short. No test waits for real time.

interface Played {
  el: HTMLElement
  frames: Keyframe[]
  id: string
  cut: boolean
  end: () => void
}
let played: Played[] = []
let less = false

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
  vi.spyOn(window, 'matchMedia').mockImplementation(
    (media: string) => ({ matches: less && media.includes('reduced-motion'), media }) as MediaQueryList,
  )
  // An element has the place its `data-box` gives it, "top height", as the page stands at that moment.
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const [y, h] = (this.getAttribute('data-box') ?? '0 40').split(' ').map(Number)
    return { left: 0, top: y, width: 300, height: h, right: 300, bottom: y + h, x: 0, y } as DOMRect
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
          <input
            data-at="field"
            id="address"
            data-carry="address"
            data-box="80 40"
            data-ghost-text=""
            autoFocus
            defaultValue="a@b.c"
          />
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
    expect(of('register-card')[0].frames).toEqual([{ height: '400px' }, { height: '600px' }])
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
  it('lie between 150 and 250 ms, but for the release of a press', () => {
    for (const [name, ms] of Object.entries(tokens)) {
      if (name === 'press') continue
      expect(ms, name).toBeGreaterThanOrEqual(150)
      expect(ms, name).toBeLessThanOrEqual(250)
    }
  })
})
