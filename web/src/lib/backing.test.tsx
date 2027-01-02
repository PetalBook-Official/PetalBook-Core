// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useEffect, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { RouterProvider, useBlocker } from 'react-router'
import { AlertDialog, AlertDialogContent, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { exitGhostSwitch, useExitGhost } from '@/components/ui/exitGhost'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { installKeyboardAway } from './keyboardAway'
import { installDomShims } from '@/testing/harness'
import { MS } from './motion'
import { useAsksToLeave, useLayer, useStepInPage } from './layers'
import { createOrgRouter } from './orgAddress'
import { underPicture } from './pageBack'

// The layer that back would close goes with the finger. The shell is the stand-in, and `animate` is recorded: what is
// held where, what goes on from there when the finger lets go, and that nothing is left.

class Played {
  currentTime: number | null = 0
  // How far a motion that runs by itself has come (the real one says so by its timing).
  progress = 0
  state: 'running' | 'paused' | 'canceled' | 'finished' = 'running'
  onfinish: (() => void) | null = null
  finished = new Promise<void>(() => {})
  effect = { getComputedTiming: () => ({ progress: this.progress }) }
  readonly el: HTMLElement
  readonly frames: Keyframe[]
  readonly options: KeyframeAnimationOptions
  constructor(el: HTMLElement, frames: Keyframe[], options: KeyframeAnimationOptions) {
    this.el = el
    this.frames = frames
    this.options = options
    played.push(this)
  }
  pause() {
    this.state = 'paused'
  }
  cancel() {
    this.state = 'canceled'
  }
  finish() {
    if (this.state === 'canceled') return
    this.progress = 1
    this.state = 'finished'
    this.onfinish?.()
  }
}
let played: Played[] = []
const live = () => played.filter((p) => p.state !== 'canceled')
const on = (el: Element | null) => live().filter((p) => p.el === el)

const WIDTH = 390
const BOX = { offsetWidth: 300, offsetHeight: 400 }
let width = WIDTH
let coarse = false
let less = false
let shell: FakeShell | undefined
let root: Root | undefined
let host: HTMLElement
beforeAll(() => {
  installDomShims()
  exitGhostSwitch.off = false
  Object.assign(Element.prototype, {
    animate(this: HTMLElement, frames: Keyframe[], options: KeyframeAnimationOptions) {
      return new Played(this, frames, options)
    },
    // As in a browser, where a layer is closed first and off the page after its motions: none that is not recorded.
    getAnimations: () => [],
  })
  for (const [name, value] of Object.entries(BOX))
    Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => value })
})
afterAll(() => {
  exitGhostSwitch.off = true
  delete (Element.prototype as { animate?: unknown }).animate
  delete (Element.prototype as { getAnimations?: unknown }).getAnimations
  for (const name of Object.keys(BOX)) delete (HTMLElement.prototype as unknown as Record<string, unknown>)[name]
})
beforeEach(() => {
  played = []
  width = WIDTH
  coarse = less = false
  asks = false
  refuse = busy = unmounts = false
  vi.stubGlobal('innerWidth', WIDTH)
  vi.stubGlobal('matchMedia', (q: string) => ({
    get matches() {
      const max = /max-width: (\d+)px/.exec(q)
      return (
        (!!max && width <= Number(max[1])) ||
        (coarse && q.includes('(pointer: coarse)')) ||
        (less && q.includes('reduced-motion'))
      )
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  }))
})
afterEach(async () => {
  if (root) await act(async () => root!.unmount())
  root = undefined
  host?.remove()
  document.querySelectorAll('[data-exit-ghost]').forEach((g) => g.remove())
  shell?.remove()
  shell = undefined
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

let asks: boolean | (() => boolean) = false
let refuse = false
let busy = false
let unmounts = false
// What was still moving when a layer was told to close.
let underWay = 0
let setB: (open: boolean) => void
let away: (to: number | string) => void
function Page() {
  const [open, setOpen] = useState('')
  const [b, set] = useState(false)
  useEffect(() => {
    setB = set
  }, [])
  const to = (name: string) => (o: boolean) => {
    if (!o) underWay = live().filter((p) => p.state !== 'finished').length
    if (!(refuse && !o)) setOpen(o ? name : '')
  }
  const dialog = (name: string, more: { sheet?: boolean; full?: boolean } = {}) =>
    unmounts && open !== name ? null : (
      <Dialog open={open === name} onOpenChange={to(name)} asks={asks} busy={busy}>
        <DialogContent {...more} aria-label={name}>
          <DialogTitle>{name}</DialogTitle>
          <div data-list />
        </DialogContent>
      </Dialog>
    )
  const byHand = useLayer(open === 'hand', () => setOpen(''))
  const ghost = useExitGhost()
  return (
    <main>
      {['dialog', 'low', 'full', 'left', 'right', 'bottom', 'top', 'hand'].map((n) => (
        <button key={n} onClick={() => setOpen(n)}>{`open ${n}`}</button>
      ))}
      <button onClick={() => setOpen('')}>close</button>
      {dialog('dialog')}
      {dialog('low', { sheet: true })}
      {dialog('full', { full: true })}
      {(['left', 'right', 'bottom', 'top'] as const).map((side) => (
        <Sheet key={side} open={open === side} onOpenChange={to(side)}>
          <SheetContent side={side}>
            <SheetTitle>{side}</SheetTitle>
          </SheetContent>
        </Sheet>
      ))}
      {open === 'hand' && (
        <div
          data-by-hand
          data-open
          data-back-way="down"
          ref={(el) => {
            byHand.take('popup', el)
            ghost(el)
          }}
        >
          <div data-list />
        </div>
      )}
      <AlertDialog open={b} onOpenChange={set}>
        <AlertDialogContent>
          <AlertDialogTitle>b</AlertDialogTitle>
        </AlertDialogContent>
      </AlertDialog>
      <DropdownMenu>
        <DropdownMenuTrigger>open menu</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem>x</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Popover>
        <PopoverTrigger>open popover</PopoverTrigger>
        <PopoverContent>x</PopoverContent>
      </Popover>
      <ContextMenu>
        <ContextMenuTrigger>place</ContextMenuTrigger>
        <ContextMenuContent>
          <ContextMenuItem>x</ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
    </main>
  )
}
let askToLeave = false
let inPage: { keeps: boolean } | null = null
function Other() {
  useAsksToLeave(askToLeave)
  useStepInPage(inPage !== null, inPage?.keeps ?? false)
  return <main data-other />
}

// Drawn a little after its address is there, as code that is still read.
function Settings() {
  const [on, set] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => set(true), 20)
    return () => clearTimeout(timer)
  }, [])
  useStepInPage(on, true)
  return <main />
}

// Asks before it is left, as the settings of the administration do.
let answer = false
let questions = 0
function Asking() {
  const blocker = useBlocker(true)
  useAsksToLeave(true)
  useEffect(() => {
    if (blocker.state !== 'blocked') return
    questions++
    if (answer) blocker.proceed()
    else blocker.reset()
  }, [blocker])
  return <main data-asking />
}

const EVENTS = ['nav.back', 'nav.backing']
async function boot({ calls = ['nav.layers'], events = EVENTS } = {}) {
  shell = installFakeShell({ platform: 'ios', calls, events })
  window.history.replaceState(null, '', '/one')
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  const router = createOrgRouter([
    { path: '/one', element: <Page /> },
    { path: '/two', element: <Other /> },
    { path: '/three', element: <main data-three /> },
    { path: '/ask', element: <Asking /> },
    { path: '/settings/*', element: <Settings /> },
  ])
  away = (to) => void router.navigate(to as string)
  await act(async () => root!.render(<RouterProvider router={router} />))
  await wait(30)
}
const wait = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))))
const press = async (text: string) => {
  const el = [...document.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent === text)!
  await act(async () => el.click())
  await wait(5)
  played = []
}
const backing = (phase: string, progress?: number, edge = 'left') =>
  act(async () => shell!.emit('nav.backing', { phase, progress, edge }))
const navBack = async (began?: number) => {
  await act(async () => shell!.emit('nav.back', began === undefined ? {} : { began }))
  // (A closed layer is off the page a frame later.)
  await wait(25)
}
const popup = () =>
  document.querySelector<HTMLElement>(
    '[data-layer]:not([data-exit-ghost]), [data-by-hand], [data-slot$="-content"]:not([data-exit-ghost])',
  )
const scrim = () => document.querySelector<HTMLElement>('[data-slot$="-overlay"]:not([data-exit-ghost])')

// Where a held or a starting animation puts its element: between its two frames, by its moment.
function at(p: Played | undefined, k = p!.state === 'paused' ? p!.currentTime! / Number(p!.options.duration) : 0) {
  const parse = (f: Keyframe) => {
    // (A sheet moves by the property it comes and goes by, and is never see-through.)
    const said = String(f.transform ?? f.translate ?? '')
    const [x = 0, y = 0, scale = 1] = (said.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number)
    return { x, y, scale, opacity: Number(f.opacity ?? 1) }
  }
  const [a, b] = p!.frames.map(parse) as [ReturnType<typeof parse>, ReturnType<typeof parse>]
  const mix = (n: keyof typeof a) => Math.round((a[n] + (b[n] - a[n]) * k) * 1000) / 1000
  return { x: mix('x'), y: mix('y'), scale: mix('scale'), opacity: mix('opacity') }
}
const STILL = { x: 0, y: 0, scale: 1, opacity: 1 }

describe('a layer under the finger', () => {
  it.each([
    // Half of its height, however wide the window.
    ['bottom', { ...STILL, y: 100 }, { ...STILL, y: 416 }, 0.75],
    ['top', { ...STILL, y: -100 }, { ...STILL, y: -400 }, 0.75],
    ['low', { ...STILL, y: 100 }, { ...STILL, y: 416 }, 0.75],
    // As far as the finger: half of the window's 390 px, whatever its own width.
    ['left', { ...STILL, x: -195 }, { ...STILL, x: -300 }, 0.35],
    ['right', { ...STILL, x: 195 }, { ...STILL, x: 300 }, 0.35],
    ['full', { ...STILL, x: 195 }, { ...STILL, x: 300 }, 0.35],
    ['dialog', { ...STILL, scale: 0.95, opacity: 0.925 }, { ...STILL, scale: 0.85, opacity: 0 }, 0.75],
  ])('%s: follows, and its exit goes on from there', async (name, half, end, ground) => {
    await boot()
    await press(`open ${name}`)
    const [el, under] = [popup()!, scrim()!]
    await backing('begin', 0.1)
    expect(on(el)).toHaveLength(1)
    await backing('move', 0.5)
    const [held] = on(el)
    expect(held!.state).toBe('paused')
    expect(at(held)).toEqual(half)
    expect(at(on(under)[0]).opacity).toBeCloseTo(ground, 2)
    // Nothing is written into the element itself.
    expect(el.style.transform + el.style.opacity + el.style.transition).toBe('')
    await navBack()
    expect(popup()).toBeNull()
    const [exit] = on(el)
    expect(at(exit)).toEqual(half)
    expect(at(exit, 1)).toEqual(end)
    expect(exit!.options.duration).toBe(['bottom', 'low'].includes(name) ? MS.sink : MS.base)
    expect(at(on(under)[0], 1).opacity).toBe(0)
  })

  it.each(['menu', 'popover'])('a %s shrinks and fades a little, with no ground', async (name) => {
    await boot()
    await press(`open ${name}`)
    const el = popup()!
    await backing('begin', 0.2)
    await backing('move', 1)
    expect(at(on(el)[0])).toEqual({ ...STILL, scale: 0.9, opacity: 0.85 })
    expect(live()).toHaveLength(1)
    await navBack()
    expect(at(on(el)[0], 1)).toEqual({ ...STILL, scale: 0.85, opacity: 0 })
  })

  it('a menu of the right button does too', async () => {
    await boot()
    const place = [...document.querySelectorAll('*')].find((e) => e.textContent === 'place' && !e.children.length)!
    await act(async () => void place.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })))
    await wait(5)
    const el = popup()!
    await backing('begin', 1)
    expect(at(on(el)[0]).scale).toBe(0.9)
  })

  it('what is drawn by hand goes the way it says', async () => {
    await boot()
    await press('open hand')
    const el = popup()!
    await backing('begin', 1)
    expect(at(on(el)[0])).toEqual({ ...STILL, y: 200 })
  })

  it('a panel as wide as the window goes with the finger from the right edge too, and a drawer to its own side', async () => {
    await boot()
    await press('open full')
    await backing('begin', 0.5, 'right')
    expect(at(on(popup())[0]).x).toBe(-195)
    await backing('cancel', 0, 'right')
    await press('close')
    await press('open right')
    await backing('begin', 0.5, 'right')
    expect(at(on(popup())[0]).x).toBe(195)
  })

  it('a sheet or a full dialog of a phone is one in the middle on a wide screen that is touched', async () => {
    width = 1024
    coarse = true
    await boot()
    for (const name of ['low', 'full']) {
      await press(`open ${name}`)
      await backing('begin', 1)
      expect(at(on(popup())[0])).toEqual({ ...STILL, scale: 0.9, opacity: 0.85 })
      await navBack()
    }
  })

  it('a dialog its owner unmounts at once goes on as its copy', async () => {
    unmounts = true
    await boot()
    await press('open dialog')
    await backing('begin', 0.5)
    await navBack()
    const copies = [...document.querySelectorAll('[data-exit-ghost]')]
    expect(copies).toHaveLength(2)
    const copy = copies.find((c) => c.getAttribute('data-layer') === 'dialog')!
    expect(at(on(copy)[0])).toEqual({ ...STILL, scale: 0.95, opacity: 0.925 })
    expect(at(on(copy)[0], 1)).toEqual({ ...STILL, scale: 0.85, opacity: 0 })
  })
})

describe('what is in a layer that is unmounted at once', () => {
  it('stays scrolled as it was in the copy', async () => {
    unmounts = true
    await boot()
    await press('open dialog')
    document.querySelector('[data-list]')!.scrollTop = 300
    await backing('begin', 0.5)
    await navBack()
    expect(document.querySelector('[data-exit-ghost] [data-list]')!.scrollTop).toBe(300)
  })

  // The list by hand, with a waiting mark before it, scrolled as a browser does it: only what is in the page.
  const byHand = async (before: string) => {
    await boot()
    await press('open hand')
    const [box, list] = [popup()!, document.querySelector('[data-list]')!]
    const mark = document.createElement('i')
    if (before === 'mark') box.prepend(mark)
    Object.defineProperty(list, 'scrollTop', { configurable: true, get: () => (list.isConnected ? 300 : 0) })
    await backing('begin', 0.5)
    return { list, mark }
  }

  it('also where what is before it went while it was held, and its owner stays', async () => {
    const { mark } = await byHand('mark')
    mark.remove()
    await navBack()
    expect(document.querySelector('[data-exit-ghost] [data-list]')!.scrollTop).toBe(300)
  })

  it('and its copy goes where what was scrolled is there no longer, also when it closes by itself', async () => {
    const { list } = await byHand('')
    // As its owner takes it away: before the layer is told.
    list.remove()
    await act(async () => [...document.querySelectorAll('button')].find((b) => b.textContent === 'close')!.click())
    expect(document.querySelector('[data-exit-ghost]')).not.toBeNull()
    await wait(400)
    expect(document.querySelector('[data-exit-ghost]')).toBeNull()
  })

  it('also where its owner stays: it is off the page before the layer is told, and scrolled no longer', async () => {
    await boot()
    await press('open hand')
    const list = document.querySelector('[data-list]')!
    Object.defineProperty(list, 'scrollTop', { get: () => (list.isConnected ? 300 : 0) })
    await backing('begin', 0.5)
    await navBack()
    expect(document.querySelector('[data-exit-ghost] [data-list]')!.scrollTop).toBe(300)
  })
})

describe('a gesture that is given up', () => {
  it('springs back from where it is, and leaves nothing', async () => {
    await boot()
    await press('open bottom')
    const el = popup()!
    await backing('begin', 0.5)
    await backing('cancel')
    const [spring] = on(el)
    expect(at(spring).y).toBe(100)
    expect(at(spring, 1)).toEqual(STILL)
    expect(spring!.options.duration).toBe(MS.sink)
    await act(async () => live().forEach((p) => p.finish()))
    expect(live()).toEqual([])
    expect(popup()).toBe(el)
  })

  it('that has run back to its place by itself (Android) is over at once', async () => {
    await boot()
    await press('open bottom')
    await backing('begin', 0.5)
    await backing('move', 0)
    await backing('cancel', 0)
    expect(live()).toEqual([])
  })

  it('is one with no news for a second; news keeps it', async () => {
    await boot()
    await press('open bottom')
    const el = popup()!
    await backing('begin', 0.5)
    for (let i = 0; i < 3; i++) {
      await wait(500)
      await backing('move', 0.5)
    }
    expect(on(el)[0]!.state).toBe('paused')
    await wait(1100)
    expect(at(on(el)[0], 1)).toEqual(STILL)
    // What comes late moves nothing, and back is for the topmost layer again.
    const before = played.length
    await backing('move', 0.9)
    expect(played).toHaveLength(before)
    await navBack()
    expect(popup()).toBeNull()
  })

  it('is taken hold of again on its way back, from where it is', async () => {
    await boot()
    await press('open bottom')
    const el = popup()!
    await backing('begin', 1)
    await backing('cancel')
    on(el)[0]!.progress = 0.5
    await backing('begin', 0)
    expect(at(on(el)[0]).y).toBe(100)
    expect(on(el)).toHaveLength(1)
    await backing('move', 1)
    expect(at(on(el)[0]).y).toBe(200)
  })
})

describe('a layer taken hold of again', () => {
  // Where it is on its way back, by the frames it moves between.
  const half = async (name: string) => {
    await boot()
    await press(`open ${name}`)
    await backing('begin', 0.5)
    await backing('cancel')
    on(popup())[0]!.progress = 0.2
    return at(on(popup())[0], 0.2)
  }

  it('from the other edge does not jump, and goes with the finger from there', async () => {
    const was = await half('full')
    expect(was.x).toBe(156)
    await backing('begin', 0, 'right')
    expect(at(on(popup())[0])).toEqual(was)
    await backing('move', 1, 'right')
    expect(at(on(popup())[0]).x).toBe(-300)
    // Given up before it has moved: back from there too.
    await backing('cancel', 1, 'right')
    expect(at(on(popup())[0], 1)).toEqual(STILL)
  })

  it('and given up before it has moved goes back from there', async () => {
    const was = await half('full')
    await backing('begin', 0, 'right')
    await backing('cancel', 0, 'right')
    expect(at(on(popup())[0], 0)).toEqual(was)
    expect(at(on(popup())[0], 1)).toEqual(STILL)
  })

  it('does not jump when it has something to lose by now', async () => {
    let dirty = false
    asks = () => dirty
    const was = await half('low')
    expect(was.y).toBe(80)
    dirty = true
    await backing('begin', 0)
    expect(at(on(popup())[0])).toEqual(was)
    await backing('move', 1)
    expect(at(on(popup())[0]).y).toBe(16)
  })
})

describe('a layer that would ask or refuse', () => {
  it.each([
    ['asks', () => void (asks = () => true)],
    ['is sending', () => void (busy = true)],
  ])('%s: moves a little, and is in its place before it is asked to close', async (_, set) => {
    set()
    refuse = true
    await boot()
    await press('open low')
    const el = popup()!
    await backing('begin', 0.3)
    await backing('move', 1)
    expect(at(on(el)[0])).toEqual({ ...STILL, y: 16 })
    expect(at(on(scrim())[0]).opacity).toBe(1)
    refuse = false
    await navBack()
    // Not yet: it springs back first.
    expect(at(on(el)[0], 1)).toEqual(STILL)
    expect(popup()).toBe(el)
    // Another gesture meanwhile is for nothing, and asks nothing twice.
    await backing('begin', 0.5)
    await navBack()
    expect(popup()).toBe(el)
    // (No motion of the test ends by itself: it is put in its place all the same.)
    await wait(300)
    expect(popup()).toBeNull()
    expect(underWay).toBe(0)
  })

  it('may be asked each time: it follows while there is nothing to lose', async () => {
    let dirty = false
    asks = () => dirty
    await boot()
    await press('open low')
    await backing('begin', 1)
    expect(at(on(popup())[0]).y).toBe(200)
    await backing('cancel')
    await act(async () => live().forEach((p) => p.finish()))
    dirty = true
    await backing('begin', 1)
    expect(at(on(popup())[0]).y).toBe(16)
  })

  it('and did not say so springs back when it is still there', async () => {
    refuse = true
    await boot()
    await press('open bottom')
    const el = popup()!
    await backing('begin', 1)
    await navBack()
    expect(popup()).toBe(el)
    expect(at(on(el)[0]).y).toBe(200)
    expect(at(on(el)[0], 1)).toEqual(STILL)
  })
})

describe('a dialog that is sending, with the keyboard up', () => {
  const touch = (el: Element, type: string, x: number, y: number) => {
    const e = new Event(type, { bubbles: true, cancelable: true })
    const point = { clientX: x, clientY: y, target: el }
    Object.assign(e, { touches: type === 'touchend' ? [] : [point], changedTouches: [point] })
    act(() => void el.dispatchEvent(e))
  }
  let remove = () => {}
  let field: HTMLTextAreaElement
  beforeEach(async () => {
    busy = true
    await boot()
    remove = installKeyboardAway()
    await press('open low')
    field = popup()!.appendChild(document.createElement('textarea'))
    await act(async () => field.focus())
    document.documentElement.setAttribute('data-keyboard', '')
  })
  afterEach(() => {
    remove()
    document.documentElement.removeAttribute('data-keyboard')
  })

  it('a drag back does not put the keyboard away, and does not close it', async () => {
    const el = popup()!
    // What the page is told of a swipe from the edge, and of one that the system takes over.
    for (const last of ['touchend', 'touchcancel']) {
      touch(el, 'touchstart', 5, 300)
      touch(el, 'touchmove', 80, 310)
      touch(el, 'touchmove', 200, 330)
      touch(el, last, 200, 330)
    }
    await backing('begin', 0.3)
    await backing('move', 1)
    await navBack()
    await wait(300)
    expect(popup()).toBe(el)
    expect(document.activeElement).toBe(field)
  })

  it('a tap or a drag beside it puts the keyboard away, and does not close it', async () => {
    const el = popup()!
    for (const to of [0, 60]) {
      await act(async () => field.focus())
      touch(scrim()!, 'touchstart', 100, 100)
      if (to) touch(scrim()!, 'touchmove', 100, 100 + to)
      touch(scrim()!, 'touchend', 100, 100 + to)
      await wait(5)
      expect(document.activeElement).not.toBe(field)
      expect(popup()).toBe(el)
    }
  })
})

describe('one gesture, one layer', () => {
  const point = (type: string) =>
    act(
      async () =>
        void window.dispatchEvent(
          Object.assign(new Event(type), { pointerType: 'touch', isPrimary: true, pointerId: 1, clientX: 4 }),
        ),
    )

  it('whose layer was closed by its own touch moves and closes nothing, however long it is held', async () => {
    await boot()
    await press('open dialog')
    await act(async () => setB(true))
    await wait(5)
    await point('pointerdown')
    await act(async () => setB(false))
    await point('pointercancel')
    played = []
    await backing('begin', 0.3)
    for (let i = 0; i < 8; i++) {
      await wait(500)
      await backing('move', 0.5)
    }
    expect(played).toEqual([])
    await navBack()
    expect(popup()).not.toBeNull()
    // The next is its own.
    await backing('begin', 0.3)
    expect(live().length).toBeGreaterThan(0)
    await navBack()
    expect(popup()).toBeNull()
  })

  it('that begins before the end of the last was told is asked about its own touch', async () => {
    await boot()
    await press('open dialog')
    await act(async () => setB(true))
    await wait(5)
    await backing('begin', 0.3)
    await point('pointerdown')
    await act(async () => setB(false))
    await point('pointercancel')
    played = []
    await backing('begin', 0.3)
    expect(played).toEqual([])
    await navBack()
    expect(popup()).not.toBeNull()
  })

  it('whose layer closes meanwhile lets that go on from where it is, and leaves the one below', async () => {
    await boot()
    await press('open dialog')
    await act(async () => setB(true))
    await wait(5)
    played = []
    const b = document.querySelector('[data-slot="alert-dialog-content"]')
    await backing('begin', 0.5)
    await act(async () => setB(false))
    expect(at(on(b)[0], 1).opacity).toBe(0)
    played = []
    await backing('move', 0.8)
    await navBack()
    expect(played).toEqual([])
    expect(popup()!.getAttribute('data-slot')).toBe('dialog-content')
  })

  it('closes nothing when another layer opened over its own meanwhile', async () => {
    await boot()
    await press('open dialog')
    await backing('begin', 0.5)
    await act(async () => setB(true))
    await wait(5)
    await navBack()
    expect(document.querySelectorAll('[data-layer="dialog"]:not([data-exit-ghost])')).toHaveLength(2)
  })

  it('a second one, while the first layer is still leaving, takes the next', async () => {
    await boot()
    await press('open dialog')
    await act(async () => setB(true))
    await wait(5)
    const [a, b] = ['dialog-content', 'alert-dialog-content'].map((s) => document.querySelector(`[data-slot="${s}"]`))
    played = []
    await backing('begin', 0.5)
    await navBack()
    await backing('begin', 0.4)
    expect(at(on(a!)[0]).scale).toBe(0.96)
    expect(at(on(b!)[0], 1).scale).toBe(0.85)
    await navBack()
    expect(popup()).toBeNull()
  })
})

describe('where nothing follows', () => {
  it('less motion: nothing moves, and back closes the layer', async () => {
    less = true
    await boot()
    await press('open bottom')
    await backing('begin', 0.5)
    await backing('move', 0.9)
    expect(played).toEqual([])
    await navBack()
    expect(popup()).toBeNull()
    expect(played).toEqual([])
  })

  it.each([
    ['does not send it', { events: ['nav.back'] }],
    ['goes back in the history', { calls: [], events: ['nav.back', 'nav.backing'] }],
  ])('a shell that %s', async (_, lists) => {
    await boot(lists)
    await press('open bottom')
    await backing('begin', 0.5)
    expect(played).toEqual([])
    expect(popup()).not.toBeNull()
  })

  it('no layer, or news that is none', async () => {
    await boot()
    await backing('begin', 0.5)
    await navBack()
    await press('open bottom')
    await backing('move', 0.5)
    for (const bad of [null, { phase: 'begin' }, { phase: 'begin', progress: NaN }, { phase: 'x', progress: 1 }])
      await act(async () => shell!.emit('nav.backing', bad))
    expect(played).toEqual([])
  })
})

describe('what back would do, told to a shell that goes back from page to page', () => {
  const calls = ['nav.layers', 'nav.back.state']
  const told = () => shell!.calls.filter((c) => c.name === 'nav.back.state').map((c) => c.payload)
  const last = () => told().at(-1)
  beforeEach(() => {
    askToLeave = false
    inPage = null
  })
  const goTo = async (to: number | string) => {
    await act(async () => away(to))
    await wait(40)
  }

  it('nothing, another page, or a layer; and back does that', async () => {
    await boot({ calls })
    expect(told()).toEqual([{ does: 'none', asks: false }])
    await press('open dialog')
    expect(last()).toEqual({ does: 'web', asks: false })
    await navBack()
    await wait(5)
    expect(last()).toEqual({ does: 'none', asks: false })
    await goTo('/two')
    expect(last()).toEqual({ does: 'shell', asks: false })
    await navBack()
    await wait(60)
    expect(document.querySelector('[data-other]')).toBeNull()
    expect(last()).toEqual({ does: 'none', asks: false })
    // There is no page before: it stays.
    await navBack()
    await wait(40)
    expect(window.location.pathname).toBe('/one')
  })

  it('goes back one page for two that come at once, and never out of the app', async () => {
    await boot({ calls })
    await goTo('/two')
    const go = vi.spyOn(window.history, 'go')
    await act(async () => {
      shell!.emit('nav.back', {})
      shell!.emit('nav.back', {})
    })
    await wait(80)
    expect(go.mock.calls).toEqual([[-1]])
    expect(window.location.pathname).toBe('/one')
    // It has arrived: the next page is gone back from as before.
    await goTo('/two')
    await navBack()
    await wait(60)
    expect(window.location.pathname).toBe('/one')
  })

  it('goes back one page for one that comes while the page’s own back is under way', async () => {
    width = 1024
    await boot({ calls })
    await goTo('/two')
    const go = vi.spyOn(window.history, 'go')
    await act(async () => {
      away(-1)
      shell!.emit('nav.back', {})
    })
    await wait(80)
    expect(go.mock.calls).toEqual([[-1]])
  })

  describe('from a page that asks, two at once', () => {
    const there = () => [
      window.location.pathname,
      (window.history.state as { idx: number }).idx,
      !!document.querySelector('[data-asking]'),
    ]
    // The question comes as `act` ends, and the step after it is one more.
    const settled = async () => {
      for (let n = 0; n < 4; n++) await wait(40)
    }
    const twice = {
      'the shell’s': () => (shell!.emit('nav.back', {}), shell!.emit('nav.back', {})),
      'the page’s own and the shell’s': () => (away(-1), shell!.emit('nav.back', {})),
      'the shell’s and the page’s own': () => (shell!.emit('nav.back', {}), away(-1)),
    }
    beforeEach(async () => {
      questions = 0
      await boot({ calls })
      for (const to of ['/two', '/three', '/ask']) await goTo(to)
      expect(there()).toEqual(['/ask', 3, true])
    })

    it.each(Object.entries(twice))('refused: it stays as it was (%s)', async (_, back) => {
      answer = false
      await act(async () => void back())
      await settled()
      expect(there()).toEqual(['/ask', 3, true])
      // The next is one step again.
      answer = true
      await navBack()
      await settled()
      expect(there()).toEqual(['/three', 2, false])
      expect(document.querySelector('[data-three]')).not.toBeNull()
    })

    it('agreed to: that one page is left, for the second was made before the question was seen', async () => {
      answer = true
      const go = vi.spyOn(window.history, 'go')
      await act(async () => void twice['the shell’s']())
      await settled()
      expect(questions).toBe(1)
      // There, back for the question, and there again.
      expect(go.mock.calls).toEqual([[-1], [1], [-1]])
      expect(there()).toEqual(['/three', 2, false])
      expect(document.querySelector('[data-three]')).not.toBeNull()
    })
  })

  it('goes back two pages for two at once where nothing asks', async () => {
    await boot({ calls })
    for (const to of ['/two', '/three']) await goTo(to)
    await act(async () => {
      shell!.emit('nav.back', {})
      shell!.emit('nav.back', {})
    })
    await wait(120)
    expect(window.location.pathname).toBe('/one')
    expect(document.querySelector('[data-three], [data-other]')).toBeNull()
  })

  it('counts a layer opened with a mouse on a wide screen: such a shell gets every back', async () => {
    width = 1100
    await boot({ calls })
    await goTo('/two')
    await goTo(-1)
    await press('open dialog')
    expect(last()).toEqual({ does: 'web', asks: false })
    expect(shell!.calls.filter((c) => c.name === 'nav.layers').at(-1)!.payload).toEqual({ open: true })
    await navBack()
    expect(popup()).toBeNull()
  })

  it('is the page’s again once a touch from the edge that scrolled, and closed a menu, has ended', async () => {
    await boot({ calls })
    await act(async () => setB(true))
    await wait(5)
    const touch = (type: string) =>
      act(
        async () =>
          void window.dispatchEvent(
            Object.assign(new Event(type), { pointerType: 'touch', isPrimary: true, pointerId: 1, clientX: 5 }),
          ),
      )
    await touch('pointerdown')
    await act(async () => setB(false))
    await touch('pointercancel')
    await wait(5)
    expect(last()).toEqual({ does: 'web', asks: false })
    await touch('touchend')
    await wait(5)
    expect(last()).toEqual({ does: 'none', asks: false })
  })

  it('says that a layer asks, as it is when the finger comes down', async () => {
    let dirty = false
    asks = () => dirty
    await boot({ calls })
    await press('open dialog')
    expect(last()).toEqual({ does: 'web', asks: false })
    dirty = true
    await act(
      async () =>
        void window.dispatchEvent(
          Object.assign(new Event('pointerdown'), { pointerType: 'touch', isPrimary: true, pointerId: 1, clientX: 4 }),
        ),
    )
    expect(last()).toEqual({ does: 'web', asks: true })
  })

  it.each([
    [true, null, { does: 'shell', asks: true }],
    [true, { keeps: true }, { does: 'web', asks: false }],
    [true, { keeps: false }, { does: 'web', asks: true }],
    [false, { keeps: false }, { does: 'web', asks: false }],
  ])('a page that asks (%s) with a step inside it (%o): %o', async (asking, step, state) => {
    askToLeave = asking
    inPage = step
    await boot({ calls })
    await goTo('/two')
    expect(last()).toEqual(state)
  })

  it('is still the web’s while the finger that closed the layer is down', async () => {
    await boot({ calls })
    await goTo('/two')
    await goTo(-1)
    await goTo('/two')
    await goTo(-1)
    await act(async () => setB(true))
    await wait(5)
    const touch = (type: string) =>
      act(
        async () =>
          void window.dispatchEvent(
            Object.assign(new Event(type), { pointerType: 'touch', isPrimary: true, pointerId: 1, clientX: 200 }),
          ),
      )
    await touch('pointerdown')
    await act(async () => setB(false))
    await wait(5)
    expect(last()).toEqual({ does: 'web', asks: false })
    await touch('pointerup')
    await wait(5)
    expect(last()).toEqual({ does: 'none', asks: false })
  })

  it.each([
    ['nav.back', async () => navBack()],
    ['cancel', async () => (await backing('begin', 0.2), await act(async () => setB(false)), backing('cancel'))],
  ])('is the page’s again after %s, also when the end of the touch is told later', async (_, end) => {
    await boot({ calls })
    await act(async () => setB(true))
    await wait(5)
    const touch = (type: string) =>
      act(
        async () =>
          void window.dispatchEvent(
            Object.assign(new Event(type), { pointerType: 'touch', isPrimary: true, pointerId: 1, clientX: 4 }),
          ),
      )
    await touch('pointerdown')
    await end()
    await touch('pointercancel')
    await wait(5)
    expect(last()).toEqual({ does: 'none', asks: false })
  })

  it('is told nothing without `nav.layers`, whose rules it goes by', async () => {
    await boot({ calls: ['nav.back.state'] })
    await press('open dialog')
    expect(told()).toEqual([])
  })

  it('is never told of another page while the settings open, nor when they are loaded again', async () => {
    await boot({ calls })
    await goTo('/two')
    shell!.calls.length = 0
    await goTo('/settings/profile')
    expect(told()).toEqual([{ does: 'web', asks: false }])
    // A page below a section is one more step in the page.
    await goTo('/settings/security/add')
    expect(last()).toEqual({ does: 'web', asks: false })
    // Loaded again: the entry has a page before it.
    await act(async () => root!.unmount())
    shell!.calls.length = 0
    const router = createOrgRouter([{ path: '/settings/:section', element: <Settings /> }])
    root = createRoot(host)
    await act(async () => root!.render(<RouterProvider router={router} />))
    await wait(40)
    expect(told()).toEqual([{ does: 'web', asks: false }])
  })
})

describe('what became of a nav.back that was for a page', () => {
  const calls = ['nav.layers', 'nav.back.state', 'nav.back.done']
  const done = () =>
    shell!.calls.filter((c) => c.name === 'nav.back.done').map((c) => (c.payload as { result: string }).result)
  const goTo = async (to: number | string) => {
    await act(async () => away(to))
    await wait(40)
  }
  const fingerDown = async () => {
    const began = Date.now()
    await act(
      async () =>
        void window.dispatchEvent(
          Object.assign(new Event('pointerdown'), { pointerType: 'touch', isPrimary: true, pointerId: 1, clientX: 4 }),
        ),
    )
    await wait(5)
    return began
  }

  it.each([true, false])('asking, before the question, whatever the answer (%s)', async (agrees) => {
    answer = agrees
    questions = 0
    await boot({ calls })
    await goTo('/two')
    await goTo('/ask')
    const call = shell!.calls
    const atQuestion: string[][] = []
    const push = call.push.bind(call)
    call.push = (...c) => {
      if (c[0].name === 'nav.back.done') atQuestion.push([String(questions)])
      return push(...c)
    }
    await navBack(await fingerDown())
    for (let n = 0; n < 4; n++) await wait(40)
    expect(done()).toEqual(['asking'])
    expect(atQuestion).toEqual([['0']])
    expect(underPicture()).toBe(false)
    expect(window.location.pathname).toBe(agrees ? '/two' : '/ask')
  })

  it('stayed, where a layer has opened since the finger came down, or there is nothing before', async () => {
    await boot({ calls })
    await goTo('/two')
    await goTo('/one')
    const began = await fingerDown()
    await act(async () => setB(true))
    await navBack(began)
    await wait(20)
    expect(done()).toEqual(['stayed'])
    expect(window.location.pathname).toBe('/one')
    expect(underPicture()).toBe(false)
  })

  it('nothing is said of a layer, nor of a back of the page’s own', async () => {
    await boot({ calls })
    await goTo('/two')
    await goTo('/one')
    await press('open dialog')
    await navBack(await fingerDown())
    await wait(20)
    await goTo(-1)
    expect(done()).toEqual([])
  })

  it('has the page moved already only when a finger went back, and the shell says what became of it', async () => {
    await boot({ calls })
    await goTo('/two')
    await goTo('/three')
    await navBack()
    expect(underPicture()).toBe(false)
    await wait(40)
    await navBack(await fingerDown())
    expect(underPicture()).toBe(true)
    await act(async () => root!.unmount())
    root = undefined
    shell!.remove()
    host.remove()
    await boot({ calls: ['nav.layers', 'nav.back.state'] })
    await goTo('/two')
    await navBack(await fingerDown())
    expect(underPicture()).toBe(false)
    expect(done()).toEqual([])
  })
})
