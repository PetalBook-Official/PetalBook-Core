// @vitest-environment jsdom
// The whole app with a shell that receives shared content: what opens, what goes by itself, and what never does.
import { act } from 'react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import type { FixtureData } from '@/api/fixtures/data/model'
import { bootApp } from '@/testing/shellApp'
import { installFakeXhr } from '@/testing/fakeXhr'
import { byText, click, installDomShims, settle, type } from '@/testing/harness'
import { tsi } from '@/i18n/sharedIn'
import { onboardingKey } from '@/lib/onboarding'

beforeAll(() => {
  installDomShims()
  window.scrollTo = () => {}
})

let app: Awaited<ReturnType<typeof bootApp>> | null = null
let restoreXhr = () => {}
let sent: { method: string; url: string; body?: string }[] = []

afterEach(async () => {
  await app?.stop()
  app = null
  restoreXhr()
})

const text = (id: string, more: Record<string, unknown> = {}) => ({
  id,
  at: 1,
  checked: false,
  text: `text of ${id}`,
  files: [],
  ...more,
})
const file = (n: number, name: string, size = 3, mime = 'application/pdf') => ({ n, name, type: mime, size })

async function boot(
  shared: unknown[],
  {
    answers,
    ...options
  }: {
    signIn?: boolean
    path?: string
    data?: (d: FixtureData) => void
    answers?: Record<string, unknown>
  } = {},
) {
  restoreXhr = installFakeXhr()
  // (The first-run tour is a dialog too: here the person has done it.)
  localStorage.setItem(onboardingKey('01FXADMIN1'), JSON.stringify({ state: 'done', at: '2026-01-01T00:00:00Z' }))
  app = await bootApp({ shell: { platform: 'ios', shared, answers }, ...options })
  sent = []
  const fixtures = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.pathname + input.search : input.url
    if (url.startsWith('/device/share/')) return new Response(new Blob(['abc']))
    sent.push({ method: init?.method ?? 'GET', url, body: typeof init?.body === 'string' ? init.body : undefined })
    return fixtures(input, init)
  }
  return app
}

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')
const box = () => document.querySelector<HTMLElement>('[data-slot="shared-box"]')
const button = (words: string) =>
  byText('[role="dialog"] button, [role="alertdialog"] button', words) as HTMLButtonElement
const field = () => box()!.querySelector<HTMLTextAreaElement>('textarea')!
const saveTo = () => box()!.querySelector<HTMLSelectElement>('[data-slot="save-to"] select')!
const chosen = () => saveTo().selectedOptions[0]?.textContent
const made = () => sent.filter((r) => r.method === 'POST' && /\/pages$/.test(r.url.split('?')[0]))
const rows = () => document.querySelector<HTMLElement>('[data-slot="home-shared"]')?.textContent ?? ''
const outbox = () => app!.fake!.outbox().map((x) => (x as { id: string }).id)
const opened = () => settle(() => box() !== null && !saveTo().disabled, 'the box')
const closed = () => settle(() => box() === null, 'the box closing')
const quickNotes = () =>
  Object.keys(localStorage)
    .filter((key) => key.startsWith('pb.capture'))
    .map((key) => [key, localStorage.getItem(key)])

describe('something shared', () => {
  it('opens in its own box, goes nowhere by itself, and leaves the quick note alone', async () => {
    localStorage.setItem('pb.capture.u-admin.s', 'typed before')
    const before = quickNotes()
    await boot([text('a')])
    await opened()
    expect(dialog()!.textContent).toContain(tsi.title)
    expect(field().value).toBe('text of a')
    await type(field(), 'changed')
    await click(button(tsi.notNow))
    await closed()
    await settle(() => rows().includes(tsi.unsaved(1)), 'the row on Home')
    expect(made()).toHaveLength(0)
    expect(outbox()).toEqual(['a'])
    expect(quickNotes()).toEqual(before)
    await click(document.querySelector('[data-slot="home-shared"] button'))
    await opened()
    expect(field().value).toBe('changed')
  })

  it('is saved to the inbox once, and the outbox is told after it arrived', async () => {
    await boot([text('a')])
    await opened()
    await click(button(tsi.save))
    await settle(() => outbox().length === 0, 'the item leaving the outbox')
    await closed()
    expect(made()).toHaveLength(1)
    expect(JSON.parse(made()[0].body!).body).toBe('text of a\n')
    expect(localStorage.getItem('pb.shared.a')).toBeNull()
    await settle(() => document.body.textContent!.includes(tsi.savedInbox), 'the toast')
    expect(rows()).toBe('')
  })

  it('goes by itself where the person pressed Save before', async () => {
    await boot([text('a', { checked: true, to: { kind: 'space', space: 'default' } })])
    await settle(() => outbox().length === 0, 'the item leaving the outbox')
    expect(made()).toHaveLength(1)
    expect(box()).toBeNull()
  })

  it('shows the items one after the other', async () => {
    await boot([text('a'), text('b')])
    await opened()
    expect(dialog()!.textContent).toContain(tsi.position(1, 2))
    await click(button(tsi.notNow))
    await settle(() => box() !== null && field().value === 'text of b', 'the second')
    expect(dialog()!.textContent).toContain(tsi.position(2, 2))
    await click(button(tsi.notNow))
    await closed()
    await settle(() => rows().includes(tsi.unsaved(2)), 'the row')
  })

  it('is deleted only after a second press', async () => {
    await boot([text('a')])
    await opened()
    await click(button(tsi.delete))
    await settle(
      () => byText('[role="alertdialog"] p, [role="alertdialog"] h2', tsi.deleteQuestion.title) !== null,
      'ask',
    )
    expect(outbox()).toEqual(['a'])
    await click(byText('[role="alertdialog"] button', tsi.deleteQuestion.discard))
    await settle(() => outbox().length === 0, 'deleted')
    expect(made()).toHaveLength(0)
    expect(localStorage.getItem('pb.shared.a')).toBeNull()
  })

  it('of another person is not shown, counted or sent', async () => {
    localStorage.setItem('pb.shared.a', JSON.stringify({ who: 'someone-else' }))
    await boot([text('a', { checked: true, to: { kind: 'space', space: 'default' } })])
    await settle(() => document.querySelector('[data-slot="home"]') !== null, 'Home')
    await act(async () => void (await new Promise((r) => setTimeout(r, 100))))
    expect(box()).toBeNull()
    expect(rows()).toBe('')
    expect(made()).toHaveLength(0)
    const { unsentOf } = await import('@/editor/unsentOf')
    expect(unsentOf(null).filter((x) => x.kind === 'share')).toEqual([])
  })

  it('starts in the drop area for files, and in the inbox for text', async () => {
    await boot([text('f', { text: undefined, files: [file(0, 'a.pdf')] }), text('a')])
    await opened()
    expect(chosen()).toBe(tsi.drop)
    await click(button(tsi.notNow))
    await settle(() => box() !== null && field() !== null, 'the text')
    expect(chosen()).not.toBe(tsi.drop)
  })

  it('puts files in the drop area', async () => {
    await boot([text('f', { text: undefined, files: [file(0, 'a.pdf'), file(1, 'b.pdf')] })])
    await opened()
    await click(button(tsi.save))
    await settle(() => outbox().length === 0, 'both arriving')
    expect(made()).toHaveLength(0)
    await settle(() => document.body.textContent!.includes(tsi.added), 'the toast')
  })

  it('says which file is too large, and saves the rest once it is taken out', async () => {
    const big = 500 * 1024 * 1024
    await boot([text('f', { text: undefined, files: [file(0, 'big.pdf', big), file(1, 'b.pdf')] })])
    await opened()
    await settle(() => box()!.querySelector('[data-slot="shared-misfit"]') !== null, 'the message')
    expect(button(tsi.save).disabled).toBe(true)
    await click(box()!.querySelector(`[aria-label="${tsi.remove('big.pdf')}"]`))
    await settle(() => !button(tsi.save).disabled, 'Save')
  })

  it('offers the folders of a space, searched, and keeps the item held', async () => {
    await boot([text('a', { checked: false })], {
      data: (d) => {
        const space = d.spaces.find((s) => s.info.id === 'default')!
        for (let i = 0; i < 100; i++) space.folders.push(`Folder ${String(i).padStart(3, '0')}`)
      },
    })
    await opened()
    await type(saveTo(), 'choose')
    await settle(() => document.querySelector('[data-slot="folder-choice"] ul li') !== null, 'folders')
    const search = () => document.querySelector<HTMLInputElement>('[data-slot="folder-choice"] input')!
    await settle(() => search() !== null, 'the search')
    await type(search(), 'Folder 077')
    await settle(() => byText('[data-slot="folder-choice"] button', 'Folder 077') !== null, 'found')
    await click(byText('[data-slot="folder-choice"] button', 'Folder 077'))
    await settle(() => box() !== null && saveTo() !== null, 'back')
    expect(chosen()).toContain('Folder 077')
    await click(button(tsi.save))
    await settle(() => outbox().length === 0, 'saved')
    expect(JSON.parse(made()[0].body!).folder).toBe('Folder 077')
  })

  it('is counted before a sign-out', async () => {
    await boot([text('a')])
    await opened()
    const { unsentOf } = await import('@/editor/unsentOf')
    const { sharedBox } = await import('@/lib/sharedBox')
    expect(unsentOf(sharedBox.get().person).filter((x) => x.kind === 'share')).toMatchObject([
      { id: 'pb.shared.a', goes: 'stays' },
    ])
  })

  it('goes with the texts when a person signs out and keeps nothing', async () => {
    await boot([text('a')])
    await opened()
    const { unsentOf, deleteTexts } = await import('@/editor/unsentOf')
    const { sharedBox } = await import('@/lib/sharedBox')
    await act(async () => deleteTexts(unsentOf(sharedBox.get().person).filter((x) => x.kind === 'share')))
    await settle(() => outbox().length === 0, 'the outbox told')
    expect(made()).toHaveLength(0)
  })

  it('waits where the server has no answer, and goes by itself later, once', async () => {
    await boot([text('a')])
    await opened()
    const { sharedPace } = await import('./SharedNote')
    sharedPace.first = 200
    const behind = globalThis.fetch
    let down = true
    globalThis.fetch = async (input, init) => {
      if (init?.method === 'POST' && String(input).includes('/pages') && down) throw new TypeError('down')
      return behind(input, init)
    }
    await click(button(tsi.save))
    await settle(() => document.body.textContent!.includes(tsi.offline), 'the words', 500)
    expect(outbox()).toEqual(['a'])
    down = false
    await settle(() => outbox().length === 0, 'the second try')
    expect(made()).toHaveLength(1)
  })

  // Another window has finished it, and this one still lists it.
  const finishedElsewhere = () =>
    (
      window as unknown as { petalbookShell: { call: (name: string, payload: unknown) => Promise<void> } }
    ).petalbookShell //
      .call('share.done', { id: 'a' })
  // (In small pieces: what is set within one `act` is drawn only at its end.)
  const pass = async (ms: number) => {
    for (const end = Date.now() + ms; Date.now() < end;)
      await act(async () => void (await new Promise((r) => setTimeout(r, 10))))
  }

  it('is not saved again where another window has finished it', async () => {
    await boot([text('a')])
    await opened()
    await finishedElsewhere()
    await click(button(tsi.save))
    await closed()
    expect(made()).toHaveLength(0)
  })

  it('is not saved again once the other window lets go of it', async () => {
    let theirs = true
    const request = (_: string, __: unknown, work: (lock: object | null) => unknown) =>
      Promise.resolve(work(theirs ? null : {}))
    Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } })
    try {
      await boot([text('a')])
      await opened()
      const { sharedPace } = await import('./SharedNote')
      sharedPace.first = 300
      await click(button(tsi.save))
      await closed()
      await finishedElsewhere()
      theirs = false
      await pass(900)
      expect(made()).toHaveLength(0)
      expect(rows()).toBe('')
    } finally {
      Reflect.deleteProperty(navigator, 'locks')
    }
  })

  it('stops where the device is full, says so, and goes on only when Save is pressed', async () => {
    const setItem = Storage.prototype.setItem
    let full = true
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (full && key.startsWith('pb.shared.')) throw new DOMException('full', 'QuotaExceededError')
      setItem.call(this, key, value)
    })
    await boot([text('a', { checked: true, to: { kind: 'space', space: 'default' } })])
    await settle(() => document.body.textContent!.includes(tsi.deviceFull), 'the words')
    await pass(500)
    const asked = () => app!.fake!.calls.filter((c) => c.name === 'share.list').length
    expect(asked()).toBeLessThan(10)
    full = false
    await act(async () => app!.fake!.emit('share.waiting', { count: 1 }))
    await pass(200)
    expect(made()).toHaveLength(0)
    await click(document.querySelector('[data-slot="home-shared"] button'))
    await opened()
    expect(dialog()!.textContent).toContain(tsi.deviceFull)
    await click(button(tsi.save))
    await settle(() => outbox().length === 0, 'saved')
    expect(made()).toHaveLength(1)
  })

  it('is saved once, and the shell told again only later, where it does not take the word', async () => {
    const refuse = vi.fn(() => {
      throw { code: 'failed' }
    })
    await boot([text('a', { checked: true, to: { kind: 'space', space: 'default' } })], {
      answers: { 'share.done': refuse },
    })
    await settle(() => refuse.mock.calls.length > 0, 'the word')
    await pass(500)
    expect(refuse.mock.calls.length).toBeLessThan(3)
    expect(made()).toHaveLength(1)
    expect(rows()).toBe('')
  })

  // A shell takes a moment over `share.list`, and what the page draws meanwhile counts too.
  const slowList = () => ({
    'share.list': () => new Promise((done) => setTimeout(() => done({ items: app?.fake?.outbox() ?? [] }), 300)),
  })
  // Every box that comes up, however briefly.
  const watchBoxes = () => {
    const seen: string[] = []
    const watch = new MutationObserver(() => {
      const value = box()?.querySelector('textarea')?.value
      if (value !== undefined && !seen.includes(value)) seen.push(value)
    })
    watch.observe(document.body, { childList: true, subtree: true })
    return { seen, stop: () => watch.disconnect() }
  }

  it('shows no box again, and leaves no journal, when saved once the connection is back', async () => {
    await boot([text('a')], { answers: slowList() })
    await opened()
    const { sharedPace } = await import('./SharedNote')
    sharedPace.first = 200
    const behind = globalThis.fetch
    let down = true
    globalThis.fetch = async (input, init) => {
      if (init?.method === 'POST' && String(input).includes('/pages') && down) throw new TypeError('down')
      return behind(input, init)
    }
    await click(button(tsi.save))
    await closed()
    const boxes = watchBoxes()
    down = false
    // (Not `settle`: its long steps would draw only what is there at their end.)
    await pass(1200)
    boxes.stop()
    expect(boxes.seen).toEqual([])
    expect(localStorage.getItem('pb.shared.a')).toBeNull()
    expect(made()).toHaveLength(1)
  })

  it('shows no box, and leaves no journal, when the app was ended during a save', async () => {
    const to = { kind: 'space', space: 'default' }
    localStorage.setItem('pb.shared.a', JSON.stringify({ who: '01FXADMIN1', seen: true, go: true, started: true, to }))
    restoreXhr = installFakeXhr()
    const boxes = watchBoxes()
    await boot([text('a')], { answers: slowList() })
    await settle(() => outbox().length === 0, 'the item leaving the outbox')
    await pass(400)
    boxes.stop()
    expect(boxes.seen).toEqual([])
    expect(localStorage.getItem('pb.shared.a')).toBeNull()
    expect(made()).toHaveLength(1)
  })

  it('still opens the box for what arrived while another was saved', async () => {
    await boot([text('a', { checked: true, to: { kind: 'space', space: 'default' } })], { answers: slowList() })
    const behind = globalThis.fetch
    globalThis.fetch = async (input, init) => {
      if (init?.method === 'POST' && String(input).includes('/pages')) app!.fake!.share(text('b'))
      return behind(input, init)
    }
    await settle(() => box() !== null && field().value === 'text of b', 'the new one', 500)
    await settle(() => outbox().join() === 'b', 'the first leaving the outbox')
  })

  // Three items, one of them dealt with from its box: the second is next, and stays.
  const afterTheFirst = async (deal: () => Promise<void>) => {
    await boot([text('a'), text('b'), text('c')], { answers: slowList() })
    await opened()
    await deal()
    await settle(() => box() !== null && field().value !== 'text of a', 'the next one', 500)
    await pass(600)
    expect(field().value).toBe('text of b')
    expect(dialog()!.textContent).toContain(tsi.position(2, 3))
  }

  it('goes on to the second item, not past it, after Save', async () => {
    await afterTheFirst(() => click(button(tsi.save)))
  })

  it('goes on to the second item, not past it, after “Not now”', async () => {
    await afterTheFirst(() => click(button(tsi.notNow)))
  })

  it('goes on to the second item, not past it, after the first is discarded', async () => {
    await afterTheFirst(async () => {
      await click(button(tsi.delete))
      await settle(() => byText('[role="alertdialog"] button', tsi.deleteQuestion.discard) !== null, 'ask')
      await click(byText('[role="alertdialog"] button', tsi.deleteQuestion.discard))
    })
  })

  it('opens no box for an item that another window has finished', async () => {
    const journal = JSON.stringify({ who: '01FXADMIN1', seen: true })
    localStorage.setItem('pb.shared.a', journal)
    await boot([text('a')], { answers: slowList() })
    await settle(() => rows().includes(tsi.unsaved(1)), 'the row on Home', 500)
    const boxes = watchBoxes()
    // The other window: the shell takes its word, then the journal goes.
    await finishedElsewhere()
    await act(async () => {
      localStorage.removeItem('pb.shared.a')
      window.dispatchEvent(new StorageEvent('storage', { key: 'pb.shared.a', oldValue: journal, newValue: null }))
    })
    // Something draws this window again before it has the new list.
    await act(async () => app!.fake!.emit('share.waiting', { count: 1 }))
    await pass(900)
    boxes.stop()
    expect(boxes.seen).toEqual([])
    expect(rows()).toBe('')
    expect(localStorage.getItem('pb.shared.a')).toBeNull()
  })

  it('tells a shell’s own sheet where it may save', async () => {
    restoreXhr = installFakeXhr()
    app = await bootApp({ shell: { platform: 'ios', shared: [], calls: ['share.targets'] } })
    const told = () => app!.fake!.calls.filter((c) => c.name === 'share.targets')
    await settle(() => told().length > 0, 'the targets')
    expect(told().at(-1)!.payload).toMatchObject({ drop: {}, spaces: [{ id: 'default' }] })
  })

  it('is said on the sign-in page to be kept', async () => {
    await boot([text('a')], { signIn: false, path: '/login' })
    await settle(() => document.body.textContent!.includes(tsi.signIn), 'the line')
    expect(document.body.textContent).not.toContain('text of a')
  })

  it('asks nothing of a shell that receives nothing', async () => {
    const share = vi.fn()
    restoreXhr = installFakeXhr()
    app = await bootApp({ shell: { platform: 'ios', answers: { 'share.list': share } } })
    await settle(() => document.querySelector('[data-slot="home"]') !== null, 'Home')
    expect(share).not.toHaveBeenCalled()
  })
})
