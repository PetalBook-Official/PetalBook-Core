// @vitest-environment jsdom
import { act, useRef, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SPLIT_DEFAULT, SPLIT_RATIO_KEY, clampSplit, getSplitRatio, splitBounds } from '@/lib/editPrefs'
import { installDomShims } from '@/testing/harness'
import toolbarSource from './EditorToolbar.tsx?raw'
import sessionSource from './EditorSession.tsx?raw'
import skeletonSource from '../skeletons.tsx?raw'
import { SplitDivider } from './SplitDivider'

// The handle between the panes of the split view: keys, drag, clamping, reset, and what is stored. jsdom has no layout,
// so the grid is given a width and a left edge by hand.

const WIDTH = 1000

function Host({
  initial = getSplitRatio(),
  width = WIDTH,
  show = true,
}: {
  initial?: number
  width?: number
  show?: boolean
}) {
  const grid = useRef<HTMLDivElement>(null)
  const [ratio, setRatio] = useState(initial)
  return (
    <div
      ref={(el) => {
        grid.current = el
        if (el)
          el.getBoundingClientRect = () => ({
            left: 0,
            width,
            right: width,
            top: 0,
            bottom: 0,
            height: 0,
            x: 0,
            y: 0,
            toJSON() {},
          })
      }}
      style={{ '--split': ratio } as React.CSSProperties}
    >
      {show && <SplitDivider gridRef={grid} ratio={ratio} onCommit={setRatio} />}
    </div>
  )
}

let host: HTMLDivElement
let root: Root
beforeAll(() => {
  installDomShims()
  Element.prototype.setPointerCapture = function () {}
  Element.prototype.releasePointerCapture = function () {}
  Element.prototype.hasPointerCapture = () => true
})
beforeEach(() => {
  localStorage.clear()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.restoreAllMocks()
})

const mount = (props: Parameters<typeof Host>[0] = {}) => act(async () => root.render(<Host {...props} />))
const divider = () => host.querySelector<HTMLElement>('[data-slot="split-divider"]')!
const grid = () => divider().parentElement as HTMLElement
const valueNow = () => Number(divider().getAttribute('aria-valuenow'))
const key = (k: string, init: KeyboardEventInit = {}) =>
  act(
    async () =>
      void divider().dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init })),
  )
function pointer(type: string, clientX: number) {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, button: 0 })
  Object.defineProperty(e, 'pointerId', { value: 1 })
  Object.defineProperty(e, 'pointerType', { value: 'mouse' })
  return act(async () => void divider().dispatchEvent(e))
}

describe('the divider as a control', () => {
  it('is a focusable vertical separator with a label and a value range', async () => {
    await mount()
    const d = divider()
    expect(d.getAttribute('role')).toBe('separator')
    expect(d.getAttribute('aria-orientation')).toBe('vertical')
    expect(d.tabIndex).toBe(0)
    expect(d.getAttribute('aria-label')).toBeTruthy()
    expect(valueNow()).toBe(50)
    expect(d.getAttribute('aria-valuemin')).toBe('28')
    expect(d.getAttribute('aria-valuemax')).toBe('72')
  })

  it('moves by a step with the arrow keys, by five with Shift, and stores each move', async () => {
    await mount()
    await key('ArrowRight')
    expect(valueNow()).toBe(52)
    expect(localStorage.getItem(SPLIT_RATIO_KEY)).toBe('0.52')
    await key('ArrowLeft')
    await key('ArrowLeft')
    expect(valueNow()).toBe(48)
    await key('ArrowRight', { shiftKey: true })
    expect(valueNow()).toBe(58)
    expect(grid().style.getPropertyValue('--split')).toBe('0.58')
  })

  it('goes to the limits with Home and End, and stays inside them', async () => {
    await mount()
    await key('Home')
    expect(valueNow()).toBe(28)
    await key('ArrowLeft')
    expect(valueNow()).toBe(28)
    await key('End')
    expect(valueNow()).toBe(72)
    await key('ArrowRight', { shiftKey: true })
    expect(valueNow()).toBe(72)
  })

  it('resets to 50/50 on Enter and on a double click, and forgets the stored value', async () => {
    await mount({ initial: 0.3 })
    expect(valueNow()).toBe(30)
    await key('Enter')
    expect(valueNow()).toBe(50)
    expect(localStorage.getItem(SPLIT_RATIO_KEY)).toBeNull()
    await key('End')
    expect(localStorage.getItem(SPLIT_RATIO_KEY)).toBe('0.72')
    await act(async () => void divider().dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
    expect(valueNow()).toBe(50)
    expect(localStorage.getItem(SPLIT_RATIO_KEY)).toBeNull()
  })

  it('ignores other keys', async () => {
    await mount()
    const e = new KeyboardEvent('keydown', { key: 'a', bubbles: true, cancelable: true })
    await act(async () => void divider().dispatchEvent(e))
    expect(e.defaultPrevented).toBe(false)
    expect(valueNow()).toBe(50)
  })
})

describe('dragging', () => {
  it('follows the pointer without storing, then stores once at the end', async () => {
    await mount()
    const set = vi.spyOn(Storage.prototype, 'setItem')
    await pointer('pointerdown', 500)
    expect(grid().hasAttribute('data-resizing')).toBe(true)
    await pointer('pointermove', 400)
    expect(grid().style.getPropertyValue('--split')).toBe('0.4')
    await pointer('pointermove', 350)
    expect(grid().style.getPropertyValue('--split')).toBe('0.35')
    expect(valueNow()).toBe(35)
    expect(set).not.toHaveBeenCalled()
    await pointer('pointerup', 350)
    expect(grid().hasAttribute('data-resizing')).toBe(false)
    expect(set).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem(SPLIT_RATIO_KEY)).toBe('0.35')
  })

  it('holds both panes at their minimum width', async () => {
    await mount()
    await pointer('pointerdown', 500)
    await pointer('pointermove', 10)
    expect(grid().style.getPropertyValue('--split')).toBe('0.28')
    await pointer('pointermove', 990)
    expect(grid().style.getPropertyValue('--split')).toBe('0.72')
    await pointer('pointerup', 990)
    expect(localStorage.getItem(SPLIT_RATIO_KEY)).toBe('0.72')
  })

  it('does nothing for a move without a press', async () => {
    await mount()
    await pointer('pointermove', 100)
    expect(valueNow()).toBe(50)
  })

  it('reports the limits for the width it has (half and half where two panes do not fit)', async () => {
    await mount({ width: 500 })
    expect(divider().getAttribute('aria-valuemin')).toBe('50')
    expect(divider().getAttribute('aria-valuemax')).toBe('50')
    await key('End')
    expect(valueNow()).toBe(50)
  })
})

describe('a drag that does not end with a release', () => {
  it('ends on a cancelled pointer, storing where it was', async () => {
    await mount()
    await pointer('pointerdown', 500)
    await pointer('pointermove', 400)
    await pointer('pointercancel', 400)
    expect(grid().hasAttribute('data-resizing')).toBe(false)
    expect(localStorage.getItem(SPLIT_RATIO_KEY)).toBe('0.4')
    await pointer('pointermove', 300)
    expect(grid().style.getPropertyValue('--split')).toBe('0.4')
  })

  it('ends when the pointer capture is lost, and a later move does not move the divider', async () => {
    await mount()
    await pointer('pointerdown', 500)
    await pointer('pointermove', 400)
    await pointer('lostpointercapture', 400)
    expect(grid().hasAttribute('data-resizing')).toBe(false)
    expect(localStorage.getItem(SPLIT_RATIO_KEY)).toBe('0.4')
    await pointer('pointermove', 300)
    expect(grid().style.getPropertyValue('--split')).toBe('0.4')
    expect(valueNow()).toBe(40)
  })

  it('leaves no resizing mark when the divider goes away during a drag', async () => {
    await mount()
    const g = grid()
    await pointer('pointerdown', 500)
    expect(g.hasAttribute('data-resizing')).toBe(true)
    await act(async () => root.render(<Host show={false} />))
    expect(g.hasAttribute('data-resizing')).toBe(false)
  })
})

describe('what is stored', () => {
  it('is only a change: a click without a move, or a key at the limit, writes nothing', async () => {
    await mount({ initial: 0.1 })
    const set = vi.spyOn(Storage.prototype, 'setItem')
    const remove = vi.spyOn(Storage.prototype, 'removeItem')
    await pointer('pointerdown', 280)
    await pointer('pointerup', 280)
    await key('Home')
    await key('ArrowLeft')
    expect(valueNow()).toBe(28)
    expect(set).not.toHaveBeenCalled()
    expect(remove).not.toHaveBeenCalled()
  })

  it('does not write for Enter or a double click when it is already 50/50', async () => {
    await mount()
    const remove = vi.spyOn(Storage.prototype, 'removeItem')
    await key('Enter')
    await act(async () => void divider().dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
    expect(remove).not.toHaveBeenCalled()
  })

  it('can be read back from the limit of a very wide container', async () => {
    await mount({ width: 3000 })
    await key('Home')
    const stored = Number(localStorage.getItem(SPLIT_RATIO_KEY))
    expect(stored).toBeLessThan(0.1)
    expect(getSplitRatio()).toBe(stored)
    await key('End')
    expect(getSplitRatio()).toBe(Number(localStorage.getItem(SPLIT_RATIO_KEY)))
    expect(getSplitRatio()).toBeGreaterThan(0.9)
  })
})

describe('the stored ratio', () => {
  it('is read back, and a bad value is the default', () => {
    expect(getSplitRatio()).toBe(SPLIT_DEFAULT)
    localStorage.setItem(SPLIT_RATIO_KEY, '0.35')
    expect(getSplitRatio()).toBe(0.35)
    for (const bad of ['abc', '0', '1', '-3', 'NaN']) {
      localStorage.setItem(SPLIT_RATIO_KEY, bad)
      expect(getSplitRatio()).toBe(SPLIT_DEFAULT)
    }
  })

  it('starts the divider where it was left', async () => {
    localStorage.setItem(SPLIT_RATIO_KEY, '0.35')
    await mount()
    expect(valueNow()).toBe(35)
  })

  it('is held to the width, as the window shrinks', () => {
    expect(clampSplit(0.1, 1000)).toBeCloseTo(0.28)
    expect(clampSplit(0.95, 1000)).toBeCloseTo(0.72)
    expect(clampSplit(0.1, 400)).toBe(0.5)
    expect(clampSplit(Number.NaN, 1000)).toBe(SPLIT_DEFAULT)
    expect(splitBounds(0)).toEqual({ min: 0, max: 1 })
  })
})

describe('the bars above the two panes', () => {
  it('both take their height from the one token', () => {
    expect(toolbarSource).toContain('editorBar')
    expect(sessionSource).toMatch(/\$\{editorBar\} flex items-center gap-2 border-b/)
    expect(skeletonSource).toContain('h-(--editor-bar-h)')
  })
})
