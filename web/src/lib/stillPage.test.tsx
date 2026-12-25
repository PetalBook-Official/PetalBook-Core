import { act, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthPlace } from './stillPage'

// jsdom lays nothing out: the heights are what each element says of itself.
const doc = document.documentElement
let host: HTMLDivElement
let root: Root
let button = 0

function Page() {
  const shell = useRef<HTMLDivElement>(null)
  useAuthPlace(shell)
  return (
    <div ref={shell} data-slot="auth-shell">
      <div style={{ minHeight: '20px' }} />
      <div data-slot="auth-card">
        <div data-slot="auth-mark">
          <div>
            <i data-h="60" />
          </div>
        </div>
        <button type="submit" data-h="0" />
      </div>
      <footer />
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
    return { height, top: 0, bottom: this.matches('[type="submit"]') ? button : 0 } as DOMRect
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

describe('where it stands beside a keyboard', () => {
  let card = 300
  const above = () => (host.querySelector('[data-slot="auth-shell"]')!.firstElementChild as HTMLElement).style.flexBasis
  beforeEach(async () => {
    card = 300
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
      return this.matches('[data-slot="auth-card"]') ? card : 0
    })
    vi.stubGlobal('innerHeight', 900)
    button = 200
    await act(async () => root.render(<Page />))
  })
  const later = (ms: number) => vi.spyOn(performance, 'now').mockReturnValue(performance.now() + ms)

  it('is the middle of what the keyboard leaves, also when that says its height in two steps', async () => {
    await keyboard(250)
    await keyboard(300)
    expect(above()).toBe('150px')
  })

  it('another step, and a keyboard with or without its row of suggestions, move nothing', async () => {
    await keyboard(340)
    const at = above()
    later(2000)
    await keyboard(300)
    expect(above()).toBe(at)
    card = 380
    button = 260
    await keyboard(340)
    expect(above()).toBe(at)
    await keyboard(360)
    expect(above()).toBe(at)
  })

  it('goes up by as much as the button needs, and no further', async () => {
    await keyboard(300)
    later(2000)
    button = 500
    await keyboard(301)
    // 599 in view, less the button's end and 12 under it.
    expect(above()).toBe('87px')
  })
})

it('keeps the mark without a keyboard, however long the form is, and brings it back as the keyboard goes', async () => {
  vi.stubGlobal('innerHeight', 500)
  button = 900
  await act(async () => root.render(<Page />))
  expect(low()).toBe(false)
  await keyboard(200)
  expect(low()).toBe(true)
  await keyboard(0)
  expect(low()).toBe(false)
})
