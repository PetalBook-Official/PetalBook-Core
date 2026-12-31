// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toDevice } from '@/api/engine'
import { connection } from '@/api/exchange'
import { tcn, tcnHere } from '@/i18n/connection'
import { copiesOf, moveSpace } from '@/lib/deviceSides'
import { barPace, useOfflineBarPlace } from '@/lib/offlineBar'
import { tryPace } from '@/lib/tryAgain'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { ConnectionLabel } from './ConnectionLabel'
import { NoticeHost } from './layout/Notice'
import { OfflineBar } from './OfflineBar'

// The engine of an account that stays stopped (docs/api.md, "Kept spaces on a device"): the row above the app says so in
// the words of this computer's own pages, and starts it again.

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLElement
let root: Root
let shell: FakeShell
let answer: () => Response
let starts: () => unknown
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const bar = () => host.querySelector<HTMLElement>('[data-slot="offline-bar"]')
const words = () => bar()?.querySelector('[data-notice-text]')?.textContent
const region = () => host.querySelector<HTMLElement>('.pb-connection')!.textContent
const asks = () =>
  act(async () => void (await toDevice({ method: 'GET', path: '/copies', headers: {} }).catch(() => 0)))
const none = (error: string) => () => new Response(JSON.stringify({ error }), { status: 503 })
const list = () => new Response('{"copies":[]}', { headers: { 'PetalBook-API': '1' } })

function App() {
  useOfflineBarPlace()
  return (
    <>
      <OfflineBar />
      <NoticeHost />
      <ConnectionLabel />
    </>
  )
}
beforeEach(async () => {
  vi.useFakeTimers()
  localStorage.clear()
  connection.heard('one', 10)
  answer = none('stopped')
  starts = () => undefined
  shell = installFakeShell({ calls: ['engine.restart'], answers: { 'engine.restart': () => starts() } })
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    if (String(input).startsWith('/device/')) return answer()
    throw new TypeError('failed')
  })
  copiesOf('me')
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  await act(async () => root.render(<App />))
})
afterEach(async () => {
  answer = list
  await asks()
  await act(async () => {
    root.unmount()
    connection.heard(null, 0)
  })
  copiesOf(null)
  await vi.advanceTimersByTimeAsync(200_000)
  host.remove()
  shell.remove()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('an engine that stays stopped', () => {
  it('is said with a space on the device, and is started again by the button', async () => {
    moveSpace('S', 'device')
    // While it is started again by itself nothing is said.
    answer = none('closed')
    await asks()
    await pass(1_000)
    expect(bar()).toBeNull()

    answer = none('stopped')
    await asks()
    await pass(500)
    expect(words()).toContain(tcnHere.label.away)
    expect(region()).toBe(tcnHere.label.away)
    const button = () => bar()!.querySelector('button')!
    expect(button().textContent).toBe(tcn.restart)

    starts = () => Promise.reject({ code: 'failed' })
    await act(async () => button().click())
    await pass(tryPace.least - 100)
    expect(words()).toContain(tcnHere.bar.trying)
    await pass(200)
    expect(words()).toContain(tcnHere.bar.still)
    expect(region()).toBe(tcnHere.bar.still)
    await pass(tryPace.said)

    starts = () => void (answer = list)
    await act(async () => button().click())
    await asks()
    await pass(200)
    expect(shell.calls.filter((c) => c.name === 'engine.restart')).toHaveLength(2)
    expect(words()).toBe(tcnHere.bar.back)
    expect(bar()!.querySelector('button')).toBeNull()
    await pass(barPace.back + 500)
    expect(bar()).toBeNull()
  })

  it('is no matter with a connection and nothing on the device', async () => {
    await asks()
    await pass(1_000)
    expect(bar()).toBeNull()
  })

  it('is said before the connection that is not there, which is said after it', async () => {
    await act(async () => connection.failedOne(true))
    await pass(5_000)
    expect(words()).toContain(tcn.label.away)
    await asks()
    await pass(500)
    expect(words()).toContain(tcnHere.label.away)
    answer = list
    await asks()
    await pass(barPace.back + 500)
    expect(words()).toContain(tcn.label.away)
    // Never both at once.
    expect(region()).toBe(tcn.label.away)
  })
})
