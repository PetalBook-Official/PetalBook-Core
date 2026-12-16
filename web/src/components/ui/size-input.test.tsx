// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { type } from '@/testing/harness'
import { SizeInput } from './size-input'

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

const seen: (number | null)[] = []
function Harness({ start }: { start: number | null }) {
  const [v, setV] = useState(start)
  return (
    <SizeInput
      label="size"
      unitLabel="size unit"
      value={v}
      onChange={(n) => {
        seen.push(n)
        setV(n)
      }}
    />
  )
}
function draw(start: number | null) {
  seen.length = 0
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(<Harness start={start} />))
  return {
    num: host.querySelector<HTMLInputElement>('input')!,
    unit: host.querySelector<HTMLSelectElement>('select')!,
  }
}

describe('a size as a number and a unit', () => {
  it('shows 1073741824 as 1 GB and saves 2147483648 when it is changed to 2 GB', async () => {
    const { num, unit } = draw(1073741824)
    expect(num.value).toBe('1')
    expect(unit.value).toBe('GB')
    expect([...unit.options].map((o) => o.value)).toEqual(['KB', 'MB', 'GB', 'TB'])
    await type(num, '2')
    expect(seen).toEqual([2147483648])
  })

  it('changes the size with the unit, and keeps the number typed', async () => {
    const { num, unit } = draw(1073741824)
    await type(unit, 'MB')
    expect(seen).toEqual([1048576])
    expect(num.value).toBe('1')
    await type(unit, 'TB')
    expect(seen.at(-1)).toBe(1024 ** 4)
  })

  it('shows a value that is no whole number with one decimal, and sends nothing until it is touched', async () => {
    const { num, unit } = draw(1610612736)
    expect(num.value).toBe('1.5')
    expect(unit.value).toBe('GB')
    expect(seen).toEqual([])
    await type(num, '2.5')
    expect(seen).toEqual([2684354560])
  })

  it('keeps the exact bytes of an odd value that is not edited', () => {
    const { num } = draw(1500000000)
    expect(num.value).toBe('1.4')
    expect(num.title).toContain('1500000000')
    expect(seen).toEqual([])
  })

  it('is empty for none, and emptying it sends none', async () => {
    const { num, unit } = draw(null)
    expect(num.value).toBe('')
    expect(unit.value).toBe('GB')
    await type(num, '3')
    expect(seen).toEqual([3221225472])
    await type(num, '')
    expect(seen.at(-1)).toBeNull()
  })

  it('marks what is no size and sends nothing for it', async () => {
    const { num } = draw(1073741824)
    await type(num, '1x')
    expect(num.getAttribute('aria-invalid')).toBe('true')
    expect(seen).toEqual([])
  })

  it('names both controls', () => {
    const { num, unit } = draw(1073741824)
    expect(num.getAttribute('aria-label')).toBe('size')
    expect(unit.getAttribute('aria-label')).toBe('size unit')
  })
})
