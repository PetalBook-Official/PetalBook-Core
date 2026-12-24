import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { connection } from '@/api/exchange'
import { tcn } from '@/i18n/connection'
import type { SaveSnapshot } from '@/editor/saveController'
import { SaveIndicator } from './editor/SaveIndicator'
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

  // The messages stand above it by this much (index.css).
  it('says how much room it takes while it is seen', async () => {
    const room = () => document.documentElement.style.getPropertyValue('--label-room')
    vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(34)
    await act(async () => root.render(<ConnectionLabel />))
    expect(room()).toBe('')
    answer = () => Promise.reject(new TypeError('failed'))
    connection.failedOne(true)
    await pass(2_500)
    expect(room()).toBe('42px')
    // A notice on the page says it: the label is not seen.
    await act(async () =>
      root.render(
        <>
          <ConnectionLabel />
          <ErrorState message="Failed." />
        </>,
      ),
    )
    expect(room()).toBe('')
    await act(async () => root.render(<ConnectionLabel />))
    await pass(1_000)
    expect(room()).toBe('42px')
    await act(async () => connection.heard('one', 10))
    // (Gone twice in a short while: the label stays longer.)
    await pass(35_000)
    expect(room()).toBe('')
    vi.restoreAllMocks()
  })

  it.each([
    ['none', () => Promise.reject(new TypeError('failed'))],
    ['network', () => Promise.resolve(new Response('<h1>Welcome</h1>', { status: 200 }))],
    ['server', () => Promise.resolve(new Response('Bad gateway', { status: 502 }))],
  ] as const)('an error names the reason while there is one (%s), once, and not after', async (cause, how) => {
    const reason = tcn.whole(tcn.reach[cause].title, tcn.reach[cause].body)
    const { title, body } = tcn.reach[cause]
    // The title and the sentence are apart on the page: each stands once.
    const once = () => [title, body].forEach((s) => expect(host.textContent!.split(s)).toHaveLength(2))
    await act(async () => root.render(<ErrorState message="Failed." onRetry={() => undefined} />))
    expect(host.textContent).not.toContain(reason)
    answer = how
    connection.failedOne(true)
    await pass(100)
    once()
    await act(async () => root.render(<ErrorState message={reason} onRetry={() => undefined} />))
    once()
    await act(async () => root.render(<ErrorState message="Failed." onRetry={() => undefined} />))
    await act(async () => connection.heard('one', 10))
    expect(host.textContent).not.toContain(title)
  })

  const both = (
    <>
      <ErrorState message="Failed." />
      <ConnectionLabel />
    </>
  )
  const region = () => host.querySelector<HTMLElement>('.pb-connection')!
  // What can be seen of the label; a screen reader is told also while it cannot.
  const label = () => (region().dataset.quiet === undefined ? region().textContent : '')
  async function goAway() {
    answer = () => Promise.reject(new TypeError('failed'))
    await act(async () => connection.failedOne(true))
    await pass(5_000)
  }

  it('the label is silent while the page says it, also in the moment after the return', async () => {
    await act(async () => root.render(both))
    await goAway()
    expect(label()).toBe('')
    expect(region().getAttribute('role')).toBe('status')
    expect(region().textContent).toBe(tcn.label.away)
    await act(async () => connection.heard('one', 10))
    // The notice goes as what failed is read again; the label would still say "away" for three seconds.
    await act(async () => root.render(<ConnectionLabel />))
    await pass(500)
    expect(label()).toBe('')
    // (What follows the three seconds depends on how often it went before: never "away".)
    await pass(3_000)
    expect(label()).not.toContain(tcn.label.away)
  })

  it('the label says it again when the notice is left while still away', async () => {
    await act(async () => root.render(both))
    await goAway()
    await act(async () => root.render(<ConnectionLabel />))
    await pass(100)
    expect(label()).toBe('')
    await pass(500)
    expect(label()).toBe(tcn.label.away)
  })

  it('the label stays silent from one notice to the next', async () => {
    const two = (key: string | null) => (
      <>
        {key && <ErrorState key={key} message="Failed." />}
        <ConnectionLabel />
      </>
    )
    await act(async () => root.render(two('one')))
    await goAway()
    await act(async () => root.render(two(null)))
    await pass(100)
    expect(label()).toBe('')
    await act(async () => root.render(two('two')))
    await pass(1_000)
    expect(label()).toBe('')
  })

  const editing = (snapshot: SaveSnapshot, there = true) => (
    <>
      {there && (
        <SaveIndicator
          snapshot={snapshot}
          draftSafe
          kept
          savedAt="2026-12-23T12:00:00Z"
          onRetry={() => undefined}
          onOpenConflict={() => undefined}
        />
      )}
      <ConnectionLabel />
    </>
  )
  const icon = () => host.querySelector<HTMLElement>('[data-slot="save-state"]')!

  it('the label is silent while the save state of a page says it, also with nothing unsaved', async () => {
    for (const state of ['saved', 'drafted', 'dirty', 'storing'] as const) {
      await act(async () => root.render(editing({ state })))
      expect(icon().dataset.icon).not.toBe('cloud-off')
      await goAway()
      expect(icon().dataset.icon).toBe('cloud-off')
      expect(icon().getAttribute('aria-label')).toContain('离线')
      expect(label()).toBe('')
      // Heard once, from here.
      expect(region().textContent).toBe(tcn.label.away)
      expect(host.querySelectorAll('[role="status"], [role="alert"]')).toHaveLength(1)
      await act(async () => connection.heard('one', 10))
      await pass(200_000)
      expect(icon().dataset.icon).not.toBe('cloud-off')
      expect(label()).toBe('')
    }
  })

  it('the cloud and the label change at the same moment, as the connection goes and as it returns', async () => {
    await act(async () => root.render(editing({ state: 'saved' })))
    const both = () => [
      icon().dataset.icon === 'cloud-off',
      host.querySelector('[data-connection="away"][data-state="open"]') !== null,
    ]
    const changes: boolean[] = []
    const watch = async (ms: number) => {
      for (let i = 0; i < ms; i += 100) {
        const [cloud, words] = both()
        expect(cloud).toBe(words)
        if (changes.at(-1) !== cloud) changes.push(cloud!)
        await pass(100)
      }
    }
    await watch(300)
    answer = () => Promise.reject(new TypeError('failed'))
    await act(async () => connection.failedOne(true))
    await watch(10_000)
    await act(async () => connection.heard('one', 10))
    await watch(10_000)
    expect(changes).toEqual([false, true, false])
  })

  it('the label says it when the save state has something more urgent to say, and when the page is left', async () => {
    await act(async () => root.render(editing({ state: 'conflict' })))
    await goAway()
    expect(icon().dataset.icon).toBe('cloud-alert')
    expect(label()).toBe(tcn.label.away)
    await act(async () => root.render(editing({ state: 'saved' })))
    await pass(10)
    expect(label()).toBe('')
    await act(async () => root.render(editing({ state: 'saved' }, false)))
    await pass(500)
    expect(label()).toBe(tcn.label.away)
  })

  it('the label says it while the save state cannot be seen', async () => {
    let tell: (e: { isIntersecting: boolean }[]) => void = () => undefined
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(fn: typeof tell) {
          tell = fn
        }
        observe() {
          tell([{ isIntersecting: false }])
        }
        disconnect() {}
      },
    )
    await act(async () => root.render(editing({ state: 'saved' })))
    await goAway()
    expect(label()).toBe(tcn.label.away)
    await act(async () => tell([{ isIntersecting: true }]))
    expect(label()).toBe('')
  })
})
