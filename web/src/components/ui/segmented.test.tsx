// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { installDomShims } from '@/testing/harness'
import { Segmented } from './segmented'

// A few exclusive choices as one radio group (ui/segmented).

beforeAll(installDomShims)

let root: Root | undefined
afterEach(() => {
  act(() => root?.unmount())
  root = undefined
  document.body.innerHTML = ''
})

function show(value: string) {
  const host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  const options = [
    { value: 'a', label: 'A' },
    { value: 'b', label: 'B' },
    { value: 'c', label: 'C' },
  ]
  act(() => root!.render(<Segmented label="pick" value={value} options={options} onChange={() => {}} />))
  return [...host.querySelectorAll<HTMLElement>('[role="radio"]')]
}

describe('a segmented choice', () => {
  it('marks the chosen one, which takes the stop for Tab', () => {
    const radios = show('b')
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false'])
    expect(radios.map((r) => r.tabIndex)).toEqual([-1, 0, -1])
  })

  it('marks none when the value is not one of the choices, and the first one takes the stop for Tab', () => {
    const radios = show('x')
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'false', 'false'])
    expect(radios.map((r) => r.tabIndex)).toEqual([0, -1, -1])
  })
})
