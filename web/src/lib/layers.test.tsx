// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, useEffect, useState, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { RouterProvider, useBlocker, useNavigate, useSearchParams, type RouteObject } from 'react-router'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { AlertDialog, AlertDialogContent, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { leaveBy, openLayer } from './layers'
import { underPicture } from './pageBack'
import { createOrgRouter, rewriteAddress, writeAddressOrg } from './orgAddress'

// Open layers as steps of the history (jsdom's own, with the app's router on it).

let root: Root | undefined
let host: HTMLElement
let width = 390
let coarse = false
let reduced = false
const listeners = new Set<() => void>()
beforeEach(() => {
  width = 390
  coarse = reduced = false
  asks = ask = block = false
  vi.stubGlobal('matchMedia', (q: string) => ({
    get matches() {
      const max = /max-width: (\d+)px/.exec(q)
      return (
        (!!max && width <= Number(max[1])) ||
        (coarse && q.includes('(pointer: coarse)')) ||
        (reduced && q.includes('reduced-motion'))
      )
    },
    addEventListener: (_: string, f: () => void) => listeners.add(f),
    removeEventListener: (_: string, f: () => void) => listeners.delete(f),
  }))
})
afterEach(async () => {
  if (root) await act(async () => root!.unmount())
  await still()
  host?.remove()
  root = undefined
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

// Until a `go` of the page or of the test has arrived, and what follows from it.
// (Many short waits: one step back may lead to the next, and on a busy machine one long wait ends before they do.)
const still = () =>
  act(async () => {
    for (let i = 0; i < 12; i++) await new Promise((r) => setTimeout(r, 5))
  })
const back = async (by = -1) => {
  window.history.go(by)
  await still()
}
const step = () => (window.history.state as { layer?: number } | null)?.layer ?? 0
const press = async (text: string) => {
  const el = [...document.querySelectorAll<HTMLElement>('button, [role="menuitem"]')].find(
    (b) => b.textContent === text,
  )
  if (!el) throw new Error(`no ${text}`)
  await act(async () => el.click())
  await still()
}
const shown = () =>
  [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], [role="menu"]')]
    .filter((e) => !e.hasAttribute('data-closed') && !e.closest('[data-exit-ghost]'))
    .map((e) => e.getAttribute('aria-label') ?? e.querySelector('h2')?.textContent)

let asked = 0
let block = false
let blocker: ReturnType<typeof useBlocker>
let away: ReturnType<typeof useNavigate>
let filter: (v: string) => void
let refuse = false
let asks = false
let ask = false
const hold = () => {
  asked++
  return block
}
function Page({ name, children }: { name: string; children?: ReactNode }) {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const held = useBlocker(hold)
  useEffect(() => {
    away = navigate
    blocker = held
    filter = (v) => setParams({ f: v }, { replace: true })
  })
  return (
    <main data-page={name} data-filter={params.get('f') ?? ''}>
      {children}
    </main>
  )
}
function Layers() {
  const [a, setA] = useState(false)
  const [b, setB] = useState(false)
  const [sheet, setSheet] = useState(false)
  return (
    <>
      <button onClick={() => setA(true)}>open a</button>
      <button onClick={() => setSheet(true)}>open sheet</button>
      <Dialog open={a} onOpenChange={(o) => (ask && !o ? setB(true) : !refuse && setA(o))} asks={asks}>
        <DialogContent>
          <DialogTitle>a</DialogTitle>
          <button onClick={() => setB(true)}>open b</button>
          <button onClick={() => setA(false)}>done</button>
        </DialogContent>
      </Dialog>
      <AlertDialog open={b} onOpenChange={setB}>
        <AlertDialogContent>
          <AlertDialogTitle>b</AlertDialogTitle>
          <button onClick={() => setB(false)}>done b</button>
        </AlertDialogContent>
      </AlertDialog>
      <Sheet open={sheet} onOpenChange={setSheet}>
        <SheetContent>
          <SheetTitle>sheet</SheetTitle>
        </SheetContent>
      </Sheet>
      <DropdownMenu>
        <DropdownMenuTrigger>open menu</DropdownMenuTrigger>
        <DropdownMenuContent aria-label="menu">
          <DropdownMenuItem onClick={() => setA(true)}>to a</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <Popover>
        <PopoverTrigger>open popover</PopoverTrigger>
        <PopoverContent aria-label="popover">x</PopoverContent>
      </Popover>
    </>
  )
}
const routes: RouteObject[] = [
  { path: '/zero', element: <Page name="zero" /> },
  { path: '/one', element: <Page name="one" /> },
  {
    path: '/two',
    element: (
      <Page name="two">
        <Layers />
      </Page>
    ),
  },
  { path: '/three', element: <Page name="three" /> },
  {
    path: '/slow',
    lazy: async () => {
      await new Promise((r) => setTimeout(r, 150))
      return { element: <Page name="slow" /> }
    },
  },
]
const at = () => document.querySelector('main')?.dataset.page

// On page two, come to from page one.
async function boot() {
  refuse = false
  window.history.pushState(null, '', '/zero')
  const router = createOrgRouter(routes)
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => root!.render(<RouterProvider router={router} />))
  await act(async () => void (await router.navigate('/one')))
  await act(async () => void (await router.navigate('/two')))
  await still()
  asked = 0
  return router
}

describe('back on a narrow screen', () => {
  it.each([
    ['open a', 'a'],
    ['open sheet', 'sheet'],
    ['open menu', 'menu'],
    ['open popover', 'popover'],
  ])('closes what "%s" opened, stays on the page, and the next one leaves it', async (button, name) => {
    await boot()
    await press(button)
    expect(shown()).toEqual([name])
    expect(step()).toBe(1)
    await back()
    expect(shown()).toEqual([])
    expect(at()).toBe('two')
    // The router did not hear of it: nobody was asked about unsaved text.
    expect(asked).toBe(0)
    await back()
    expect(at()).toBe('one')
  })

  it('closes only the topmost of two', async () => {
    await boot()
    await press('open a')
    await press('open b')
    expect(step()).toBe(2)
    await back()
    expect(shown()).toEqual(['a'])
    await back()
    expect(shown()).toEqual([])
    expect(at()).toBe('two')
  })

  it('pressed again at once, closes the next one and not the same', async () => {
    await boot()
    await press('open a')
    await press('open b')
    // (jsdom counts two that are asked for in one task from the same entry.)
    window.history.back()
    await new Promise((r) => setTimeout(r, 5))
    expect(document.querySelectorAll('[role="alertdialog"], [role="dialog"]').length).toBeGreaterThan(0)
    window.history.back()
    await still()
    expect(shown()).toEqual([])
    expect(at()).toBe('two')
  })

  it('a layer closed by its own button leaves no step behind', async () => {
    await boot()
    await press('open a')
    await press('done')
    expect(step()).toBe(0)
    await back()
    expect(at()).toBe('one')
  })

  it('a layer opened while the step of the one before is still being taken back stays open', async () => {
    await boot()
    await press('open a')
    const now = (text: string) =>
      act(async () => [...document.querySelectorAll('button')].find((b) => b.textContent === text)!.click())
    await now('done')
    await now('open sheet')
    await still()
    expect(shown()).toEqual(['sheet'])
    expect(step()).toBe(1)
    await back()
    expect(shown()).toEqual([])
    expect(at()).toBe('two')
  })

  it('a menu that opens a dialog hands its step on', async () => {
    await boot()
    await press('open menu')
    await press('to a')
    expect(shown()).toEqual(['a'])
    expect(step()).toBe(1)
    await back()
    expect(shown()).toEqual([])
    expect(at()).toBe('two')
  })

  it('a page gone to from two layers comes back to the page, with no empty step', async () => {
    const router = await boot()
    await press('open a')
    await press('open b')
    await act(async () => void away('/three'))
    await still()
    expect(at()).toBe('three')
    expect(step()).toBe(0)
    await back()
    expect(at()).toBe('two')
    expect(router.state.location.pathname).toBe('/two')
    await back()
    expect(at()).toBe('one')
    await back(1)
    await back(1)
    expect(at()).toBe('three')
  })

  it('a layer that refuses to close stays, with its step', async () => {
    await boot()
    await press('open a')
    refuse = true
    await back()
    expect(shown()).toEqual(['a'])
    expect(step()).toBe(1)
    refuse = false
    await back()
    expect(shown()).toEqual([])
    expect(at()).toBe('two')
  })

  it('a layer that may ask first has a step to spare, so that back twice never leaves the page', async () => {
    asks = true
    await boot()
    await press('open a')
    expect(step()).toBe(2)
    refuse = true
    const before = window.history.length
    // Each back comes to the spare step, which the person touched the page on, and never past it.
    await back()
    expect(shown()).toEqual(['a'])
    expect(step()).toBe(2)
    expect(window.history.length).toBe(before)
    refuse = false
    await back()
    expect(shown()).toEqual([])
    expect(step()).toBe(0)
    await back()
    expect(at()).toBe('one')
  })

  it('an address changed in place under an open layer is still there after back', async () => {
    const router = await boot()
    await press('open popover')
    await act(async () => filter('new'))
    await still()
    expect(shown()).toEqual(['popover'])
    await back()
    expect(shown()).toEqual([])
    expect(window.location.search).toBe('?f=new')
    expect(router.state.location.search).toBe('?f=new')
    await back()
    expect(at()).toBe('one')
    await back(1)
    expect(document.querySelector('main')?.dataset.filter).toBe('new')
  })

  it('an address changed in place under an open layer is what a page gone to from it comes back to', async () => {
    await boot()
    await press('open popover')
    await act(async () => filter('new'))
    await act(async () => void away('/three'))
    await still()
    await back()
    expect(at()).toBe('two')
    expect(document.querySelector('main')?.dataset.filter).toBe('new')
    expect(window.location.search).toBe('?f=new')
  })

  it('`navigate(-1)` with a layer open goes to the page before', async () => {
    await boot()
    await press('open a')
    await act(async () => void away(-1))
    await still()
    expect(at()).toBe('one')
  })

  // A layer's step is made on the page, and a page opened from the layer takes that step: what the page's own entry says
  // then holds for the swipe that comes back to it.
  it('leaves the system its own picture of the page under a layer on an iPhone', async () => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)')
    let mode = 'manual'
    Object.defineProperty(window.history, 'scrollRestoration', {
      configurable: true,
      get: () => mode,
      set: (to: string) => (mode = to),
    })
    const left: string[] = []
    const { pushState } = window.history
    window.history.pushState = function (this: History, ...args) {
      left.push(mode)
      return pushState.apply(this, args)
    }
    await boot()
    left.length = 0
    mode = 'manual'
    await press('open a')
    expect([left, mode, step()]).toEqual([['auto'], 'manual', 1])
    delete (window.history as Partial<History>).pushState
    delete (window.history as Partial<History>).scrollRestoration
  })

  it('forward does not come to a layer that is gone', async () => {
    await boot()
    await press('open a')
    await back()
    await back(1)
    expect(step()).toBe(0)
    expect(shown()).toEqual([])
    expect(at()).toBe('two')
  })

  it('loaded again on the step of a layer, it goes back to the page', async () => {
    window.history.pushState(null, '', '/one')
    window.history.pushState({ key: 'k', idx: 1 }, '', '/two')
    window.history.pushState({ key: 'k', idx: 2, layer: 1 }, '')
    const router = createOrgRouter(routes)
    await still()
    expect(step()).toBe(0)
    expect(router.state.location.pathname).toBe('/two')
    router.dispose()
  })

  it('a browser that takes no more steps opens the layer all the same', async () => {
    await boot()
    vi.spyOn(window.history, 'pushState').mockImplementation(() => {
      throw new DOMException('too many', 'SecurityError')
    })
    await press('open a')
    expect(shown()).toEqual(['a'])
    vi.restoreAllMocks()
    await press('done')
    expect(at()).toBe('two')
    expect(shown()).toEqual([])
  })

  it('gives the focus back to what opened the layer', async () => {
    await boot()
    const opener = [...document.querySelectorAll('button')].find((b) => b.textContent === 'open popover')!
    opener.focus()
    await press('open popover')
    await back()
    expect(document.activeElement).toBe(opener)
  })
})

// The page asks before it is left (unsaved text): the router lets the history go, and takes it back.
describe('a page that does not want to be left', () => {
  const stays = () => {
    expect(at()).toBe('two')
    expect(window.location.pathname).toBe('/two')
    expect(blocker.state).toBe('blocked')
  }
  const leave = async () => {
    await act(async () => blocker.proceed!())
    await still()
  }

  it.each([
    ['closed by back', async () => void (await back())],
    ['closed by its button', async () => void (await press('done'))],
  ])('is left for the page before it, after a layer that was %s and an address changed under it', async (_, close) => {
    await boot()
    await press('open a')
    await act(async () => filter('new'))
    await close()
    block = true
    await back()
    stays()
    await leave()
    expect(at()).toBe('one')
    expect(window.location.pathname).toBe('/one')
  })

  it('is left for the page before it, also when it was loaded again on the step of a layer', async () => {
    window.history.pushState(null, '', '/zero')
    window.history.pushState({ key: 'j', idx: 1 }, '', '/one')
    window.history.pushState({ key: 'k', idx: 2 }, '', '/two')
    window.history.pushState({ key: 'k', idx: 2, layer: 1 }, '')
    const router = createOrgRouter(routes)
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    await act(async () => root!.render(<RouterProvider router={router} />))
    await still()
    expect(step()).toBe(0)
    block = true
    await back()
    stays()
    await leave()
    expect(at()).toBe('one')
  })

  it('and is asked for past its open layer, stays with it, and is not loaded again', async () => {
    await boot()
    await press('open a')
    block = true
    const go = vi.spyOn(window.history, 'go')
    await act(async () => void away(-1))
    await still()
    stays()
    expect(go).not.toHaveBeenCalledWith(0)
    expect(shown()).toEqual(['a'])
    expect(step()).toBe(1)
    await leave()
    expect(at()).toBe('one')
  })
})

describe('the history around a layer', () => {
  it('a page left past its open layer can be gone forward to', async () => {
    await boot()
    await press('open a')
    await act(async () => void away(-1))
    await still()
    expect(at()).toBe('one')
    await back(1)
    expect(at()).toBe('two')
  })

  it('a browser that takes long to go back is not asked twice', async () => {
    await boot()
    await press('open a')
    const go = window.history.go.bind(window.history)
    vi.spyOn(window.history, 'go').mockImplementation((by) => void setTimeout(() => go(by), 1200))
    await press('done')
    await act(async () => void (await new Promise((r) => setTimeout(r, 1400))))
    expect(window.history.go).toHaveBeenCalledTimes(1)
    expect(at()).toBe('two')
    expect(window.location.pathname).toBe('/two')
    expect(step()).toBe(0)
  })

  it('a question that opens because a layer is to close is the next to be closed', async () => {
    await boot()
    await press('open a')
    ask = true
    await back()
    expect(shown()).toEqual(['a', 'b'])
    expect(step()).toBe(2)
    await back()
    expect(shown()).toEqual(['a'])
    ask = false
    await back()
    expect(shown()).toEqual([])
    expect(at()).toBe('two')
  })

  it('an address written by hand under an open layer is the page’s after back', async () => {
    const router = await boot()
    await press('open a')
    rewriteAddress(router.state.location.key, 'acme')
    await back()
    expect(window.location.pathname).toBe('/o/acme/two')
    writeAddressOrg(null)
  })

  it('an address changed under a layer is still the page’s when it is loaded again there', async () => {
    await boot()
    await press('open popover')
    await act(async () => filter('new'))
    await still()
    // The two entries as a reload finds them: the page's own with the address from before.
    const left = window.history.state
    window.history.pushState(null, '', '/one')
    window.history.pushState({ key: left.under[0], idx: left.idx }, '', '/two')
    window.history.pushState(left, '', '/two?f=new')
    const router = createOrgRouter(routes)
    await still()
    expect(step()).toBe(0)
    expect(window.location.search).toBe('?f=new')
    expect(router.state.location.search).toBe('?f=new')
    router.dispose()
  })
})

const wait = (ms: number) => act(async () => void (await new Promise((r) => setTimeout(r, ms))))

describe('a page gone to from open layers', () => {
  it('has nothing of them ahead of it', async () => {
    await boot()
    await press('open a')
    await press('open b')
    await act(async () => void away('/three'))
    await still()
    expect(at()).toBe('three')
    await back(1)
    expect(at()).toBe('three')
    await back()
    expect(at()).toBe('two')
    expect(step()).toBe(0)
  })

  it('does not ask them to close first', async () => {
    asks = true
    await boot()
    await press('open a')
    ask = true
    // (The question is `b`. The page stays on show until the next one is there.)
    const seen: string[] = []
    const watch = new MutationObserver(() => {
      if (document.querySelector('[role="alertdialog"]')) seen.push('asked')
    })
    watch.observe(document.body, { childList: true, subtree: true })
    await act(async () => void away('/slow'))
    await wait(400)
    watch.disconnect()
    expect(seen).toEqual([])
    expect(at()).toBe('slow')
    await still()
    expect(step()).toBe(0)
    await back()
    expect(at()).toBe('two')
    expect(step()).toBe(0)
  })

  it('is left for the page the layer was on, also when it asked first', async () => {
    await boot()
    await press('open a')
    await act(async () => void away('/three'))
    await still()
    block = true
    await back()
    expect(at()).toBe('three')
    await act(async () => blocker.proceed!())
    await still()
    expect(at()).toBe('two')
    expect(window.location.pathname).toBe('/two')
  })

  it('leaves the address changed under the layer to the page it was on', async () => {
    await boot()
    await press('open a')
    await act(async () => filter('new'))
    await act(async () => void away('/three'))
    await still()
    // As a reload finds it: the page's own entry was written before the next page was gone to.
    createOrgRouter(routes).dispose()
    window.history.go(-1)
    await new Promise((r) => setTimeout(r, 60))
    expect(window.location.pathname + window.location.search).toBe('/two?f=new')
  })
})

describe('what is on its way', () => {
  it('a second change of the address under two layers is the one that stays', async () => {
    await boot()
    await press('open a')
    await press('open b')
    await act(async () => filter('one'))
    await back()
    expect(shown()).toEqual(['a'])
    await act(async () => filter('two'))
    await back()
    expect(shown()).toEqual([])
    expect(window.location.search).toBe('?f=two')
    expect(document.querySelector('main')!.dataset.filter).toBe('two')
  })

  it('a layer that opens while a refused back is taken back is closed by the next one', async () => {
    await boot()
    block = true
    const open = () => {
      window.removeEventListener('popstate', open)
      ;[...document.querySelectorAll('button')].find((b) => b.textContent === 'open a')!.click()
    }
    window.addEventListener('popstate', open)
    const from: string[] = []
    const push = window.history.pushState.bind(window.history)
    vi.spyOn(window.history, 'pushState').mockImplementation((...a) => {
      from.push(window.location.pathname)
      push(...a)
    })
    await back()
    await still()
    // Its step is made where it was opened, once the page is there again: made before, it would call the way there off.
    expect(from).toEqual(['/two'])
    expect(at()).toBe('two')
    expect(shown()).toEqual(['a'])
    expect(step()).toBe(1)
    await back()
    expect(shown()).toEqual([])
    expect(at()).toBe('two')
  })

  it('a step back the browser drops does not hold up the next page for good', async () => {
    await boot()
    await press('open a')
    vi.spyOn(window.history, 'go').mockImplementationOnce(() => {})
    await press('done')
    await act(async () => void away('/three'))
    await wait(5200)
    expect(at()).toBe('three')
    expect(window.location.pathname).toBe('/three')
  }, 15_000)

  it('a layer that opens after a step to nowhere has its own', async () => {
    await boot()
    await act(async () => void away(7))
    await press('open a')
    await wait(1100)
    expect(step()).toBe(1)
    await back()
    expect(shown()).toEqual([])
    expect(at()).toBe('two')
  })

  it('a layer over a place in the page that was linked to is closed by back', async () => {
    await boot()
    await act(async () => void (window.location.hash = 'part'))
    await still()
    await press('open a')
    await back()
    expect(shown()).toEqual([])
    expect(window.location.hash).toBe('#part')
  })
})

// The swipe that goes back, as the page has it: a touch at the edge, which closes a menu, and is then taken away.
describe('a finger on the page', () => {
  const touch = (type: string) =>
    act(async () => void window.dispatchEvent(Object.assign(new Event(type), { pointerType: 'touch' })))

  it('that swipes back closes the menu it touched beside, and nothing more', async () => {
    await boot()
    await press('open a')
    await press('open b')
    await touch('pointerdown')
    await press('done b')
    await touch('touchstart')
    await touch('touchcancel')
    await still()
    await back()
    expect(shown()).toEqual(['a'])
    expect(at()).toBe('two')
    await back()
    expect(shown()).toEqual([])
    expect(at()).toBe('two')
    await back()
    expect(at()).toBe('one')
  })

  it('that swipes back beside the only one stays on the page', async () => {
    await boot()
    await press('open a')
    await touch('pointerdown')
    await press('done')
    await touch('touchstart')
    await touch('touchcancel')
    await back()
    expect(at()).toBe('two')
    await back()
    expect(at()).toBe('one')
  })

  it('that is lifted leaves no step behind', async () => {
    await boot()
    await press('open a')
    await touch('pointerdown')
    await press('done')
    await touch('touchstart')
    expect(step()).toBe(1)
    await touch('touchend')
    await still()
    expect(step()).toBe(0)
  })

  it.each(['pen', 'touch'])('and no more there, with no touchend (%s), leaves no step behind', async (pointerType) => {
    await boot()
    await press('open a')
    const point = (type: string) =>
      act(async () => void window.dispatchEvent(Object.assign(new Event(type), { pointerType })))
    await point('pointerdown')
    await press('done')
    expect(step()).toBe(1)
    await point('pointerup')
    await still()
    expect(step()).toBe(0)
  })

  it('is still there when another one is lifted', async () => {
    await boot()
    await press('open a')
    const point = (type: string, pointerId: number) =>
      act(async () => void window.dispatchEvent(Object.assign(new Event(type), { pointerType: 'touch', pointerId })))
    await point('pointerdown', 1)
    await point('pointerdown', 2)
    await press('done')
    await point('pointerup', 1)
    await still()
    expect(step()).toBe(1)
    await point('pointerup', 2)
    await still()
    expect(step()).toBe(0)
  })

  it('that was never told to be lifted is forgotten with the next one', async () => {
    await boot()
    await press('open a')
    const point = (type: string, pointerId: number) =>
      act(
        async () =>
          void window.dispatchEvent(Object.assign(new Event(type), { pointerType: 'pen', pointerId, isPrimary: true })),
      )
    await point('pointerdown', 1)
    await point('pointerdown', 2)
    await press('done')
    await point('pointerup', 2)
    await still()
    expect(step()).toBe(0)
  })

  it('whose swipe came to nothing leaves no step behind either', async () => {
    await boot()
    await press('open a')
    await touch('pointerdown')
    await press('done')
    await touch('touchstart')
    await touch('touchcancel')
    await wait(3200)
    expect(step()).toBe(0)
    expect(at()).toBe('two')
  }, 15_000)
})

// iOS's own swipe from the edge, as WKWebView has it: the touch closes a menu as a press beside it does, the page is told
// that the finger was lifted when the system took it over, and the system goes back when it really is.
describe('a swipe from the edge that the page is told was lifted', () => {
  const point = (type: string, clientX: number, more = {}) =>
    act(
      async () =>
        void window.dispatchEvent(
          Object.assign(new Event(type), { pointerType: 'touch', isPrimary: true, pointerId: 1, clientX, ...more }),
        ),
    )
  // The press closes the topmost layer; the page then has the end of the touch.
  const begin = async (close = 'done', x = 4) => {
    await point('pointerdown', x)
    await act(async () => [...document.querySelectorAll('button')].find((b) => b.textContent === close)!.click())
    await point('touchstart', x)
  }
  const end = async (x = 4) => {
    await point('pointerup', x)
    await point('touchend', x)
  }
  const stayedOnce = async () => {
    await still()
    expect(shown()).toEqual([])
    expect(at()).toBe('two')
    expect(step()).toBe(0)
    expect(asked).toBe(0)
    await back()
    expect(at()).toBe('one')
  }

  it.each([
    ['at once', 0, false],
    ['a moment later', 4, false],
    ['when the finger was held for long', 1500, false],
    ['with reduced motion', 4, true],
  ])('goes back once: %s', async (_, ms, less) => {
    reduced = less
    await boot()
    await press('open a')
    await begin()
    await end()
    await wait(ms)
    window.history.back()
    await stayedOnce()
  })

  it('goes back once when back comes before the end of the touch', async () => {
    await boot()
    await press('open a')
    await begin()
    await back()
    await end()
    await stayedOnce()
  })

  it('leaves the layer under the one it closed', async () => {
    await boot()
    await press('open a')
    await press('open b')
    await begin('done b')
    await end()
    await wait(4)
    await back()
    expect(shown()).toEqual(['a'])
    expect(step()).toBe(1)
    await back()
    await stayedOnce()
  })

  it('goes back once when the page is touched again before a slow back arrives', async () => {
    await boot()
    await press('open a')
    await begin()
    await end()
    await point('pointerdown', 200)
    await point('touchstart', 200)
    await end(200)
    await wait(20)
    window.history.back()
    await stayedOnce()
  })

  it.each([
    ['touch', () => point('pointerdown', 200)],
    ['touch at the edge', () => point('pointerdown', 4)],
    ['key', () => point('keydown', 0)],
  ])('that came to nothing has its step taken away by the next %s', async (_, next) => {
    await boot()
    await press('open a')
    await begin()
    await end()
    await wait(1100)
    // Until then nothing shows that the finger is off the glass.
    expect(step()).toBe(1)
    await next()
    await still()
    await stayedOnce()
  })

  it('was only a tap when a click follows, and leaves no step behind', async () => {
    await boot()
    await press('open a')
    await begin()
    await end()
    await point('click', 4, { detail: 1 })
    await still()
    await stayedOnce()
  })

  it('leaves no empty step under a page that is gone to meanwhile', async () => {
    await boot()
    await press('open a')
    await begin()
    await end()
    await act(async () => void away('/three'))
    await still()
    expect(at()).toBe('three')
    await back()
    expect(at()).toBe('two')
    expect(step()).toBe(0)
  })

  it('counts from the last of several touches at the edge', async () => {
    await boot()
    await press('open a')
    await point('pointerdown', 4)
    await end()
    await wait(800)
    await begin()
    await end()
    await wait(400)
    await point('pointerdown', 200)
    window.history.back()
    await stayedOnce()
  })

  it('is one at the edge of what is seen of a page that is zoomed in', async () => {
    vi.stubGlobal('visualViewport', { offsetLeft: 100, scale: 2, width: 195 })
    await boot()
    await press('open a')
    await begin('done', 104)
    await end(104)
    await wait(4)
    window.history.back()
    await stayedOnce()
  })

  it('is waited for as long as the finger is held, where the system takes the touch away (Android)', async () => {
    await boot()
    await press('open a')
    await begin()
    await point('pointercancel', 4)
    await point('touchcancel', 4)
    await wait(3300)
    window.history.back()
    await stayedOnce()
  }, 15_000)

  it('is no swipe when it did not begin at an edge', async () => {
    await boot()
    await press('open a')
    await begin('done', 200)
    await end(200)
    await stayedOnce()
  })
})

// WebKit's swipe jumps over an entry a script made with no recent touch on the page, and over the one before it, which
// it takes for the one the person is on. A search opened from a bar the app draws is such an entry. Chrome has the like.
describe('a back that goes further than the step of the layer', () => {
  it.each([
    ['one page', -2],
    ['two pages', -3],
  ])('by %s closes the layer and stays on the page', async (_, by) => {
    await boot()
    await press('open menu')
    await press('to a')
    await press('done')
    await press('open a')
    block = true
    await back(by)
    expect(shown()).toEqual([])
    expect(at()).toBe('two')
    expect(window.location.pathname).toBe('/two')
    expect(step()).toBe(0)
    // Nobody was asked about unsaved text, and the page was never away.
    expect(asked).toBe(0)
    block = false
    await back()
    expect(at()).toBe('one')
  })

  it('closes only the topmost of two', async () => {
    await boot()
    await press('open a')
    await press('open b')
    await back(-3)
    expect(shown()).toEqual(['a'])
    expect(at()).toBe('two')
    expect(step()).toBe(1)
    await back(-2)
    expect(shown()).toEqual([])
    expect(at()).toBe('two')
  })

  it('leaves a layer that refuses to close, with its step', async () => {
    await boot()
    await press('open a')
    refuse = true
    await back(-2)
    expect(shown()).toEqual(['a'])
    expect(at()).toBe('two')
    expect(step()).toBe(1)
  })

  it('keeps an address that was changed under the layer', async () => {
    const router = await boot()
    await press('open popover')
    await act(async () => filter('new'))
    await back(-2)
    expect(shown()).toEqual([])
    expect(window.location.search).toBe('?f=new')
    expect(router.state.location.search).toBe('?f=new')
  })

  it('pressed twice at once closes the layer and does not lose the way', async () => {
    await boot()
    await press('open a')
    await press('open b')
    window.history.go(-3)
    await new Promise((r) => setTimeout(r, 1))
    window.history.back()
    await still()
    expect(window.location.pathname).toBe(`/${at()}`)
    expect(at()).toBe('two')
  })

  it('because the app asked for it leaves the page, also when it takes long', async () => {
    await boot()
    await press('open a')
    const go = window.history.go.bind(window.history)
    vi.spyOn(window.history, 'go').mockImplementation((by) => void setTimeout(() => go(by), 1300))
    await act(async () => void away(-1))
    await wait(1500)
    await still()
    expect(at()).toBe('one')
  })

  it('and cannot be made good is a page that was left', async () => {
    const router = await boot()
    await press('open a')
    const go = window.history.go.bind(window.history)
    vi.spyOn(window.history, 'go').mockImplementation(() => {})
    go(-2)
    await wait(5200)
    expect(router.state.location.pathname).toBe('/one')
    expect(at()).toBe('one')
  }, 15_000)
})

describe('another document that is being loaded', () => {
  it('is not called off by a layer that closes meanwhile', async () => {
    await boot()
    await press('open a')
    window.dispatchEvent(new Event('beforeunload'))
    const go = vi.spyOn(window.history, 'go')
    await press('done')
    expect(shown()).toEqual([])
    expect(go).not.toHaveBeenCalled()
  })

  it('is gone to once the layer it was chosen in has taken its step back', async () => {
    await boot()
    await press('open a')
    const at: number[] = []
    const item = [...document.querySelectorAll('button')].find((b) => b.textContent === 'done')!
    item.addEventListener('click', () => leaveBy(() => at.push(step())))
    await act(async () => item.click())
    await still()
    expect(shown()).toEqual([])
    expect(at).toEqual([0])
  })

  // The Navigation API, which jsdom has not.
  const navigation = () => {
    const target = new EventTarget()
    vi.stubGlobal('navigation', target)
    const go = (url: string, more = {}) =>
      target.dispatchEvent(
        Object.assign(new Event('navigate'), {
          destination: { sameDocument: false, url },
          downloadRequest: null,
          ...more,
        }),
      )
    return { target, go }
  }

  it.each([
    ['a file that is saved', 'https://a.test/x.zip', { downloadRequest: '' }],
    ['a mail address', 'mailto:a@example.com', {}],
  ])('is not what %s is', async (_, url, more) => {
    const { go } = navigation()
    await boot()
    await press('open a')
    go(url, more)
    await press('done')
    expect(step()).toBe(0)
  })

  it('and is stayed away from after all leaves no step behind', async () => {
    const { go, target } = navigation()
    await boot()
    await press('open a')
    go('https://a.test/')
    await press('done')
    expect(step()).toBe(1)
    target.dispatchEvent(new Event('navigateerror'))
    await still()
    expect(step()).toBe(0)
  })

  it("is still on its way when an entry of this page ends the browser's watch over it", async () => {
    const { go, target } = navigation()
    await boot()
    await press('open a')
    go('https://a.test/')
    // What Chromium and Firefox tell of a step of our own while a page loads. The load goes on.
    target.dispatchEvent(new Event('navigateerror'))
    go('https://a.test/', { destination: { sameDocument: true, url: 'https://a.test/' } })
    await still()
    await press('done')
    expect(step()).toBe(1)
  })

  it("was called off by the person's own back, and leaves no step behind", async () => {
    const { go, target } = navigation()
    await boot()
    await press('open a')
    await press('open b')
    go('https://a.test/')
    target.dispatchEvent(new Event('navigateerror'))
    go('https://a.test/', { navigationType: 'traverse', destination: { sameDocument: true, url: 'https://a.test/' } })
    await back()
    expect(shown()).toEqual(['a'])
    await press('done')
    expect(step()).toBe(0)
  })

  it('is still on its way when this page is shown for the first time', async () => {
    const { go } = navigation()
    await boot()
    await press('open a')
    go('https://a.test/')
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: false }))
    await press('done')
    expect(step()).toBe(1)
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
    await still()
    expect(step()).toBe(0)
  })

  it('is gone to at once when nothing is open', async () => {
    await boot()
    const go = vi.fn()
    leaveBy(go)
    expect(go).toHaveBeenCalledTimes(1)
  })
})

describe('a wide screen that is touched', () => {
  it('is as a narrow one', async () => {
    width = 1280
    coarse = true
    await boot()
    await press('open a')
    expect(step()).toBe(1)
    await back()
    expect(shown()).toEqual([])
    expect(at()).toBe('two')
    await back()
    expect(at()).toBe('one')
  })
})

describe('a wider screen with a mouse', () => {
  it('adds nothing to the history, and back leaves the page', async () => {
    width = 1280
    await boot()
    const before = window.history.length
    await press('open a')
    expect(step()).toBe(0)
    expect(window.history.length).toBe(before)
    await back()
    expect(at()).toBe('one')
  })

  it('that becomes narrow with a layer open adds no step for it, and one for the next', async () => {
    width = 1280
    await boot()
    await press('open a')
    width = 390
    await press('open b')
    expect(step()).toBe(1)
    await back()
    expect(shown()).toEqual(['a'])
    expect(at()).toBe('two')
  })

  it('that a narrow one became keeps the step until its layer closes', async () => {
    await boot()
    await press('open a')
    width = 1280
    await back()
    expect(shown()).toEqual([])
    expect(at()).toBe('two')
  })
})

// A shell that has `nav.layers` goes back itself: a layer has no step, the shell is told whether any is open, and its
// own gesture arrives as `nav.back` with the moment the finger came down.
describe('a shell that goes back itself', () => {
  let shell: FakeShell | undefined
  afterEach(async () => {
    // Unmounted first: what is released is still told to this shell.
    if (root) await act(async () => root!.unmount())
    root = undefined
    shell?.remove()
    shell = undefined
  })

  const inShell = (more: { calls?: string[]; events?: string[] } = {}) => {
    shell = installFakeShell({ platform: 'ios', calls: ['nav.layers'], events: ['nav.back'], ...more })
  }
  const start = async () => {
    inShell()
    return boot()
  }
  const told = () =>
    shell!.calls.filter((c) => c.name === 'nav.layers').map((c) => (c.payload as { open: boolean }).open)
  const navBack = async (began?: number) => {
    await act(async () => shell!.emit('nav.back', began === undefined ? {} : { began }))
    await still()
  }
  // A finger comes down now; what the page does next is later than that.
  const fingerDown = async () => {
    const began = Date.now()
    await wait(5)
    return began
  }
  const swipe = async () => navBack(await fingerDown())
  const point = (type: string) =>
    act(
      async () =>
        void window.dispatchEvent(
          Object.assign(new Event(type), { pointerType: 'touch', isPrimary: true, pointerId: 1, clientX: 4 }),
        ),
    )

  it('is told that Back works at an address of a heading, an entry the browser made, and it does', async () => {
    inShell({ calls: ['nav.layers', 'nav.back.state'] })
    await boot()
    const { idx } = window.history.state as { idx: number }
    const keys = new Set<unknown>()
    for (const [n, hash] of ['#a', '#b', '#a'].entries()) {
      await act(async () => void (window.location.hash = hash))
      await still()
      expect(window.history.state).toMatchObject({ idx: idx + n + 1, key: expect.any(String) })
      keys.add((window.history.state as { key: string }).key)
      expect(shell!.calls.findLast((c) => c.name === 'nav.back.state')!.payload).toMatchObject({ does: 'shell' })
    }
    expect(keys.size).toBe(3)
    await navBack()
    expect(window.location.hash).toBe('#b')
    await navBack()
    await navBack()
    expect(window.location.hash).toBe('')
    expect(at()).toBe('two')
  })

  it('says when its picture is gone, and is listened to only where it lists that', async () => {
    const calls = ['nav.layers', 'nav.back.state', 'nav.back.done']
    for (const says of [true, false]) {
      inShell({ calls, events: says ? ['nav.back', 'nav.back.gone'] : ['nav.back'] })
      await boot()
      await swipe()
      expect(at()).toBe('one')
      expect(underPicture()).toBe(true)
      shell!.emit('nav.back.gone')
      expect(underPicture()).toBe(!says)
      await act(async () => root!.unmount())
      root = undefined
      host.remove()
      shell!.remove()
    }
  })

  it('goes back once for each back, also where the picture is said to be gone too often', async () => {
    inShell({ calls: ['nav.layers', 'nav.back.state', 'nav.back.done'], events: ['nav.back', 'nav.back.gone'] })
    await boot()
    shell!.emit('nav.back.gone')
    await still()
    expect(at()).toBe('two')
    await act(async () => {
      shell!.emit('nav.back', { began: Date.now() })
      shell!.emit('nav.back.gone')
      shell!.emit('nav.back.gone')
    })
    await still()
    expect(at()).toBe('one')
    expect(underPicture()).toBe(false)
  })

  describe('two backs, of which the second comes before the page has taken the first', () => {
    const calls = ['nav.layers', 'nav.back.state', 'nav.back.done']
    const both = (between?: () => void) =>
      act(async () => {
        shell!.emit('nav.back', { began: Date.now() })
        shell!.emit('nav.back', { began: Date.now() })
        between?.()
      })

    it('are two pages', async () => {
      inShell({ calls })
      await boot()
      await both()
      await still()
      expect(at()).toBe('zero')
    })

    it('are a page and the layer that has opened meanwhile, and not a page more', async () => {
      inShell({ calls })
      await boot()
      let closed = 0
      let gone = () => {}
      await both(() => {
        gone = openLayer(() => {
          closed++
          gone()
        })
      })
      await still()
      expect(closed).toBe(1)
      expect(at()).toBe('one')
    })
  })

  it('is told at load, when a layer opens and when the last one closes, and at no other time', async () => {
    await start()
    expect(told()).toEqual([false])
    await press('open a')
    await press('open b')
    expect(told()).toEqual([false, true])
    await press('done b')
    await press('done')
    expect(told()).toEqual([false, true, false])
    await swipe()
    expect(at()).toBe('two')
    expect(told()).toEqual([false, true, false])
  })

  it.each([
    ['open a', 'a'],
    ['open sheet', 'sheet'],
    ['open menu', 'menu'],
    ['open popover', 'popover'],
  ])('closes what "%s" opened by nav.back, with no step of the history', async (button, name) => {
    await start()
    const before = window.history.length
    await press(button)
    expect(shown()).toEqual([name])
    expect(step()).toBe(0)
    expect(window.history.length).toBe(before)
    await swipe()
    expect(shown()).toEqual([])
    expect(at()).toBe('two')
    expect(asked).toBe(0)
    expect(told()).toEqual([false, true, false])
    await back()
    expect(at()).toBe('one')
  })

  it('closes one layer for each nav.back', async () => {
    await start()
    await press('open a')
    await press('open b')
    await swipe()
    expect(shown()).toEqual(['a'])
    expect(told()).toEqual([false, true])
    await swipe()
    expect(shown()).toEqual([])
    expect(at()).toBe('two')
  })

  it('leaves a layer that refuses to close, and the page', async () => {
    await start()
    await press('open a')
    refuse = true
    await swipe()
    expect(shown()).toEqual(['a'])
    expect(at()).toBe('two')
    expect(told()).toEqual([false, true])
    refuse = false
    await swipe()
    expect(shown()).toEqual([])
  })

  it('closes a question over a layer first', async () => {
    asks = true
    await start()
    await press('open a')
    expect(step()).toBe(0)
    ask = true
    await swipe()
    expect(shown()).toEqual(['a', 'b'])
    await swipe()
    expect(shown()).toEqual(['a'])
    expect(told()).toEqual([false, true])
  })

  it.each([
    ['the layer under it', ['open a', 'open b'], 'done b'],
    ['the page', ['open a'], 'done'],
  ])('does nothing more when the touch that began the gesture closed a layer: %s stays', async (_, opened, close) => {
    await start()
    for (const button of opened) await press(button)
    const began = await fingerDown()
    await press(close)
    await navBack(began)
    expect(shown()).toEqual(opened.length > 1 ? ['a'] : [])
    expect(at()).toBe('two')
    // The next gesture is its own.
    await swipe()
    expect(shown()).toEqual([])
    expect(at()).toBe('two')
  })

  it('closes only one when nav.back comes before the end of the touch', async () => {
    await start()
    await press('open a')
    await press('open b')
    const began = await fingerDown()
    await point('pointerdown')
    await press('done b')
    await point('touchstart')
    await navBack(began)
    await point('pointercancel')
    await point('touchcancel')
    await still()
    expect(shown()).toEqual(['a'])
    expect(at()).toBe('two')
  })

  it('takes a nav.back with no moment for the topmost layer, however lately one closed', async () => {
    await start()
    await press('open a')
    await press('open b')
    await press('done b')
    await navBack()
    expect(shown()).toEqual([])
    expect(at()).toBe('two')
  })

  it('is not told of no layer between a menu and the dialog it opens', async () => {
    await start()
    await press('open menu')
    await press('to a')
    expect(shown()).toEqual(['a'])
    expect(told()).toEqual([false, true])
  })

  it('is told at once of a layer that opens while a step of the history is on its way', async () => {
    await start()
    // There is no such entry: it is waited for in vain.
    await act(async () => void away(7))
    await press('open a')
    expect(told()).toEqual([false, true])
  })

  it.each([
    ['a page gone to from a layer', '/three' as const, 'three'],
    ['`navigate(-1)` with a layer open', -1 as const, 'one'],
  ])('is told that none is open after %s', async (_, to, page) => {
    await start()
    await press('open a')
    await act(async () => void away(to as string))
    await still()
    expect(at()).toBe(page)
    expect(told()).toEqual([false, true, false])
    if (page === 'three') {
      await back()
      expect(at()).toBe('two')
      expect(step()).toBe(0)
    }
  })

  it('is told again when the page is come back to as it was left', async () => {
    await start()
    window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true }))
    await still()
    expect(told()).toEqual([false, false])
  })

  it('is told on a wide screen that is touched too, and of nothing with a mouse there', async () => {
    width = 1280
    coarse = true
    await start()
    await press('open a')
    expect(step()).toBe(0)
    expect(told()).toEqual([false, true])
    await swipe()
    expect(shown()).toEqual([])
    expect(at()).toBe('two')
    coarse = false
    await press('open a')
    expect(step()).toBe(0)
    expect(told()).toEqual([false, true, false])
  })

  it.each([
    ['narrow', 'wide', 400, 1280],
    ['wide', 'narrow', 1280, 400],
  ])('keeps being told of a layer opened %s when the window becomes %s, until it closes', async (_a, _b, from, to) => {
    width = from
    coarse = true
    await start()
    await press('open a')
    width = to
    // (A pointer may come with the wide window: what is open stays the shell's to close.)
    coarse = to < 768
    window.dispatchEvent(new Event('resize'))
    await still()
    expect(told()).toEqual([false, true])
    await swipe()
    expect(shown()).toEqual([])
    expect(told()).toEqual([false, true, false])
    expect(at()).toBe('two')
  })

  it('goes by nothing that a clock set back has put in the future', async () => {
    await start()
    await press('open a')
    await press('open b')
    await press('done b')
    const now = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now - 60_000)
    await navBack(now - 60_000)
    clock.mockRestore()
    expect(shown()).toEqual([])
    await press('open a')
    await navBack(Date.now() + 60_000)
    expect(shown()).toEqual([])
  })

  it.each([
    ['the call', { events: [] }],
    ['the event', { calls: [] }],
  ])('has steps as before in a shell that lists only %s', async (_, without) => {
    inShell(without)
    await boot()
    await press('open a')
    expect(step()).toBe(1)
    await navBack()
    expect(shown()).toEqual(['a'])
    expect(told()).toEqual([])
    await back()
    expect(shown()).toEqual([])
  })
})
