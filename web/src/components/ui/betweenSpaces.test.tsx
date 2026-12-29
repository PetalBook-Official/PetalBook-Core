// @vitest-environment jsdom
import { act, useEffect, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, useLocation, useNavigate } from 'react-router'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { SpaceCrossing } from '@/components/layout/SpaceCrossing'
import { PanelSkeleton } from '@/components/skeletons'
import { EASE, MS } from '@/lib/motion'
import { installDomShims } from '@/testing/harness'
import { dropCover } from './cover'
import { BetweenSpaces, Crossover, useOpening } from './motion'

// From one space to another: a copy of the page that was left fades off the finished new one, whose content comes from a
// little below, and a menu that is closing meanwhile goes on.

interface Run {
  el: Element
  frames: Keyframe[]
  ms: number
  ease: string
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
    animate(this: Element, frames: Keyframe[], how: KeyframeAnimationOptions) {
      const a = { onfinish: null as (() => void) | null, currentTime: 0, playState: 'running', cancel: () => {} }
      runs.push({ el: this, frames, ms: Number(how.duration), ease: how.easing!, end: () => a.onfinish?.() })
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
  phone = true
  window.matchMedia = ((q: string) => ({
    matches: q.includes('reduce') ? less : phone && q.includes('767'),
    addEventListener: () => {},
    removeEventListener: () => {},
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

let go: (place: string | null, org?: string) => void
let read: (on: boolean) => void
function Page({ place }: { place: string | null }) {
  const [frame, setFrame] = useState<HTMLElement | null>(null)
  const [reading, setReading] = useState(false)
  const opening = useOpening<HTMLDivElement>(place ?? '')
  useEffect(() => {
    read = setReading
  }, [])
  return (
    <div data-slot="sidebar-wrapper" ref={setFrame}>
      <Crossover realm="app" root={frame} main={null}>
        <aside>{place}</aside>
        <main>
          <div ref={opening} style={{ display: 'contents' }}>
            <header data-stands="frame">
              <button data-capsule="">{place}</button>
            </header>
            <div data-home="">{reading || place === '' ? <PanelSkeleton /> : <p>{place}</p>}</div>
          </div>
        </main>
        <nav data-slot="bottom-bar">bar</nav>
      </Crossover>
    </div>
  )
}
function App() {
  const [at, setAt] = useState<{ place: string | null; org: string }>({ place: 'A', org: 'acme' })
  useEffect(() => {
    go = (place, org) => setAt((was) => ({ place, org: org ?? was.org }))
  }, [])
  return (
    <BetweenSpaces place={at.place}>
      <Page key={at.org} place={at.place} />
    </BetweenSpaces>
  )
}
const start = () => act(async () => root.render(<App />))
const move = (place: string | null, org?: string) => act(async () => go(place, org))
const pass = (ms: number) => act(async () => vi.advanceTimersByTime(ms))
const covers = () => [...document.querySelectorAll<HTMLElement>('body > [data-motion-ghost]')]
const q = (s: string) => host.querySelector<HTMLElement>(s)!

describe('from one space to another', () => {
  it('fades a copy of the one left off the finished new one, and its content comes from below the bar', async () => {
    await start()
    await move('B')
    const [copy] = covers()
    expect(covers()).toHaveLength(1)
    expect(copy!.hasAttribute('inert')).toBe(true)
    expect(copy!.querySelector('[data-capsule]')!.textContent).toBe('A')
    expect(copy!.querySelector('aside')!.textContent).toBe('A')
    expect(copy!.querySelector('[data-slot="bottom-bar"]')).toBeNull()
    // The new one is complete and to be used in the first frame.
    expect(q('[data-capsule]').textContent).toBe('B')
    expect(q('aside').textContent).toBe('B')
    // The content and the copy, in one time: nothing under the copy fades in, and the bar does not move.
    expect(runs.map((r) => [r.el, r.frames[0], r.ms, r.ease])).toEqual([
      [q('[data-home]'), { transform: 'translateY(8px)' }, MS.page, EASE.page],
      [copy, { opacity: 1 }, MS.page, EASE.page],
    ])
    runs.forEach((r) => r.end())
    expect(covers()).toHaveLength(0)
    expect(host.querySelector('[style*="opacity"], [style*="transform"]')).toBeNull()
  })

  it('takes no longer than any page does on a wide window', async () => {
    phone = false
    await start()
    await move('B')
    expect(runs.map((r) => r.ms)).toEqual([MS.base, MS.base])
  })

  it('keeps the copy while another organization takes the whole frame down, up to the home it leads to', async () => {
    await start()
    await move('', 'home')
    const [copy] = covers()
    expect(copy!.style.opacity).not.toBe('0')
    // The whole app is read anew there: as long as after the sign-in.
    await pass(499)
    expect(runs).toHaveLength(0)
    await move('C')
    expect(covers()).toEqual([copy])
    expect(copy!.querySelector('[data-capsule]')!.textContent).toBe('A')
    expect(copy!.style.opacity).toBe('0')
    expect(q('[data-home]').textContent).toBe('C')
    runs.forEach((r) => r.end())
    expect(covers()).toHaveLength(0)
  })

  it('waits for what the new one reads, for 250 ms at most', async () => {
    await start()
    await act(async () => {
      go('B')
      read(true)
    })
    await pass(249)
    expect(runs).toHaveLength(0)
    await pass(1)
    expect(runs.some((r) => r.el === covers()[0])).toBe(true)
  })

  it('leaves nothing when two are chosen in quick succession', async () => {
    await start()
    await move('B')
    await move('A')
    expect(covers()).toHaveLength(1)
    expect(covers()[0]!.querySelector('[data-capsule]')!.textContent).toBe('B')
    runs.forEach((r) => r.end())
    expect(covers()).toHaveLength(0)
    expect(q('[data-home]').textContent).toBe('A')
  })

  it('is not for a page of no space, nor with less motion', async () => {
    await start()
    await move(null)
    expect(covers()).toHaveLength(0)
    await move('A')
    expect(covers()).toHaveLength(0)
    less = true
    runs = []
    await move('B')
    expect(covers()).toHaveLength(0)
    expect(runs).toHaveLength(0)
  })
})

describe('where the app is', () => {
  it('is told by the address of the page', async () => {
    let to: (path: string) => void = () => {}
    function Shell() {
      const navigate = useNavigate()
      const { pathname } = useLocation()
      useEffect(() => {
        to = (path) => void navigate(path)
      }, [navigate])
      return (
        <div data-slot="sidebar-wrapper">
          <main>{pathname}</main>
        </div>
      )
    }
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={['/s/A']}>
          <SpaceCrossing>
            <Shell />
          </SpaceCrossing>
        </MemoryRouter>,
      ),
    )
    // Within a space, and over it in the settings: the same place.
    for (const path of ['/s/A/recent', '/settings/profile', '/s/A']) await act(async () => to(path))
    expect(covers()).toHaveLength(0)
    await act(async () => to('/s/B'))
    expect(covers()[0]!.textContent).toBe('/s/A')
  })
})

describe('a menu that is closing as its page goes', () => {
  it('leaves a copy that goes on from there', async () => {
    let gone: () => void = () => {}
    let close: () => void = () => {}
    function Menu() {
      const [open, setOpen] = useState(true)
      useEffect(() => {
        close = () => setOpen(false)
      }, [])
      return (
        <DropdownMenu open={open} onOpenChange={setOpen}>
          <DropdownMenuTrigger>open</DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem>One</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )
    }
    function Host() {
      const [on, setOn] = useState(true)
      useEffect(() => {
        gone = () => setOn(false)
      }, [])
      return on && <Menu />
    }
    // It takes a while to go, and is 60 ms on its way.
    const going = { currentTime: 60, playState: 'running', finished: new Promise(() => {}) }
    Object.assign(Element.prototype, { getAnimations: () => [going] })
    try {
      await act(async () => root.render(<Host />))
      const popup = () => document.querySelector<HTMLElement>('[data-slot="dropdown-menu-content"]')
      await act(async () => close())
      expect(popup()!.hasAttribute('data-closed')).toBe(true)
      await act(async () => gone())
      const copy = document.querySelector<HTMLElement>('body > [data-exit-ghost]')!
      expect(copy.contains(popup())).toBe(true)
      expect(copy.hasAttribute('inert')).toBe(true)
      expect(popup()!.style.animationDelay).toBe('-60ms')
      await pass(250)
      expect(popup()).toBeNull()
    } finally {
      delete (Element.prototype as { getAnimations?: unknown }).getAnimations
    }
  })
})
