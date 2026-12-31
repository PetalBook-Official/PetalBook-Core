// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { forgetPlaces } from '@/lib/navPlaces'
import type { FixtureServer } from '@/api/fixtures/server'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { badWire, type Fault } from '@/testing/badWire'
import { installFakeShell } from '@/testing/fakeShell'
import { click, installDomShims, settle, type } from '@/testing/harness'
import { openApp, type PhoneApp } from '@/testing/phoneApp'
import { answer, asked, question } from '@/testing/question'
import { t } from '@/i18n'

// Leaving a page while the server cannot be reached (docs/design/editor-and-frontend.md, 4.4): text that is on this
// device holds nobody back.

beforeAll(installDomShims)

let app: PhoneApp | undefined
let net: ReturnType<typeof badWire>
let page = ''
beforeEach(() => {
  localStorage.clear()
  forgetPlaces()
  window.scrollTo = vi.fn() as unknown as typeof window.scrollTo
})
afterEach(async () => {
  vi.restoreAllMocks()
  await act(async () => void (await new Promise((r) => setTimeout(r, 250))))
  // What is still unsent goes to this test's server: an editor that is closed goes on trying, and the next test has the
  // same page.
  net.clear()
  const { flushAllSaves, waitForSaves } = await import('@/editor/saveController')
  await act(async () => void (await Promise.all([flushAllSaves(), app && waitForSaves(app.space, page)])))
  await app?.close()
  app = undefined
  window.history.replaceState(null, '', '/')
})

const base = (fx: FixtureServer) => `/s/${fx.data.spaces[0].info.id}`
const at = () => window.location.pathname
const title = () => document.querySelector<HTMLTextAreaElement>('textarea.pb-title')!
const drafts = () => Object.keys(localStorage).filter((k) => k.startsWith('pb.draft.'))
const said = () =>
  [...document.querySelectorAll('[data-sonner-toast][data-removed="false"]')].map((e) => e.textContent).join('\n')
const icon = () => document.querySelector('[data-slot="save-state"]')?.getAttribute('aria-label') ?? ''

// A page opened from the list of recent ones; `typed` while the server is away, and the save has failed.
async function away(typed: boolean, fault: Fault = { kind: 'reset' }) {
  app = await openApp((fx) => `${base(fx)}/recent`)
  await settle(() => document.querySelector('main a[href*="/p/"]') !== null, 'the list')
  await click(document.querySelector('main a[href*="/p/"]'))
  await settle(() => title() !== null, 'the page')
  page = at().split('/').at(-1)!
  net = badWire(globalThis.fetch)
  globalThis.fetch = net.wire
  net.fault(/./, fault)
  if (!typed) return
  const before = icon()
  await type(title(), '断网时写的')
  await settle(() => icon() !== before && net.writes().length > 0, 'the failed save', 400)
  await act(async () => void (await new Promise((r) => setTimeout(r, 300))))
}
// This device has no room for what is typed.
function full() {
  const set = Storage.prototype.setItem
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
    if (k.startsWith('pb.draft.')) throw new Error('full')
    set.call(this, k, v)
  })
}
const back = () => click(document.querySelector('[data-slot="bar-back"]'))
const swipe = () => act(async () => window.history.back())
const arrived = () => settle(() => at().endsWith('/recent') && title() === null, 'the list')

describe('leaving a page while the server cannot be reached', () => {
  it.each([
    ['the button', back],
    ['the swipe', swipe],
  ])('%s goes, and does not ask, when what was typed is on this device', async (_, go) => {
    await away(true)
    await go()
    await arrived()
    expect(question()).toBeNull()
    expect(drafts()).toHaveLength(1)
    expect(localStorage.getItem(drafts()[0]!)).toContain('断网时写的')
    await settle(() => said().includes(t.editor.leaveFailed), 'where the text is', 400)
  })

  it('the text is there, and goes to the server, when the page is opened again with a connection', async () => {
    await away(true)
    await back()
    await arrived()
    net.clear()
    await click(document.querySelector('main a[href*="/p/"]'))
    await settle(() => title()?.value === '断网时写的', 'the page with its text', 750)
    const stored = () => net.asked.some((a) => a.method === 'PUT' && a.body?.includes('断网时写的'))
    await settle(stored, 'the save', 400)
    expect(question()).toBeNull()
  }, 30_000)

  it('goes when nothing was typed', async () => {
    await away(false)
    await back()
    await arrived()
    expect(question()).toBeNull()
    expect(drafts()).toHaveLength(0)
  })

  // Another window on the same page: an editor of its own, on the storage and the server of this one.
  async function otherWindow() {
    const { SaveController, fieldsOf } = await import('@/editor/saveController')
    const { draftRefFor, draftStoreFor } = await import('@/editor/draftStore')
    const { spaceApi } = await import('@/api/client')
    const client = spaceApi(app!.space)
    const now = await client.getPage(page)
    const ref = draftRefFor(
      app!.fx.data.auth.users.find((u) => u.username === MOCK_ADMIN.username)!.id,
      app!.space,
      page,
    )
    const fields = fieldsOf(now.meta)
    const c = new SaveController({
      scope: app!.space,
      page: now,
      draft: now.draft,
      read: () => ({ ...fields }),
      readDraft: () => ({ fields: { ...fields } }),
      drafts: draftStoreFor(ref),
      api: {
        putDraft: (id, input, opts) => client.putDraft(id, input, opts),
        deleteDraft: (id, version, rev) => client.deleteDraft(id, version, rev),
        commit: (id, version) => client.commitPage(id, version),
        getPage: (id) => client.getPage(id),
      },
    })
    c.attach()
    return {
      type(text: string) {
        fields.title = text
        c.markDirty()
        c.persistNow()
      },
      save: () => act(async () => void (await c.flush())),
      leave: () => act(async () => void (await c.detach())),
    }
  }
  const choosing = () => {
    const { keepMine, draftKeepMine, olderKeepMine } = t.conflict
    return [...document.querySelectorAll('button')].some((b) =>
      [keepMine, draftKeepMine, olderKeepMine].includes(b.textContent!),
    )
  }
  const stored = () => drafts().map((k) => localStorage.getItem(k)!)
  const reopen = async () => {
    await click(document.querySelector(`main a[href$="/p/${page}"]`))
    await settle(() => title() !== null, 'the page again', 750)
  }

  it('a text left in a conflict is still there to choose after another window has written its own', async () => {
    await away(false)
    net.clear()
    const other = await otherWindow()
    other.type('另一个窗口写的')
    await other.save()
    await type(title(), '这个窗口写的')
    await settle(choosing, 'the conflict', 750)
    await act(async () => void document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    await back()
    await arrived()
    expect(question()).toBeNull()
    other.type('另一个窗口又写的')
    expect(stored().some((x) => x.includes('这个窗口写的'))).toBe(true)
    await other.save()
    await other.leave()
    await reopen()
    await settle(choosing, 'the choice', 750)
    expect(title().value).toBe('这个窗口写的')
  }, 30_000)

  it('a text left without a connection is still there after another window has written its own', async () => {
    await away(true)
    // (It was opened before the server went away.)
    net.clear()
    const other = await otherWindow()
    net.fault(/./, { kind: 'reset' })
    await back()
    await arrived()
    expect(question()).toBeNull()
    other.type('另一个窗口写的')
    expect(stored().some((x) => x.includes('断网时写的'))).toBe(true)
    net.clear()
    await other.save()
    await other.leave()
    await reopen()
    await settle(choosing, 'the choice', 750)
    expect(title().value).toBe('断网时写的')
  }, 30_000)

  it.each([
    ['the button', back],
    ['the swipe', swipe],
  ])(
    '%s asks when this device could not keep it: a no stays, a yes goes and shows the text',
    async (_, go) => {
      full()
      await away(true)
      const here = at()
      await go()
      await asked(t.editor.leaveNotKept)
      expect(question()!.textContent).toContain(t.editor.leaveNotKept.text)
      await answer(t.editor.leaveNotKept, 'keep')
      expect(at()).toBe(here)
      expect(title().value).toBe('断网时写的')
      await go()
      await answer(t.editor.leaveNotKept, 'discard')
      await arrived()
      await settle(() => document.body.textContent!.includes('断网时写的'), 'the text to copy', 400)
    },
    30_000,
  )

  it('the question goes, and the page stays, once the server has the text', async () => {
    full()
    await away(true)
    await back()
    await asked(t.editor.leaveNotKept)
    net.clear()
    await act(async () => void window.dispatchEvent(new Event('online')))
    await settle(() => document.querySelector('[data-question]') === null, 'the question to go', 750)
    expect(title().value).toBe('断网时写的')
    await back()
    await arrived()
    expect(question()).toBeNull()
  }, 30_000)

  // The phone's app draws the swipe itself, and waits to hear what became of it (docs/design/apps.md, 7.6).
  describe('in a shell that goes back from page to page', () => {
    let shell: ReturnType<typeof installFakeShell>
    beforeEach(() => {
      shell = installFakeShell({
        platform: 'ios',
        calls: ['nav.layers', 'nav.back.state', 'nav.back.done', 'nav.page'],
        events: ['nav.back'],
      })
    })
    afterEach(() => shell.remove())
    const answers = () =>
      shell.calls.filter((c) => c.name === 'nav.back.done').map((c) => (c.payload as { result: string }).result)
    const asks = () =>
      (shell.calls.filter((c) => c.name === 'nav.back.state').at(-1)?.payload as { asks?: boolean } | undefined)?.asks
    const native = () => act(async () => shell.emit('nav.back', { began: Date.now() }))

    it.each([
      ['with text that is on this device', true],
      ['with nothing typed', false],
    ])('%s the page is left, and the shell hears that the other one arrived', async (_, typed) => {
      await away(typed)
      expect(asks()).toBe(false)
      await native()
      await arrived()
      await settle(() => answers().length > 0, 'the answer', 400)
      expect(answers()).toEqual(['arrived'])
      expect(question()).toBeNull()
    })

    it('with text that this device could not keep it hears that there is a question', async () => {
      full()
      await away(true)
      expect(asks()).toBe(true)
      await native()
      await asked(t.editor.leaveNotKept)
      expect(answers()).toEqual(['asking'])
      expect(title().value).toBe('断网时写的')
    })
  })

  // The bar above the app says that it has to be updated, and that what was written is on this device.
  describe('in an app that is too old for the server', () => {
    const tooOld: Fault = {
      kind: 'answer',
      status: 426,
      body: '{"error":"client_too_old","message":"x","min":"2.0.0"}',
      headers: { 'Content-Type': 'application/json', 'PetalBook-API': '1' },
    }
    let shell: ReturnType<typeof installFakeShell>
    beforeEach(() => {
      shell = installFakeShell({ platform: 'ios' })
    })
    afterEach(() => shell.remove())
    const waited = () => act(async () => void (await new Promise((r) => setTimeout(r, 1_000))))

    it('nothing more is said of text that is on this device', async () => {
      await away(true, tooOld)
      expect(net.writes().length).toBeGreaterThan(0)
      await back()
      await arrived()
      await waited()
      expect(localStorage.getItem(drafts()[0]!)).toContain('断网时写的')
      expect(document.querySelector('[data-told="old"]')).not.toBeNull()
      for (const words of [t.editor.leaveFailed, t.editor.leaveDrafted]) expect(said()).not.toContain(words)
    }, 30_000)

    it('text that this device could not keep is asked about, and shown', async () => {
      full()
      await away(true, tooOld)
      await back()
      await answer(t.editor.leaveNotKept, 'discard')
      await arrived()
      await settle(() => document.body.textContent!.includes('断网时写的'), 'the text to copy', 400)
    }, 30_000)
  })
})
