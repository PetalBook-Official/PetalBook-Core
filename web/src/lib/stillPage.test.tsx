import { act, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useMarkRoom } from './stillPage'

// jsdom lays nothing out: the heights are what each element says of itself.
const doc = document.documentElement
let host: HTMLDivElement
let root: Root
let button = 0

function Page() {
  const shell = useRef<HTMLDivElement>(null)
  useMarkRoom(shell)
  return (
    <div ref={shell} data-slot="auth-shell">
      <div style={{ minHeight: '20px' }} />
      <div data-slot="auth-mark">
        <div>
          <i data-h="60" />
        </div>
      </div>
      <div data-slot="auth-card">
        <button type="submit" data-h="0" />
      </div>
    </div>
  )
}
const low = () => host.querySelector('[data-slot="auth-shell"]')!.hasAttribute('data-low')
// The observer of the root's style tells in a task of its own.
const keyboard = (height: number) =>
  act(async () => {
    doc.style.setProperty('--keyboard', `${height}px`)
    await Promise.resolve()
  })

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const height = Number((this as HTMLElement).dataset.h ?? 0)
    return { height, bottom: this.matches('[type="submit"]') ? button : 0 } as DOMRect
  })
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  doc.removeAttribute('style')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it.each([
  [900, 300, 340, false],
  [700, 300, 340, true],
  // The same window with a smaller keyboard, or with larger text.
  [700, 200, 340, false],
  [900, 300, 560, true],
])(
  'in a window of %i px with a keyboard of %i and %i px of form, the mark goes: %s',
  async (view, keys, form, goes) => {
    vi.stubGlobal('innerHeight', view)
    button = form
    await act(async () => root.render(<Page />))
    await keyboard(keys)
    expect(low()).toBe(goes)
  },
)

it('comes back with the height, and not for a step that needs less', async () => {
  vi.stubGlobal('innerHeight', 700)
  button = 340
  await act(async () => root.render(<Page />))
  await keyboard(300)
  expect(low()).toBe(true)
  button = 200
  await act(async () => void window.dispatchEvent(new Event('resize')))
  expect(low()).toBe(true)
  await keyboard(0)
  expect(low()).toBe(false)
})
