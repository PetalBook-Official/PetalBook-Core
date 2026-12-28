// @vitest-environment jsdom
import { act } from 'react'
import { toast } from 'sonner'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { sharedSpace } from '@/api/fixtures/data/model'
import type { FixtureServer } from '@/api/fixtures/server'
import type { Page } from '@/api/types'
import { clearDraft, draftRef, loadDraft, saveDraft } from '@/editor/draftStore'
import { letGo } from '@/editor/letGo'
import { t } from '@/i18n'
import { at, boot, closeApp } from '@/testing/appScene'
import { badWire } from '@/testing/badWire'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { click, installDomShims, settle, type } from '@/testing/harness'
import { answerSignOut, signOutQuestion } from '@/testing/question'

// Signing out in the desktop app without a network: the shell does it, on this device, and tells the server later
// (docs/design/apps.md, section 7.2).

let fx: FixtureServer
let net: ReturnType<typeof badWire>
let shell: FakeShell
let me = ''
let space = ''
let refuse = false

beforeAll(installDomShims)
beforeEach(() => {
  localStorage.clear()
  refuse = false
})
afterEach(async () => {
  net?.clear()
  await closeApp()
  shell.remove()
})

async function start() {
  shell = installFakeShell({
    calls: ['titlebar.set', 'menu.popup', 'theme.set', 'account.signOut', 'account.signOut.keep'],
    answers: { 'account.signOut': () => (refuse ? Promise.reject({ code: 'failed' }) : undefined) },
  })
  fx = await boot(() => undefined, '/')
  me = fx.data.auth.users[0].id
  space = sharedSpace(fx.data, 'owner').info.id
  net = badWire(globalThis.fetch)
  globalThis.fetch = net.wire
  await settle(() => menu() !== null, 'the account menu')
}
const cut = () => net.fault(/./, { kind: 'reset' })
const outs = () => shell.calls.filter((c) => c.name === 'account.signOut').map((c) => c.payload)
const menu = () => document.querySelector<HTMLElement>(`[aria-label^="${t.fmt.labeled(t.userMenu.label, '')}"]`)
const isOut = () => settle(() => at() === '/login', 'the sign-in page')
async function signOut() {
  await click(menu())
  const item = () =>
    [...document.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent === t.userMenu.signOut)
  await settle(() => item() !== undefined, 'sign out')
  await click(item())
}
function keepText() {
  const page = (
    fx.on(space)('POST', '/pages', { folder: '', meta: { title: '甲' }, body: '原文\n' }) as unknown as { body: Page }
  ).body
  const ref = draftRef(me, space, page.id)
  saveDraft(ref, {
    baseRev: page.rev,
    fields: { title: '甲', subtitle: '', source: [], tags: [] },
    bodyText: '新的\n',
    savedAt: Date.now(),
    token: 'one',
    mark: 'aaaaaaaa-5',
  })
  return ref
}

describe('signing out in the desktop app without a network', () => {
  it('is done by the shell, and the server is asked for nothing', async () => {
    await start()
    cut()
    await signOut()
    await isOut()
    expect(outs()).toEqual([{ keep: false }])
    expect(net.asked.some((a) => a.path.endsWith('/logout'))).toBe(false)
    expect(localStorage.getItem('pb.signedIn')).toBe('')
  }, 20_000)

  it.each([
    ['keep', true],
    ['delete', false],
  ] as const)(
    'with a text that was not sent it asks: %s',
    async (said, keep) => {
      await start()
      const ref = keepText()
      cut()
      await signOut()
      await settle(() => signOutQuestion() !== null, 'the question')
      expect(outs()).toEqual([])
      await answerSignOut(said)
      await isOut()
      expect(outs()).toEqual([{ keep }])
      expect(loadDraft(ref) !== null).toBe(keep)
    },
    20_000,
  )

  it('leaves nothing that the server has, though the shell leaves the storage as it is', async () => {
    await start()
    const ref = keepText()
    const sent = draftRef(me, space, 'P-sent')
    const copy = () => saveDraft(sent, { ...loadDraft(ref)!, confirmed: 'v1' })
    copy()
    refuse = true
    cut()
    const said = vi.spyOn(toast, 'error')
    await signOut()
    await answerSignOut('keep')
    await settle(() => said.mock.calls.length > 0, 'the message')
    expect(loadDraft(sent)).not.toBeNull()
    expect(localStorage.getItem('pb.signing-out')).toBeNull()
    refuse = false
    await signOut()
    await answerSignOut('keep')
    await isOut()
    expect(outs()).toEqual([{ keep: true }, { keep: true }])
    expect(loadDraft(sent)).toBeNull()
    expect(loadDraft(ref)).not.toBeNull()
    // Another window stores its copy only now.
    copy()
    expect(loadDraft(sent)).toBeNull()
  }, 20_000)

  it('without a connection, what was asked once is not asked again, and other preferences go', async () => {
    await start()
    cut()
    const { writeOnboarding, readOnboarding } = await import('@/lib/onboarding')
    const { prefsStore } = await import('@/lib/prefsStore')
    await act(async () => {
      writeOnboarding(me, 'skipped')
      prefsStore().write('pb.table.x', { a: 1 })
      localStorage.setItem(`pb.keep-asked.${me}`, '1')
    })
    await signOut()
    await isOut()
    expect(readOnboarding(me)?.state).toBe('skipped')
    expect(localStorage.getItem(`pb.keep-asked.${me}`)).toBe('1')
    expect(Object.keys(localStorage).filter((k) => /^pb\.(prefs|table)\./.test(k))).toEqual([])
  }, 20_000)

  it('changes nothing when the shell could not', async () => {
    await start()
    const ref = keepText()
    refuse = true
    cut()
    const said = vi.spyOn(toast, 'error')
    await signOut()
    await answerSignOut('delete')
    await settle(() => said.mock.calls.length > 0, 'the message')
    expect(at()).not.toBe('/login')
    expect(loadDraft(ref)).not.toBeNull()
  }, 20_000)

  const elsewhere = () =>
    act(async () => {
      localStorage.setItem('pb.signedIn', '')
      window.dispatchEvent(new StorageEvent('storage', { key: 'pb.signedIn', newValue: '' }))
    })
  it('takes the other windows of the account to the sign-in page', async () => {
    await start()
    cut()
    await elsewhere()
    await isOut()
  }, 20_000)

  // Typed on a page that is open here, and the other window says what became of it.
  async function typedHere() {
    await start()
    const page = (
      fx.on(space)('POST', '/pages', { folder: '', meta: { title: '甲' }, body: '原文\n' }) as unknown as { body: Page }
    ).body
    await act(async () => {
      window.history.pushState(null, '', `/s/${space}/p/${page.id}`)
      window.dispatchEvent(new PopStateEvent('popstate'))
    })
    const title = () => document.querySelector<HTMLTextAreaElement>('textarea.pb-title')
    await settle(() => title() !== null, 'the page')
    cut()
    await type(title()!, '没有发送的')
    const ref = draftRef(me, space, page.id)
    await settle(() => loadDraft(ref) !== null, 'the text on this device', 400)
    return ref
  }
  it.each([
    ['kept', true],
    ['deleted', false],
  ] as const)(
    'a text of another window that was %s there: what is said of it here is true',
    async (_, kept) => {
      const ref = await typedHere()
      const said = vi.spyOn(toast, 'error')
      if (!kept) {
        letGo(ref, [loadDraft(ref)!.mark!], [])
        clearDraft(ref)
      }
      await elsewhere()
      await isOut()
      const stays = () => said.mock.calls.some(([m]) => m === t.editor.leaveSignedOut)
      if (kept) await settle(stays, 'where the text is', 400)
      else await act(async () => void (await new Promise((r) => setTimeout(r, 300))))
      expect(stays()).toBe(kept)
      expect(loadDraft(ref) !== null).toBe(kept)
    },
    20_000,
  )
})
