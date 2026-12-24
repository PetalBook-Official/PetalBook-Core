// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { act, useEffect, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createBrowserRouter, Outlet, RouterProvider, useLocation } from 'react-router'
import { Skeleton } from '@/components/ui/skeleton'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { throughLayers } from './layers'
import { forgetPlaces, forgetTold, isRestoring, useNavPlaces } from './navPlaces'
import { forgetBack, underPicture } from './pageBack'

// Random sequences of what can happen to a page and its scroll, over the browser's own history and a made-up layout. The
// layout does what a browser does by itself: it clamps the scroll as soon as anything measures a page that got shorter,
// keeps the first thing in view in its place where something above it grows (scroll anchoring), and tells of a scroll, and
// of another size, at the next frame only. Pages come with a placeholder, and grow and shrink late, at random times.
//  (a) once somebody has scrolled a page, the app does not move it: only the browser does;
//  (b) a page that is come back to ends where it was left, unless somebody scrolled it meanwhile;
//  (c) every `nav.back` with a finger that is for a page has one answer (two before it share it), and no other is sent.

const RUNS = 100
// Found by longer runs: a page that is opened under the picture of a shell; a page shorter than the window.
const FOUND = [1710, 5415]
const STEPS = 14
const VIEW = 768
const WAIT = 1100
const FRAME = 16

function rng(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// The page on the screen: what is above the part that grows, and all of it.
const page = { above: 0, height: WAIT, ready: false }
let y = 0
let laid = { above: 0, height: 0 }
let moved = false
let sized: Set<() => void>
let frames: (() => void)[] = []
// Who moves it: set by whatever the test does as the person.
let byApp = 0
// How far the browser has moved it with what is in view, since it came.
let anchored = 0

const style = () => [document.documentElement.style, document.body.style] as const
const full = () => Math.max(page.height, parseFloat(style()[0].minHeight) || 0)
const set = (to: number) => {
  const next = Math.max(0, Math.min(to, full() - VIEW))
  if (next !== y) moved = true
  y = next
}
function layout() {
  const off = style().some((s) => s.overflowAnchor === 'none')
  const grown = page.above - laid.above
  laid = { ...page, height: full() }
  if (grown !== 0 && !off && y > 200) {
    anchored += grown
    set(y + grown)
  }
  set(y)
}
let bodyHeight = 0
async function frame() {
  await act(async () => {
    vi.advanceTimersByTime(FRAME)
    layout()
    if (moved) {
      moved = false
      window.dispatchEvent(new Event('scroll'))
    }
    const due = frames
    frames = []
    due.forEach((f) => f())
    layout()
    if (bodyHeight !== page.height) {
      bodyHeight = page.height
      sized.forEach((f) => f())
    }
  })
}
// What each path has: how long it is, and how long it is read.
let read = 0
const LONG: Record<string, number> = { list: 2600, doc: 9000, other: 5200 }
function Page() {
  const { pathname } = useLocation()
  return <Reads key={pathname} name={pathname.split('/').at(-1)!} />
}
function Reads({ name }: { name: string }) {
  const [ms] = useState(read)
  const [content, set] = useState(ms === 0)
  useState(() => Object.assign(page, { above: 0, height: content ? LONG[name] : WAIT, ready: content }))
  useEffect(() => {
    if (ms === 0) return
    const timer = setTimeout(() => {
      // A commit is measured while it is under way: half of the page is not there yet.
      const { height } = page
      page.height = 300
      layout()
      page.height = height
      set(true)
      Object.assign(page, { above: 0, height: LONG[name], ready: true })
    }, ms)
    return () => clearTimeout(timer)
  }, [name, ms])
  return content ? <p>{name}</p> : <Skeleton />
}
function Shell() {
  useNavPlaces({ places: true, person: 'u', tenant: 't', space: 'a' })
  return <Outlet />
}

let root: Root | undefined
let router: ReturnType<typeof createBrowserRouter> | undefined
let shell: FakeShell | undefined

async function load() {
  await act(async () => root?.unmount())
  router?.dispose()
  forgetPlaces()
  forgetTold()
  forgetBack()
  y = 0
  frames = []
  throughLayers(window)
  router = createBrowserRouter([{ element: <Shell />, children: [{ path: '*', element: <Page /> }] }])
  root = createRoot(document.body.appendChild(document.createElement('div')))
  await act(async () => root!.render(<RouterProvider router={router!} />))
}

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
afterEach(async () => {
  await act(async () => root?.unmount())
  root = undefined
  router?.dispose()
  router = undefined
  shell?.remove()
  shell = undefined
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.replaceChildren()
  window.history.replaceState(null, '', '/')
})

function install() {
  sized = new Set()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => frames.push(f))
  vi.stubGlobal('cancelAnimationFrame', () => {})
  vi.stubGlobal(
    'ResizeObserver',
    class {
      fn: () => void
      constructor(fn: () => void) {
        this.fn = fn
      }
      observe() {
        sized.add(this.fn)
      }
      disconnect() {
        sized.delete(this.fn)
      }
    },
  )
  Object.defineProperty(window, 'scrollY', { configurable: true, get: () => (layout(), y) })
  vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockImplementation(() => (layout(), full()))
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    layout()
    return (
      this.hasAttribute('data-placeholder') ? { top: -y, bottom: WAIT - y, height: WAIT } : { top: 0, bottom: 0 }
    ) as DOMRect
  })
  window.scrollTo = ((o: { top: number }) => {
    layout()
    const was = y
    set(o.top)
    if (y !== was) byApp++
  }) as typeof window.scrollTo
}

const realTimeout = globalThis.setTimeout
// The step in the history the browser takes, and the page that comes of it.
async function stepped(go: () => void, nowhere: () => void) {
  await act(async () => {
    let come = false
    const said = () => void (come = true)
    window.addEventListener('popstate', said)
    go()
    // (The history takes its steps in a task of its own.)
    for (let i = 0; i < 20 && !come; i++) {
      await new Promise((r) => realTimeout(r, 1))
    }
    window.removeEventListener('popstate', said)
    if (!come) nowhere()
  })
}

interface Entry {
  at: string
  left?: number
}

async function run(seed: number, withShell: boolean) {
  const random = rng(seed)
  const pick = <T,>(of: readonly T[]) => of[Math.floor(random() * of.length)]!
  const log: string[] = []
  install()
  window.history.replaceState(null, '', '/s/a/list')
  if (withShell)
    shell = installFakeShell({
      platform: 'android',
      calls: ['nav.layers', 'nav.back.state', 'nav.page', 'nav.back.done'],
      events: ['nav.back'],
    })
  read = 0
  await load()
  const entries: Entry[] = [{ at: '/s/a/list' }]
  let at = 0
  // What the page that is on is to come to; undefined where the browser places it.
  let want: number | undefined
  // Somebody has scrolled it since it came; the app has not moved it since then.
  let theirs = false
  let steady = true
  const fail = (what: string): never => {
    throw new Error(`seed ${seed}${withShell ? ' with a shell' : ''}: ${what}\n${log.join('\n')}`)
  }
  const none = () => fail('no step in the history')
  const looked = () => {
    if (theirs && byApp > 0) fail(`(a) moved to ${y} after somebody scrolled`)
    // It is looked at as the putting back ends: what comes later is the browser's to place. (A placeholder further up than
    // what is in view is not waited for.)
    if (theirs || steady || want === undefined || isRestoring() || !(page.ready || y >= WAIT)) return
    const place = Math.max(0, Math.min(want + anchored, full() - VIEW))
    if (Math.abs(y - place) > 1) fail(`(b) ${entries[at]!.at} stands at ${y}, and was left at ${want} (page ${full()})`)
    steady = true
  }
  const answers = () => shell?.calls.filter((c) => c.name === 'nav.back.done').length ?? 0
  let due = 0
  const wait = async (ms: number) => {
    log.push(`wait ${ms}`)
    for (let t = 0; t < ms; t += FRAME) {
      await frame()
      looked()
    }
  }
  const leave = () => {
    layout()
    entries[at]!.left = theirs || steady || want === undefined ? y : want
  }
  const comes = (to: number, wants: number | undefined) => {
    at = to
    want = wants
    theirs = steady = false
    byApp = anchored = 0
  }
  const scrolled = async (to: number, how: string) => {
    layout()
    const was = y
    set(to)
    log.push(`${how}: ${was} -> ${y}`)
    // A step no longer than a pixel is none, and under the picture of a shell nobody scrolls.
    if (Math.abs(y - was) > 1 && !underPicture()) {
      theirs = true
      byApp = 0
    }
    await frame()
    looked()
  }
  // What a shell is told of the entry is of the one it is.
  const placed = () => {
    const page = shell?.calls.findLast((c) => c.name === 'nav.page')?.payload as
      { key: string; index: number } | undefined
    const { key = 'default', idx } = window.history.state as { key?: string; idx?: number }
    if (page && (page.key !== key || page.index !== idx))
      fail(`(d) told of ${page.key} at ${page.index}, and it is ${key} at ${idx}`)
  }
  const settle = async () => {
    log.push('settle')
    for (let t = 0; t < 4600; t += FRAME) {
      await frame()
      looked()
    }
    if (!theirs && !steady && want !== undefined) fail(`(b) it was never put back`)
    steady = true
    if (answers() !== due) fail(`(c) ${answers()} answers, ${due} due`)
    placed()
  }

  for (let n = 0; n < STEPS; n++) {
    read = pick([0, 0, 60, 400, 2000])
    const what = pick([
      'open',
      'open',
      'back',
      'back',
      'back',
      'forward',
      'reload',
      'heading',
      'wheel',
      'key',
      'held',
      'bare',
      'bare',
      'tap',
      'grow',
      'grow',
      'shrink',
      'settle',
    ])
    if (what === 'open') {
      leave()
      const to = `/s/a/${pick(['list', 'doc', 'other'])}`
      if (to === entries[at]!.at.replace(/#.*/, '')) continue
      log.push(`open ${to} (read ${read})`)
      await act(async () => void (await router!.navigate(to)))
      entries.splice(at + 1)
      entries.push({ at: to })
      comes(at + 1, 0)
    } else if (what === 'heading') {
      leave()
      const hash = pick(['#a', '#b'])
      const to = entries[at]!.at.replace(/#.*/, '') + hash
      if (entries[at]!.at === to) continue
      const top = hash === '#a' ? 900 : 1500
      log.push(`heading ${to} at ${top}`)
      await stepped(() => {
        window.location.hash = hash
        set(top)
      }, none)
      entries.splice(at + 1)
      entries.push({ at: to })
      comes(at + 1, undefined)
      if (Math.abs(y - Math.max(0, Math.min(top, full() - VIEW))) > 1) fail(`heading left for ${y}`)
      steady = true
    } else if (what === 'back' || what === 'forward') {
      const by = what === 'back' ? -1 : 1
      if (!entries[at + by]) continue
      leave()
      const same = entries[at + by]!.at.replace(/#.*/, '') === entries[at]!.at.replace(/#.*/, '')
      const finger = !!shell && by < 0 && random() < 0.7
      log.push(
        `${what}${finger ? ' with a finger' : ''} to ${entries[at + by]!.at}, left at ${entries[at + by]!.left} (read ${read})`,
      )
      const { left } = entries[at + by]!
      if (finger) {
        const waits = answers() < due
        if (!waits) due++
        await stepped(() => shell!.emit('nav.back', { began: Date.now() }), none)
      } else await stepped(() => window.history.go(by), none)
      // One this document has not shown: at its top, or where the browser goes by the address.
      comes(at + by, left ?? (entries[at + by]!.at.includes('#') ? undefined : same ? undefined : 0))
    } else if (what === 'reload') {
      // (An answer that was due goes with the document.)
      await settle()
      log.push(`reload (read ${read})`)
      await load()
      entries.forEach((e) => delete e.left)
      comes(at, undefined)
      steady = true
      if (shell) shell.calls.length = due = 0
    } else if (what === 'wheel' || what === 'key') {
      window.dispatchEvent(what === 'wheel' ? new Event('wheel') : new KeyboardEvent('keydown', { key: 'PageDown' }))
      if (random() < 0.4) await wait(pick([200, 1500, 2500]))
      await scrolled(y + pick([-600, -90, 40, 700]), what)
    } else if (what === 'held') {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
      await wait(pick([100, 1300, 2600]))
      for (let i = 0; i < 4; i++) await scrolled(y + 45, 'dragged')
      window.dispatchEvent(new Event('pointerup'))
    } else if (what === 'bare') await scrolled(y + pick([-1500, -300, -20, 25, 400, 2200]), 'with no input')
    else if (what === 'tap') {
      log.push('tap')
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
      window.dispatchEvent(new Event('pointerup'))
    } else if (what === 'grow' || what === 'shrink') {
      const by = what === 'grow' ? pick([40, 300, 1500]) : -pick([40, 300, 1200])
      const above = random() < 0.5
      if (page.height + by < 500) continue
      log.push(`${what} ${by}${above ? ' above' : ''}`)
      page.height += by
      if (above) page.above += by
      if (random() < 0.5) layout()
      await frame()
      looked()
    } else await settle()
    // A scroll in the very frame in which the page grows as well.
    if (random() < 0.12) {
      log.push('grows as it is scrolled')
      page.height += 200
      await scrolled(y + pick([-260, 260]), 'with it')
    }
    if (random() < 0.6) await wait(pick([0, 16, 160, 700, 1400]))
  }
  await settle()
}

describe('a page and its scroll, whatever happens to them', () => {
  it('has an answer also where the page that is left was never drawn: the one before did not go', async () => {
    install()
    window.history.replaceState(null, '', '/s/a/list')
    shell = installFakeShell({
      platform: 'android',
      calls: ['nav.layers', 'nav.back.state', 'nav.page', 'nav.back.done'],
      events: ['nav.back'],
    })
    read = 0
    await load()
    await act(async () => vi.advanceTimersByTime(2000))
    set(1200)
    await frame()
    await stepped(
      () => {
        void router!.navigate('/s/a/doc')
        shell!.emit('nav.back', { began: Date.now() })
      },
      () => expect.unreachable(),
    )
    expect(window.location.pathname).toBe('/s/a/list')
    // A finger under the picture.
    set(1300)
    for (let i = 0; i < 20; i++) await frame()
    expect(shell.calls.filter((c) => c.name === 'nav.back.done').map((c) => c.payload)).toEqual([{ result: 'arrived' }])
    expect(y).toBe(1200)
  })

  it.each([false, true])(`in ${RUNS} random sequences (with a shell: %s)`, { timeout: 300_000 }, async (withShell) => {
    const failed: string[] = []
    for (const seed of [...FOUND, ...Array.from({ length: RUNS }, (_, i) => i + 1)]) {
      try {
        await run(seed, withShell)
      } catch (e) {
        failed.push((e as Error).message)
      }
      vi.useRealTimers()
      shell?.remove()
      shell = undefined
    }
    const kinds = new Map<string, number>()
    for (const f of failed) {
      const kind = /: (\(.\)|\w+)/.exec(f)?.[1] ?? f
      kinds.set(kind, (kinds.get(kind) ?? 0) + 1)
    }
    const counts = [...kinds].map(([k, n]) => `${k} ${n}`)
    expect(failed.length, `${counts.join(', ')} of ${RUNS}\n${failed.sort((a, b) => a.length - b.length)[0]}`).toBe(0)
  })
})
