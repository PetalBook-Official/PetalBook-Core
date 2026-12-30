// @vitest-environment jsdom
import { act } from 'react'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { deviceStorage, measuredSpace } from '@/api/fixtures/deviceStorage'
import { draftRef, loadDraft, saveDraft, type DraftContent } from '@/editor/draftStore'
import type { FixtureServer } from '@/api/fixtures/server'
import type { DeviceStorage } from '@/api/types'
import { tds } from '@/i18n/deviceStorage'
import { tk } from '@/i18n/kept'
import { t } from '@/i18n'
import { forgetPlaces } from '@/lib/navPlaces'
import { shortDate } from '@/lib/time'
import { fakeEngine, type FakeEngine } from '@/testing/fakeEngine'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { click, installDomShims, settle } from '@/testing/harness'
import { openApp, type PhoneApp } from '@/testing/phoneApp'
import { settleToasts } from '@/testing/toasts'

// Settings, Storage: what an app takes on its device, and what of it may go (docs/design/apps.md §9.5).

beforeAll(installDomShims)

let app: PhoneApp | undefined
let engine: FakeEngine | undefined
let shell: FakeShell | undefined
let spaces: string[] = []
beforeEach(() => {
  localStorage.clear()
  forgetPlaces()
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
})
afterEach(async () => {
  await settleToasts()
  await app?.close()
  engine?.remove()
  shell?.remove()
  app = engine = shell = undefined
  window.history.replaceState(null, '', '/')
})

const $ = (sel: string) => document.querySelector<HTMLElement>(sel)
const all = (sel: string) => [...document.querySelectorAll<HTMLElement>(sel)]
const text = () => $('[data-slot="storage"]')?.textContent ?? ''
const button = (words: string, within: ParentNode = document) =>
  [...within.querySelectorAll<HTMLElement>('button')].find((b) => b.textContent?.trim() === words)
const sets = () => engine!.shell.calls.filter((c) => c.name === 'copies.set').map((c) => c.payload)
const rows = (within = '[data-slot="storage"]') => all(`${within} [data-space]`)
const kinds = () => all('[data-kind]').map((x) => x.dataset.kind)
const dialog = () => $('[data-slot="storage-space"]')
const press = async (name: string) => {
  await click(
    rows()
      .find((r) => r.textContent?.includes(name))!
      .querySelector('button')!,
  )
  await settle(() => dialog() !== null, 'the dialog')
}

interface Start extends NonNullable<Parameters<typeof fakeEngine>[1]> {
  // How many spaces are kept, and what they are called.
  kept?: number
  name?: (i: number) => string
  before?: (e: FakeEngine) => void
  width?: number
  // Questions to the engine that are not answered until `answer`.
  held?: RegExp
  at?: string
}
let answer = () => {}
let answered = Promise.resolve()
let heldNow: RegExp | undefined
const hold = (what: RegExp) => {
  heldNow = what
  answered = new Promise<void>((r) => (answer = r))
}
const head = () => $('[data-slot="storage-ring"]')
const piece = (kind: string) => Number($(`[data-piece="${kind}"]`)?.dataset.size ?? 0)
const seen = () => $('[data-slot="page-gate"]')?.dataset.state === 'open' && head() !== null
async function start({
  kept = 2,
  name = (i) => `Space ${i}`,
  before,
  width,
  held,
  at = '/settings/storage',
  ...options
}: Start = {}) {
  heldNow = undefined
  if (held) hold(held)
  app = await openApp(
    (fx: FixtureServer) => {
      const first = fx.data.spaces[0]
      while (fx.data.spaces.length < kept)
        fx.data.spaces.push({ ...structuredClone(first), info: { ...first.info, id: `S${fx.data.spaces.length}` } })
      spaces = fx.data.spaces.slice(0, kept).map((s, i) => {
        s.info.name = name(i)
        return s.info.id
      })
      engine = fakeEngine(fx, options)
      spaces.forEach(engine.keep)
      before?.(engine)
      const wire = engine.wire(globalThis.fetch)
      globalThis.fetch = async (input, init) => {
        if (heldNow?.test(String(input))) await answered
        return wire(input, init)
      }
      return at
    },
    { width },
  )
  if (at !== '/settings/storage') return
  await settle(() => $('[data-slot="storage"]') !== null, 'the page', 750)
  if (!held && !engine!.room.storage?.measuring) await settle(known, 'the sizes', 750)
}
const known = () => seen() && !head()!.hasAttribute('data-turning')

describe('the section', () => {
  it('has the cloud part alone in a browser', async () => {
    app = await openApp('/settings/storage')
    await settle(() => $('[data-slot="storage"][data-part="cloud"]') !== null, 'the page')
    expect($('[role="radiogroup"]')).toBeNull()
  })

  it('has both parts in an app, the chosen one in the address', async () => {
    await start()
    const choice = (words: string) => all('[role="radio"]').find((r) => r.textContent === words)!
    expect(choice(tds.thisDevice).getAttribute('aria-checked')).toBe('true')
    const entries = window.history.length
    await click(choice(tds.cloudPart))
    await settle(() => $('[data-slot="storage"][data-part="cloud"]') !== null, 'the cloud')
    expect(window.location.pathname + window.location.search).toBe('/settings/storage?part=cloud')
    expect(window.history.length).toBe(entries)
    await click(choice(tds.thisDevice))
    await settle(() => $('[data-slot="storage-device"]') !== null, 'this device')
    expect(window.location.search).toBe('')
  })

  it('is listed in an app, before About', async () => {
    shell = installFakeShell({ platform: 'ios' })
    const { visibleSections } = await import('./sections')
    const ids = visibleSections({
      mode: 'accounts',
      signedIn: true,
      hasSpace: true,
      canRead: true,
      canWrite: true,
    }).map((s) => s.id)
    expect(ids.slice(-2)).toEqual(['storage', 'about'])
  })
})

describe('while the engine has not answered', () => {
  it('has its head at once, with the ring turning, and the sizes when they come', async () => {
    await start({ held: /\/device\/api\/storage$/ })
    await settle(seen, 'the page')
    expect(head()!.hasAttribute('data-turning')).toBe(true)
    expect($('[data-slot="storage-says"]')!.textContent).toBe(tds.measuring)
    expect(text()).not.toContain(tds.unavailable)
    await act(async () => answer())
    await settle(known, 'the sizes')
    expect(kinds()).toEqual(['attachments', 'spaces'])
  })

  it('has the sizes without the list of the kept spaces', async () => {
    await start({ held: /\/device\/api\/copies/ })
    await settle(known, 'the sizes')
    expect(kinds()).toEqual(['attachments', 'spaces'])
    await act(async () => answer())
    await settle(() => rows().length === 2, 'the spaces')
  })

  it('has the sizes of the last time at once, and then the new ones', async () => {
    await start({ before: (e) => void (e.room.storage = deviceStorage([measuredSpace(spaces[0], 0)], { base: 0 })) })
    const total = () => $('[data-slot="storage-total"]')?.textContent
    const was = total()
    const go = (section: string) => click($(`nav a[href^="/settings/${section}"]`)!)
    await go('about')
    await settle(() => head() === null, 'another section')
    engine!.room.storage = deviceStorage([measuredSpace(spaces[0], 3)], { base: 0 })
    hold(/\/device\/api\/storage$/)
    await go('storage')
    await settle(seen, 'the page')
    expect(total()).toBe(was)
    await act(async () => answer())
    await settle(() => total() !== was, 'the new ones')
  })

  it('has the sizes of the last start at once', async () => {
    const { startFromDevice, useShelf } = await import('@/lib/lastAnswers')
    const { keepSizes, lastSizes } = await import('@/lib/lastSizes')
    const small = deviceStorage([{ space: 'default', bytes: 3 * 1024 * 1024, attachments: 0 }], { base: 0 })
    useShelf((await import('@/testing/memoryShelf')).memoryShelf())
    // As an app does before it is drawn: what is kept follows the session.
    shell = installFakeShell({ platform: 'ios' })
    window.history.replaceState(null, '', '/settings/about')
    await startFromDevice((await import('@/App')).queryClient)
    await start({ held: /\/device\/api\/storage$/, at: '/settings/about', width: 1200 })
    await settle(() => (keepSizes('here', small), lastSizes('here') !== undefined), 'the person')
    await settle(() => $('nav a[href^="/settings/storage"]') !== null, 'the entry', 750)
    await click($('nav a[href^="/settings/storage"]')!)
    await settle(known, 'the page with its sizes')
    expect($('[data-slot="storage-total"]')!.textContent).toBe('3MB')
    await act(async () => answer())
    await settle(() => $('[data-slot="storage-total"]')!.textContent !== '3MB', 'the new ones')
    expect(lastSizes<DeviceStorage>('here')!.spaces).toHaveLength(2)
    useShelf(null)
  })
})

describe('the account place', () => {
  it('says the total and each kind that takes something, and the spaces by size', async () => {
    await start({ kept: 2 })
    await settle(() => rows().length === 2, 'the spaces')
    expect(kinds()).toEqual(['attachments', 'spaces'])
    expect($('[data-slot="storage-total"]')!.textContent).toMatch(/\d+MB/)
    expect(rows().map((r) => r.dataset.space)).toEqual(spaces)
    expect(text()).toContain(tds.notCounted)
  })

  it('counts what is only here, and the local place of a phone', async () => {
    await start({
      before: (e) => {
        e.room.storage = deviceStorage([measuredSpace(spaces[0], 0, 4096), measuredSpace(spaces[1], 1)])
        e.room.local = deviceStorage([{ space: 'L', bytes: 2048, attachments: 0, versions: 10 }], {
          attachments: undefined,
        })
      },
    })
    expect(kinds()).toEqual(['attachments', 'spaces', 'onlyHere', 'local'])
  })

  it('says that it is calculating while the engine measures, with the ring turning', async () => {
    await start({
      before: (e) => {
        e.room.storage = deviceStorage([{ space: spaces[0], attachments: 0 }], { measured: 0, measuring: true })
      },
    })
    expect($('[data-slot="storage-says"]')!.textContent).toBe(tds.measuring)
    expect($('[data-slot="storage-ring"]')!.hasAttribute('data-turning')).toBe(true)
    expect($('[data-slot="storage-total"]')).toBeNull()
    expect(text()).not.toContain('0 B')
  })

  it('has no time of the numbers', async () => {
    await start({
      before: (e) => {
        e.room.storage = deviceStorage([measuredSpace(spaces[0], 0)], { measured: Date.now() - 21 * 86_400_000 })
      },
    })
    expect(text()).not.toContain(tds.measuring)
  })

  it('says what it cannot get, and that the total is at least what it knows', async () => {
    await start({ before: (e) => void (e.room.status = 500) })
    expect(text()).toContain(tds.unavailable)
    expect($('[data-slot="storage-total"]')!.textContent).toBe(`${tds.atLeastOnly}0B`)
  })

  it('removes a kept space without `sure`', async () => {
    await start()
    await settle(() => rows().length === 2, 'the spaces')
    await press('Space 1')
    await click(button(tds.remove, dialog()!)!)
    await settle(() => rows().length === 1, 'the row gone', 300)
    expect(sets()).toEqual([{ space: spaces[1], keep: false }])
  })

  it('offers the changes in place of the removal for a space with something not sent', async () => {
    await start({
      // (One that is held, so that it does not go by itself.)
      before: (e) =>
        e.says(spaces[0], {
          items: ['a', 'b', 'c'].map((page) => ({ page, path: `${page}.md`, kind: 'changed', held: 'name' })),
        }),
    })
    await settle(() => text().includes(tds.notSent(3)), 'the count', 300)
    await press('Space 0')
    expect(button(tds.remove, dialog()!)).toBeUndefined()
    expect(dialog()!.textContent).toContain(tds.spaceUnsent)
    await click(button(tds.viewChanges, dialog()!)!)
    await settle(() => $('[data-slot="device-changes"]') !== null, 'the changes')
    expect(sets()).toEqual([])
  })

  it.each([
    ['newer', 'spaceNewer'],
    ['unreadable', 'spaceUnreadable'],
    ['newer unreadable', 'spaceUnreadable'],
  ] as const)('does not say that what is never sent from here will be (%s)', async (kinds, says) => {
    await start({
      // (Held, as above.)
      before: (e) =>
        e.says(spaces[0], {
          items: kinds.split(' ').map((kind) => ({ page: kind, path: `${kind}.md`, kind, held: 'name' })),
        }),
    })
    await settle(() => text().includes(tds.notSent(kinds.split(' ').length)), 'the count', 300)
    await press('Space 0')
    await settle(() => dialog()!.textContent.includes(tds[says]), 'the words', 300)
    expect(dialog()!.textContent).not.toContain(tds.spaceUnsent)
    expect(button(tds.viewChanges, dialog()!)).toBeDefined()
    expect(button(tds.remove, dialog()!)).toBeUndefined()
  })

  it('removes nothing when something was written meanwhile, and then offers the changes', async () => {
    await start({ shell: { answers: { 'copies.set': () => Promise.reject({ code: 'unsent' }) } } })
    await settle(() => rows().length === 2, 'the spaces')
    await press('Space 0')
    await click(button(tds.remove, dialog()!)!)
    await settle(() => button(tds.viewChanges, dialog()!) !== undefined, 'the changes offered', 300)
    expect(button(tds.remove, dialog()!)).toBeUndefined()
    expect(rows().length).toBe(2)
    expect(sets()).toEqual([{ space: spaces[0], keep: false }])
  })

  it('has Close alone for what may be the last copy', async () => {
    await start({ before: (e) => e.says(spaces[0], { copy: { reason: 'gone', state: 'readonly' } }) })
    await settle(() => rows().length === 2, 'the spaces')
    await press('Space 0')
    expect(dialog()!.textContent).toContain(tds.lastCopy)
    expect(button(tds.remove, dialog()!)).toBeUndefined()
    expect(button(tds.viewChanges, dialog()!)).toBeUndefined()
    expect(button(tds.close, dialog()!)).toBeDefined()
  })

  it('says that a space is not shared any more and until when it is kept, and offers no removal', async () => {
    const keptUntil = new Date(new Date().getFullYear() + 1, 0, 18, 12).getTime()
    await start({
      before: (e) => e.says(spaces[0], { copy: { reason: 'unshared', state: 'readonly', keptUntil } }),
    })
    await settle(() => rows().length === 2, 'the spaces')
    await press('Space 0')
    expect(dialog()!.textContent).toContain(tds.unshared(shortDate(new Date(keptUntil))))
    expect(dialog()!.textContent).not.toContain('服务器')
    expect(all('[data-slot="storage-space"] [data-slot="dialog-footer"] button').map((b) => b.textContent)).toEqual([
      tds.close,
    ])
    await act(async () => engine!.says(spaces[0], { copy: { reason: 'unshared', state: 'readonly' } }))
    await settle(() => dialog()!.textContent!.includes(tds.unsharedGoes), 'no date', 300)
    expect(sets()).toEqual([])
  })

  // Whether the space can be fetched again is not known then.
  it('removes no space once the sign-in has ended', async () => {
    await start({ before: (e) => e.says(spaces[0], { copy: { reason: 'signed_out', state: 'readonly' } }) })
    await settle(() => rows().length === 2, 'the spaces')
    await press('Space 0')
    expect(dialog()!.textContent).toContain(tds.signedOut)
    expect(all('[data-slot="storage-space"] [data-slot="dialog-footer"] button').map((b) => b.textContent)).toEqual([
      tds.close,
    ])
    expect(sets()).toEqual([])
  })

  it('offers the changes of a space that is not shared any more, and to save them as files', async () => {
    let answer: () => Promise<unknown> = () => Promise.reject({ code: 'failed' })
    await start({
      shell: { calls: ['copies.export'], answers: { 'copies.export': () => answer() } },
      before: (e) =>
        e.says(spaces[0], {
          copy: { reason: 'unshared', state: 'readonly' },
          items: [{ page: 'a', path: 'a.md', kind: 'changed', held: 'name' }],
        }),
    })
    await settle(() => text().includes(tds.notSent(1)), 'the count', 300)
    await press('Space 0')
    expect(dialog()!.textContent).toContain(tds.unsharedUnsent)
    expect(button(tds.remove, dialog()!)).toBeUndefined()
    await click(button(tk.signOut.export, dialog()!)!)
    await settle(() => document.body.textContent!.includes(tk.notice.saveFailed), 'the failure', 300)
    answer = () => Promise.resolve()
    await click(button(tk.signOut.export, dialog()!)!)
    const exports = () => engine!.shell.calls.filter((c) => c.name === 'copies.export').map((c) => c.payload)
    await settle(() => exports().length === 2, 'the export')
    expect(exports()[1]).toEqual({ space: spaces[0] })
    await click(button(tds.viewChanges, dialog()!)!)
    await settle(() => $('[data-slot="device-changes"]') !== null, 'the changes')
    expect(sets()).toEqual([])
  })

  const clear = () => $('[data-slot="clear-cache"]') as HTMLButtonElement
  const tick = (kind: string) => $(`[data-kind="${kind}"] input[type="checkbox"]`) as HTMLInputElement
  const asked = (method: string) => engine!.asked.filter((a) => a.method === method)
  const sized = (e: FakeEngine, more: Partial<DeviceStorage> = {}) => {
    e.room.storage = deviceStorage([measuredSpace(spaces[0], 0), measuredSpace(spaces[1], 1)], more)
  }

  it('takes an unticked kind out of the ring, the total and what the button clears', async () => {
    await start({ before: (e) => sized(e) })
    const total = () => $('[data-slot="storage-total"]')!.textContent
    const before = total()
    expect(tick('attachments').checked).toBe(true)
    expect(piece('attachments')).toBeGreaterThan(0)
    expect(clear().textContent).toBe(`${tds.clearCache}100 MB`)
    await click(tick('attachments'))
    expect(piece('attachments')).toBe(0)
    expect(total()).not.toBe(before)
    expect(clear().disabled).toBe(true)
    expect(clear().textContent).toBe(tds.clearCache)
    expect(asked('DELETE')).toEqual([])
    await click(tick('attachments'))
    expect(total()).toBe(before)
  })

  it('clears the cache after asking, and says so', async () => {
    await start()
    await click(clear())
    await settle(() => $('[role="alertdialog"]') !== null, 'the question')
    expect(asked('DELETE')).toEqual([])
    await click(button(tds.clearCache, $('[role="alertdialog"]')!)!)
    await settle(() => asked('DELETE').length === 1, 'the removal')
    expect(asked('DELETE')[0].path).toBe('/storage/attachments')
    await settle(() => document.body.textContent!.includes(tds.cleared), 'the word', 300)
    await settle(() => $('[data-slot="cache"]') === null, 'nothing more to clear', 300)
    expect(sets()).toEqual([])
  })

  it('counts the files opened in other spaces as downloaded attachments, and clears them with these', async () => {
    let files = 50 * 1024 * 1024
    // (The app is loaded anew for each test.)
    const opened = await import('@/lib/openedFiles')
    vi.spyOn(opened, 'sizeOfFiles').mockImplementation(async () => files)
    const cleared = vi.spyOn(opened, 'clearFiles').mockImplementation(async () => ((files = 0), 0))
    const followed = vi.spyOn(opened, 'keepFilesBy').mockResolvedValue(0)
    await start({ before: (e) => sized(e) })
    expect(clear().textContent).toBe(`${tds.clearCache}150 MB`)
    expect(piece('attachments')).toBe(150 * 1024 * 1024)
    expect(followed).toHaveBeenCalledWith(expect.objectContaining({ limit: expect.any(Number), keepDays: 0 }))
    await click(clear())
    await settle(() => $('[role="alertdialog"]') !== null, 'the question')
    expect($('[role="alertdialog"]')!.textContent).toContain('150 MB')
    await click(button(tds.clearCache, $('[role="alertdialog"]')!)!)
    await settle(() => asked('DELETE').length === 1, 'the removal')
    expect(cleared).toHaveBeenCalledTimes(1)
    await settle(() => $('[data-slot="cache"]') === null, 'nothing more to clear', 300)
    vi.restoreAllMocks()
  })

  it('keeps what only the unsent has: a space with something not sent is not dropped by clearing', async () => {
    await start({ before: (e) => sized(e, { attachments: { bytes: 200, removable: 0, limit: 0, keepDays: 0 } }) })
    expect(clear().disabled).toBe(true)
    expect(sets()).toEqual([])
    expect(asked('DELETE')).toEqual([])
  })

  it('says what part of the device the app takes, where the engine says the device', async () => {
    await start({ before: (e) => sized(e, { base: 0, device: { total: 1e12, free: 5e11 } }) })
    expect($('[data-slot="storage-says"]')!.textContent).toBe(tds.usesShare(tds.lessThan('0.1%')))
    expect($('[data-slot="storage-device"]')).not.toBeNull()
  })

  it('has no line of the device where the engine says none', async () => {
    await start({ before: (e) => sized(e, { device: undefined }) })
    expect($('[data-slot="storage-says"]')!.textContent).toBe(tds.used)
    expect($('[data-slot="storage-device"]')).toBeNull()
  })

  const range = () => $('[data-slot="cache-limit"] input') as HTMLInputElement
  const puts = () => asked('PUT').map((a) => JSON.parse(a.body!) as unknown)

  it('sends the maximum size once, when the slider is let go', async () => {
    await start({ before: (e) => sized(e) })
    expect(range().getAttribute('aria-valuetext')).toBe('1 GB')
    const fire = (type: string) => act(async () => void range().dispatchEvent(new Event(type, { bubbles: true })))
    const slide = (to: number) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(range(), String(to))
        range().dispatchEvent(new Event('input', { bubbles: true }))
      })
    await fire('pointerdown')
    await slide(2.2)
    await slide(3.1)
    expect(puts()).toEqual([])
    await fire('pointerup')
    await fire('change')
    await settle(() => puts().length === 1, 'the word')
    expect(puts()).toEqual([{ limit: 5 * 1024 ** 3 }])
    await settle(() => range().getAttribute('aria-valuetext') === '5 GB', 'the value')
  })

  it('sends how long an attachment is kept, and keeps how long a page is on the device itself', async () => {
    await start({ before: (e) => sized(e) })
    const [attachments, pages] = all('[data-slot="keep-time"] select') as HTMLSelectElement[]
    expect([attachments.value, pages.value]).toEqual(['0', '30'])
    const choose = (select: HTMLSelectElement, value: string) =>
      act(async () => {
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(select, value)
        select.dispatchEvent(new Event('change', { bubbles: true }))
      })
    await choose(attachments, '7')
    await settle(() => puts().length === 1, 'the word')
    expect(puts()).toEqual([{ keepDays: 7 }])
    await choose(pages, '90')
    await settle(() => pages.value === '90', 'the choice')
    expect(localStorage.getItem('pb.storage.pageDays')).toBe('90')
    expect(puts()).toHaveLength(1)
  })

  it('has nothing of what goes by itself with an engine that cannot be set', async () => {
    await start({ before: (e) => sized(e, { attachments: { bytes: 10, removable: 10, limit: 1 } }) })
    expect($('[data-slot="keep-time"]')).toBeNull()
    expect($('[data-slot="cache-limit"]')).toBeNull()
  })

  it('lists 200 spaces with long names: five, and all of them in a dialog that is searched', async () => {
    const long = (i: number) => `${String(i).padStart(3, '0')} ${'a rather long name of a space '.repeat(4)}`
    await start({ kept: 200, name: long })
    await settle(() => rows().length === 5, 'the five', 750)
    await click(button(tds.viewAll(200), $('[data-slot="storage"]')!)!)
    const listed = () => rows('[data-slot="storage-all"]')
    await settle(() => listed().length === 50, 'the first fifty', 750)
    await click(button(t.longList.showMore(50))!)
    await settle(() => listed().length === 100, 'fifty more', 750)
    const search = $('[data-slot="storage-all"] input[type="search"]') as HTMLInputElement
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, '199')
      search.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await settle(() => listed().length === 1, 'the one found')
    await click(listed()[0].querySelector('button')!)
    await settle(() => dialog() !== null, 'its dialog')
    expect(dialog()!.textContent).toContain(long(199).trim())
  }, 60_000)
})

// What other accounts left: their engines' folders, and the texts they typed and did not send. It can be the only copy.
describe('content left by other accounts', () => {
  const MB = 1024 * 1024
  const A = '9f2c4e1ab07d5c33'
  const B = '0b1d2f3a4c5e6f70'
  const THEM = 'OTHERPERSON01'
  const theirs = draftRef(THEM, 'work', 'P1')
  const text = (over: Partial<DraftContent> = {}): DraftContent => ({
    baseRev: 'r',
    fields: { title: 'Their secret plan', subtitle: '', source: [], tags: [] },
    bodyText: 'words\n',
    savedAt: Date.now(),
    token: 'x1',
    mark: 'aaaaaaaa-1',
    ...over,
  })
  // (The app is loaded anew for each test: who is signed in is its module's to say.)
  const person = () => import('@/lib/currentPerson')
  let me = ''
  const mine = () => draftRef(me, 'work', 'P1')
  const signedIn = async () => {
    me = (await person()).currentPersonId()!
    expect(me).toBeTruthy()
  }
  const room =
    (others: DeviceStorage['others'], more: Partial<DeviceStorage> = {}) =>
    (e: FakeEngine) => {
      e.room.storage = deviceStorage([measuredSpace(spaces[0], 0)], { others, ...more })
    }
  const two = [
    { id: A, bytes: 200 * MB },
    { id: B, bytes: 14 * MB },
  ]
  const row = () => $('[data-kind="others"]')
  const question = () => $('[role="alertdialog"]')
  const deletes = () => engine!.asked.filter((a) => a.method === 'DELETE').map((a) => a.path)
  const open = async () => {
    await settle(() => row() !== null, 'the row', 300)
    await click($('[data-slot="clear-others"]')!)
    await settle(() => question() !== null, 'the question')
  }
  const confirm = () => click(button(tds.others.confirm, question()!)!)
  const said = (words: string) => settle(() => document.body.textContent!.includes(words), words, 300)
  const gone = () => settle(() => row() === null, 'the row gone', 300)
  // What the engine answers to the removal of `id`, in place of the stand-in; `after`: it has done it all the same.
  const answers = (id: string, how: () => Response | Promise<Response>, after = false) => {
    const through = globalThis.fetch
    globalThis.fetch = async (input, init) => {
      if (init?.method !== 'DELETE' || !String(input).includes(id)) return through(input, init)
      if (after) await through(input, init)
      return how()
    }
  }
  const refused = () =>
    new Response(JSON.stringify({ error: 'conflict' }), { status: 409, headers: { 'PetalBook-API': '1' } })

  it('has no row without content', async () => {
    await start({ before: room([]) })
    expect(row()).toBeNull()
    expect(document.body.textContent).not.toContain(tds.others.label)
  })

  it('has no row with an engine that does not list them, whatever texts are here', async () => {
    saveDraft(theirs, text())
    await start()
    expect(row()).toBeNull()
    expect(loadDraft(theirs)).not.toBeNull()
  })

  it('has no row of the texts of the person signed in alone', async () => {
    await start({ before: room([]) })
    await signedIn()
    saveDraft(mine(), text())
    await click($('nav a[href^="/settings/about"]')!)
    await click($('nav a[href^="/settings/storage"]')!)
    await settle(() => head() !== null, 'the page')
    expect(row()).toBeNull()
  })

  it('is one row in a section of its own, with one size, and no name or id of anybody anywhere', async () => {
    saveDraft(theirs, text())
    await start({ before: room(two), width: 1200 })
    await settle(() => row() !== null, 'the row', 300)
    expect(all('[data-kind="others"]')).toHaveLength(1)
    expect(row()!.textContent).toContain(tds.others.label)
    expect(row()!.textContent).toContain(tds.others.note)
    expect(row()!.textContent).toContain('214 MB')
    expect(row()!.querySelector('input')).toBeNull()
    expect(piece('others')).toBeGreaterThan(214 * MB)
    await open()
    const page = document.body.innerHTML
    for (const secret of [A, B, THEM, 'Their secret plan']) expect(page).not.toContain(secret)
    expect(question()!.textContent).toContain(tds.others.text('214 MB'))
    expect(question()!.textContent).toContain(tds.others.yours)
  })

  it('deletes nothing when the question is answered no, which has the focus', async () => {
    saveDraft(theirs, text())
    await start({ before: room(two) })
    await open()
    await settle(() => document.activeElement === button(tds.cancel, question()!), 'the focus on Cancel')
    await click(button(tds.cancel, question()!)!)
    await settle(() => question() === null, 'no question', 300)
    expect(deletes()).toEqual([])
    expect(loadDraft(theirs)).not.toBeNull()
    expect(row()).not.toBeNull()
  })

  it('clears everything that was asked about, and says so', async () => {
    saveDraft(theirs, text())
    saveDraft(draftRef('local', 'default', 'P1'), text({ token: 'n1' }))
    await start({ before: room(two) })
    await signedIn()
    saveDraft(mine(), text({ token: 'm1' }))
    const textThere: boolean[] = []
    const through = globalThis.fetch
    globalThis.fetch = (input, init) => {
      if (init?.method === 'DELETE') textThere.push(loadDraft(theirs) !== null)
      return through(input, init)
    }
    await open()
    await confirm()
    await said(tds.others.done)
    await gone()
    expect(deletes()).toEqual([`/storage/others/${A}?unsent=delete`, `/storage/others/${B}?unsent=delete`])
    expect(textThere).toEqual([true, true])
    expect(loadDraft(theirs)).toBeNull()
    expect(loadDraft(mine())).not.toBeNull()
    expect(loadDraft(draftRef('local', 'default', 'P1'))).not.toBeNull()
  })

  it('clears texts where no folder is left', async () => {
    saveDraft(theirs, text())
    await start({ before: room([]) })
    await open()
    await confirm()
    await gone()
    expect(deletes()).toEqual([])
    expect(loadDraft(theirs)).toBeNull()
  })

  it('keeps a text that changed after the question was opened', async () => {
    saveDraft(theirs, text())
    await start({ before: room(two) })
    await open()
    saveDraft(theirs, text({ token: 'x2', mark: 'aaaaaaaa-2', bodyText: 'more\n' }))
    await confirm()
    await settle(() => !!row()?.textContent!.includes(tds.others.partly), 'the word', 300)
    expect(document.body.textContent).not.toContain(tds.others.done)
    expect(loadDraft(theirs)?.bodyText).toBe('more\n')
  })

  it('leaves the size out of the question while a size is not known', async () => {
    await start({ before: room([{ id: A }, { id: B, bytes: MB }], { measuring: false }) })
    await open()
    expect(question()!.textContent).toContain(tds.others.text(''))
    expect(question()!.textContent).not.toContain('MB')
  })

  it('has the row while a folder is being measured', async () => {
    await start({ before: room([{ id: A }], { measuring: true, measured: 0 }) })
    await settle(() => row() !== null, 'the row', 300)
    expect(row()!.textContent).not.toContain('0B')
    expect(row()!.textContent).not.toContain('0 B')
  })

  it('goes by the list where the answer is lost', async () => {
    saveDraft(theirs, text())
    await start({ before: room(two) })
    answers(A, () => Promise.reject(new TypeError('lost')), true)
    await open()
    await confirm()
    await said(tds.others.done)
    await gone()
    expect(loadDraft(theirs)).toBeNull()
  })

  it('keeps the texts where one of the folders stays, and the row says so', async () => {
    saveDraft(theirs, text())
    await start({ before: room(two) })
    answers(A, refused)
    await open()
    await confirm()
    await settle(() => row()!.textContent!.includes(tds.others.partly), 'the word', 300)
    expect(deletes()).toEqual([`/storage/others/${B}?unsent=delete`])
    expect(loadDraft(theirs)).not.toBeNull()
  })

  it('deletes nothing once another person is signed in than the one who was asked', async () => {
    saveDraft(theirs, text())
    await start({ before: room(two) })
    await open()
    const { adoptCurrentPersonId } = await person()
    adoptCurrentPersonId(THEM)
    await confirm()
    await settle(() => question() === null, 'no question', 300)
    expect(deletes()).toEqual([])
    expect(loadDraft(theirs)).not.toBeNull()
  })

  it('deletes nothing once another window has signed somebody else in, before this one knows', async () => {
    saveDraft(theirs, text())
    await start({ before: room(two) })
    await open()
    localStorage.setItem('pb.signedIn', THEM)
    await confirm()
    await settle(() => question() === null, 'no question', 300)
    expect(deletes()).toEqual([])
    expect(loadDraft(theirs)).not.toBeNull()
  })

  it('does not ask, either', async () => {
    saveDraft(theirs, text())
    await start({ before: room(two) })
    await settle(() => row() !== null, 'the row', 300)
    localStorage.setItem('pb.signedIn', THEM)
    await click($('[data-slot="clear-others"]')!)
    expect(question()).toBeNull()
  })

  it('stops where somebody else comes while it deletes, and says nothing to them', async () => {
    saveDraft(theirs, text())
    await start({ before: room(two) })
    await open()
    answers(
      A,
      () => {
        localStorage.setItem('pb.signedIn', THEM)
        return new Response('{"freed":1}', { status: 200, headers: { 'PetalBook-API': '1' } })
      },
      true,
    )
    await confirm()
    await settle(() => question() === null, 'no question', 300)
    expect(deletes()).toEqual([`/storage/others/${A}?unsent=delete`])
    expect(loadDraft(theirs)).not.toBeNull()
    expect(document.body.textContent).not.toContain(tds.others.done)
  })

  it('has nothing of it in a browser', async () => {
    saveDraft(theirs, text())
    app = await openApp('/settings/storage')
    await settle(() => $('[data-slot="storage"][data-part="cloud"]') !== null, 'the page')
    expect(row()).toBeNull()
  })
})

describe('a place on this computer', () => {
  it('has this device alone', async () => {
    shell = installFakeShell({ platform: 'desktop', place: 'local' })
    const { hasStorageParts } = await import('./sections')
    expect(hasStorageParts({ mode: 'accounts', signedIn: true })).toEqual({ device: true, cloud: false })
  })

  it('has its own kinds and spaces, nothing to free, and says what it does not count', async () => {
    shell = installFakeShell({ platform: 'desktop', place: 'local' })
    app = await openApp(
      (fx) => {
        fx.reply('GET', '/api/storage', {
          measured: 1,
          measuring: false,
          base: 4096,
          spaces: [
            { space: fx.data.spaces[0].info.id, bytes: 4096, attachments: 8192, versions: 1024 },
            { space: 'folder', folder: true },
          ],
        })
        return '/settings/storage'
      },
      { mode: 'single', local: true, width: 1280 },
    )
    await settle(() => rows().length === 1, 'the space', 750)
    expect(kinds()).toEqual(['pages', 'localAttachments', 'versions'])
    expect($('[data-slot="cache"]')).toBeNull()
    expect(text()).toContain(tds.otherPlace)
    expect(text()).toContain(tds.removedNotCounted)
  })
})
