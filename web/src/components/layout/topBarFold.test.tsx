import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FOLD, FOLD_MAX, hideBefore, hideFrom, pickFold } from './topBarFold'
import { TopBar, useBarFold } from './TopBar'
import { installDomShims } from '@/testing/harness'
import { setWidth } from '@/testing/phoneApp'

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

  // A phone's page without Back: where the title stands at each step, `left` from the bar's edge and 100 px wide.
  async function centeredAt(lefts: number[]) {
    setWidth(390)
    const place = (name: 'offsetLeft' | 'offsetWidth', value: (el: HTMLElement) => number) =>
      Object.defineProperty(HTMLElement.prototype, name, {
        configurable: true,
        get(this: HTMLElement) {
          return this.dataset.slot === 'bar-title' ? value(this) : 0
        },
      })
    place('offsetLeft', (el) => lefts[Number(el.closest('header')!.dataset.fold)])
    place('offsetWidth', () => 100)
    try {
      return await mount([390, 390, 390, 390, 390], 390)
    } finally {
      delete (HTMLElement.prototype as { offsetLeft?: unknown }).offsetLeft
      delete (HTMLElement.prototype as { offsetWidth?: unknown }).offsetWidth
    }
  }

  it('folds a centered bar on until the title is in the middle', async () => {
    const bar = await centeredAt([40, 80, 145, 145, 145])
    expect(bar.hasAttribute('data-centered')).toBe(true)
    expect(bar.dataset.fold).toBe('2')
  })

  it('folds no further than it fits for a title that no step can put in the middle', async () => {
    const bar = await centeredAt([40, 40, 40, 40, 40])
    expect(bar.dataset.fold).toBe('0')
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
