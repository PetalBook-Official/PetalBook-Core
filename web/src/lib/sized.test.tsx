import { act, useLayoutEffect, useRef, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { whenSized } from './sized'

let root: Root | undefined
afterEach(() => {
  vi.unstubAllGlobals()
  act(() => root?.unmount())
  root = undefined
})

function Fitted({ width }: { width: () => number }) {
  const box = useRef<HTMLDivElement>(null)
  const [shown, setShown] = useState(0)
  useLayoutEffect(() => whenSized(box.current!, () => setShown(width())), [width])
  return <div ref={box}>{shown}</div>
}

it('draws what a new size changes before the observer is done, so in the frame that shows that size', () => {
  let tell = () => {}
  const stopped = vi.fn()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: () => void) {
        tell = cb
      }
      observe() {}
      disconnect = stopped
    },
  )
  let width = 0
  const read = () => width
  const box = document.createElement('div')
  root = createRoot(box)
  act(() => root!.render(<Fitted width={read} />))
  width = 40
  // (Not in `act`, which would draw everything at its end.)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false)
  tell()
  expect(box.textContent).toBe('40')
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  act(() => root!.unmount())
  root = undefined
  expect(stopped).toHaveBeenCalledOnce()
})

it('does nothing where sizes are not told', () => {
  vi.stubGlobal('ResizeObserver', undefined)
  expect(() => whenSized(document.body, () => {})()).not.toThrow()
})
