// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ChipInput } from '@/components/editor/ChipInput'
import { installWindowEdges } from './windowEdges'
import { viewOf } from './keepPlace'

// Where the list of a field stands. jsdom has no layout: the field stands where a test says, 36 px high, in a page 393 px
// high, and the box it scrolls in is said to have been scrolled.

const root = document.documentElement
const view = Object.assign(new EventTarget(), { height: 393, width: 852, offsetTop: 0, scale: 1 })
let fieldAt = 0
let scrolled = 0
let undo: (() => void)[] = []

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  scrolled = 0
  Object.assign(view, { height: 393 })
  vi.stubGlobal('visualViewport', view)
  vi.stubGlobal('innerHeight', 393)
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce') }))
  Object.defineProperty(root, 'clientHeight', { value: 393, configurable: true })
  Object.defineProperty(root, 'scrollTop', { configurable: true, get: () => scrolled, set: (y) => (scrolled = y) })
  const at = () => new DOMRect(0, fieldAt - scrolled, 300, 36)
  vi.spyOn(HTMLElement.prototype, 'offsetParent', 'get').mockImplementation(function (this: HTMLElement) {
    return this.parentElement
  })
  vi.spyOn(HTMLUListElement.prototype, 'scrollHeight', 'get').mockReturnValue(360)
  vi.spyOn(HTMLDivElement.prototype, 'getBoundingClientRect').mockImplementation(at)
  vi.spyOn(HTMLInputElement.prototype, 'getBoundingClientRect').mockImplementation(at)
  undo = [installWindowEdges()]
})
afterEach(() => {
  act(() => undo.reverse().forEach((f) => f()))
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  Reflect.deleteProperty(root, 'clientHeight')
  Reflect.deleteProperty(root, 'scrollTop')
  document.body.innerHTML = ''
})

const keyboard = (left: number) =>
  act(async () => {
    view.height = left
    view.dispatchEvent(new Event('resize'))
    await new Promise((r) => setTimeout(r, 50))
  })

async function open(top: number, left: number) {
  fieldAt = top
  const el = document.body.appendChild(document.createElement('main'))
  const app = createRoot(el)
  undo.push(() => app.unmount())
  const used = Array.from({ length: 8 }, (_, i) => ({ value: `tag ${i}`, pages: 1 }))
  act(() =>
    app.render(
      <ChipInput
        values={[]}
        onChange={() => {}}
        used={used}
        icon={null}
        placeholder="Tags"
        label="Tags"
        removeLabel={String}
      />,
    ),
  )
  if (left < 393) await keyboard(left)
  await act(async () => {
    el.querySelector('input')!.focus()
    await new Promise((r) => setTimeout(r, 50))
  })
  return el.querySelector<HTMLElement>('[role="listbox"]')!
}
const px = (el: HTMLElement) => parseFloat(el.style.maxHeight)

describe('the list of a field', () => {
  it('opens below it, as high as it may be', async () => {
    const list = await open(60, 393)
    expect([list.dataset.side, px(list)]).toEqual(['bottom', 240])
  })

  it('opens above it where there is more room, and is not higher than that', async () => {
    const list = await open(200, 393)
    expect(list.dataset.side).toBe('bottom')
    await act(async () => {
      fieldAt = 320
      window.dispatchEvent(new Event('scroll'))
      await new Promise((r) => setTimeout(r, 50))
    })
    expect([list.dataset.side, px(list)]).toEqual(['top', 240])
  })

  it('has its field brought higher over a keyboard, and ends above it, with three rows', async () => {
    const list = await open(140, 184)
    const field = fieldAt - scrolled
    expect(field).toBe(4)
    expect(list.dataset.side).toBe('bottom')
    expect(field + 36 + 4 + px(list)).toBeLessThanOrEqual(184)
    // Three rows of 32 px, as they are where three of 44 do not fit.
    expect(list.hasAttribute('data-tight')).toBe(true)
    expect(px(list)).toBeGreaterThanOrEqual(3 * 32 + 4)
  })

  it('goes with the keyboard as that gets higher or lower', async () => {
    const list = await open(20, 300)
    expect(px(list)).toBe(236)
    await keyboard(200)
    expect(fieldAt - scrolled + 40 + px(list)).toBeLessThanOrEqual(200)
    await keyboard(393)
    expect(px(list)).toBe(240)
  })

  it('has the bar at the top of the page go where little is in view, and come back with it', async () => {
    document.body.innerHTML = ''
    await open(140, 184)
    expect(root.hasAttribute('data-list-low')).toBe(true)
    const bar = document.querySelector('main')!.appendChild(document.createElement('header'))
    bar.className = 'bar-strip sticky'
    bar.style.cssText = 'position: sticky; top: 0px'
    bar.getBoundingClientRect = () => new DOMRect(0, 0, 800, 61)
    expect(viewOf(null).top).toBe(0)
    await act(async () => document.querySelector('input')!.blur())
    expect(root.hasAttribute('data-list-low')).toBe(false)
    expect(viewOf(null).top).toBe(61)
  })
})
