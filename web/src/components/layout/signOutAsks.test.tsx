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
import { tr as trv } from '@/i18n/reverify'
import { ts } from '@/i18n/signin'
import { tcl } from '@/i18n/clients'
import { captureKey, loadCapture, saveCapture } from '@/lib/capture'
import { addPerson, setSite } from '@/testing/adminScene'
import { at, boot, closeApp, member, signInAs, text, wait } from '@/testing/appScene'
import { badWire } from '@/testing/badWire'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { openLines, byText, click, installDomShims, press, settle, type } from '@/testing/harness'
import { setWidth } from '@/testing/phoneApp'
import { answer, answerSignOut, question, signOutButton, signOutQuestion } from '@/testing/question'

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
const rows = () => [...signOutQuestion()!.querySelectorAll('[data-slot="unsent-texts"] li')].map((x) => x.textContent)
const goTo = (path: string) =>
  act(async () => {
    const idx = ((window.history.state as { idx?: number } | null)?.idx ?? 0) + 1
    window.history.pushState({ idx, key: path }, '', path)
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }))
  })
// The draft of another version of the web, which this one does not read.
const foreign = (id = 'P1') => {
  localStorage.setItem(`pb.draft.${draftRef(me, space, id)}`, '{"v":2,"fields":{"title":"新格式"},"body":"x"}')
}
const drafts = () => Object.keys(localStorage).filter((k) => k.startsWith('pb.draft.'))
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

  const keepMany = (n: number) => {
    const page = newPage('x')
    for (let i = 0; i < n; i++)
      saveDraft(draftRef(me, space, `P${i}`), {
        ...copyOf(page, 'x'),
        fields: { ...copyOf(page, '').fields, title: `题 ${i}` },
      })
  }
  const all = (n: number) => byText('[data-slot="sign-out-question"] button', words.all(n))

  it.each([1, 3])('says how many there are, and names them (%i)', async (n) => {
    await start(() => keepMany(n))
    await signOut()
    await asks()
    expect(title()).toBe(words.title(n))
    expect(rows()).toHaveLength(n)
    expect(all(n)).toBeFalsy()
    await settle(() => document.activeElement === signOutButton('send'), 'the focus')
  })

  it.each([4, 300])('names three first, and every one of them when asked (%i)', async (n) => {
    await start(() => keepMany(n))
    await signOut()
    await asks()
    expect(rows()).toHaveLength(3)
    const button = all(n)!
    expect(button.getAttribute('aria-expanded')).toBe('false')
    button.focus()
    await click(button)
    expect(new Set(rows())).toEqual(new Set(Array.from({ length: n }, (_, i) => `题 ${i}`)))
    // The same button takes them away again, and the keyboard is still on it.
    expect(document.activeElement).toBe(button)
    expect(button.getAttribute('aria-expanded')).toBe('true')
    expect(button.textContent).toBe(words.fewer)
    // The keyboard gets to the list, which says what it is.
    const box = document.getElementById(button.getAttribute('aria-controls')!)!
    expect(box.tabIndex).toBe(0)
    expect(box.getAttribute('aria-label')).toBe(words.title(n))
    await click(button)
    await settle(() => rows().length === 3, 'the others to go')
    expect(document.activeElement).toBe(button)
  })

  it('draws thousands in steps, and keeps the focus when the last one is there', async () => {
    await start(() => keepMany(1003))
    await signOut()
    await asks()
    await click(all(1003)!)
    expect(rows()).toHaveLength(503)
    const step = byText('[data-slot="unsent-texts"] button', t.longList.showMore(500))!
    step.focus()
    await click(step)
    expect(rows()).toHaveLength(1003)
    expect(document.activeElement).toBe(document.querySelector('[data-slot="unsent-texts"]'))
  })

  it('names every one that could not be sent, and why', async () => {
    await start(() => {
      for (let i = 0; i < 5; i++) theirs(keep(`冲突 ${i}`))
    })
    await signOut()
    await answerSignOut('send')
    await settle(() => title() === words.leftTitle(5), 'the question again', 500)
    expect(rows()).toHaveLength(3)
    await click(all(5)!)
    expect(rows().sort()).toEqual([0, 1, 2, 3, 4].map((i) => `冲突 ${i}${words.why.conflict}`))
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
    expect(signOutQuestion()!.textContent).toContain(words.sendAgain)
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
    expect(signOutQuestion()!.textContent).toContain(words.someStay(1, false))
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

describe('an open text that this device cannot store', () => {
  async function typedNowhere(fault: Parameters<typeof net.fault>[1], failedBefore = false) {
    await start()
    const page = newPage('开着')
    await goTo(`/s/${space}/p/${page.id}`)
    const field = () => document.querySelector<HTMLTextAreaElement>('.pb-title')
    await settle(() => field() !== null, 'the page')
    net.fault(/\/draft$/, fault, { method: 'PUT' })
    const real = Storage.prototype.setItem
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
      if (k.startsWith('pb.draft.')) throw new DOMException('full', 'QuotaExceededError')
      real.call(this, k, v)
    })
    await type(field()!, '没处放')
    if (failedBefore) await settle(() => text().includes(t.editor.save.notKept), 'the failure', 500)
    await signOut()
    await settle(() => question() !== null, 'the question', 500)
    expect(question()!.textContent).toContain(t.editor.leaveNotKept.title)
    expect(logouts()).toBe(0)
  }

  it.each<[string, Parameters<typeof net.fault>[1]]>([
    ['that the server refuses', { kind: 'answer', status: 500, body: '{"error":"internal"}' }],
    ['whose save gets no answer', { kind: 'hang' }],
  ])(
    '%s is asked about, once, and nobody is signed out by a no',
    async (_, fault) => {
      await typedNowhere(fault)
      await answer(t.editor.leaveNotKept, 'keep')
      await wait()
      expect(logouts()).toBe(0)
      expect(document.querySelector<HTMLTextAreaElement>('.pb-title')!.value).toBe('没处放')
    },
    30_000,
  )

  it.each([false, true])(
    'is shown to be copied after a yes (failed before: %s)',
    async (before) => {
      await typedNowhere({ kind: 'answer', status: 500, body: '{"error":"internal"}' }, before)
      await answer(t.editor.leaveNotKept, 'discard')
      await isOut()
      const { rescuedTexts } = await import('@/lib/rescuedText')
      expect(rescuedTexts().map((x) => x.title)).toEqual(['没处放'])
    },
    30_000,
  )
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

// What the server has, what tells of the person, what another person was told is kept, and what is the device's.
describe('what stays on the device after a sign-out', () => {
  const OF_PERSON = [
    'pb.space',
    'pb.folders.open.s1',
    'pb.icons.recent',
    'pb.settingsNotice.s1',
    'petalbook.lastAccount',
  ]
  let sent!: Page
  let unsent!: Page
  let other = ''
  const fill = () => {
    sent = newPage('有了')
    saveDraft(refOf(sent), { ...copyOf(sent, '服务器有'), confirmed: 'v1' })
    unsent = keep('甲')
    saveCapture(key(), '买牛奶')
    other = draftRef('someone', space, 'P9')
    saveDraft(other, copyOf(sent, '别人的'))
    localStorage.setItem('pb.folders.open.s1', '["计划"]')
    localStorage.setItem('pb.settingsNotice.s1', 'x')
    localStorage.setItem('pb.icons.recent', '["star"]')
    localStorage.setItem('theme', 'dark')
    localStorage.setItem('pb.palette', 'sea')
    localStorage.setItem('pb.split.ratio', '0.4')
  }
  const texts = () => {
    expect(loadDraft(refOf(unsent))?.bodyText).toBe('新的\n')
    expect(loadCapture(key())).toBe('买牛奶')
    expect(loadDraft(other)?.bodyText).toBe('别人的\n')
    for (const [k, v] of [
      ['theme', 'dark'],
      ['pb.palette', 'sea'],
      ['pb.split.ratio', '0.4'],
    ])
      expect(localStorage.getItem(k)).toBe(v)
  }
  const isClean = () => {
    texts()
    expect(loadDraft(refOf(sent))).toBeNull()
    expect(OF_PERSON.filter((k) => localStorage.getItem(k) !== null)).toEqual([])
    expect(Object.keys(localStorage).filter((k) => k.startsWith('pb.prefs.'))).toEqual([])
  }

  it('is the text no server has, and what is the device’s', async () => {
    await start(fill)
    await signOut()
    await answerSignOut('keep')
    await isOut()
    await wait()
    isClean()
  })

  it('is no copy that an open editor writes once more as it goes', async () => {
    await start(fill)
    await goTo(`/s/${space}/p/${sent.id}`)
    const field = () => document.querySelector<HTMLTextAreaElement>('textarea.pb-title')
    await settle(() => field() !== null, 'the page')
    await type(field()!, '写好了')
    await settle(() => loadDraft(refOf(sent))?.confirmed !== undefined, 'the server to have it', 400)
    await signOut()
    await answerSignOut('keep')
    await isOut()
    await wait(300)
    isClean()
  }, 20_000)

  it('is everything when signing out fails, or the question is closed', async () => {
    await start(fill)
    failLogout()
    await signOut()
    await answerSignOut('close')
    await settle(() => document.querySelector('[data-question]') === null, 'the question to go')
    const said = vi.spyOn(toast, 'error')
    await signOut()
    await answerSignOut('keep')
    await settle(() => said.mock.calls.length > 0, 'the message')
    expect(at()).not.toBe('/login')
    texts()
    expect(loadDraft(refOf(sent))?.confirmed).toBe('v1')
    expect(localStorage.getItem('pb.folders.open.s1')).toBe('["计划"]')
  })

  const wired = { 'PetalBook-API': '1', 'PetalBook-Instance': 'x' }
  const note = () => localStorage.getItem('pb.signing-out')
  // The answer never came, or something between says that it is not there: what became of it is asked.
  it.each([
    ['no answer', undefined],
    ['502', 502],
    ['503', 503],
    ['504', 504],
  ] as const)('goes when the server had signed them out all the same (%s)', async (_, status) => {
    await start(fill)
    const through = globalThis.fetch
    globalThis.fetch = async (i, init) => {
      if (!String(i).endsWith('/logout')) return through(i, init)
      fx.data.auth.signedIn = null
      if (status === undefined) throw new TypeError('Failed to fetch')
      return new Response('{"error":"unavailable"}', { status, headers: wired })
    }
    await signOut()
    await answerSignOut('keep')
    await isOut()
    await wait()
    isClean()
  })
  it.each([500, 503])('is everything when they are signed in still, and no later end takes it (%i)', async (status) => {
    await start(fill)
    const body = '{"error":"unavailable"}'
    net.fault(/\/logout$/, { kind: 'answer', status, body, headers: status === 503 ? wired : {} }, { method: 'POST' })
    const said = vi.spyOn(toast, 'error')
    await signOut()
    await answerSignOut('keep')
    await settle(() => said.mock.calls.length > 0, 'the message')
    await settle(() => note() === null, 'the note to be settled')
    texts()
    fx.data.auth.signedIn = null
    fx.fail('GET', '/api/spaces', 401, { code: 'unauthenticated' }, { times: 1 })
    const { request } = await import('@/api/client')
    await act(async () => void (await request('/spaces').catch(() => undefined)))
    await isOut()
    expect(loadDraft(refOf(sent))?.confirmed).toBe('v1')
  })

  it('goes in the other windows too, once they learn of it', async () => {
    await start(fill)
    // Another window ended the session, and was closed before it had cleared anything.
    localStorage.setItem('pb.signing-out', me)
    fx.data.auth.signedIn = null
    await act(async () => {
      localStorage.setItem('pb.signedIn', '')
      window.dispatchEvent(new StorageEvent('storage', { key: 'pb.signedIn', newValue: '' }))
    })
    await isOut()
    await wait()
    isClean()
  })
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
    const full = () => document.querySelector('[data-slot="scoped-banner"] [data-notice-action]')
    await settle(() => full() !== null, 'the bar')
    await click(full())
    await answerSignOut('keep')
    await isOut()
    expect(window.location.search).toBe('?local=1')
  })

  it('the settings ask, and the question goes with them', async () => {
    await start(() => void keep('甲'))
    await goTo('/settings/security')
    const mine = () =>
      [...document.querySelectorAll('[data-slot="devices"] li')].find((li) =>
        li.textContent.includes(tcl.devices.current),
      )
    await settle(() => mine() !== undefined, 'this device')
    await openLines(mine()!)
    const end = () => mine()!.querySelector('button[aria-label]')
    await settle(() => end() !== null, 'its way out')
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

describe('signing in again from the verification dialog', () => {
  async function again() {
    const { api } = await import('@/api/client')
    const { reverifyData } = await import('@/api/fixtures/routes/reverify')
    fx.data.auth.reverify = reverifyData({ stale: true, methods: ['signin'], signin: [] })
    await act(async () => void api.makePrimaryEmail('a@example.test').catch(() => undefined))
    const button = () => byText('[data-testid="reverify-dialog"] button', trv.signInAgain)
    await settle(() => !!button(), 'the dialog')
    await click(button())
  }
  const dialog = () => document.querySelector('[data-testid="reverify-dialog"]')

  it('asks, and closing the question leaves the person at the dialog', async () => {
    let page!: Page
    await start(() => (page = keep('甲')))
    await again()
    await answerSignOut('close')
    await settle(() => signOutQuestion() === null, 'the question to go')
    expect(logouts()).toBe(0)
    expect(byText('[data-testid="reverify-dialog"] button', trv.signInAgain)).toHaveProperty('disabled', false)
    await click(byText('[data-testid="reverify-dialog"] button', trv.signInAgain))
    await answerSignOut('keep')
    await isOut()
    expect(dialog()).toBeNull()
    expect(loadDraft(refOf(page))).not.toBeNull()
  })

  it('comes back to where the person was', async () => {
    await start()
    await goTo('/settings/security')
    await again()
    await isOut()
    expect(window.location.search).toBe(`?return=${encodeURIComponent('/settings/security')}`)
  })

  it('says why when signing out fails', async () => {
    await start()
    failLogout()
    await again()
    await settle(() => !!dialog()?.querySelector('[role="alert"]')?.textContent, 'the message')
    expect(at()).not.toBe('/login')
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

  // The next one is signed in here: its storage is the window's, which takes everything with it unless told to keep it.
  const inOneStorage = (more: string[], also: Record<string, unknown> = {}) =>
    (shell = installFakeShell({
      platform: 'android',
      calls: [...calls(more), ...Object.keys(also)],
      answers: {
        'account.signOut': (p: unknown) => {
          if (!(p as { keep?: boolean } | undefined)?.keep) localStorage.clear()
          fx.data.auth.signedIn = null
        },
        ...also,
      },
    }))

  it('keeps what one person left here when another signs out', async () => {
    inOneStorage(['account.signOut.keep'])
    let page!: Page
    await start(
      () => (page = keep('甲')),
      (d) => void addPerson(d, 'dora', { password: 'a-long-password' }),
    )
    await signOut()
    await answerSignOut('keep')
    await isOut()
    await signInAs('dora', 'a-long-password')
    await signOut()
    await isOut()
    expect(signOutQuestion()).toBeNull()
    expect(told()).toEqual([{ keep: true }, { keep: true }])
    expect(loadDraft(refOf(page))).not.toBeNull()
  }, 20_000)

  it('keeps a text this version cannot read, without a question', async () => {
    inOneStorage(['account.signOut.keep'])
    await start(foreign)
    await signOut()
    await isOut()
    expect(told()).toEqual([{ keep: true }])
    expect(drafts()).toHaveLength(1)
  })

  it('that would take such a text away, asks about it first', async () => {
    inOneStorage([])
    await start(foreign)
    await signOut()
    await asks()
    expect(rows()).toEqual(['新格式'])
    expect(signOutButton('send')!.disabled).toBe(true)
    await answerSignOut('close')
    await settle(() => signOutQuestion() === null, 'the question to go')
    expect(drafts()).toHaveLength(1)
    await signOut()
    await answerSignOut('delete')
    await isOut()
    expect(drafts()).toEqual([])
  })

  it.each([[['account.signOut.keep'], [{ keep: true }]] as const, [[], []] as const])(
    'loses nothing when a sign-in that failed is begun again (%j)',
    async (more, payloads) => {
      const failed = { result: 'failed', code: 'signin_expired' }
      inOneStorage([...more], { 'signin.external': {}, 'signin.finish': failed })
      await start(
        () => {
          const page = { id: 'P1', rev: 'r', meta: { title: '甲' } } as unknown as Page
          saveDraft(refOf(page), copyOf(page, 'x'))
        },
        undefined,
        (d) => void (d.auth.client = 'signin'),
      )
      const again = () => byText('button', ts.finish.startAgain)
      await settle(() => !!again(), 'the button')
      await click(again())
      await isOut()
      expect(told()).toEqual(payloads)
      expect(drafts()).toHaveLength(1)
    },
  )
})
