// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useEffect, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Outlet, RouterProvider, useParams } from 'react-router'
import { LeaveQuestion } from '@/components/layout/LeaveQuestion'
import { Skeleton } from '@/components/ui/skeleton'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { installDomShims } from '@/testing/harness'
import { answerButton, question } from '@/testing/question'
import { backFromRoots, onItsWay, useLayer, useStepInPage } from './layers'
import { forgetPlaces, forgetTold, useNavPlaces } from './navPlaces'
import { createOrgRouter } from './orgAddress'
import { forgetBack, PICTURE_MS, STEP_MS, underPicture } from './pageBack'

// The answers to `nav.back` (docs/design/apps.md §7.6), over jsdom's own history with the app's router on it: pages whose
// content is late, layers, the settings, and a page that asks before it is left.

const PAGE = { title: 'Leave the page?', text: 'Its changes are lost.', discard: 'Leave', keep: 'Stay' }
type Result = 'arrived' | 'stayed' | 'asking'

let root: Root | undefined
let router: ReturnType<typeof createOrgRouter>
let shell: FakeShell
let setLayer: (on: boolean) => void
// How long the next page is read.
let read = 0
// How often the page was asked what it would lose.
let looked = 0
// The clock goes on by what a test says, however slow the machine is: a question is seen when it is to be.
let ahead = 0
let ticks = 0

function Shell() {
  useNavPlaces({ places: true, person: 'u', tenant: 't', space: 'a' })
  const [layer, set] = useState(false)
  useLayer(layer, () => set(false))
  useEffect(() => void (setLayer = set), [])
  return (
    <>
      <Outlet />
      {layer && <i data-layer-open="" />}
    </>
  )
}
function Content({ name }: { name: string }) {
  const [ms] = useState(read)
  const [there, set] = useState(ms === 0)
  useEffect(() => {
    if (ms === 0) return
    const timer = setTimeout(() => set(true), ms)
    return () => clearTimeout(timer)
  }, [ms])
  return <main>{there ? <p>{name}</p> : <Skeleton />}</main>
}
function Page() {
  const { name = '' } = useParams()
  return <Content key={name} name={name} />
}
const lost = () => (looked++, PAGE)
const leaves = (from: { pathname: string }, to: { pathname: string }) => from.pathname !== to.pathname
function Asks() {
  return (
    <main>
      <p>ask</p>
      <LeaveQuestion asks lost={lost} leaves={leaves} />
    </main>
  )
}
function Settings() {
  useStepInPage(true, true)
  return (
    <main data-slot="settings-dialog">
      <p>settings</p>
    </main>
  )
}

const wait = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))))
const place = () => (window.history.state as { idx?: number } | null)?.idx ?? 0
const waiting = () => document.querySelector('main [data-placeholder]') !== null
interface Answer {
  result: Result
  n?: number
}
const answers = () => shell.calls.filter((c) => c.name === 'nav.back.done').map((c) => c.payload as Answer)
const picture = () => shell.calls.findLast((c) => c.name === 'nav.page')?.payload as { index: number } | undefined
const open = (to: string, ms = 0) => {
  read = ms
  void router.navigate(to)
}
let sent = 0
// A shell's back with a finger that came down just now, or by a button.
const back = (finger = true) => shell.emit('nav.back', { ...(finger ? { began: Date.now() } : {}), n: ++sent })
const fingerDown = () =>
  window.dispatchEvent(
    Object.assign(new Event('pointerdown'), { pointerType: 'touch', isPrimary: true, pointerId: 1, clientX: 4 }),
  )
const settle = async () => {
  for (let i = 0; i < 100 && (onItsWay() || waiting() || i < 6); i++) await wait(10)
}
const reply = async (what: 'discard' | 'keep') => {
  await act(async () => answerButton(what).click())
}

async function boot(pages: string[] = [], events = ['nav.back', 'nav.back.gone']) {
  shell = installFakeShell({
    platform: 'android',
    calls: ['nav.layers', 'nav.back.state', 'nav.page', 'nav.back.done'],
    events,
  })
  window.history.replaceState(null, '', '/p/first')
  router = createOrgRouter([
    {
      element: <Shell />,
      children: [
        { path: '/p/:name', element: <Page /> },
        { path: '/ask', element: <Asks /> },
        { path: '/settings/:section', element: <Settings /> },
      ],
    },
  ])
  root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () => root!.render(<RouterProvider router={router} />))
  for (const to of pages) {
    await act(async () => open(to))
    await settle()
  }
  looked = 0
  shell.calls.length = 0
}
async function close() {
  if (root) await act(async () => root!.unmount())
  root = undefined
  router.dispose()
  shell.remove()
  forgetPlaces()
  forgetTold()
  forgetBack()
  document.body.replaceChildren()
}

beforeAll(installDomShims)
beforeEach(() => {
  read = sent = ahead = 0
  vi.spyOn(Date, 'now').mockImplementation(() => 1e12 + ahead + ++ticks / 1000)
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => setTimeout(f, 2))
  vi.stubGlobal('cancelAnimationFrame', clearTimeout)
  vi.stubGlobal('matchMedia', (q: string) => ({
    matches: /max-width|reduced-motion/.test(q),
    addEventListener() {},
    removeEventListener() {},
  }))
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return { top: 0, bottom: this.hasAttribute('data-placeholder') ? 20 : 0 } as DOMRect
  })
  window.scrollTo = (() => {}) as unknown as typeof window.scrollTo
})
afterEach(async () => {
  await close()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('back where a place begins', () => {
  const does = () => (shell.calls.findLast((c) => c.name === 'nav.back.state')?.payload as { does: string }).does
  const last = () => window.location.pathname

  it('leads to Home whatever was pressed before, and from there out of the app', async () => {
    await boot()
    const off = backFromRoots((path) =>
      path === '/p/home'
        ? null
        : path === '/p/me'
          ? () => void router.navigate('/p/home', { replace: true })
          : undefined,
    )
    for (const to of ['/p/a', '/p/me']) {
      await act(async () => open(to))
      await settle()
    }
    expect(does()).toBe('web')
    const before = place()
    await act(async () => back(false))
    await settle()
    expect([last(), place(), does()]).toEqual(['/p/home', before, 'none'])
    expect(answers()).toEqual([{ result: 'stayed', n: 1 }])
    // A page opened from there goes back to it as ever.
    await act(async () => open('/p/b'))
    await settle()
    expect(does()).toBe('shell')
    await act(async () => back())
    await settle()
    expect([last(), does()]).toEqual(['/p/home', 'none'])
    // A layer is closed first.
    await act(async () => setLayer(true))
    expect(does()).toBe('web')
    await act(async () => back(false))
    expect([last(), does()]).toEqual(['/p/home', 'none'])
    off()
  })
})

describe('every nav.back with a number has an answer of its own', () => {
  it('two pages', async () => {
    await boot(['/p/a', '/p/b'])
    await act(async () => (back(), back()))
    await settle()
    expect(place()).toBe(0)
    expect(answers()).toEqual([
      { result: 'arrived', n: 1 },
      { result: 'arrived', n: 2 },
    ])
  })

  it('a layer that has opened before the first, and the page after it', async () => {
    await boot(['/p/a'])
    await act(async () => setLayer(true))
    await act(async () => (back(false), back(false)))
    await settle()
    expect(place()).toBe(0)
    expect(answers()).toEqual([
      { result: 'stayed', n: 1 },
      { result: 'arrived', n: 2 },
    ])
  })

  it('a page that is still read, and a layer over it, in their order', async () => {
    await boot(['/p/a', '/p/b'])
    read = 80
    await act(async () => back())
    await wait(20)
    expect(waiting()).toBe(true)
    await act(async () => setLayer(true))
    await act(async () => back())
    expect(document.querySelector('[data-layer-open]')).toBeNull()
    expect(answers()).toEqual([])
    await settle()
    await wait(80)
    expect(place()).toBe(1)
    expect(answers()).toEqual([
      { result: 'arrived', n: 1 },
      { result: 'stayed', n: 2 },
    ])
  })

  it('no page before', async () => {
    await boot()
    await act(async () => back())
    expect(answers()).toEqual([{ result: 'stayed', n: 1 }])
    expect(underPicture()).toBe(false)
  })

  it('out of the settings, which opened under the finger: the page is there, and it did not stay', async () => {
    await boot(['/p/a'])
    fingerDown()
    const began = Date.now()
    await wait(5)
    await act(async () => open('/settings/profile'))
    await settle()
    await act(async () => shell.emit('nav.back', { began, n: ++sent }))
    await settle()
    expect(place()).toBe(1)
    expect(answers()).toEqual([{ result: 'arrived', n: 1 }])
  })

  it('a page to which the browser takes its time: nothing is said before', async () => {
    await boot(['/p/a'])
    const go = window.history.go.bind(window.history)
    vi.spyOn(window.history, 'go').mockImplementationOnce((by) => void setTimeout(() => go(by), 1300))
    await act(async () => back())
    await wait(1150)
    expect(answers()).toEqual([])
    await wait(300)
    await settle()
    expect(place()).toBe(0)
    expect(answers()).toEqual([{ result: 'arrived', n: 1 }])
  })

  it('a step the browser drops: it stayed, and the page that waited for it is answered too', async () => {
    await boot(['/p/a', '/p/b'])
    const go = window.history.go.bind(window.history)
    vi.spyOn(window.history, 'go')
      .mockImplementationOnce((by) => go(by))
      .mockImplementationOnce(() => {})
    await act(async () => (back(), back()))
    for (let t = 0; t < STEP_MS + 1000 && answers().length < 2; t += 50) await wait(50)
    expect(place()).toBe(1)
    expect(answers()).toEqual([
      { result: 'arrived', n: 1 },
      { result: 'stayed', n: 2 },
    ])
  }, 15_000)
})

describe('a question', () => {
  const asking = async () => {
    await boot(['/p/a', '/ask'])
    await act(async () => back())
  }

  it.each([0, 5, 60, 250])('is not answered, nor asked again, by a back %i ms after `asking`', async (ms) => {
    await asking()
    await settle0(() => answers().length === 1)
    if (ms > 5) await settle()
    ahead += ms
    await act(async () => back(ms !== 5))
    await settle()
    expect(answers()).toEqual([
      { result: 'asking', n: 1 },
      { result: 'asking', n: 2 },
    ])
    expect(question()).not.toBeNull()
    expect(looked).toBe(1)
    expect(place()).toBe(2)
    expect(underPicture()).toBe(false)
  })

  it('is answered no by a back once it has been seen, and then asked again by the next', async () => {
    await asking()
    await settle()
    ahead += 500
    await act(async () => back())
    await settle()
    expect(question()).toBeNull()
    expect(answers().at(-1)).toEqual({ result: 'stayed', n: 2 })
    await act(async () => back())
    await settle()
    expect(question()).not.toBeNull()
    expect(answers().at(-1)).toEqual({ result: 'asking', n: 3 })
  })
  const settle0 = async (is: () => boolean) => {
    for (let i = 0; i < 100 && !is(); i++) await wait(1)
  }
})

describe('the picture', () => {
  it('is held until the shell says that this one is gone, not one before', async () => {
    await boot(['/p/a', '/p/b'])
    await act(async () => back())
    await settle()
    // The answer to the first, and what the shell says of its picture, cross the second.
    await act(async () => back())
    shell.emit('nav.back.gone', { n: 1 })
    expect(underPicture()).toBe(true)
    await settle()
    expect(answers()).toHaveLength(2)
    expect(underPicture()).toBe(true)
    shell.emit('nav.back.gone', { n: 2 })
    expect(underPicture()).toBe(false)
  })

  it('has its 4 s from its own back, whatever comes after it', async () => {
    await boot(['/p/a', '/p/b'])
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    back()
    vi.advanceTimersByTime(PICTURE_MS / 2)
    setLayer(true)
    back(false)
    vi.advanceTimersByTime(PICTURE_MS / 2 - 1)
    expect(underPicture()).toBe(true)
    vi.advanceTimersByTime(1)
    expect(underPicture()).toBe(false)
  })
})

describe('a shell that sends no numbers', () => {
  it('has one answer for those that wait together, and none for a layer', async () => {
    await boot(['/p/a', '/p/b'], ['nav.back'])
    const old = () => shell.emit('nav.back', { began: Date.now() })
    await act(async () => (old(), old()))
    await settle()
    expect(answers()).toEqual([{ result: 'arrived' }])
    await act(async () => setLayer(true))
    await act(async () => old())
    await settle()
    expect(answers()).toHaveLength(1)
  })

  it('is not told that the page stayed where the second back still leaves it', async () => {
    await boot(['/p/a', '/p/b'], ['nav.back'])
    const old = () => shell.emit('nav.back', { began: Date.now() })
    read = 40
    await act(async () => (old(), setLayer(true), old(), old()))
    await settle()
    await wait(60)
    // A page, the layer, and a page.
    expect(place()).toBe(0)
    expect(answers()).toEqual([{ result: 'arrived' }])
  })
})

// (Found by longer runs, if any, go first.)
const RUNS = 60
const FOUND: number[] = []

function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Whatever comes in whatever order: every back has one answer, in the order they were sent, and it is true.
//  - `arrived`: the page is there with its content as it is said, and each is one page back, no more and no less;
//  - `asking`: a question is on the screen a moment later, once however often back came, and is still there until
//    somebody who has seen it answers;
//  - `stayed`: and nothing went back for it.
async function run(seed: number) {
  const random = rng(seed)
  const pick = <T,>(of: readonly T[]) => of[Math.floor(random() * of.length)]!
  const log: string[] = []
  const fail = (what: string): never => {
    throw new Error(`seed ${seed}: ${what}\n${log.join('\n')}\n${JSON.stringify(answers())}`)
  }
  sent = 0
  await boot()
  let opened = 0
  // A page that was agreed to be left goes back without a word.
  let agreed = 0
  let asked = 0
  let [early, moving] = ['', '']
  const push = shell.calls.push.bind(shell.calls)
  shell.calls.push = (...calls) => {
    for (const c of calls) {
      if (c.name !== 'nav.back.done') continue
      const { result, n } = c.payload as Answer
      log.push(`  ${n}: ${result}`)
      if (result === 'arrived' && (waiting() || question())) early ||= `${n} arrived too early`
      // (One that led to a page that asks now has arrived there, though the browser is on its way back to it.)
      if (result === 'arrived' && onItsWay()) moving ||= `${n} arrived on the way`
      if (result === 'asking') moving = ''
    }
    return push(...calls)
  }
  const count = (result: Result) => answers().filter((a) => a.result === result).length
  const on = () => window.location.pathname
  const still = async () => {
    for (let i = 0; i < 150; i++) {
      await wait(4)
      if (i > 3 && !onItsWay() && !waiting() && answers().length === sent) break
    }
    await wait(6)
    if (early || moving) fail(early || moving)
    const got = answers().map((a) => a.n)
    if (got.join() !== Array.from({ length: sent }, (_, i) => i + 1).join()) fail(`answers ${got}, ${sent} sent`)
    if (place() !== opened - agreed - count('arrived')) fail(`at ${place()}, ${opened} opened, ${agreed} agreed`)
    const { index = place() } = picture() ?? {}
    if (index !== place()) fail(`told of ${index}`)
    if (looked !== asked + (question() ? 1 : 0)) fail(`asked ${looked} times`)
  }
  for (let step = 0; step < 9; step++) {
    const what = pick(['open', 'open', 'open', 'ask', 'settings', 'back', 'back', 'backs', 'backs', 'layer', 'still'])
    if (question()) {
      await still()
      // Nobody has seen it yet, and then somebody has.
      const how = pick(['at once', 'keep', 'discard', 'back'] as const)
      log.push(`question: ${how}`)
      if (how === 'at once') {
        await act(async () => back(random() < 0.5))
        await still()
        if (!question()) fail('closed unseen')
        continue
      }
      ahead += 500
      asked++
      if (how === 'back') await act(async () => back(random() < 0.5))
      else {
        if (how === 'discard') agreed++
        await reply(how)
      }
      for (let i = 0; i < 50 && question(); i++) await wait(4)
      if (question()) fail('it does not go')
      await wait(20)
      if (random() < 0.5) await still()
    } else if (what === 'open' || what === 'ask' || what === 'settings') {
      // (A page that asks is left by back alone here.)
      if (on() === '/ask' || onItsWay()) continue
      opened++
      const to = what === 'open' ? `/p/${opened}` : what === 'ask' ? '/ask' : '/settings/profile'
      const ms = pick([0, 0, 15, 40])
      log.push(`open ${to} (${ms} ms)`)
      await act(async () => open(to, ms))
    } else if (what === 'layer') {
      log.push('layer')
      await act(async () => setLayer(random() < 0.7))
    } else if (what === 'still') {
      log.push('still')
      await still()
    } else {
      read = pick([0, 0, 15, 40])
      const times = what === 'backs' ? pick([2, 2, 3]) : 1
      const gap = pick([0, 0, 1, 5, 25])
      log.push(`back x${times}, ${gap} ms between (${read} ms)`)
      const layer = random() < 0.2
      if (gap === 0)
        await act(async () => {
          for (let i = 0; i < times; i++) back(random() < 0.7)
          if (layer) setLayer(true)
        })
      else
        for (let i = 0; i < times; i++) {
          await act(async () => back(random() < 0.7))
          await wait(gap)
        }
    }
    if (random() < 0.5) await wait(pick([0, 3, 12, 40]))
  }
  await still()
  await close()
}

describe('whatever comes, in whatever order', () => {
  it(`every back has one answer, and it is true (${RUNS} sequences)`, { timeout: 300_000 }, async () => {
    for (const seed of [...FOUND, ...Array.from({ length: RUNS }, (_, i) => i + 1)]) await run(seed)
  })
})
