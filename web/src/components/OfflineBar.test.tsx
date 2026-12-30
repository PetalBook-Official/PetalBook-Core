// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { connection } from '@/api/exchange'
import { draftRef, saveDraft } from '@/editor/draftStore'
import { judge, watchUnsent } from '@/editor/unsentTexts'
import { tcn } from '@/i18n/connection'
import { useOfflineBarPlace } from '@/lib/offlineBar'
import { noteAnswer } from '@/lib/appTooOld'
import { tryPace } from '@/lib/tryAgain'
import { installFakeShell } from '@/testing/fakeShell'
import { ErrorState } from './common'
import { ConnectionLabel } from './ConnectionLabel'
import { OfflineBar } from './OfflineBar'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const failed = vi.spyOn(toast, 'error').mockReturnValue(1)

let host: HTMLElement
let root: Root
let answer: () => Promise<Response>
const html = document.documentElement
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const bar = () => host.querySelector<HTMLElement>('[data-slot="offline-bar"]')
const region = () => host.querySelector<HTMLElement>('.pb-connection')!
const words = () => bar()?.querySelector('[data-top-row-text]')?.textContent

function Frame({ children }: { children?: ReactNode }) {
  useOfflineBarPlace()
  return children
}
const show = (page: ReactNode) =>
  act(async () =>
    root.render(
      <>
        {page}
        <OfflineBar />
        <ConnectionLabel />
      </>,
    ),
  )
async function goAway() {
  answer = () => Promise.reject(new TypeError('failed'))
  await act(async () => connection.failedOne(true))
  await pass(5_000)
}

beforeEach(() => {
  failed.mockClear()
  vi.useFakeTimers()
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
  html.removeAttribute('data-announcing')
  html.removeAttribute('data-keyboard')
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('the bar that says that there is no connection', () => {
  it('takes the place of the label, says that the connection is back, and goes', async () => {
    await show(<Frame />)
    answer = () => Promise.reject(new TypeError('failed'))
    await act(async () => connection.failedOne(true))
    await pass(1_000)
    expect(bar()).toBeNull()
    await pass(4_000)
    expect(words()).toContain(tcn.label.away)
    expect(html.hasAttribute('data-offline')).toBe(true)
    // Heard once, from the one region, and not seen at the bottom.
    expect(region().textContent).toBe(tcn.label.away)
    expect(region().querySelector('[data-connection]')).toBeNull()
    expect(host.querySelectorAll('[role="status"], [role="alert"], [aria-live]')).toHaveLength(1)

    await act(async () => connection.heard('one', 10))
    await pass(3_100)
    expect(words()).toBe(tcn.bar.back)
    expect(bar()!.className).toContain('bg-[#d8f0de]')
    expect(region().textContent).toBe(tcn.bar.back)
    expect(bar()!.querySelector('button')).toBeNull()
    await pass(2_100)
    expect(bar()).toBeNull()
    expect(html.hasAttribute('data-offline')).toBe(false)
    expect(region().textContent).toBe('')
  })

  it('is seen, and heard, to try again, also where the answer is there at once', async () => {
    await show(<Frame />)
    await goAway()
    const retry = () => bar()!.querySelector('button')!
    const cloud = () => bar()!.querySelector('.lucide-cloud-off')
    expect(cloud()).not.toBeNull()
    await act(async () => retry().click())
    await pass(tryPace.least - 100)
    expect(words()).toContain(tcn.bar.trying)
    expect(cloud()).toBeNull()
    expect(region().textContent).toBe(tcn.bar.trying)
    await pass(200)
    expect(words()).toContain(tcn.bar.still)
    expect(cloud()).not.toBeNull()
    expect(region().textContent).toBe(tcn.bar.still)
    await pass(tryPace.said)
    expect(words()).toContain(tcn.label.away)
  })

  it('is not on a page without its frame, which keeps the label', async () => {
    await show(null)
    await goAway()
    expect(bar()).toBeNull()
    expect(region().querySelector('[data-connection="away"]')).not.toBeNull()
  })

  it('stands under another row above the app', async () => {
    html.setAttribute('data-announcing', '')
    await show(<Frame />)
    await goAway()
    expect(bar()!.dataset.topRow).toBe('under')
    await act(async () => html.removeAttribute('data-announcing'))
    expect(bar()!.dataset.topRow).toBe('')
  })

  it('makes way for a keyboard on the screen, and says nothing of a return that nobody was waiting for', async () => {
    await show(
      <Frame>
        <textarea />
      </Frame>,
    )
    await goAway()
    const field = host.querySelector('textarea')!
    await act(async () => {
      field.focus()
      html.setAttribute('data-keyboard', '')
    })
    await pass(10)
    expect(bar()).toBeNull()
    await act(async () => connection.heard('one', 10))
    await pass(3_100)
    await act(async () => {
      html.removeAttribute('data-keyboard')
      field.blur()
    })
    await pass(10)
    expect(bar()).toBeNull()
  })

  it.each([
    ['network', () => Promise.resolve(new Response('<h1>Welcome</h1>', { status: 200 }))],
    ['server', () => Promise.resolve(new Response('Bad gateway', { status: 502 }))],
  ] as const)('names the reason that is known (%s)', async (cause, how) => {
    await show(<Frame />)
    answer = how
    await act(async () => connection.failedOne(true))
    await pass(20_000)
    expect(words()).toContain(tcn.bar.reason[cause])
  })

  it('leaves the state to the bar in a notice of the page, and not in one of a dialog', async () => {
    const notice = <ErrorState message="Failed." />
    await show(<Frame>{notice}</Frame>)
    await goAway()
    expect(host.textContent).toContain(tcn.under.part.title)
    expect(host.textContent).not.toContain(tcn.reach.none.title)
    await show(
      <Frame>
        <div data-layer="dialog">{notice}</div>
      </Frame>,
    )
    expect(host.textContent).toContain(tcn.reach.none.title)
  })

  it('promises that the text is sent only when all of it goes by itself', async () => {
    const write = (page: string) =>
      act(async () => {
        saveDraft(draftRef('me', 's', page), {
          baseRev: 'r',
          fields: { title: 'T', subtitle: '', source: [], tags: [] },
          bodyText: 'x\n',
          savedAt: Date.now(),
          token: page,
        })
      })
    const off = watchUnsent('me')
    try {
      await show(<Frame />)
      await goAway()
      expect(words()).not.toContain(tcn.bar.kept)
      await write('one')
      expect(words()).toContain(tcn.bar.kept)
      await write('two')
      expect(words()).toContain(tcn.bar.kept)
      await act(async () => judge(draftRef('me', 's', 'two'), 'two', 'attention'))
      expect(words()).not.toContain(tcn.bar.kept)
    } finally {
      off()
      localStorage.clear()
    }
  })
})

describe('an app that is too old for the server', () => {
  afterEach(() => localStorage.clear())
  afterEach(() => noteAnswer('/spaces', performance.now() + 1e6))

  it('says that it has to be updated and that what was written is kept, unless there is no connection', async () => {
    saveDraft(draftRef('ada', 's1', 'p1'), {
      baseRev: 'r',
      fields: { title: 'T', subtitle: '', source: [], tags: [] },
      bodyText: 'x\n',
      savedAt: Date.now() - 3_600_000,
      token: 'a',
    } as Parameters<typeof saveDraft>[1])
    const stop = watchUnsent('ada')
    await show(<Frame />)
    await act(async () => noteAnswer('/spaces', performance.now(), 'client_too_old'))
    await pass(200)
    expect(bar()!.dataset.told).toBe('old')
    expect(words()).toContain(tcn.old.title)
    expect(words()).toContain(tcn.old.kept)
    expect(region().textContent).toBe(tcn.old.title)
    // Nothing to press where the app has no updates of its own.
    expect(bar()!.querySelector('button')).toBeNull()
    await goAway()
    expect(words()).toContain(tcn.label.away)
    await act(async () => connection.heard('one', 10))
    await pass(6_000)
    expect(words()).toContain(tcn.old.title)
    await act(async () => noteAnswer('/spaces', performance.now() + 1))
    await pass(2_000)
    expect(bar()).toBeNull()
    stop()
  })

  // What the button of the bar says, and what the shell hears when it is pressed.
  async function pressed(options: Parameters<typeof installFakeShell>[0]) {
    const shell = installFakeShell(options)
    try {
      await show(<Frame />)
      await act(async () => noteAnswer('/spaces', performance.now(), 'client_too_old'))
      await pass(200)
      const button = bar()!.querySelector('button')
      await act(async () => button?.click())
      await pass(100)
      return { says: button?.textContent, asked: shell.calls.filter((c) => c.name.startsWith('update.')) }
    } finally {
      shell.remove()
    }
  }

  it.each(['ios', 'android'] as const)('%s: opens its page in the store where the shell can', async (platform) => {
    const { says, asked } = await pressed({ platform, calls: ['update.store'] })
    expect(says).toBe(tcn.old.update)
    // No address: the shell knows its own.
    expect(asked).toEqual([{ name: 'update.store', payload: undefined }])
    expect(failed).not.toHaveBeenCalled()
  })

  it('has no button where the shell cannot', async () => {
    expect((await pressed({ platform: 'ios', calls: ['theme.set'] })).says).toBeUndefined()
  })

  it('says so when the store does not open', async () => {
    await pressed({ platform: 'ios', calls: ['update.store'], reject: true })
    expect(failed).toHaveBeenCalledWith(tcn.old.updateFailed, expect.anything())
  })
})
