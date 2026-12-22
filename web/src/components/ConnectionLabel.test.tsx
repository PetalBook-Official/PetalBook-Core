import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { connection } from '@/api/exchange'
import { tcn } from '@/i18n/connection'
import { ErrorState } from './common'
import { ConnectionLabel } from './ConnectionLabel'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLElement
let root: Root
let answer: () => Promise<Response>
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const said = () => host.querySelector('[role="status"]')!.textContent

beforeEach(async () => {
  vi.useFakeTimers()
  // An answer by the false clock.
  connection.heard('one', 10)
  vi.stubGlobal('fetch', () => answer())
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})
afterEach(async () => {
  await act(async () => {
    root.unmount()
    connection.heard(null, 0)
  })
  await vi.advanceTimersByTimeAsync(200_000)
  host.remove()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('what is said of the connection', () => {
  it('the label comes and goes in a region that is always there', async () => {
    await act(async () => root.render(<ConnectionLabel />))
    expect(said()).toBe('')
    answer = () => Promise.reject(new TypeError('failed'))
    connection.failedOne(true)
    await pass(2_500)
    expect(said()).toBe(tcn.label.away)
    await act(async () => connection.heard('one', 10))
    await pass(3_500)
    expect(said()).toBe('')
  })

  it.each([
    ['none', () => Promise.reject(new TypeError('failed'))],
    ['network', () => Promise.resolve(new Response('<h1>Welcome</h1>', { status: 200 }))],
    ['server', () => Promise.resolve(new Response('Bad gateway', { status: 502 }))],
  ] as const)('an error names the reason while there is one (%s), once, and not after', async (cause, how) => {
    const reason = tcn.whole(tcn.reach[cause].title, tcn.reach[cause].body)
    await act(async () => root.render(<ErrorState message="Failed." onRetry={() => undefined} />))
    expect(host.textContent).not.toContain(reason)
    answer = how
    connection.failedOne(true)
    await pass(100)
    expect(host.textContent).toContain(reason)
    await act(async () => root.render(<ErrorState message={reason} onRetry={() => undefined} />))
    expect(host.textContent!.split(reason)).toHaveLength(2)
    await act(async () => root.render(<ErrorState message="Failed." onRetry={() => undefined} />))
    await act(async () => connection.heard('one', 10))
    expect(host.textContent).not.toContain(reason)
  })
})
