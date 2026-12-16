// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { createRoot, type Root } from 'react-dom/client'
import { act } from 'react'
import { NativeSelect } from './native-select'

let root: Root | undefined
let host: HTMLElement | undefined
afterEach(async () => {
  await act(async () => root?.unmount())
  host?.remove()
})

const render = async (ui: React.ReactNode) => {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  await act(async () => root!.render(ui))
  const select = host.querySelector('select')!
  return { select, box: select.parentElement! }
}

describe('NativeSelect', () => {
  it('puts the width of the className on the box that holds the chevron, and fills it', async () => {
    const { select, box } = await render(
      <NativeSelect className="h-10 w-44 max-w-full min-w-28 lg:w-56">
        <option>a</option>
      </NativeSelect>,
    )
    for (const c of ['w-44', 'max-w-full', 'min-w-28', 'lg:w-56']) {
      expect(box.classList.contains(c)).toBe(true)
      expect(select.classList.contains(c)).toBe(false)
    }
    // Everything else stays on the select, which fills the box.
    expect(select.classList.contains('h-10')).toBe(true)
    expect(select.classList.contains('w-full')).toBe(true)
    expect(box.querySelector('svg')).not.toBeNull()
  })

  it('is full width by default and takes wrapperClassName last', async () => {
    const plain = await render(
      <NativeSelect>
        <option>a</option>
      </NativeSelect>,
    )
    expect(plain.box.classList.contains('w-full')).toBe(true)
    await act(async () => root?.unmount())
    host?.remove()
    const own = await render(
      <NativeSelect className="max-w-sm" wrapperClassName="w-24">
        <option>a</option>
      </NativeSelect>,
    )
    expect(own.box.classList.contains('w-24')).toBe(true)
    expect(own.box.classList.contains('max-w-sm')).toBe(true)
    expect(own.box.classList.contains('w-full')).toBe(false)
  })
})
