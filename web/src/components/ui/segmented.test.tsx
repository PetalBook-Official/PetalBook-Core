// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { ScopeSwitch } from '@/components/search/AllSpaces'
import { Segmented, type SegmentedOption } from './segmented'

// The roving stop for Tab and the arrow keys with a choice that cannot be picked.

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

let root: Root | undefined
let host: HTMLElement | undefined
afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = host = undefined
})

function draw(value: string, options: SegmentedOption[], onChange = vi.fn()) {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(<Segmented label="rule" value={value} options={options} onChange={onChange} />))
  return { onChange, radios: [...host.querySelectorAll<HTMLElement>('[role="radio"]')] }
}
const options: SegmentedOption[] = [
  { value: 'a', label: 'A', disabled: true },
  { value: 'b', label: 'B' },
  { value: 'c', label: 'C', disabled: true },
  { value: 'd', label: 'D' },
]
const key = (el: HTMLElement, k: string) =>
  act(() => void el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })))

describe('Segmented with a choice that cannot be picked', () => {
  it('gives the stop for Tab to the first choice that can be picked when the chosen one cannot', () => {
    const { radios } = draw('a', options)
    expect(radios.map((r) => r.tabIndex)).toEqual([-1, 0, -1, -1])
    expect(radios[0].getAttribute('aria-checked')).toBe('true')
  })

  it('keeps the stop on the chosen one when it can be picked', () => {
    const { radios } = draw('d', options)
    expect(radios.map((r) => r.tabIndex)).toEqual([-1, -1, -1, 0])
  })

  it('skips such a choice with the arrow keys, Home and End', () => {
    const { radios, onChange } = draw('b', options)
    key(radios[1], 'ArrowRight')
    expect(onChange).toHaveBeenLastCalledWith('d')
    key(radios[1], 'ArrowLeft')
    expect(onChange).toHaveBeenLastCalledWith('d')
    key(radios[1], 'Home')
    expect(onChange).toHaveBeenLastCalledWith('b')
    key(radios[1], 'End')
    expect(onChange).toHaveBeenLastCalledWith('d')
  })

  it('moves from a chosen choice that cannot be picked to the next one that can', () => {
    const { radios, onChange } = draw('a', options)
    key(radios[1], 'ArrowRight')
    expect(onChange).toHaveBeenLastCalledWith('b')
  })
})

describe('the selected highlight', () => {
  const three: SegmentedOption[] = [
    { value: 'a', label: 'A' },
    { value: 'b', label: 'B' },
    { value: 'c', label: 'C' },
  ]
  const indicator = () => host!.querySelector<HTMLElement>('[data-slot="segmented-indicator"]')

  it('is one element that is moved to the chosen choice, not a background of the button', () => {
    const { radios } = draw('b', three)
    expect(host!.querySelectorAll('[data-slot="segmented-indicator"]')).toHaveLength(1)
    expect(indicator()!.dataset.index).toBe('1')
    expect(indicator()!.style.transform).toContain('1')
    // The chosen button carries no background of its own: the highlight under it is what is seen.
    expect(radios[1].className).not.toContain('bg-background')
    expect(radios[1].getAttribute('aria-checked')).toBe('true')
  })

  it('slides, and does not move for prefers-reduced-motion', () => {
    draw('a', three)
    const cls = indicator()!.className
    expect(cls).toMatch(/transition-\[transform/)
    expect(cls).toContain('motion-reduce:transition-none')
    expect(indicator()!.getAttribute('aria-hidden')).toBe('true')
  })

  it('follows the value, and is hidden when no choice is the value', () => {
    const { radios } = draw('a', three)
    expect(indicator()!.dataset.index).toBe('0')
    act(() => root!.render(<Segmented label="rule" value="c" options={three} onChange={() => undefined} />))
    expect(indicator()!.dataset.index).toBe('2')
    act(() => root!.render(<Segmented label="rule" value="zz" options={three} onChange={() => undefined} />))
    expect(indicator()!.dataset.index).toBeUndefined()
    expect(indicator()!.className).toContain('opacity-0')
    expect(radios.length).toBe(3)
  })

  it('is in no way in the way of a click, a key or a disabled choice', () => {
    const { radios, onChange } = draw('b', [...three.slice(0, 2), { value: 'c', label: 'C', disabled: true }])
    expect(indicator()!.className).toContain('pointer-events-none')
    expect(radios[2].hasAttribute('disabled')).toBe(true)
    act(() => radios[0].click())
    expect(onChange).toHaveBeenCalledWith('a')
  })
})

// jsdom lays nothing out: these are the classes that keep the highlight under its choice and the words inside their
// share, also where the group is only as wide as it needs ("Invited 1234").
describe('equal shares', () => {
  it('gives every choice one column of the same width, as wide as the longest words ask', () => {
    const { radios } = draw('b', [...options])
    const group = host!.querySelector('[data-slot="segmented"]')!
    expect(group.className.split(' ')).toEqual(
      expect.arrayContaining(['grid', 'grid-flow-col', 'auto-cols-[minmax(0,1fr)]']),
    )
    expect(group.className.split(' ')).not.toContain('flex')
    for (const r of radios) expect(r.className.split(' ')).not.toContain('flex-1')
  })

  it('is the ordinary select where the words do not fit on one line, and the switch again with more room', () => {
    let room = 400
    const heard: (() => void)[] = []
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(() => room)
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(80)
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(f: () => void) {
          heard.push(f)
        }
        observe() {}
        disconnect() {}
      },
    )
    const at = (width: number) => {
      room = width
      act(() => heard.at(-1)!())
    }
    try {
      const { onChange } = draw('b', options)
      expect(host!.querySelector('select')).toBeNull()
      at(250)
      const select = host!.querySelector('select')!
      expect(select.value).toBe('b')
      expect(select.getAttribute('aria-label')).toBe('rule')
      expect([...select.options].map((o) => o.disabled)).toEqual([true, false, true, false])
      expect(host!.querySelector('[role="radiogroup"]')!.hasAttribute('inert')).toBe(true)
      act(() => {
        select.value = 'd'
        select.dispatchEvent(new Event('change', { bubbles: true }))
      })
      expect(onChange).toHaveBeenCalledWith('d')
      at(400)
      expect(host!.querySelector('select')).toBeNull()
    } finally {
      vi.restoreAllMocks()
      vi.unstubAllGlobals()
    }
  })
})

describe('the highlight under the chosen one', () => {
  it('is one that moves, also in the search of a phone, and stays still for reduced motion', () => {
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    const show = (value: 'here' | 'all') =>
      act(() => root!.render(<ScopeSwitch compact value={value} onChange={() => {}} />))
    show('here')
    const mark = host.querySelector<HTMLElement>('[data-slot="segmented-indicator"]')!
    expect(mark.dataset.index).toBe('0')
    const was = mark.style.transform
    show('all')
    expect(host.querySelector('[data-slot="segmented-indicator"]')).toBe(mark)
    expect(mark.dataset.index).toBe('1')
    expect(mark.style.transform).not.toBe(was)
    expect(mark.className).toContain('motion-reduce:transition-none')
    // The ground is the highlight's alone.
    for (const b of host.querySelectorAll('button')) expect(b.className).not.toMatch(/(^| )(dark:)?bg-|(^| )shadow/)
  })

  // A capsule with choices in it (a track 2 px wider all round than what is chosen in it).
  it('is the shared one wherever such a group is drawn', () => {
    const sources = import.meta.glob<string>(['/src/**/*.tsx', '!/src/**/*.test.*', '!/src/testing/**'], {
      eager: true,
      query: '?raw',
      import: 'default',
    })
    const tracks = Object.entries(sources).filter(([, code]) =>
      code.split('\n').some((line) => /\brounded-full\b/.test(line) && /(^|[\s"'`])p-0\.5\b/.test(line)),
    )
    expect(tracks.length).toBeGreaterThan(1)
    expect(tracks.filter(([, code]) => !code.includes('<SegmentedIndicator')).map(([file]) => file)).toEqual([])
  })
})
