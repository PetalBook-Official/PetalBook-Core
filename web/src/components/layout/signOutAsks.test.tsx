// @vitest-environment jsdom
import { act } from 'react'
import { toast } from 'sonner'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { sharedSpace, type FixtureData } from '@/api/fixtures/data/model'
import type { FixtureServer } from '@/api/fixtures/server'
import type { Page } from '@/api/types'
import { draftRef, loadDraft, saveDraft, type DraftContent } from '@/editor/draftStore'
import { t } from '@/i18n'
import { th } from '@/i18n/home'
import { torg } from '@/i18n/orgs'
import { ts } from '@/i18n/signin'
import { tcl } from '@/i18n/clients'
import { captureKey, loadCapture, saveCapture } from '@/lib/capture'
import { addPerson, setSite } from '@/testing/adminScene'
import { at, boot, closeApp, member, signInAs, text, wait } from '@/testing/appScene'
import { badWire } from '@/testing/badWire'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { byText, click, installDomShims, press, settle, type } from '@/testing/harness'
import { setWidth } from '@/testing/phoneApp'
import { answerSignOut, signOutButton, signOutQuestion } from '@/testing/question'

// Signing out with texts on this device that the server does not have (docs/design/storage-and-sync.md, "Signing out").

const words = t.unsent.signOut
let fx: FixtureServer
let me = ''
let space = ''
let net: ReturnType<typeof badWire>
let shell: FakeShell | undefined

beforeAll(installDomShims)
beforeEach(async () => {
  localStorage.clear()
  // Nothing is sent by itself meanwhile.
  const { pace } = await import('@/editor/draftSender')
  Object.assign(pace, { start: [1e6, 1e6], back: [1e6, 1e6], backForAll: [1e6, 1e6] })
})
afterEach(async () => {
  await closeApp()
  shell?.remove()
  shell = undefined
})
afterAll(() => new Promise((r) => setTimeout(r, 300)))

type Call = (method: string, path: string, body?: unknown) => { body: Page }
const server = () => fx.on(space) as unknown as Call
const newPage = (title = '页') => server()('POST', '/pages', { folder: '', meta: { title }, body: '原文\n' }).body
const copyOf = (page: Page, words: string): DraftContent => ({
  baseRev: page.rev,
  fields: { title: String(page.meta.title), subtitle: '', source: [], tags: [] },
  bodyText: `${words}\n`,
  savedAt: Date.now(),
  token: `t-${page.id}`,
  mark: 'aaaaaaaa-5',
})
const refOf = (page: Page) => draftRef(me, space, page.id)
function keep(title: string, words = '新的') {
  const page = newPage(title)
  saveDraft(refOf(page), copyOf(page, words))
  return page
}
const theirs = (page: Page) => server()('PUT', `/pages/${page.id}`, { ...page, baseRev: page.rev, body: '别人\n' })
const key = () => captureKey(me, space)

// `before`: what is on this device when the app starts.
async function start(
  before: () => void = () => undefined,
  scene: (d: FixtureData) => void = () => undefined,
  signedIn?: (d: FixtureData) => void,
) {
  fx = await boot(scene, '/', signedIn)
  me = fx.data.auth.users[0].id
  space = sharedSpace(fx.data, 'owner').info.id
  net = badWire(globalThis.fetch)
  globalThis.fetch = net.wire
  before()
}
const logouts = () => fx.requests.filter((r) => r.method === 'POST' && r.url === '/api/logout').length
const menu = () => document.querySelector<HTMLElement>(`[aria-label^="${t.fmt.labeled(t.userMenu.label, '')}"]`)
async function signOut() {
  await settle(() => menu() !== null, 'the account menu')
  await click(menu())
  const item = () =>
    [...document.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent === t.userMenu.signOut)
  await settle(() => item() !== undefined, 'sign out')
  await click(item())
}
const asks = () => settle(() => signOutQuestion() !== null, 'the question')
const isOut = () => settle(() => at() === '/login', 'the sign-in page')
const title = () => signOutQuestion()!.querySelector('[data-slot="alert-dialog-title"]')!.textContent
const rows = () => [...signOutQuestion()!.querySelectorAll('[data-slot="sign-out-texts"] li')].map((x) => x.textContent)
const goTo = (path: string) =>
  act(async () => {
    const idx = ((window.history.state as { idx?: number } | null)?.idx ?? 0) + 1
    window.history.pushState({ idx, key: path }, '', path)
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }))
  })
const failLogout = () =>
  net.fault(/\/logout$/, { kind: 'answer', status: 500, body: '{"error":"internal"}' }, { method: 'POST' })

describe('the question', () => {
  it('is not asked with nothing unsent', async () => {
    await start()
    await signOut()
    await isOut()
    expect(signOutQuestion()).toBeNull()
    expect(logouts()).toBe(1)
  })

  it.each([1, 3, 100])('says how many there are and names three at most (%i)', async (n) => {
    await start(() => {
      const page = newPage('x')
      for (let i = 0; i < n; i++)
        saveDraft(draftRef(me, space, `P${i}`), {
          ...copyOf(page, 'x'),
          fields: { ...copyOf(page, '').fields, title: `题 ${i}` },
        })
    })
    await signOut()
    await asks()
    expect(title()).toBe(words.title(n))
    expect(rows()).toHaveLength(Math.min(n, 4))
    if (n > 3) expect(rows()[3]).toBe(words.more(n - 3))
    await settle(() => document.activeElement === signOutButton('send'), 'the focus')
  })

  it('closed, signs nobody out and loses nothing', async () => {
    let page!: Page
    await start(() => (page = keep('甲')))
    await signOut()
    await answerSignOut('close')
    await settle(() => document.querySelector('[data-question]') === null, 'the question to go')
    await signOut()
    await asks()
    await press(document.body, 'Escape')
    await settle(() => document.querySelector('[data-question]') === null, 'the question to go')
    await wait()
    expect(logouts()).toBe(0)
    expect(at()).not.toBe('/login')
    expect(loadDraft(refOf(page))).not.toBeNull()
  })

  it('goes, and deletes nothing, when the session ends by itself', async () => {
    let page!: Page
    await start(() => (page = keep('甲')))
    await signOut()
    await asks()
    fx.data.auth.signedIn = null
    fx.fail('GET', '/api/spaces', 401, { code: 'unauthenticated' }, { times: 1 })
    const { request } = await import('@/api/client')
    await act(async () => void (await request('/spaces').catch(() => undefined)))
    await isOut()
    await settle(() => signOutQuestion() === null, 'the question to go')
    expect(logouts()).toBe(0)
    expect(loadDraft(refOf(page))).not.toBeNull()
  })
})

describe('send first', () => {
  it('sends the texts, and then signs out', async () => {
    let page!: Page
    await start(() => {
      page = keep('甲')
      saveCapture(key(), '买牛奶')
    })
    await signOut()
    await answerSignOut('send')
    await isOut()
    const writes = net.writes().map((r) => `${r.method} ${r.path}`)
    expect(writes.at(-1)).toBe('POST /api/logout')
    expect(writes.filter((w) => w.endsWith('/draft') || w.endsWith('/pages'))).toHaveLength(2)
    expect(loadDraft(refOf(page))).toBeNull()
    expect(loadCapture(key())).toBe('')
  })

  it('signs nobody out when something could not be sent, and says what and why', async () => {
    let page!: Page
    await start(() => {
      keep('好')
      theirs((page = keep('冲突')))
    })
    await signOut()
    await answerSignOut('send')
    await settle(() => title() === words.leftTitle(1), 'the question again')
    await settle(() => document.activeElement === signOutButton('send'), 'the focus on Send')
    expect(rows()).toEqual([`冲突${words.why.conflict}`])
    expect(logouts()).toBe(0)
    expect(loadDraft(refOf(page))).not.toBeNull()
    await answerSignOut('keep')
    await isOut()
    expect(loadDraft(refOf(page))).not.toBeNull()
  })

  it('leaves here what cannot be sent from here, as it said, and signs out', async () => {
    const template = () => localStorage.getItem(`pb.template-draft.${me}/${space}/周报`)
    await start(() => {
      keep('甲')
      localStorage.setItem(`pb.template-draft.${me}/${space}/周报`, '{}')
    })
    await signOut()
    await asks()
    expect(signOutQuestion()!.textContent).toContain(words.someStay(1))
    await answerSignOut('send')
    await isOut()
    expect(template()).toBe('{}')
  })

  it('is not offered when nothing can be sent from here', async () => {
    await start(() => localStorage.setItem(`pb.template-draft.${me}/${space}/周报`, '{}'))
    await signOut()
    await asks()
    expect(signOutButton('send')!.disabled).toBe(true)
    expect(signOutQuestion()!.textContent).toContain(words.allStay(1))
    await settle(() => document.activeElement === signOutButton('keep'), 'the focus on Keep')
  })

  it('is not offered without a connection, and is again once it is back', async () => {
    await start(() => void keep('甲'))
    const { connection } = await import('@/api/exchange')
    let state: ReturnType<typeof connection.state> = 'away'
    vi.spyOn(connection, 'state').mockImplementation(() => state)
    const told = new Set<() => void>()
    const real = connection.subscribe
    vi.spyOn(connection, 'subscribe').mockImplementation((fn) => {
      told.add(fn)
      const off = real.call(connection, fn)
      return () => {
        told.delete(fn)
        off()
      }
    })
    await signOut()
    await asks()
    expect(signOutButton('send')!.disabled).toBe(true)
    expect(signOutQuestion()!.textContent).toContain(words.away)
    state = 'good'
    await act(async () => told.forEach((fn) => fn()))
    expect(signOutButton('send')!.disabled).toBe(false)
  })

  it('can be ended: what was not sent is asked about again', async () => {
    await start(() => {
      keep('甲')
      keep('乙')
    })
    net.fault(/\/draft$/, { kind: 'late', ms: 300 }, { method: 'PUT' })
    await signOut()
    await answerSignOut('send')
    await settle(() => net.writes().some((r) => r.path.endsWith('/draft')), 'the first to be on its way')
    expect(signOutQuestion()!.textContent).toContain(words.sending(1, 2))
    await answerSignOut('stop')
    await settle(() => signOutButton('send') !== null, 'the question again')
    expect(title()).toBe(words.title(1))
    expect(logouts()).toBe(0)
  })

  it('empties the field of the home page, so that the note is not made twice when signing out fails', async () => {
    await start()
    const field = () => document.querySelector<HTMLTextAreaElement>('[data-slot="home-quick-note"] textarea')
    await settle(() => field() !== null, 'the field')
    await type(field()!, '一条')
    failLogout()
    vi.spyOn(toast, 'error')
    await signOut()
    await answerSignOut('send')
    await settle(() => signOutQuestion() === null, 'the question to go')
    await settle(() => field()!.value === '', 'the field to be empty')
    expect(byText('[data-slot="home-quick-note"] button', th.quick.save)).toHaveProperty('disabled', true)
    expect(at()).not.toBe('/login')
  })
})

describe('keep', () => {
  it('leaves the texts for the same person, and the next one is not asked about them', async () => {
    let page!: Page
    await start(
      () => (page = keep('甲')),
      (d) => void addPerson(d, 'dora', { password: 'a-long-password' }),
    )
    await signOut()
    await answerSignOut('keep')
    await isOut()
    expect(loadDraft(refOf(page))).not.toBeNull()
    await signInAs('dora', 'a-long-password')
    await signOut()
    await isOut()
    expect(logouts()).toBe(2)
    expect(loadDraft(refOf(page))).not.toBeNull()
  }, 20_000)
})

describe('delete', () => {
  it('deletes nothing when signing out fails', async () => {
    let page!: Page
    await start(() => (page = keep('甲')))
    failLogout()
    const said = vi.spyOn(toast, 'error')
    await signOut()
    await answerSignOut('delete')
    await settle(() => said.mock.calls.length > 0, 'the message')
    expect(at()).not.toBe('/login')
    expect(loadDraft(refOf(page))).not.toBeNull()
  })

  it('leaves what another window typed after the question was opened', async () => {
    let page!: Page
    let other!: Page
    await start(() => {
      page = keep('甲')
      other = keep('乙')
    })
    await signOut()
    await asks()
    saveDraft(refOf(other), { ...copyOf(other, '又写了'), token: 'later', mark: 'aaaaaaaa-9' })
    await answerSignOut('delete')
    await isOut()
    expect(loadDraft(refOf(page))).toBeNull()
    expect(loadDraft(refOf(other))?.bodyText).toBe('又写了\n')
  })

  it('the open editor does not bring its text back', async () => {
    await start()
    const page = newPage('开着')
    net.fault(/\/draft$/, { kind: 'answer', status: 500, body: '{"error":"internal"}' }, { method: 'PUT' })
    await goTo(`/s/${space}/p/${page.id}`)
    const field = () => document.querySelector<HTMLTextAreaElement>('.pb-title')
    await settle(() => field() !== null, 'the page')
    await type(field()!, '写在这里')
    await settle(() => net.writes().some((r) => r.path.endsWith('/draft')), 'the save')
    await signOut()
    await settle(() => signOutQuestion() !== null, 'the question', 500)
    expect(rows()).toEqual(['写在这里'])
    const sent = net.writes().length
    await answerSignOut('delete')
    await isOut()
    await wait(300)
    expect(Object.keys(localStorage).filter((k) => k.startsWith('pb.draft.'))).toEqual([])
    expect(
      net
        .writes()
        .slice(sent)
        .map((r) => r.path),
    ).toEqual(['/api/logout'])
  }, 30_000)
})

describe('every way out', () => {
  const out = async (label: string) => {
    const button = () => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)
    await settle(() => button() !== undefined, label)
    await click(button())
    await asks()
  }
  it.each<[string, string, (d: FixtureData) => void]>([
    ['the page of a passkey', ts.held.signOut, (d) => void (d.auth.hold = 'passkey')],
    ['the page of a temporary password', ts.held.signOut, (d) => void (d.auth.hold = 'password')],
    ['the page of the terms', ts.held.signOut, (d) => void setSite(d, 'legal.version', '2026-12')],
    ['the page of a disabled account', ts.disabled.signOut, (d) => void (d.auth.users[0].disabled = true)],
  ])('%s asks, and cannot send', async (_, label, held) => {
    // (The server answers nothing about pages now.)
    const page = { id: 'P1', rev: 'r', meta: { title: '甲' } } as unknown as Page
    await start(() => void saveDraft(refOf(page), copyOf(page, 'x')), held)
    await out(label)
    expect(signOutButton('send')!.disabled).toBe(true)
    expect(signOutQuestion()!.textContent).toContain(words.held)
    await answerSignOut('close')
    await settle(() => signOutQuestion() === null, 'the question to go')
    expect(logouts()).toBe(0)
    await out(label)
    await answerSignOut('delete')
    await isOut()
    expect(Object.keys(localStorage).filter((k) => k.startsWith('pb.draft.'))).toEqual([])
  })

  it('the bar of a session for one organization asks', async () => {
    let org = ''
    await start(
      () => void keep('甲'),
      (d) => void (org = member(d, 'acme', 'Acme', 'Acme space').id),
      (d) => void (d.auth.scoped = org),
    )
    const full = () =>
      document.querySelector(`[data-slot="scoped-banner"] button[aria-label="${torg.scoped.signInFully}"]`)
    await settle(() => full() !== null, 'the bar')
    await click(full())
    await answerSignOut('keep')
    await isOut()
    expect(window.location.search).toBe('?local=1')
  })

  it('the settings ask, and the question goes with them', async () => {
    await start(() => void keep('甲'))
    await goTo('/settings/security')
    const end = () =>
      [...document.querySelectorAll('[data-slot="devices"] button')].find((b) =>
        b.closest('[data-session], li, [id]')?.textContent?.includes(tcl.devices.current),
      )
    await settle(() => end() !== undefined, 'this device')
    await click(end())
    await settle(() => document.querySelector('[role="alertdialog"]') !== null, 'whether to end it')
    await click(byText('[role="alertdialog"] button', tcl.devices.end))
    await answerSignOut('keep')
    await isOut()
  })

  it('the page of the person on a phone asks', async () => {
    const media = window.matchMedia
    setWidth(375, true)
    try {
      await start(() => void keep('甲'))
      await goTo('/me')
      const row = () =>
        [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === t.userMenu.signOut)
      await settle(() => row() !== undefined, 'the row')
      await click(row())
      await answerSignOut('keep')
      await isOut()
    } finally {
      window.matchMedia = media
      vi.unstubAllGlobals()
    }
  })
})

describe('in an app', () => {
  const calls = (more: string[]) => ['account.signOut', ...more]
  const told = () => shell!.calls.filter((c) => c.name === 'account.signOut').map((c) => c.payload)
  const inApp = (more: string[]) => (shell = installFakeShell({ platform: 'android', calls: calls(more) }))

  it('asks before the app is told, which keeps the texts', async () => {
    inApp(['account.signOut.keep'])
    await start(() => void keep('甲'))
    await signOut()
    await asks()
    expect(told()).toEqual([])
    await answerSignOut('keep')
    await isOut()
    expect(told()).toEqual([{ keep: true }])
  })

  it('says to keep nothing when nothing is left', async () => {
    inApp(['account.signOut.keep'])
    await start(() => void keep('甲'))
    await signOut()
    await answerSignOut('delete')
    await isOut()
    expect(told()).toEqual([{ keep: false }])
  })

  it('one that cannot keep them does not offer it, and is not told to sign out over what stays', async () => {
    inApp([])
    await start(() => {
      keep('甲')
      localStorage.setItem(`pb.template-draft.${me}/${space}/周报`, '{}')
    })
    await signOut()
    await asks()
    expect(signOutButton('keep')!.disabled).toBe(true)
    expect(signOutQuestion()!.textContent).toContain(words.keepsNot)
    await answerSignOut('send')
    await settle(() => title() === words.leftTitle(1), 'the question again')
    expect(told()).toEqual([])
    expect(text()).toContain(words.template('周报'))
  })
})
