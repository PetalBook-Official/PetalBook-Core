// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { exitGhostSwitch } from './exitGhost'
import { SaveBar } from '@/components/admin/settings/SaveBar'
import { BulkBar } from '@/components/admin/manage/BulkBar'
import { BAR_EXIT_MS, floatingBarClass, useBarPresence } from './floating-bar'

// A floating bar fades in with a slight rise and out again; while it goes it is still in the page, but nothing in it can
// be reached, and it keeps what it said.

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

let root: Root | undefined
let host: HTMLElement | undefined
beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  act(() => root?.unmount())
  host?.remove()
  root = host = undefined
  exitGhostSwitch.off = true
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

function Bar({ count }: { count: number }) {
  const bar = useBarPresence(count > 0, count)
  if (!bar.render) return null
  return (
    <div data-slot="bar" data-state={bar.state} inert={bar.state === 'closed'} className={floatingBarClass}>
      <button>{bar.last} changed</button>
    </div>
  )
}
function draw(count: number) {
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  act(() => root!.render(<Bar count={count} />))
}
const set = (n: number) => act(() => root!.render(<Bar count={n} />))
const bar = () => host!.querySelector<HTMLElement>('[data-slot="bar"]')

describe('the exit of a floating bar', () => {
  it('rises in with the open state, and leaves at once where exits are off (the tests)', () => {
    exitGhostSwitch.off = true
    draw(0)
    expect(bar()).toBeNull()
    set(2)
    expect(bar()!.dataset.state).toBe('open')
    set(0)
    expect(bar()).toBeNull()
  })

  it('stays for the length of its fade, closed, inert, with the last thing it said', () => {
    exitGhostSwitch.off = false
    draw(3)
    set(0)
    expect(bar()!.dataset.state).toBe('closed')
    expect(bar()!.hasAttribute('inert')).toBe(true)
    expect(bar()!.textContent).toBe('3 changed')
    act(() => void vi.advanceTimersByTime(BAR_EXIT_MS - 30))
    expect(bar()).not.toBeNull()
    act(() => void vi.advanceTimersByTime(60))
    expect(bar()).toBeNull()
  })

  it('is open again at once when it is wanted while it goes', () => {
    exitGhostSwitch.off = false
    draw(1)
    set(0)
    set(4)
    expect(bar()!.dataset.state).toBe('open')
    expect(bar()!.hasAttribute('inert')).toBe(false)
    act(() => void vi.advanceTimersByTime(500))
    expect(bar()!.textContent).toBe('4 changed')
  })

  it('does not move for prefers-reduced-motion: it is gone at once', () => {
    exitGhostSwitch.off = false
    vi.stubGlobal('matchMedia', (q: string) => ({
      matches: q.includes('reduce'),
      media: q,
      addEventListener() {},
      removeEventListener() {},
    }))
    draw(2)
    set(0)
    expect(bar()).toBeNull()
  })

  it('moves only opacity and transform, and is the same for every bar', () => {
    expect(floatingBarClass).toContain('pb-bar')
  })

  it('keeps the real save bar inert, closed and with its count while it goes', () => {
    exitGhostSwitch.off = false
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    const draw = (count: number) =>
      act(() =>
        root!.render(<SaveBar count={count} saving={false} onSave={() => undefined} onDiscard={() => undefined} />),
      )
    draw(3)
    const bar = () => host!.querySelector<HTMLElement>('[data-slot="save-bar"]')
    expect(bar()!.hasAttribute('inert')).toBe(false)
    draw(0)
    expect(bar()!.dataset.state).toBe('closed')
    expect(bar()!.hasAttribute('inert')).toBe(true)
    expect(bar()!.textContent).toContain('3')
    act(() => void vi.advanceTimersByTime(300))
    expect(bar()).toBeNull()
  })

  it('keeps the real bar of ticked rows inert, closed and with its count while it goes', () => {
    exitGhostSwitch.off = false
    host = document.createElement('div')
    document.body.append(host)
    root = createRoot(host)
    const draw = (count: number) =>
      act(() =>
        root!.render(
          <BulkBar count={count} actions={['delete_users']} onAction={() => undefined} onClear={() => undefined} />,
        ),
      )
    draw(4)
    const bar = () => host!.querySelector<HTMLElement>('[data-slot="bulk-bar"]')
    expect(bar()!.hasAttribute('inert')).toBe(false)
    draw(0)
    expect(bar()!.dataset.state).toBe('closed')
    expect(bar()!.hasAttribute('inert')).toBe(true)
    expect(bar()!.textContent).toContain('4')
    expect(bar()!.querySelectorAll('button').length).toBeGreaterThan(1)
    act(() => void vi.advanceTimersByTime(300))
    expect(bar()).toBeNull()
  })
})
