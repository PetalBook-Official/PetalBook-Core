// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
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
