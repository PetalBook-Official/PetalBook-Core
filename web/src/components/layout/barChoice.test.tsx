// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Code, Columns2, Type } from 'lucide-react'
import { BarChoice } from './BarChoice'

// The one of several in a capsule: where its pill is, and when it slides there. jsdom lays nothing out: each place is as
// wide as the test says, side by side.

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

let root: Root
let host: HTMLElement
let width = 46
let resized = () => {}
beforeEach(() => {
  width = 46
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(fn: () => void) {
        resized = () => act(fn)
      }
      observe() {}
      disconnect() {}
    },
  )
  vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockImplementation(function (this: HTMLElement) {
    return this.tagName === 'BUTTON' ? width : 0
  })
  vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get').mockImplementation(function (this: HTMLElement) {
    return [...this.parentElement!.querySelectorAll('button')].indexOf(this as HTMLButtonElement) * width
  })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const all = [
  { value: 'rich', label: 'Rich', icon: Type },
  { value: 'source', label: 'Source', icon: Code },
  { value: 'split', label: 'Split', icon: Columns2 },
]
const draw = (value: string, options = all, onChange: (v: string) => void = () => {}) =>
  act(() => root.render(<BarChoice label="Mode" value={value} options={options} onChange={onChange} />))
const pill = () => host.querySelector<HTMLElement>('[data-slot="bar-pill"]')!
const at = () => [pill().style.translate, pill().style.width, 'slide' in pill().dataset, 'gone' in pill().dataset]

describe('the pill of a choice', () => {
  it('is under the chosen one from the start, without a slide, and unheard', () => {
    draw('source')
    expect(at()).toEqual(['46px', '46px', false, false])
    expect(pill().getAttribute('aria-hidden')).toBe('true')
    expect([...host.querySelectorAll('button')].map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'false',
      'true',
      'false',
    ])
    expect(host.querySelector('[role="group"]')!.getAttribute('aria-label')).toBe('Mode')
  })

  // Asked as a keyboard comes, the answer costs a layout of the whole page.
  it('asks the page nothing where only the page around it is drawn anew', () => {
    draw('rich')
    const asked = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get')
    asked.mockClear()
    draw('rich', [...all])
    expect(asked).not.toHaveBeenCalled()
    draw('source')
    expect(asked).toHaveBeenCalled()
  })

  it('slides to another choice, turning on its way if that is picked again, and a redraw leaves it be', () => {
    draw('rich')
    draw('split')
    expect(at()).toEqual(['92px', '46px', true, false])
    draw('split')
    resized()
    expect(at()).toEqual(['92px', '46px', true, false])
    draw('source')
    expect(at()).toEqual(['46px', '46px', true, false])
  })

  it('takes a new width at once', () => {
    draw('rich')
    draw('source')
    width = 90
    resized()
    expect(at()).toEqual(['90px', '90px', false, false])
  })

  it('is gone where the chosen one is not offered or nothing is laid out, and comes back without a slide', () => {
    draw('split')
    draw('split', all.slice(0, 2))
    expect(pill().dataset.gone).toBe('')
    draw('source', all.slice(0, 2))
    expect(at()).toEqual(['46px', '46px', false, false])
    width = 0
    resized()
    expect(pill().dataset.gone).toBe('')
    width = 46
    resized()
    expect(at()).toEqual(['46px', '46px', false, false])
  })

  it('leaves the pick to the buttons', () => {
    const changed = vi.fn()
    draw('rich', all, changed)
    act(() => host.querySelectorAll('button')[2]!.click())
    expect(changed).toHaveBeenCalledWith('split')
    expect(pill().className).toContain('pointer-events-none')
    // A mouse has its filled box and no pill.
    expect(pill().className.split(' ')).toContain('hidden')
  })
})
