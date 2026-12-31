// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, useRef } from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { SWIPE_HINT_KEY, useSwipeHint } from './swipeHint'

describe('the row moving by itself', () => {
  let host: HTMLDivElement
  let root: Root
  let row: HTMLDivElement
  function Row() {
    const ref = useRef<HTMLDivElement>(null)
    useSwipeHint(ref, true)
    return createElement('div', { ref, 'data-row': '' }, createElement('button'), createElement('button'))
  }
  async function up(scrollWidth = 500) {
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    await act(async () => root.render(createElement(Row)))
    row = host.querySelector('[data-row]')!
    Object.defineProperty(row, 'scrollWidth', { value: scrollWidth, configurable: true })
    Object.defineProperty(row, 'clientWidth', { value: 278, configurable: true })
    row.scrollTo = vi.fn() as unknown as typeof row.scrollTo
  }
  beforeEach(() => {
    localStorage.clear()
    vi.useFakeTimers()
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  })
  afterEach(async () => {
    await act(async () => root.unmount())
    host.remove()
    vi.useRealTimers()
  })

  it('leaves the buttons side by side: spreading them would cost a whole one', async () => {
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(276)
    const eight = Array.from({ length: 8 }, (_, key) => createElement('button', { key }))
    function Full() {
      const ref = useRef<HTMLDivElement>(null)
      useSwipeHint(ref, true)
      return createElement('div', { ref, 'data-row': '' }, eight)
    }
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    await act(async () => root.render(createElement(Full)))
    expect(host.querySelector<HTMLElement>('[data-row]')!.style.columnGap).toBe('')
    width.mockRestore()
  })

  it('goes a little way and back the first three times, and no more', async () => {
    for (let n = 1; n <= 4; n++) {
      await up()
      await act(async () => void vi.advanceTimersByTime(1300))
      const calls = (row.scrollTo as ReturnType<typeof vi.fn>).mock.calls
      if (n <= 3)
        expect(calls, String(n)).toEqual([[{ left: 72, behavior: 'smooth' }], [{ left: 0, behavior: 'smooth' }]])
      else expect(calls).toEqual([])
      await act(async () => root.unmount())
      host.remove()
    }
    expect(localStorage.getItem(SWIPE_HINT_KEY)).toBe('done')
    await up()
  })

  it('stops for good once a finger has moved on the row, and does nothing for a row that fits', async () => {
    await up()
    row.dispatchEvent(new Event('touchmove'))
    expect(localStorage.getItem(SWIPE_HINT_KEY)).toBe('done')
    await act(async () => root.unmount())
    host.remove()
    localStorage.clear()
    await up(278)
    await act(async () => void vi.advanceTimersByTime(1300))
    expect(row.scrollTo).not.toHaveBeenCalled()
    expect(localStorage.getItem(SWIPE_HINT_KEY)).toBeNull()
  })
})
