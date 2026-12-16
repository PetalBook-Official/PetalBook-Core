// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Masonry } from './Masonry'

// The masonry packs cards of any height into the columns without moving them: each card is told how many 1px rows it
// takes (its height and the gap under it), and the grid places it in the highest free spot.

let host: HTMLElement
let root: Root
let watchers: ((entries: { target: Element }[]) => void)[]
const roDisconnect = vi.fn()
beforeEach(() => {
  watchers = []
  roDisconnect.mockClear()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: (entries: { target: Element }[]) => void) {
        watchers.push(cb)
      }
      observe() {}
      unobserve() {}
      disconnect() {
        roDisconnect()
      }
    },
  )
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    return { height: Number(this.dataset.h ?? 0) } as DOMRect
  })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
const rows = () => [...host.querySelectorAll<HTMLElement>('[data-card]')].map((c) => c.style.gridRowEnd)
const draw = (cards: number[]) =>
  act(async () => {
    root.render(
      <Masonry data-slot="m" gap={1.5}>
        {cards.map((h, i) => (
          <section key={i} data-card data-h={h} />
        ))}
      </Masonry>,
    )
  })

describe('the masonry', () => {
  it('gives each card as many rows as its height and the gap under it', async () => {
    await draw([100, 250.5])
    expect(rows()).toEqual(['span 124', 'span 275'])
  })

  it('follows a card that changes size', async () => {
    await draw([100, 200])
    const second = host.querySelectorAll<HTMLElement>('[data-card]')[1]
    second.dataset.h = '300'
    // In the next frame, not inside the notification: that makes the browser report a loop at every resize.
    await act(async () => {
      watchers.forEach((w) => w([{ target: second }]))
      expect(rows()).toEqual(['span 124', 'span 224'])
      await new Promise((r) => requestAnimationFrame(() => r(0)))
    })
    expect(rows()).toEqual(['span 124', 'span 324'])
  })

  it('places a card that comes later', async () => {
    await draw([100])
    await draw([100, 50])
    await act(async () => {})
    expect(rows()).toEqual(['span 124', 'span 74'])
  })

  it('takes its gap in rem, at the size of the root font', async () => {
    document.documentElement.style.fontSize = '20px'
    try {
      await draw([100])
      expect(rows()).toEqual(['span 130'])
    } finally {
      document.documentElement.style.fontSize = ''
    }
  })

  it('measures every card before it sets any span', async () => {
    await draw([100, 200])
    const cards = [...host.querySelectorAll<HTMLElement>('[data-card]')]
    const seen: string[] = []
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      seen.push(cards.map((c) => c.style.gridRowEnd).join('|'))
      return { height: Number(this.dataset.h ?? 0) + 50 } as DOMRect
    })
    const before = cards.map((c) => c.style.gridRowEnd).join('|')
    await act(async () => {
      watchers.forEach((w) => w([{ target: cards[0] }]))
      await new Promise((r) => requestAnimationFrame(() => r(0)))
    })
    expect(seen.length).toBeGreaterThan(1)
    expect(seen.every((x) => x === before)).toBe(true)
    expect(rows()).toEqual(['span 174', 'span 274'])
  })

  it('stops both observers when it goes away', async () => {
    const mo = vi.spyOn(MutationObserver.prototype, 'disconnect')
    await draw([10])
    expect(roDisconnect).not.toHaveBeenCalled()
    await act(async () => root.render(<div />))
    expect(roDisconnect).toHaveBeenCalledTimes(1)
    expect(mo).toHaveBeenCalledTimes(1)
  })

  it('drops its spans and its 1px rows on paper, which is not measured at the width of the screen', async () => {
    await draw([10])
    const cls = host.querySelector('[data-slot="m"]')!.className
    expect(cls).toContain('print:[grid-auto-rows:auto]')
    expect(cls).toContain('print:[&>*]:[grid-row-end:auto]!')
    expect(cls).toContain('print:gap-y-6')
    expect(cls).toContain('print:[&>*]:break-inside-avoid')
  })

  it('is a grid of 1px rows that fills the columns by the width and does not stretch the cards', async () => {
    await draw([10])
    const cls = host.querySelector('[data-slot="m"]')!.className
    expect(cls).toContain('[grid-auto-rows:1px]')
    expect(cls).toContain('[grid-auto-flow:row_dense]')
    expect(cls).toContain('items-start')
    expect(cls).toMatch(/minmax\(min\(100%,\d+rem\),1fr\)/)
  })
})
