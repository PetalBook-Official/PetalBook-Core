// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/api/client'
import { tryPace } from '@/lib/tryAgain'
import { connection } from '@/api/exchange'
import { tcn } from '@/i18n/connection'
import { ErrorState } from './common'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLElement
let root: Root
let answer: () => Promise<Response>
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const draw = (ui: React.ReactNode) => act(async () => root.render(ui))
const text = () => host.textContent ?? ''
const box = () => host.querySelector<HTMLElement>('[data-slot="error-state"]')!
const button = () => host.querySelector('button')!

const unreachable = () => Promise.reject(new TypeError('failed'))
async function goAway() {
  answer = unreachable
  await act(async () => connection.failedOne(true))
  await pass(3_000)
  expect(connection.cause()).toBe('none')
}
const lost = () => {
  const e = new ApiError(0, 'network', tcn.whole(tcn.reach.none.title, tcn.reach.none.body))
  e.lost = 'read'
  return e
}
const noop = () => undefined

beforeEach(async () => {
  vi.useFakeTimers()
  connection.heard('one', 10)
  answer = unreachable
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
  vi.restoreAllMocks()
  vi.useRealTimers()
})

describe('a notice that PetalBook cannot be reached', () => {
  it.each([
    ['screen', tcn.screen],
    ['page', tcn.notKept],
    ['list', tcn.reach.none.body],
    ['part', tcn.reach.none.body],
  ] as const)('says in its %s what is true there', async (place, sentence) => {
    await goAway()
    await draw(<ErrorState place={place} error={lost()} message="Failed." onRetry={noop} />)
    expect(text()).toContain(tcn.reach.none.title)
    expect(text()).toContain(sentence)
    expect(text()).not.toContain('Failed.')
    // The label at the bottom of the window is what a screen reader hears (ConnectionLabel).
    expect(host.querySelector('[role]:not(button)')).toBeNull()
  })

  it('stands at once where it is the whole window, which would be blank while it faded in', async () => {
    await draw(<ErrorState place="screen" error={lost()} message="Failed." onRetry={() => {}} />)
    expect(document.querySelector('[data-slot="error-state"] .pb-fade')).toBeNull()
    await draw(<ErrorState place="page" error={lost()} message="Failed." onRetry={() => {}} />)
    expect(document.querySelectorAll('[data-slot="error-state"] .pb-fade')).toHaveLength(2)
  })

  it('says there is no network when the system says so, and keeps its own title on the whole screen', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    await goAway()
    await draw(<ErrorState place="page" error={lost()} message="Failed." />)
    expect(text()).toContain(tcn.reach.offline.title)
    await draw(<ErrorState place="screen" error={lost()} message="Failed." />)
    expect(text()).toContain(tcn.reach.none.title)
    expect(text()).not.toContain(tcn.reach.offline.title)
  })

  it('keeps the words of no network after the system is back, until a ping has ended', async () => {
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    await goAway()
    await draw(<ErrorState place="page" error={lost()} message="Failed." />)
    let end!: (e: unknown) => void
    answer = () => new Promise((_, no) => (end = no))
    onLine.mockReturnValue(true)
    await act(async () => {
      window.dispatchEvent(new Event('online'))
      connection.check()
    })
    expect(text()).toContain(tcn.reach.offline.title)
    await act(async () => end(new TypeError('failed')))
    await pass(10)
    expect(text()).toContain(tcn.reach.none.title)
    expect(text()).not.toContain(tcn.reach.offline.title)
  })

  it('goes from no network to the page without another reason in between', async () => {
    const onLine = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
    await goAway()
    await draw(<ErrorState place="page" error={lost()} message="Failed." />)
    onLine.mockReturnValue(true)
    await act(async () => void window.dispatchEvent(new Event('online')))
    await act(async () => connection.heard('one', 10))
    expect(text()).toContain(tcn.reach.offline.title)
    expect(text()).not.toContain(tcn.reach.none.title)
  })

  it('tells a list how much of the page stands above it', async () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ top: 72 } as DOMRect)
    await goAway()
    await draw(<ErrorState place="list" error={lost()} message="Failed." />)
    expect(box().style.getPropertyValue('--above')).toBe('72px')
  })

  it.each([
    ['a refusal', new ApiError(403, 'forbidden', 'No.')],
    ['a fault of the server', new ApiError(500, 'internal', 'Broken.')],
    ['a fault of the interface', new TypeError('x')],
  ])('%s does not claim to be offline', async (_, error) => {
    await goAway()
    await draw(<ErrorState place="page" error={error} message="Failed." more={<a href="/">Back</a>} />)
    expect(text()).toContain('Failed.')
    expect(text()).toContain('Back')
    expect(text()).not.toContain(tcn.reach.none.title)
    expect(box().hasAttribute('data-fault')).toBe(error instanceof TypeError)
  })

  it('has no other way on while offline', async () => {
    await goAway()
    await draw(<ErrorState place="page" error={lost()} message="Failed." more={<a href="/">Back</a>} />)
    expect(text()).not.toContain('Back')
  })

  it('stays, with its button, when trying again reaches nothing, and tries once it does', async () => {
    await goAway()
    const retry = vi.fn()
    await draw(<ErrorState place="page" error={lost()} message="Failed." onRetry={retry} />)
    const pressed = button()
    pressed.focus()
    await act(async () => pressed.click())
    // The answer is there at once, and is not said before the press was seen to do something.
    await pass(100)
    expect(pressed.getAttribute('aria-busy')).toBe('true')
    await pass(tryPace.least)
    expect(pressed.hasAttribute('aria-busy')).toBe(false)
    expect(retry).not.toHaveBeenCalled()
    expect(button()).toBe(pressed)
    expect(document.activeElement).toBe(pressed)
    expect(text()).toContain(tcn.notKept)
    answer = () => Promise.resolve(new Response(null, { status: 429, headers: { 'PetalBook-API': '1' } }))
    await act(async () => pressed.click())
    await pass(100)
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('does not say the old reason in the moment of the return, and says after it that this part was not loaded', async () => {
    await goAway()
    const error = lost()
    await draw(<ErrorState place="list" error={error} message={error.message} />)
    await act(async () => connection.heard('one', 10))
    expect(text()).toContain(tcn.reach.none.title)
    expect(text()).not.toContain(tcn.part)
    await pass(1_100)
    expect(text()).not.toContain(tcn.reach.none.title)
    expect(text()).toContain(tcn.part)
  })
})
