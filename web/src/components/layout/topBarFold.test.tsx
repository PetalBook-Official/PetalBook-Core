import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FOLD, FOLD_MAX, hideBefore, hideFrom, pickFold } from './topBarFold'
import { TopBar, useBarFold } from './TopBar'
import { installDomShims } from '@/testing/harness'

vi.mock('@/components/notifications/NotificationBell', () => ({ NotificationBell: () => <i data-testid="bell" /> }))
vi.mock('./SidebarToggle', () => ({ SidebarToggle: () => null }))

installDomShims()

describe('pickFold', () => {
  it('takes the smallest step at which the bar fits', () => {
    expect(pickFold(() => true)).toBe(0)
    expect(pickFold((s) => s >= 2)).toBe(2)
    expect(pickFold((s) => s >= 4)).toBe(4)
  })

  it('ends on the last step when nothing fits, without trying beyond it', () => {
    const tried: number[] = []
    expect(
      pickFold((s) => {
        tried.push(s)
        return false
      }),
    ).toBe(FOLD_MAX)
    expect(tried).toEqual([0, 1, 2, 3])
  })

  it('finds the same step from wherever it begins, and with one look or two where it begins at the right one', () => {
    for (let right = 0; right <= FOLD_MAX; right++)
      for (let from = 0; from <= FOLD_MAX; from++) {
        const tried: number[] = []
        const fits = (s: number) => (tried.push(s), s >= right)
        expect(pickFold(fits, FOLD_MAX, from), `${right} from ${from}`).toBe(right)
        expect(new Set(tried).size).toBe(tried.length)
        if (from === right) expect(tried.length).toBeLessThanOrEqual(2)
      }
  })
})

describe('the order in which a bar gives up room', () => {
  it('goes words and sort, then extras and new things, then switches, then secondary buttons', () => {
    expect(FOLD.words).toBe(FOLD.sort)
    expect(FOLD.sort).toBeLessThan(FOLD.extras)
    expect(FOLD.extras).toBe(FOLD.create)
    expect(FOLD.create).toBeLessThan(FOLD.switches)
    expect(FOLD.switches).toBeLessThan(FOLD.secondary)
    expect(FOLD.secondary).toBe(FOLD_MAX)
  })

  it('has a class for each step, named after it', () => {
    for (const step of [1, 2, 3, 4] as const) {
      expect(hideFrom[step]).toBe(`fold-${step}:hidden`)
      expect(hideBefore[step]).toBe(`calm-${step}:hidden`)
    }
  })
})

// jsdom does no layout: what the bar measures is made up from the step it is on. `need[step]` is the width the bar's
// content takes at that step; the bar has `room`.
// `head` does the same for the title area, the bar's child that holds the title.
function measured(need: number[], room: number, head?: { need: number[]; room: number }) {
  const isHead = (el: HTMLElement) => !!head && el.parentElement?.tagName === 'HEADER' && el.textContent === 'title'
  const step = (el: HTMLElement) => Number(el.closest('header')?.dataset.fold ?? 0)
  const scroll = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
    if (this.tagName === 'HEADER') return need[step(this)]
    return isHead(this) ? head!.need[step(this)] : 0
  })
  const client = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) {
    if (this.tagName === 'HEADER') return room
    return isHead(this) ? head!.room : 0
  })
  return () => {
    scroll.mockRestore()
    client.mockRestore()
  }
}

function Probe() {
  return <span data-testid="step">{useBarFold()}</span>
}

describe('TopBar', () => {
  let host: HTMLElement | null = null
  let restore: (() => void) | null = null
  afterEach(() => {
    restore?.()
    host?.remove()
    restore = null
    host = null
  })

  async function mount(need: number[], room: number, head?: { need: number[]; room: number }) {
    restore = measured(need, room, head)
    host = document.createElement('div')
    document.body.append(host)
    const root = createRoot(host)
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    await act(async () =>
      root.render(
        <MemoryRouter>
          <TopBar actions={<Probe />}>title</TopBar>
        </MemoryRouter>,
      ),
    )
    return host.querySelector('header')!
  }

  it('shows everything while it has the room', async () => {
    const bar = await mount([500, 450, 400, 350, 300], 600)
    expect(bar.dataset.fold).toBe('0')
    expect(host!.querySelector('[data-testid=step]')!.textContent).toBe('0')
  })

  it('folds as far as it must and hands the step to the menus', async () => {
    const bar = await mount([700, 640, 590, 520, 450], 600)
    expect(bar.dataset.fold).toBe('2')
    expect(host!.querySelector('[data-testid=step]')!.textContent).toBe('2')
  })

  it('stops at the last step when even that does not fit, and keeps the bell', async () => {
    const bar = await mount([700, 690, 680, 670, 660], 300)
    expect(bar.dataset.fold).toBe(String(FOLD_MAX))
    expect(host!.querySelector('[data-testid=bell]')).not.toBeNull()
  })

  it('folds further when the title area runs over, though the bar itself does not', async () => {
    // The names of a trail have a least width: past it they run over their neighbors inside the bar, which the
    // bar's own width does not show.
    const bar = await mount([500, 500, 500, 500, 500], 600, { need: [300, 300, 300, 100, 100], room: 150 })
    expect(bar.dataset.fold).toBe('3')
  })

  it('fits again when a part deep in the title comes, though no box changes its size', async () => {
    const real = globalThis.ResizeObserver
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
    // The trail gets more names (a page that became wider): it needs one step more.
    const names = () => document.querySelectorAll('[data-testid=trail] li').length
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (
      this: HTMLElement,
    ) {
      return this.dataset.slot === 'bar-title' && names() > 1 && this.closest('header')!.dataset.fold === '0' ? 200 : 0
    })
    restore = () => scroll.mockRestore()
    host = document.body.appendChild(document.createElement('div'))
    const root = createRoot(host)
    const draw = (parts: string[]) =>
      act(async () =>
        root.render(
          <MemoryRouter>
            <TopBar>
              <nav data-testid="trail">
                <ol>
                  {parts.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ol>
              </nav>
            </TopBar>
          </MemoryRouter>,
        ),
      )
    try {
      await draw(['a'])
      expect(host.querySelector('header')!.dataset.fold).toBe('0')
      await draw(['a', 'b', 'c'])
      await act(async () => new Promise((r) => setTimeout(r, 60)))
      expect(host.querySelector('header')!.dataset.fold).toBe('1')
    } finally {
      globalThis.ResizeObserver = real
    }
  })

  it('says that it measures while it does, so that no transition is under way, and not after', async () => {
    const seen: boolean[] = []
    const bar = await mount([700, 640, 590, 520, 450], 600)
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
      if (this.tagName === 'HEADER') seen.push(this.hasAttribute('data-measuring'))
      return 0
    })
    const again = document.body.appendChild(document.createElement('div'))
    const root = createRoot(again)
    await act(async () =>
      root.render(
        <MemoryRouter>
          <TopBar>title</TopBar>
        </MemoryRouter>,
      ),
    )
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.every(Boolean)).toBe(true)
    expect(bar.hasAttribute('data-measuring')).toBe(false)
    expect(again.querySelector('header')!.hasAttribute('data-measuring')).toBe(false)
    await act(async () => root.unmount())
    again.remove()
  })

  it('folds further when its end runs into the room kept at its side, as beside the status of the system', async () => {
    const kept = document.head.appendChild(document.createElement('style'))
    kept.textContent = 'header { padding-right: 156px }'
    const rects = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      const step = Number(this.closest('header')?.dataset.fold ?? 0)
      return new DOMRect(0, 0, this.tagName === 'HEADER' ? 600 : 600 - 60 * step, 56)
    })
    try {
      expect((await mount([500, 500, 500, 500, 500], 600)).dataset.fold).toBe('3')
    } finally {
      rects.mockRestore()
      kept.remove()
    }
  })

  it('measures again when the title changes size, not only the bar and its actions', async () => {
    const watched: Element[] = []
    const callbacks: ResizeObserverCallback[] = []
    const real = globalThis.ResizeObserver
    globalThis.ResizeObserver = class {
      constructor(cb: ResizeObserverCallback) {
        callbacks.push(cb)
      }
      observe(el: Element) {
        watched.push(el)
      }
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver
    try {
      await mount([500, 450, 400, 350, 300], 600)
      const title = [...host!.querySelectorAll('header > div')].find((d) => d.textContent === 'title')!
      expect(title).toBeTruthy()
      expect(watched).toContain(title)
    } finally {
      globalThis.ResizeObserver = real
    }
  })
})
