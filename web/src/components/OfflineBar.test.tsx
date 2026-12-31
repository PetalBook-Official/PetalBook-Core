// @vitest-environment jsdom
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { toast } from 'sonner'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { connection } from '@/api/exchange'
import { draftRef, saveDraft } from '@/editor/draftStore'
import { judge, watchUnsent } from '@/editor/unsentTexts'
import { tcn } from '@/i18n/connection'
import { tup } from '@/i18n/update'
import { exitGhostSwitch } from '@/components/ui/exitGhost'
import { useOfflineBarPlace } from '@/lib/offlineBar'
import { newerPace, useNewerPage, useNewerText } from '@/lib/newerPage'
import { t } from '@/i18n'
import { noteAnswer } from '@/lib/appTooOld'
import { tryPace } from '@/lib/tryAgain'
import { installFakeShell } from '@/testing/fakeShell'
import { ErrorState } from './common'
import { ConnectionLabel } from './ConnectionLabel'
import { Notice, NoticeHost } from './layout/Notice'
import { OfflineBar } from './OfflineBar'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const slide = vi.hoisted(() => ({ on: false }))
vi.mock('@/components/ui/slide', async (real) => ({ ...(await real<object>()), sliding: () => slide.on }))

const failed = vi.spyOn(toast, 'error').mockReturnValue(1)

let host: HTMLElement
let root: Root
let answer: () => Promise<Response>
const html = document.documentElement
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const bar = () => host.querySelector<HTMLElement>('[data-slot="offline-bar"]')
const region = () => host.querySelector<HTMLElement>('.pb-connection')!
const words = () => bar()?.querySelector('[data-notice-text]')?.textContent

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
        <NoticeHost />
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
    expect(html.hasAttribute('data-notice')).toBe(true)
    // Heard once, from the one region, and not seen at the bottom.
    expect(region().textContent).toBe(tcn.label.away)
    expect(region().querySelector('[data-connection]')).toBeNull()
    expect(host.querySelectorAll('[role="status"], [role="alert"], [aria-live]')).toHaveLength(1)

    await act(async () => connection.heard('one', 10))
    await pass(3_100)
    expect(words()).toBe(tcn.bar.back)
    expect(bar()!.dataset.tone).toBe('back')
    expect(region().textContent).toBe(tcn.bar.back)
    expect(bar()!.querySelector('button')).toBeNull()
    await pass(2_100)
    expect(bar()).toBeNull()
    expect(html.hasAttribute('data-notice')).toBe(false)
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

  it('gives way to a notice that matters more, and comes back without another word to a screen reader', async () => {
    const above = (open: boolean) => (
      <Frame>
        <Notice open={open} kind="announcement" tone="general" icon={null} slot="news" text="news" />
      </Frame>
    )
    await show(above(true))
    await goAway()
    expect(bar()).toBeNull()
    expect(region().textContent).toBe(tcn.label.away)
    expect(document.querySelectorAll('[data-notice-card]')).toHaveLength(1)
    await show(above(false))
    expect(bar()).not.toBeNull()
    expect(region().textContent).toBe(tcn.label.away)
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

  it('does not go and come with every failure of a connection that comes and goes', async () => {
    await show(<Frame />)
    await act(async () => noteAnswer('/spaces', performance.now(), 'client_too_old'))
    await pass(200)
    const told: (string | undefined)[] = []
    for (let i = 0; i < 4; i++) {
      await goAway()
      told.push(bar()?.dataset.told)
      await act(async () => connection.heard('one', 10))
      await pass(6_000)
      told.push(bar()?.dataset.told)
    }
    expect(told).toEqual(['away', ...Array(7).fill('old')])
  })

  it.each([
    ['interface_too_old', tcn.old.interface.title],
    ['of_a_later_server', tcn.old.title],
  ])('%s: says what to do, and offers no store', async (code, title) => {
    const { says, words } = await pressed({ platform: 'ios', calls: ['update.store'] }, code)
    expect(words).toContain(title)
    expect(says).toBeUndefined()
  })

  // What the button of the bar says, and what the shell hears when it is pressed.
  async function pressed(options: Parameters<typeof installFakeShell>[0], code = 'client_too_old') {
    const shell = installFakeShell(options)
    try {
      await show(<Frame />)
      await act(async () => noteAnswer('/spaces', performance.now(), code))
      await pass(200)
      const button = bar()!.querySelector('button')
      await act(async () => button?.click())
      await pass(100)
      return {
        words: words(),
        says: button?.textContent,
        asked: shell.calls.filter((c) => c.name.startsWith('update.')),
      }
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

  it('has one button, of its own updates, where the app has them and a store call too', async () => {
    const shell = installFakeShell({
      platform: 'android',
      calls: ['update.store', 'update.state', 'update.check', 'update.download', 'update.restart'],
      events: ['update.changed'],
    })
    const updates = vi.fn()
    try {
      await act(async () =>
        root.render(
          <>
            <Frame />
            <NoticeHost />
            <OfflineBar onUpdate={updates} />
          </>,
        ),
      )
      await act(async () => noteAnswer('/spaces', performance.now(), 'client_too_old'))
      await pass(200)
      const buttons = bar()!.querySelectorAll('button')
      expect([...buttons].map((b) => b.textContent)).toEqual([tup.check])
      await act(async () => buttons[0].click())
      await pass(100)
      expect(updates).toHaveBeenCalledOnce()
      expect(shell.calls.map((c) => c.name)).toEqual(['update.check'])
    } finally {
      shell.remove()
    }
  })

  it('has no button where the shell cannot', async () => {
    expect((await pressed({ platform: 'ios', calls: ['theme.set'] })).says).toBeUndefined()
  })

  it('says so when the store does not open', async () => {
    await pressed({ platform: 'ios', calls: ['update.store'], reject: true })
    expect(failed).toHaveBeenCalledWith(tcn.old.updateFailed, expect.anything())
  })
})

describe('a page that a newer version made', () => {
  afterEach(() => noteAnswer('/spaces', performance.now() + 2e6))
  const Page = ({ id, newer }: { id: string; newer?: boolean }) => {
    useNewerPage(id, newer)
    return id
  }
  const at = (page: ReactNode) => show(<Frame>{page}</Frame>)
  const told = () => bar()?.dataset.told

  it('is told in the row, in the very step that draws the page, and goes with it', async () => {
    await at(<p>home</p>)
    await at(<Page id="a" newer />)
    // Nothing was waited for: the page has its place from the start.
    expect(told()).toBe('newer')
    expect(html.hasAttribute('data-notice')).toBe(true)
    expect(words()).toContain(t.permissions.newerFormat)
    expect(region().textContent).toBe(t.permissions.newerFormat)
    // Nothing here can update an app.
    expect(bar()!.querySelector('button')).toBeNull()
    await at(<p>home</p>)
    await pass(newerPace.between + 100)
    expect(bar()).toBeNull()
    expect(html.hasAttribute('data-notice')).toBe(false)
    expect(region().textContent).toBe('')
  })

  it('has no motion of its own when it is drawn with its page, and the usual one when the page is known later', async () => {
    const played = vi.fn(() => ({ cancel: () => {} }))
    const was = exitGhostSwitch.off
    exitGhostSwitch.off = false
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
    Object.assign(Element.prototype, { animate: played })
    try {
      await at(<p>home</p>)
      await at(<Page key="a" id="a" newer />)
      expect(told()).toBe('newer')
      await at(<Page key="b" id="b" newer={false} />)
      expect(bar()).toBeNull()
      expect(played).not.toHaveBeenCalled()
      await at(<Page key="c" id="c" />)
      await at(<Page key="c" id="c" newer />)
      expect(told()).toBe('newer')
      expect(played).toHaveBeenCalled()
    } finally {
      exitGhostSwitch.off = was
      vi.unstubAllGlobals()
      delete (Element.prototype as { animate?: unknown }).animate
    }
  })

  it('stays from one such page to the next, also while that one is read, and goes at once for another', async () => {
    await at(<Page key="a" id="a" newer />)
    const row = bar()
    const seen: boolean[] = []
    const watch = new MutationObserver(() => seen.push(html.hasAttribute('data-notice')))
    watch.observe(html, { attributes: true, attributeFilter: ['data-notice'] })
    await at(<Page key="b" id="b" />)
    await pass(newerPace.between + 600)
    await at(<Page key="b" id="b" newer />)
    await pass(newerPace.reading + 100)
    await at(<Page key="c" id="c" newer />)
    await pass(1_000)
    expect(bar()).toBe(row)
    expect(seen).toEqual([])
    watch.disconnect()
    await at(<Page key="d" id="d" newer={false} />)
    expect(html.hasAttribute('data-notice')).toBe(false)
  })

  it('does not wait for ever for a page that does not come', async () => {
    await at(<Page key="a" id="a" newer />)
    await at(<Page key="b" id="b" />)
    await pass(newerPace.reading + 100)
    expect(bar()).toBeNull()
  })

  it('neither comes nor goes while one page slides over another', async () => {
    try {
      await at(<p>home</p>)
      slide.on = true
      await at(<Page id="a" newer />)
      await pass(1_000)
      expect(bar()).toBeNull()
      slide.on = false
      await pass(200)
      expect(told()).toBe('newer')
      slide.on = true
      await at(<p>home</p>)
      await pass(2_000)
      expect(told()).toBe('newer')
    } finally {
      slide.on = false
    }
    await pass(200)
    expect(bar()).toBeNull()
  })

  it('is said when there is nothing else to say', async () => {
    // (Long after the tests before this one: a connection that was gone a moment ago is "unstable".)
    await pass(400_000)
    await at(<Page id="a" newer />)
    await act(async () => noteAnswer('/spaces', performance.now(), 'client_too_old'))
    await pass(200)
    expect(told()).toBe('old')
    await goAway()
    expect(told()).toBe('away')
    expect(words()).toContain(tcn.label.away)
    await act(async () => noteAnswer('/spaces', performance.now() + 1))
    await act(async () => connection.heard('one', 10))
    await pass(3_100)
    expect(told()).toBe('back')
    await pass(2_100)
    expect(told()).toBe('newer')
  })

  it.each([
    ['a phone', { platform: 'ios' as const, calls: ['update.store'] }, tcn.old.update],
    [
      'a desktop',
      {
        calls: ['update.state', 'update.check', 'update.download', 'update.restart'],
        events: ['update.changed'],
      },
      tup.check,
    ],
  ])('says what an update does where %s can bring one, with its button', async (_, options, label) => {
    const shell = installFakeShell(options)
    const updates = vi.fn()
    try {
      await act(async () =>
        root.render(
          <>
            <Frame>
              <Page id="a" newer />
            </Frame>
            <OfflineBar onUpdate={updates} />
            <NoticeHost />
          </>,
        ),
      )
      expect(words()).toContain(tcn.newer.update)
      expect(words()).toContain(tcn.newer.updateBrief)
      const button = bar()!.querySelector('button')!
      expect(button.textContent).toBe(label)
      await act(async () => button.click())
      if (label === tup.check) expect(updates).toHaveBeenCalledOnce()
      else expect(shell.calls.map((c) => c.name)).toContain('update.store')
    } finally {
      shell.remove()
    }
  })

  describe('with text that could not be saved', () => {
    const Typed = ({ id }: { id: string }) => {
      useNewerPage(id, true)
      useNewerText(() => `mine on ${id}`)
      return id
    }
    const button = () => bar()!.querySelector('button')!
    let got: string[] = []
    let refuses = false
    beforeEach(() => {
      got = []
      refuses = false
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: async (s: string) => (refuses ? Promise.reject(new Error('no')) : void got.push(s)) },
      })
    })
    afterEach(() => void Reflect.deleteProperty(navigator, 'clipboard'))

    it('says so in the same row, and copies it as often as wanted', async () => {
      await at(<Typed id="a" />)
      expect(words()).toContain(tcn.newer.kept)
      expect(words()).toContain(tcn.newer.keptBrief)
      expect(region().textContent).toBe(tcn.newer.kept)
      for (const n of [1, 2]) {
        expect(button().textContent).toBe(tcn.newer.copy)
        await act(async () => button().click())
        expect(got).toHaveLength(n)
        expect(button().textContent).toBe(tcn.newer.copied)
        await pass(1_600)
      }
      expect(got[0]).toBe('mine on a')
    })

    it('leads to the update once it was copied, where there is one, also when the app is too old', async () => {
      const shell = installFakeShell({ platform: 'ios', calls: ['update.store'] })
      try {
        await at(<Typed key="a" id="a" />)
        expect(button().textContent).toBe(tcn.newer.copy)
        await act(async () => button().click())
        await pass(1_600)
        expect(words()).toContain(tcn.newer.updateBrief)
        expect(button().textContent).toBe(tcn.old.update)
        await at(<Typed key="b" id="b" />)
        expect(button().textContent).toBe(tcn.newer.copy)
        await act(async () => button().click())
        expect(got).toEqual(['mine on a', 'mine on b'])
      } finally {
        shell.remove()
      }
    })

    it('says that it could not be copied, and goes on offering it', async () => {
      refuses = true
      await at(<Typed id="a" />)
      await act(async () => button().click())
      expect(failed).toHaveBeenCalledWith(tcn.newer.copyFailed, expect.anything())
      expect(button().textContent).toBe(tcn.newer.copy)
    })
  })
})
