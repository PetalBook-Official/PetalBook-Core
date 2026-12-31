// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useEffect, useState, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { installDomShims } from '@/testing/harness'
import { PanelSkeleton } from '@/components/skeletons'
import { arrive } from './arrive'
import { dropCover, useHoldCover } from './cover'
import { Crossover } from './motion'

// Between the app and the administration: a copy of the page that was left fades off the finished new one.

interface Run {
  el: Element
  frames: Keyframe[]
  cut: boolean
  end: () => void
}
let runs: Run[] = []
let root: Root
let host: HTMLElement
let less = false
let phone = false
const media = window.matchMedia

beforeAll(() => {
  installDomShims()
  exitGhostSwitch.off = false
  Object.assign(Element.prototype, {
    animate(this: Element, frames: Keyframe[]) {
      const run: Run = { el: this, frames, cut: false, end: () => a.onfinish?.() }
      const a = {
        onfinish: null as (() => void) | null,
        currentTime: 0,
        playState: 'running',
        cancel: () => void (run.cut = true),
      }
      runs.push(run)
      return a
    },
  })
})
afterAll(() => {
  exitGhostSwitch.off = true
  delete (Element.prototype as { animate?: unknown }).animate
})
beforeEach(() => {
  vi.useFakeTimers()
  runs = []
  less = false
  phone = false
  window.matchMedia = ((q: string) => ({
    matches: q.includes('reduce') ? less : phone && q.includes('767'),
  })) as unknown as typeof media
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  dropCover()
  await act(async () => root.unmount())
  document.body.innerHTML = ''
  window.matchMedia = media
  vi.useRealTimers()
})

let go: (realm: string) => void
let hold: (on: boolean) => void
let read: (on: boolean) => void
function Wait() {
  useHoldCover(true)
  return null
}
function Frame({ filler = 0 }: { filler?: number }) {
  const [realm, setRealm] = useState('app')
  const [waiting, setWaiting] = useState(false)
  // Whether the page's data is being read.
  const [reading, setReading] = useState(false)
  const [wrapper, setWrapper] = useState<HTMLElement | null>(null)
  const [main, setMain] = useState<HTMLElement | null>(null)
  useEffect(() => {
    go = setRealm
    hold = setWaiting
    read = setReading
  }, [])
  return (
    <div ref={setWrapper} data-wrapper="">
      <Crossover realm={realm} root={wrapper} main={main}>
        <div id="side">{realm === 'app' && <button id="leaving">in the app</button>}</div>
        <main ref={setMain} data-slot="sidebar-inset" tabIndex={-1}>
          <p data-page="">{realm}</p>
          {Array.from({ length: filler }, (_, i) => (
            <i key={i} />
          ))}
          {waiting && <Wait />}
          <div>{reading ? <PanelSkeleton /> : <section data-answer="">{realm}</section>}</div>
        </main>
        <nav data-slot="bottom-bar">bar</nav>
      </Crossover>
    </div>
  )
}
const show = (ui: ReactNode) => act(async () => root.render(ui))
const move = (realm: string) => act(async () => go(realm))
const pass = (ms: number) => act(async () => vi.advanceTimersByTime(ms))
const covers = () => [...document.querySelectorAll<HTMLElement>('body > [data-motion-ghost]')]
const main = () => host.querySelector('main')!
const moves = (el: Element) => runs.filter((r) => r.el === el && r.frames.some((f) => 'transform' in f))
const copiedMain = () => covers()[0]!.querySelector('[data-slot="sidebar-inset"]')!

describe('a crossing', () => {
  it('lays one inert copy of the page left over the new one, without ids or the bottom bar, and fades it', async () => {
    await show(<Frame />)
    await move('admin')
    expect(covers()).toHaveLength(1)
    const c = covers()[0]!
    expect(c.hasAttribute('inert')).toBe(true)
    expect(c.getAttribute('aria-hidden')).toBe('true')
    expect(c.style.zIndex).toBe('45')
    expect(c.querySelector('[id]')).toBeNull()
    expect(c.querySelector('[data-slot="bottom-bar"]')).toBeNull()
    expect(c.querySelector('[data-page]')!.textContent).toBe('app')
    // The new page is complete underneath from the first frame.
    expect(main().textContent).toContain('admin')
    const fade = runs.find((r) => r.el === c)!
    expect(fade.frames).toEqual([{ opacity: 1 }, { opacity: 0 }])
    fade.end()
    expect(covers()).toHaveLength(0)
  })

  it('brings the administration’s page from the right, and takes it away to the right', async () => {
    await show(<Frame />)
    await move('admin')
    expect(moves(main())).toHaveLength(1)
    expect(moves(main())[0]!.frames[0]).toEqual({ transform: 'translateX(8px)' })
    runs.forEach((r) => r.end())
    runs = []
    await move('app')
    // The app's page does not travel: it stands where it was left.
    expect(moves(main())).toHaveLength(0)
    const left = moves(copiedMain())
    expect(left).toHaveLength(1)
    expect(left[0]!.frames.at(-1)).toEqual({ transform: 'translateX(8px)' })
  })

  it('is no motion of its own on a phone, where the page slides: the focus goes to the page all the same', async () => {
    phone = true
    await show(<Frame />)
    host.querySelector<HTMLElement>('#leaving')!.focus()
    await move('admin')
    await move('admin:acme')
    await move('app')
    expect(covers()).toHaveLength(0)
    expect(runs).toHaveLength(0)
    expect(document.activeElement).toBe(main())
  })

  it('has no direction between two scopes', async () => {
    await show(<Frame />)
    await move('admin')
    runs.forEach((r) => r.end())
    runs = []
    await move('admin:acme')
    expect(covers()).toHaveLength(1)
    expect(runs.filter((r) => r.frames.some((f) => 'transform' in f))).toHaveLength(0)
  })

  it('is the only motion: nothing under the copy fades in as well, and what comes later does', async () => {
    await show(<Frame />)
    await act(async () => {
      go('admin')
      hold(true)
    })
    const page = host.querySelector('[data-page]')!
    runs = []
    arrive([page])
    expect(runs).toHaveLength(0)
    await act(async () => hold(false))
    await pass(300)
    dropCover()
    runs = []
    await pass(100)
    arrive([page])
    expect(runs.map((r) => [r.el, r.frames[0]])).toEqual([[page, { opacity: 0 }]])
  })

  it('stays in full while the content of the page is still read, and goes once, off the finished page', async () => {
    await show(<Frame />)
    await act(async () => {
      go('admin')
      read(true)
    })
    const c = covers()[0]!
    await pass(200)
    expect(c.style.opacity).not.toBe('0')
    runs = []
    await act(async () => read(false))
    expect(c.style.opacity).toBe('0')
    // The copy (and the page's way in) is all that moves: the content is there under it.
    expect(runs.filter((r) => 'opacity' in r.frames[0]!).map((r) => r.el)).toEqual([c])
  })

  it('fades to what waits when that takes longer, and makes way for the content as it comes', async () => {
    await show(<Frame />)
    await act(async () => {
      go('admin')
      read(true)
    })
    const c = covers()[0]!
    const wait = host.querySelector<HTMLElement>('[data-placeholder]')!
    expect(wait.style.getPropertyValue('--pb-late')).toBe('')
    await pass(250)
    expect(c.style.opacity).toBe('0')
    // Not bare ground: the placeholder shows without its delay.
    expect(wait.style.getPropertyValue('--pb-late')).toBe('0ms')
    await pass(100)
    const first = runs.find((r) => r.el === c)!
    c.style.opacity = '0.4'
    runs = []
    await act(async () => read(false))
    // The copy goes on from where it is, for as long as the content comes in.
    expect(first.cut).toBe(true)
    const answer = host.querySelector('[data-answer]')!
    expect(runs.map((r) => [r.el, r.frames[0]])).toEqual([
      [answer, { opacity: 0 }],
      [c, { opacity: 0.4 }],
    ])
    // Once: the next answer does not hold it up again.
    await act(async () => read(true))
    // What waits from now on shows at once too.
    expect(host.querySelector<HTMLElement>('[data-placeholder]')!.style.getPropertyValue('--pb-late')).toBe('0ms')
    runs = []
    await act(async () => read(false))
    expect(runs.some((r) => r.el === c)).toBe(false)
  })

  it('leaves nothing when two changes come at once', async () => {
    await show(<Frame />)
    await move('admin')
    await move('app')
    expect(covers()).toHaveLength(1)
    runs.forEach((r) => r.end())
    expect(covers()).toHaveLength(0)
  })

  it('keeps the first copy while something waits under it, a redirect too, no longer than 250 ms', async () => {
    await show(<Frame />)
    await act(async () => {
      go('admin')
      hold(true)
    })
    const first = covers()[0]!
    await move('admin:acme')
    expect(covers()).toEqual([first])
    expect(first.querySelector('[data-page]')!.textContent).toBe('app')
    expect(first.style.opacity).not.toBe('0')
    await pass(249)
    expect(first.style.opacity).not.toBe('0')
    await pass(1)
    expect(first.style.opacity).toBe('0')
  })

  it('makes no copy of a very large page, which fades in instead', async () => {
    await show(<Frame filler={2600} />)
    await move('admin')
    expect(covers()).toHaveLength(0)
    expect(main().classList).toContain('pb-fade')
  })

  it('records nothing with less motion', async () => {
    less = true
    await show(<Frame />)
    await move('admin')
    expect(covers()).toHaveLength(0)
    expect(runs).toHaveLength(0)
    expect(main().classList).not.toContain('pb-fade')
    // The focus goes where it would.
    expect(document.activeElement).toBe(main())
  })

  it('puts the focus on the page in the first frame when what had it is gone, and leaves it where it is not', async () => {
    await show(<Frame />)
    host.querySelector<HTMLElement>('#leaving')!.focus()
    await move('admin')
    expect(document.activeElement).toBe(main())
    const bar = host.querySelector<HTMLElement>('[data-slot="bottom-bar"]')!
    bar.tabIndex = 0
    bar.focus()
    await move('app')
    expect(document.activeElement).toBe(bar)
  })
})
