// @vitest-environment jsdom
import { act, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { SHELL_ATTR, useKeyboardShell } from './keyboardShell'

// Where the keyboard shell is placed: across the room the page has in the flow (its parent), or, for an editor in a
// panel, across the panel that hosts it.

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  const listeners = new Set<() => void>()
  Object.defineProperty(window, 'visualViewport', {
    configurable: true,
    value: {
      height: 400,
      width: 1024,
      offsetTop: 0,
      offsetLeft: 0,
      scale: 1,
      addEventListener: (_: string, f: () => void) => void listeners.add(f),
      removeEventListener: (_: string, f: () => void) => void listeners.delete(f),
    },
  })
  window.scrollTo = (() => {}) as typeof window.scrollTo
})

let unmount: (() => void) | undefined
afterEach(() => {
  unmount?.()
  unmount = undefined
  document.body.innerHTML = ''
})

const rect = (left: number, width: number) => () => new DOMRect(left, 0, width, 800)

function Page({ withHost, contents }: { withHost: boolean; contents?: boolean }) {
  const host = useRef<HTMLDivElement>(null)
  const shell = useRef<HTMLDivElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  useKeyboardShell(shell, scroller, true, withHost ? host : undefined)
  return (
    <div
      data-testid="host"
      ref={(el) => {
        host.current = el
        if (el) el.getBoundingClientRect = rect(600, 420)
      }}
    >
      <div
        data-testid="column"
        ref={(el) => {
          if (el) el.getBoundingClientRect = rect(640, 380)
        }}
      >
        {/* A wrapper with `display: contents` has no box: it measures 0 by 0 at the corner of the window. */}
        <div
          style={{ display: contents ? 'contents' : 'block' }}
          ref={(el) => {
            if (el) el.getBoundingClientRect = contents ? rect(0, 0) : rect(640, 380)
          }}
        >
          <div ref={shell} data-testid="shell">
            <div ref={scroller} />
          </div>
        </div>
      </div>
    </div>
  )
}

async function render(withHost: boolean, contents = false) {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const root = createRoot(el)
  await act(async () => root.render(<Page withHost={withHost} contents={contents} />))
  unmount = () => act(() => root.unmount())
  return document.querySelector<HTMLElement>('[data-testid="shell"]')!
}

describe('the keyboard shell', () => {
  it('takes the place of the page in the flow', async () => {
    const shell = await render(false)
    expect(shell.hasAttribute(SHELL_ATTR)).toBe(true)
    expect(shell.style.getPropertyValue('--kb-left')).toBe('640px')
    expect(shell.style.getPropertyValue('--kb-width')).toBe('380px')
  })

  it('in a wrapper that has no box of its own, takes the place of the nearest element that has one', async () => {
    const shell = await render(false, true)
    expect(shell.style.getPropertyValue('--kb-left')).toBe('640px')
    expect(shell.style.getPropertyValue('--kb-width')).toBe('380px')
  })

  it('in a panel, takes the place of the panel that hosts it', async () => {
    const shell = await render(true)
    expect(shell.hasAttribute(SHELL_ATTR)).toBe(true)
    expect(shell.style.getPropertyValue('--kb-left')).toBe('600px')
    expect(shell.style.getPropertyValue('--kb-width')).toBe('420px')
    expect(document.documentElement.style.getPropertyValue('--vvh')).toBe('400px')
  })
})
