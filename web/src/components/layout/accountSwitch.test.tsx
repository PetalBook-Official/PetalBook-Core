// @vitest-environment jsdom

// What a change of organization or of person must not do to the other: the terms page's way elsewhere, the switcher
// while a page asks before it is left, and what one person left in the tab when the next one comes.

import { act } from 'react'
import { toast } from 'sonner'
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { FixtureData } from '@/api/fixtures/data/model'
import type { FixtureServer } from '@/api/fixtures/server'
import type { SessionInfo } from '@/api/types'
import { t } from '@/i18n'
import { tt } from '@/i18n/tenants'
import { tfb } from '@/i18n/feedback'
import { tp } from '@/i18n/people'
import { tp as tpr } from '@/i18n/props'
import { tr } from '@/i18n/roles'
import { ts } from '@/i18n/signin'
import { onButton } from '@/i18n/menuWords'
import { addPerson, addRole, tenancyOn } from '@/testing/adminScene'
import { customValue, openLine, revealSetting } from '@/testing/settingsPage'
import { addGroup, addPerson as addAccount } from '@/api/fixtures/data/scenes'
import { sharedSpace } from '@/api/fixtures/data/model'
import {
  aborted,
  at,
  boot,
  closeApp,
  enter,
  hold,
  holdAnswer,
  member,
  orgTerms,
  signInAs,
  text,
  wait,
} from '@/testing/appScene'
import { appFeaturesAnswered, click, installDomShims, settle, type, openSubmenu } from '@/testing/harness'
import { answer, answerSignOut, question, signOutQuestion } from '@/testing/question'

beforeAll(installDomShims)
// The app reads the code of this page when it is first opened, and making it ready takes longest on a busy machine: not
// within the wait of the test that opens it.
beforeAll(() => import('@/pages/ImportPage').then(() => undefined), 30_000)
beforeEach(() => localStorage.clear())
afterEach(closeApp)
// A message dismissed by the last test is taken down by a timer a moment later: the file waits for it, as a timer that
// runs after the window is gone fails the whole run.
afterAll(() => new Promise((r) => setTimeout(r, 300)))

it('terms: the personal home is entered even when the session answers late', async () => {
  let acme = ''
  const fx = await boot((d) => void (acme = orgTerms(d).id))
  await settle(() => text().includes(ts.terms.title), 'the page')
  hold((me, u) => me === 'GET' && u === '/api/session', new Promise((r) => setTimeout(r, 300)))
  const n = fx.requests.length
  await click(document.querySelector('[data-slot="terms-elsewhere"] button'))
  await wait(800)
  const after = fx.requests.slice(n)
  const put = after.findIndex((r) => r.url === '/api/session/tenant')
  expect({
    terms: text().includes(ts.terms.title),
    at: at().startsWith('/o/acme'),
    acme: after
      .slice(put + 1)
      .filter((r) => r.tenant === acme)
      .map((r) => r.url),
  }).toEqual({ terms: false, at: false, acme: [] })
})

it('import: choosing an organization asks before it stops the import', async () => {
  await boot((d) => void member(d, 'acme', 'Acme', 'Acme space'))
  await enter(t.tenantSwitcher.home)
  await settle(() => at() === '/s/default', 'the home')
  await click(document.querySelector<HTMLElement>('a[href$="/import"]'))
  const picker = () => document.querySelector<HTMLInputElement>('main input[type="file"], form input[type="file"]')
  await settle(() => picker() !== null, 'the import page')
  Object.defineProperty(picker()!, 'files', { value: [new File(['# One'], 'one.md')] })
  await act(async () => void picker()!.dispatchEvent(new Event('change', { bubbles: true })))
  hold((me, u) => me === 'POST' && u.includes('/import'))
  const send = () => document.querySelector<HTMLButtonElement>('form button[type="submit"]')
  await settle(() => send()?.disabled === false && text().includes('one.md'), 'the file')
  await click(send())
  await wait()
  await enter('Acme')
  await answer(t.import.leaveWhileRunning, 'keep')
  await wait(500)
  expect({ question: question(), aborted }).toEqual({ question: null, aborted: [] })
})

it('import in an organization: once the person agrees to leave, the tab is in the one they chose', async () => {
  const fx = await boot((d) => {
    member(d, 'acme', 'Acme', 'Acme space')
    member(d, 'globex', 'Globex', 'Globex space')
  })
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  await click(document.querySelector<HTMLElement>('a[href$="/import"]'))
  const picker = () => document.querySelector<HTMLInputElement>('main input[type="file"], form input[type="file"]')
  await settle(() => picker() !== null, 'the import page')
  Object.defineProperty(picker()!, 'files', { value: [new File(['# One'], 'one.md')] })
  await act(async () => void picker()!.dispatchEvent(new Event('change', { bubbles: true })))
  hold((me, u) => me === 'POST' && u.includes('/import'))
  const send = () => document.querySelector<HTMLButtonElement>('form button[type="submit"]')
  await settle(() => send()?.disabled === false && text().includes('one.md'), 'the file')
  await click(send())
  await wait()
  await enter('Globex')
  await answer(t.import.leaveWhileRunning, 'discard')
  await wait(800)
  const put = fx.requests.findLast((r) => r.method === 'PUT' && r.url === '/api/session/tenant')
  expect(JSON.parse(put!.body!).tenant).toBe(fx.data.admin.tenants.find((x) => x.slug === 'globex')!.id)
  expect(at()).toMatch(/^\/o\/globex/)
})

it('rescued text of one person is not shown to the next', async () => {
  const fx = await boot((d) => void addPerson(d, 'dora', { password: 'a-long-password' }))
  await settle(() => at().startsWith('/s/'), 'the app')
  const { rescueText } = await import('@/lib/rescuedText')
  await act(async () => rescueText({ ref: 'admin/default/p', title: 'Mine', text: 'private words' }))
  fx.data.auth.signedIn = null
  // The first request the ended session refuses.
  const { request } = await import('@/api/client')
  fx.fail('GET', '/api/spaces', 401, { code: 'unauthenticated' }, { times: 1 })
  await act(async () => void (await request('/spaces').catch(() => undefined)))
  await signInAs('dora', 'a-long-password')
  await wait(500)
  expect(fx.data.auth.signedIn).not.toBe(fx.data.auth.users[0].id)
  expect([...document.querySelectorAll('textarea')].map((x) => x.value)).not.toContain('private words')
})

it('terms of one person are not asked of the next', async () => {
  const fx = await boot((d) => {
    orgTerms(d)
    addPerson(d, 'dora', { password: 'a-long-password' })
  })
  await settle(() => text().includes(ts.terms.title), 'the page')
  fx.data.auth.signedIn = null
  await click([...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === ts.terms.agree))
  await signInAs('dora', 'a-long-password')
  await wait(500)
  expect(fx.data.auth.signedIn).toBe(fx.data.auth.users.at(-1)!.id)
  expect(text()).not.toContain(ts.terms.title)
})

it('a preference set in a tab of one person is not written to the next, signed in in another tab', async () => {
  const fx = await boot((d) => void addPerson(d, 'dora', { password: 'a-long-password' }))
  await settle(() => at().startsWith('/s/'), 'the app')
  await wait(500)
  const first = fx.data.auth.signedIn!
  const other = fx.data.auth.users.at(-1)!
  const n = fx.requests.length
  const { prefsStore } = await import('@/lib/prefsStore')
  await act(async () => prefsStore().write('pb.table.x', { w: 1 }))
  // Another tab of this browser signed out and in again: the cookie is dora's, and the tab says so.
  fx.data.auth.signedIn = other.id
  localStorage.setItem('pb.signedIn', other.id)
  await act(async () => void window.dispatchEvent(new StorageEvent('storage', { key: 'pb.signedIn' })))
  await wait(2600)
  expect(fx.requests.slice(n).filter((r) => r.method === 'PATCH')).toEqual([])
  expect(text()).toContain(t.auth.otherPerson(other.name))
  expect(JSON.parse(localStorage.getItem(`pb.prefs.unsent/${first}`)!)).toEqual({ 'pb.table.x': { w: 1 } })
  expect(localStorage.getItem('pb.table.x')).toBeNull()
})

it('a refusal in one organization has that organization read its spaces again', async () => {
  const fx = await boot((d) => {
    member(d, 'acme', 'Acme', 'Acme space')
    member(d, 'globex', 'Globex', 'Globex space')
  })
  const of = (n: string) => fx.data.spaces.find((s) => s.info.name === n)!.info.id
  await settle(() => at().endsWith(`/s/${of('Acme space')}`), 'Acme')
  await wait(300)
  const { activeTenantClient } = await import('@/lib/tenantClient')
  const { spaceApi } = await import('@/api/client')
  const acme = activeTenantClient()!
  let letGo!: () => void
  hold((me, u) => me === 'POST' && u.includes('/folders'), new Promise<void>((r) => (letGo = r)))
  fx.fail('POST', '/api/spaces/:space/folders', 403, { code: 'no_permission' })
  // What a page of Acme sent.
  const sent = spaceApi(of('Acme space'))
    .createFolder('x')
    .catch(() => undefined)
  await enter('Globex')
  await settle(() => at().endsWith(`/s/${of('Globex space')}`), 'Globex')
  await wait(300)
  await act(async () => {
    letGo()
    await sent
  })
  await wait()
  expect(acme.getQueryState(['spaces'])?.isInvalidated).toBe(true)
})

const twoOrgs = (d: FixtureData) => {
  member(d, 'acme', 'Acme', 'Acme space')
  member(d, 'globex', 'Globex', 'Globex space')
}
const tenantId = (fx: FixtureServer, slug: string) => fx.data.admin.tenants.find((x) => x.slug === slug)!.id
const spaceId = (fx: FixtureServer, name: string) => fx.data.spaces.find((s) => s.info.name === name)!.info.id

// Opens a new page of a space, and types a title that is on no server yet.
async function typeOnPage(fx: FixtureServer, space: string) {
  const owner = fx.on(space) as (method: string, path: string, body?: unknown) => { body: { id: string } }
  const id = owner('POST', '/pages', { folder: '', meta: { title: 'Old' }, body: 'text\n' }).body.id
  await act(async () => {
    // As the browser's forward would: an entry after the router's own.
    const idx = ((window.history.state as { idx?: number } | null)?.idx ?? 0) + 1
    window.history.pushState({ idx }, '', `/o/acme/s/${space}/p/${id}`)
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }))
  })
  const title = () => [...document.querySelectorAll('textarea')].find((e) => e.value === 'Old')
  await settle(() => title() !== undefined, 'the editor')
  await wait()
  await type(title()!, 'New title')
}

// Starts an import of one file that the server never answers.
async function startImport() {
  await click(document.querySelector<HTMLElement>('a[href$="/import"]'))
  const picker = () => document.querySelector<HTMLInputElement>('form input[type="file"]')
  await settle(() => picker() !== null, 'the import page')
  Object.defineProperty(picker()!, 'files', { value: [new File(['# One'], 'one.md')] })
  await act(async () => void picker()!.dispatchEvent(new Event('change', { bubbles: true })))
  hold((me, u) => me === 'POST' && u.includes('/import'))
  const send = () => document.querySelector<HTMLButtonElement>('form button[type="submit"]')
  await settle(() => send()?.disabled === false && text().includes('one.md'), 'the file')
  await click(send())
  await wait()
}

async function signOut() {
  await click(document.querySelector<HTMLElement>(`[aria-label^="${t.fmt.labeled(t.userMenu.label, '')}"]`))
  const item = () =>
    [...document.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent === t.userMenu.signOut)
  await settle(() => item() !== undefined, 'sign out')
  await click(item())
  await wait(500)
}

async function otherTab(id: string) {
  localStorage.setItem('pb.signedIn', id)
  await act(async () => void window.dispatchEvent(new StorageEvent('storage', { key: 'pb.signedIn' })))
  await wait(800)
}

it('what an editor sends after a switch is sent for the organization of its page', async () => {
  const fx = await boot(twoOrgs)
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  await typeOnPage(fx, spaceId(fx, 'Acme space'))
  const n = fx.requests.length
  await enter('Globex')
  await settle(() => at().startsWith('/o/globex/'), 'Globex')
  await wait(800)
  const sent = fx.requests.slice(n).filter((r) => r.method !== 'GET' && r.url.includes('/pages/'))
  expect(sent.length).toBeGreaterThan(0)
  expect(new Set(sent.map((r) => r.tenant))).toEqual(new Set([tenantId(fx, 'acme')]))
})

it('signing out during an import asks once, before the session ends', async () => {
  const said = vi.spyOn(toast, 'error')
  const fx = await boot(twoOrgs)
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  await startImport()
  await signOut()
  await answer(t.import.leaveWhileRunning, 'keep')
  expect(fx.requests.filter((r) => r.url === '/api/logout')).toEqual([])
  expect(aborted).toEqual([])
  await signOut()
  await answer(t.import.leaveWhileRunning, 'discard')
  await settle(() => at() === '/login', 'the sign-in page')
  expect(question()).toBeNull()
  expect(said).not.toHaveBeenCalled()
})

it('an import the app takes away says that it was interrupted', async () => {
  const fx = await boot(twoOrgs)
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  await startImport()
  const said = vi.spyOn(toast, 'error')
  const acme = tenantId(fx, 'acme')
  fx.fail('GET', '/api/spaces', 403, { code: 'terms_required', layer: acme, version: 'v2' }, { times: 1 })
  const { request } = await import('@/api/client')
  await act(async () => void (await request('/spaces').catch(() => undefined)))
  await settle(() => text().includes(ts.terms.title), 'the terms')
  await wait()
  expect(said.mock.calls.map((c) => c[0])).toEqual([t.import.interrupted])
  await act(async () => document.querySelector<HTMLElement>('[data-sonner-toast] [data-close-button]')!.click())
  await settle(() => !text().includes(t.import.interrupted), 'the notice closed')
})

it('an import interrupted because another person signed in elsewhere is not told to them', async () => {
  const fx = await boot((d) => {
    twoOrgs(d)
    addPerson(d, 'dora', { password: 'a-long-password' })
  })
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  await startImport()
  const dora = fx.data.auth.users.at(-1)!
  fx.data.auth.signedIn = dora.id
  await otherTab(dora.id)
  await settle(() => text().includes(t.auth.otherPerson(dora.name)), 'the change of person')
  expect(text()).not.toContain(t.import.interrupted)
})

it('a notice about one person goes when the next signs in, and stays for the same one', async () => {
  const fx = await boot((d) => {
    twoOrgs(d)
    addPerson(d, 'dora', { password: 'a-long-password' })
  })
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  const { tabSpace } = await import('@/api/hooks')
  const { rememberUser } = await import('@/api/client')
  const first = fx.data.auth.signedIn!
  await startImport()
  fx.data.auth.signedIn = null
  await otherTab('')
  await settle(() => at() === '/login' && text().includes(t.import.interrupted), 'the notice')
  await act(async () => rememberUser(first))
  await wait(500)
  expect(text()).toContain(t.import.interrupted)
  expect(tabSpace()).toBe(spaceId(fx, 'Acme space'))
  await act(async () => rememberUser(fx.data.auth.users.at(-1)!.id))
  await settle(() => !text().includes(t.import.interrupted), 'the notice gone')
  expect(tabSpace()).toBe('')
})

it('a late refusal for the terms of an organization the tab has left shows nothing', async () => {
  const fx = await boot(twoOrgs)
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  const { spaceApi } = await import('@/api/client')
  let letGo!: () => void
  hold((me, u) => me === 'POST' && u.includes('/folders'), new Promise<void>((r) => (letGo = r)))
  fx.fail('POST', '/api/spaces/:space/folders', 403, {
    code: 'terms_required',
    layer: tenantId(fx, 'acme'),
    version: 'v2',
  })
  const sent = spaceApi(spaceId(fx, 'Acme space'))
    .createFolder('x')
    .catch(() => undefined)
  await enter('Globex')
  await settle(() => at().startsWith('/o/globex/s/'), 'Globex')
  await act(async () => {
    letGo()
    await sent
  })
  await wait()
  expect(text()).not.toContain(ts.terms.title)
})

it('a switch the server does not remember stays where the person went, and says so', async () => {
  const fx = await boot(twoOrgs)
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  fx.fail('PUT', '/api/session/tenant', 500, { code: 'internal' })
  await enter('Globex')
  await settle(() => text().includes(t.tenantSwitcher.notRemembered), 'the word')
  expect(at()).toMatch(/^\/o\/globex\//)
})

it('an editor open when another person signs in elsewhere sends nothing as them, and keeps the text', async () => {
  const fx = await boot((d) => {
    twoOrgs(d)
    // In an organization, and not in the one the tab is in: the server answers 404 to a request that names it.
    const dora = addPerson(d, 'dora', { password: 'a-long-password' })
    const initech = member(d, 'initech', 'Initech')
    d.admin.members[initech.id].push({ ...d.admin.members[initech.id][0], userId: dora.id, role: 'member' })
  })
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  const first = fx.data.auth.signedIn!
  await typeOnPage(fx, spaceId(fx, 'Acme space'))
  const other = fx.data.auth.users.at(-1)!.id
  fx.data.auth.signedIn = other
  const n = fx.requests.length
  await otherTab(other)
  await wait(2000)
  // The tab has changed over, although dora is no member of the organization it was in.
  expect(text()).toContain(t.auth.otherPerson(fx.data.auth.users.at(-1)!.name))
  expect(fx.requests.slice(n).filter((r) => r.method !== 'GET')).toEqual([])
  const drafts = Object.keys(localStorage).filter((k) => k.startsWith(`pb.draft.${first}/`))
  expect(drafts.map((k) => localStorage.getItem(k))).toEqual([expect.stringContaining('New title')])
})

it('a sign-out in another tab leads to the sign-in page', async () => {
  const fx = await boot(() => undefined)
  await settle(() => at().startsWith('/s/'), 'the app')
  fx.data.auth.signedIn = null
  await otherTab('')
  await settle(() => at() === '/login', 'the sign-in page')
})

it('the same person signed in again elsewhere changes nothing', async () => {
  const fx = await boot(() => undefined)
  await settle(() => at().startsWith('/s/'), 'the app')
  const n = fx.requests.length
  await otherTab('')
  expect(at()).toMatch(/^\/s\//)
  expect(fx.requests.slice(n).map((r) => r.url)).toContain('/api/session')
  expect(localStorage.getItem('pb.signedIn')).toBe(fx.data.auth.signedIn)
  expect(text()).not.toContain(t.auth.otherPerson(''))
})

it('back to the other organization, refused during an import, sends nothing for it', async () => {
  const fx = await boot(twoOrgs)
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  await enter('Globex')
  await settle(() => at().startsWith('/o/globex/s/'), 'Globex')
  await wait(300)
  await startImport()
  const n = fx.requests.length
  await act(async () => window.history.back())
  await answer(t.import.leaveWhileRunning, 'keep')
  await wait(800)
  expect(at()).toMatch(/^\/o\/globex\/.*\/import$/)
  expect(fx.requests.slice(n).filter((r) => r.tenant === tenantId(fx, 'acme'))).toEqual([])
  expect(aborted).toEqual([])
})

it('a switch refused once is not remembered when the tab gets there another way', async () => {
  const fx = await boot(twoOrgs)
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  await startImport()
  await enter('Globex')
  await answer(t.import.leaveWhileRunning, 'keep')
  await wait(300)
  const n = fx.requests.length
  await act(async () => {
    const idx = ((window.history.state as { idx?: number } | null)?.idx ?? 0) + 1
    window.history.pushState({ idx }, '', `/o/globex/s/${spaceId(fx, 'Globex space')}`)
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }))
  })
  await answer(t.import.leaveWhileRunning, 'discard')
  await settle(() => at().startsWith('/o/globex/s/'), 'Globex')
  await wait(500)
  expect(fx.requests.slice(n).filter((r) => r.url === '/api/session/tenant')).toEqual([])
})

it('what a page of the person before asks for is not sent in the name of the next', async () => {
  const fx = await boot((d) => {
    twoOrgs(d)
    addPerson(d, 'dora', { password: 'a-long-password' })
  })
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  const { spaceApi } = await import('@/api/client')
  const before = spaceApi(spaceId(fx, 'Acme space'))
  const other = fx.data.auth.users.at(-1)!
  fx.data.auth.signedIn = other.id
  await otherTab(other.id)
  await settle(() => text().includes(t.auth.otherPerson(other.name)), 'the other person')
  const n = fx.requests.length
  await act(async () => void (await expect(before.createFolder('x')).rejects.toMatchObject({ status: 401 })))
  expect(fx.requests.slice(n).filter((r) => r.method !== 'GET')).toEqual([])
})

it('an answer about the session asked for before a sign-in does not say who is signed in', async () => {
  await boot(() => undefined)
  await settle(() => at().startsWith('/s/'), 'the app')
  const { api, currentUserId, rememberUser } = await import('@/api/client')
  rememberUser(null)
  let letGo!: () => void
  hold((me, u) => me === 'GET' && u === '/api/session', new Promise<void>((r) => (letGo = r)))
  const asked = api.session()
  rememberUser('someone-since')
  await act(async () => {
    letGo()
    await asked
  })
  expect(currentUserId()).toBe('someone-since')
})

it('a marker that cannot be written does not stay with another name', async () => {
  const { rememberUser } = await import('@/api/client')
  localStorage.setItem('pb.signedIn', 'someone-else')
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('full')
  })
  rememberUser('me')
  full.mockRestore()
  expect(localStorage.getItem('pb.signedIn')).toBeNull()
})

it('the terms of the remembered organization are not asked at the address of another', async () => {
  const fx = await boot((d) => {
    orgTerms(d)
    member(d, 'globex', 'Globex', 'Globex space')
  }, '/o/globex/')
  await settle(() => at().startsWith('/o/globex/s/'), 'Globex')
  await wait(800)
  expect(fx.requests.some((r) => r.url === '/api/prefs' && r.tenant === null)).toBe(true)
  expect(text()).not.toContain(ts.terms.title)
})

it('an agreed switch into an organization whose terms are due shows them there', async () => {
  await boot((d) => {
    member(d, 'globex', 'Globex', 'Globex space')
    orgTerms(d)
  }, '/o/globex/')
  await settle(() => at().startsWith('/o/globex/s/'), 'Globex')
  await startImport()
  await enter('Acme')
  await answer(t.import.leaveWhileRunning, 'discard')
  await settle(() => text().includes(ts.terms.title), 'the terms of Acme')
  expect(at()).toMatch(/^\/o\/acme\//)
})

it('a choice the server answers with 404 says the organization could not be entered', async () => {
  const said = vi.spyOn(toast, 'error')
  const fx = await boot(twoOrgs)
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  fx.fail('PUT', '/api/session/tenant', 404, { code: 'not_found' })
  await enter('Globex')
  await settle(() => said.mock.calls.length > 0, 'the word')
  expect(said.mock.calls.map((c) => c[0])).toEqual([t.tenantSwitcher.failed])
})

it('two choices one after the other leave the tab in the second', async () => {
  const fx = await boot(twoOrgs)
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  await enter('Globex')
  await enter('Acme')
  await wait(800)
  expect(at()).toMatch(/^\/o\/acme\//)
  const put = fx.requests.findLast((r) => r.method === 'PUT' && r.url === '/api/session/tenant')
  expect(JSON.parse(put!.body!).tenant).toBe(tenantId(fx, 'acme'))
})

it('import: the way from the verification step to the security settings asks before it stops the import', async () => {
  vi.stubGlobal('PublicKeyCredential', class {})
  Object.defineProperty(navigator, 'credentials', { configurable: true, value: {} })
  const fx = await boot((d) => {
    twoOrgs(d)
    const globex = d.admin.tenants.find((x) => x.slug === 'globex')!
    d.auth.gates = { [globex.id]: { code: 'passkey_required', methods: ['passkey'] } }
  })
  fx.fail('POST', '/api/session/verify/passkey/begin', 409, { code: 'no_passkey' })
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  await startImport()
  const page = at()
  const button = (label: string) =>
    [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)
  await enter('Globex')
  await settle(() => button(t.tenantVerify.usePasskey) !== undefined, 'the step')
  await click(button(t.tenantVerify.usePasskey))
  await settle(() => button(t.tenantVerify.openSecurity) !== undefined, 'the way to the settings')
  await click(button(t.tenantVerify.openSecurity))
  await answer(t.import.leaveWhileRunning, 'keep')
  await wait(500)
  expect({ question: question(), aborted, at: at() }).toEqual({ question: null, aborted: [], at: page })
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'credentials')
})

it('changed settings are asked about when the history jumps to the same page of another organization', async () => {
  await boot(twoOrgs, '/o/acme/admin/security/settings')
  const field = () =>
    document.querySelector<HTMLInputElement>('[data-key="signin.maxFailures"] input:not([type="checkbox"])')
  await revealSetting('signin.maxFailures')
  await openLine('site:signin.maxFailures')
  await customValue(document.querySelector('[data-key="signin.maxFailures"]'))
  await wait()
  await type(field()!, '12')
  await act(async () => {
    const idx = ((window.history.state as { idx?: number } | null)?.idx ?? 0) + 1
    // An entry of the router's own has a key.
    window.history.pushState({ idx, key: 'globex' }, '', '/o/globex/admin/security/settings')
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }))
  })
  await answer({ title: tt.settings.leaveUnsaved.title(1) }, 'keep')
})

// Unreadable source text on a new page of Acme, while other such text already waits under the page's key.
async function breakSource(fx: FixtureServer) {
  localStorage.setItem('pb.editor.mode', 'source')
  const space = spaceId(fx, 'Acme space')
  const owner = fx.on(space) as (method: string, path: string, body?: unknown) => { body: { id: string } }
  const id = owner('POST', '/pages', { folder: '', meta: { title: 'Old' }, body: 'text\n' }).body.id
  await act(async () => {
    const idx = ((window.history.state as { idx?: number } | null)?.idx ?? 0) + 1
    window.history.pushState({ idx }, '', `/o/acme/s/${space}/p/${id}`)
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }))
  })
  await settle(() => document.querySelector('.cm-content') !== null, 'the source view')
  await click(document.querySelector('[data-slot="source-header-toggle"]'))
  const { EditorView } = await import('@codemirror/view')
  const view = () => EditorView.findFromDOM(document.querySelector<HTMLElement>('.cm-editor')!)!
  await settle(() => view().state.doc.toString().includes('title:'), 'the header')
  const ref = `${fx.data.auth.signedIn}/${space}/${id}`
  const change = (from: string, to: string) =>
    act(async () => {
      const v = view()
      const i = v.state.doc.toString().indexOf(from)
      v.dispatch({ changes: { from: i, to: i + from.length, insert: to }, userEvent: 'input.type' })
    })
  await change('title:', 'title: [')
  localStorage.setItem(`pb.source.${ref}`, JSON.stringify({ rev: 'r', text: 'of another tab' }))
  await change('text', 'only on screen')
  await wait()
  return ref
}

it('signing out sets aside unreadable source text that is only on screen', async () => {
  const fx = await boot(twoOrgs)
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  const ref = await breakSource(fx)
  await signOut()
  await answerSignOut('keep')
  await settle(() => at() === '/login', 'the sign-in page')
  expect(localStorage.getItem(`pb.source.old.${ref}`)).toContain('only on screen')
})

it('signing out asks when unreadable source text cannot be set aside', async () => {
  const fx = await boot(twoOrgs)
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  await breakSource(fx)
  const set = Storage.prototype.setItem
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
    if (k.startsWith('pb.source.old.')) throw new Error('full')
    set.call(this, k, v)
  })
  await signOut()
  await answer(t.modes.leaveBroken, 'keep')
  expect(document.querySelector('.cm-content')).not.toBeNull()
  expect(fx.requests.filter((r) => r.url === '/api/logout')).toEqual([])
})

it('signing out asks what is to become of text that is on this device alone, and keeps it there', async () => {
  const fx = await boot(twoOrgs)
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  fx.fail('PUT', '/api/spaces/:space/pages/:id/draft', 500, { code: 'internal', message: 'it broke' })
  const space = /\/s\/([^/]+)/.exec(at())![1]
  const made = fx.call('POST', `/api/spaces/${space}/pages`, { title: 'Kept', folder: '' })
  await go(`/o/acme/s/${space}/p/${(made.body as { id: string }).id}`)
  const title = () => document.querySelector<HTMLTextAreaElement>('.pb-title')
  await settle(() => title() !== null, 'the page')
  await type(title()!, 'Typed here')
  await settle(() => fx.requests.some((r) => r.method === 'PUT' && r.url.endsWith('/draft')), 'the save')
  await wait()
  await signOut()
  await settle(() => signOutQuestion() !== null, 'the question', 500)
  await answerSignOut('keep')
  await settle(() => at() === '/login', 'the sign-in page', 15_000)
  expect(Object.values(localStorage).join('')).toContain('Typed here')
}, 30_000)

it('an organization can be chosen at a plain http address, where crypto.randomUUID is missing', async () => {
  await boot(twoOrgs)
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  // The fixture server has made its own id by now.
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) })
  try {
    await enter('Globex')
    await settle(() => at().startsWith('/o/globex/'), 'Globex')
  } finally {
    vi.unstubAllGlobals()
  }
})

// --- what was on its way, or in a row, when the person changed ----------------------------------------

const password = 'a-long-password'
const withOthers = (d: FixtureData) => {
  addPerson(d, 'dora', { password })
  addPerson(d, 'emil', { password })
}

// Another tab signs this one's browser in as `id` ('' signs it out).
async function become(fx: FixtureServer, id: string) {
  fx.data.auth.signedIn = id || null
  await otherTab(id)
}

// Holds the requests that match, noting each, until the returned function is called.
function gate(method: string, path: RegExp, how: typeof holdAnswer = hold) {
  const tried: string[] = []
  let letGo!: () => void
  how((me, u) => me === method && path.test(u) && tried.push(u) > 0, new Promise<void>((r) => (letGo = r)))
  return { tried, letGo: () => act(async () => letGo()) }
}

const pageIn = (selector: string) => document.querySelector<HTMLElement>(selector)
const button = (label: string, root: ParentNode = document) =>
  [...root.querySelectorAll('button')].find(
    (b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label,
  ) ?? null

async function go(path: string) {
  await act(async () => {
    const idx = ((window.history.state as { idx?: number } | null)?.idx ?? 0) + 1
    window.history.pushState({ idx, key: path }, '', path)
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }))
  })
}

async function chooseFiles(...files: File[]) {
  const picker = () => document.querySelector<HTMLInputElement>('input[type="file"]')
  await settle(() => picker() !== null, 'the file picker')
  Object.defineProperty(picker()!, 'files', { value: files, configurable: true })
  await act(async () => void picker()!.dispatchEvent(new Event('change', { bubbles: true })))
}

for (const left of [false, true])
  it(`files waiting in the drop area are not sent for the next person${left ? ', also with the page left' : ''}`, async () => {
    const said = vi.spyOn(toast, 'error')
    const fx = await boot(withOthers, '/drop')
    const sent = gate('POST', /^\/api\/drop\/files/)
    await chooseFiles(new File(['one'], 'one.txt'), new File(['two'], 'two.txt'))
    await settle(() => sent.tried.length === 1, 'the first file')
    if (left) await go('/s/default')
    await become(fx, fx.data.auth.users.at(-2)!.id)
    await sent.letGo()
    await wait(800)
    expect({ tried: sent.tried.length, aborted: aborted.length }).toEqual({ tried: 1, aborted: 1 })
    expect(said).not.toHaveBeenCalled()
  })

it('roles picked for several people are not given in the name of the next', async () => {
  const acme = '01TNACMEXX'
  const fx = await boot((d) => {
    tenancyOn(d)
    const org = member(d, 'acme', 'Acme', 'Acme space')
    for (const n of ['ann', 'bob']) {
      const userId = addPerson(d, n).id
      d.admin.members[org.id].push({ ...d.admin.members[org.id][0], userId, role: 'member' })
    }
    addRole(d, org.id, { name: 'Auditors', keys: ['tenant.audit.read'] })
    addPerson(d, 'dora', { password })
  }, `/admin/t/${acme}/roles`)
  const edit = () => button(t.fmt.labeled(onButton(tr.edit), 'Auditors'))
  await settle(() => edit() !== null, 'the role')
  await click(edit())
  const top = () => [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].at(-1)!
  await click([...top().querySelectorAll('[role="tab"]')][1])
  const people = () => pageIn('[data-holders="user"]')
  await settle(() => people() !== null && button(tr.holders.add, people()!) !== null, 'the holders')
  await click(button(tr.holders.add, people()!))
  const picker = () => pageIn('[data-slot="holder-picker"]')
  await settle(() => picker() !== null, 'the picker')
  for (const [i, n] of ['ann', 'bob'].entries()) {
    await type(picker()!.querySelector<HTMLInputElement>('input[type="search"]')!, n)
    const box = () => picker()!.querySelector<HTMLInputElement>('input[type="checkbox"]:not(:checked)')
    await settle(() => box() !== null && picker()!.textContent!.includes(n), n)
    await click(box())
    await settle(() => button(tr.holders.addSelected(i + 1), top()) !== null, 'picked')
  }
  const sent = gate('PUT', /\/holders\//)
  await click(button(tr.holders.addSelected(2), top()))
  await settle(() => sent.tried.length === 1, 'the first grant')
  await become(fx, fx.data.auth.users.at(-1)!.id)
  await sent.letGo()
  await wait(800)
  expect(sent.tried).toHaveLength(1)
})

it('groups picked for a space are not added in the name of the next', async () => {
  const fx = await boot((d) => {
    localStorage.setItem('pb.space', sharedSpace(d, 'owner', 'Team').info.id)
    addGroup(d, 'Engineering')
    addGroup(d, 'Operations')
    addAccount(d, 'dora', { password })
  }, '/settings/members')
  const dialog = () => pageIn('[data-slot="settings-dialog"]')
  const add = () => [...(dialog()?.querySelectorAll('button') ?? [])].filter((b) => b.textContent?.trim() === tp.add)
  // The members' own button says Invite in the personal home.
  await settle(() => add().length === 1, 'the groups of the members')
  await click(add().at(-1)!)
  const adder = () => pageIn('[data-slot="dialog-content"]')
  await settle(() => adder() !== null, 'the add dialog')
  await type(adder()!.querySelector<HTMLInputElement>('#add-people-search')!, 'e')
  const boxes = () => [...adder()!.querySelectorAll<HTMLInputElement>('input[type="checkbox"]')]
  await settle(() => boxes().length === 2, 'the groups')
  for (const box of boxes()) await click(box)
  const sent = gate('POST', /\/groups$/)
  await click(button(tp.addSelected(2), adder()!))
  await settle(() => sent.tried.length === 1, 'the first group')
  await become(fx, fx.data.auth.users.at(-1)!.id)
  await sent.letGo()
  await wait(800)
  expect(sent.tried).toHaveLength(1)
})

async function openUserMenu(item: string) {
  await appFeaturesAnswered()
  await click(document.querySelector<HTMLElement>(`[aria-label^="${t.fmt.labeled(t.userMenu.label, '')}"]`))
  const found = () => [...document.querySelectorAll('[role="menuitem"]')].find((e) => e.textContent?.trim() === item)
  // It is in the menu's help.
  await settle(() => document.querySelector('[data-slot="dropdown-menu-sub-trigger"]') !== null, 'the menu')
  await openSubmenu(document.querySelector('[data-slot="dropdown-menu-sub-trigger"]'))
  await settle(() => found() !== undefined, item)
  await click(found())
}

// Sends feedback with a screenshot whose upload is not answered yet.
async function sendFeedbackWithShot() {
  await openUserMenu(tfb.menu)
  const form = () => pageIn('[data-slot="feedback-form"]')
  await settle(() => form() !== null, 'the dialog')
  const label = [...form()!.querySelectorAll('label')].find((l) => l.textContent === tfb.screenshot.label)!
  await click(label.querySelector('input'))
  const png = new Uint8Array(40)
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])
  await chooseFiles(new File([png], 'shot.png', { type: 'image/png' }))
  await type(form()!.querySelector('textarea')!, 'For the administrators')
  const upload = gate('POST', /^\/api\/feedback\/uploads/)
  await click(button(tfb.send, form()!))
  await settle(() => upload.tried.length === 1, 'the upload')
  return upload
}
const feedback = (fx: FixtureServer) => fx.requests.filter((r) => r.method === 'POST' && r.url === '/api/feedback')

it('feedback goes to the organization it was written for, although its screenshot arrives after a switch', async () => {
  const fx = await boot(twoOrgs)
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  const upload = await sendFeedbackWithShot()
  await enter('Globex')
  await settle(() => at().startsWith('/o/globex/'), 'Globex')
  await upload.letGo()
  await wait(800)
  expect(feedback(fx).map((r) => r.tenant)).toEqual([tenantId(fx, 'acme')])
})

it('feedback of one person is not sent in the name of the next', async () => {
  const fx = await boot((d) => {
    twoOrgs(d)
    withOthers(d)
  })
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  const upload = await sendFeedbackWithShot()
  await become(fx, fx.data.auth.users.at(-1)!.id)
  await upload.letGo()
  await wait(800)
  expect(feedback(fx)).toEqual([])
})

it('a passkey is not registered for the person who signed in while the page checked the session', async () => {
  vi.stubGlobal('PublicKeyCredential', class {})
  Object.defineProperty(navigator, 'credentials', { configurable: true, value: {} })
  const fx = await boot(withOthers, '/settings/security')
  const add = () => button(ts.methods.addTitle)
  await settle(() => add() !== null, 'the passkeys')
  await click(add())
  const passkey = () =>
    [...document.querySelectorAll('[data-slot="methods-add"] button')].find((b) => b.textContent === ts.methods.passkey)
  await settle(() => passkey() !== undefined, 'what can be added')
  const asked = gate('GET', /^\/api\/session\/reverify$/)
  await click(passkey()!)
  await settle(() => asked.tried.length === 1, 'the check')
  await become(fx, fx.data.auth.users.at(-1)!.id)
  await asked.letGo()
  await wait(800)
  expect(fx.requests.filter((r) => r.url.includes('/account/passkeys/begin'))).toEqual([])
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'credentials')
})

it('signing out does not end the session of a person who signed in while it saved', async () => {
  const fx = await boot(withOthers)
  await settle(() => at().startsWith('/s/'), 'the app')
  // The page does not wait for ever for the person's file, and before it is read nothing is sent.
  const { syncedPrefs } = await import('@/lib/syncedPrefs')
  await settle(() => syncedPrefs()!.status().hydrated, 'the preferences')
  const { prefsStore } = await import('@/lib/prefsStore')
  await act(async () => prefsStore().write('pb.table.x', { w: 1 }))
  const saving = gate('PATCH', /^\/api\/prefs/)
  await signOut()
  await settle(() => saving.tried.length === 1, 'the save')
  await become(fx, fx.data.auth.users.at(-1)!.id)
  await saving.letGo()
  await wait(800)
  expect(fx.requests.filter((r) => r.url === '/api/logout')).toEqual([])
  expect(fx.data.auth.signedIn).toBe(fx.data.auth.users.at(-1)!.id)
})

// --- two changes in quick succession --------------------------------------------------------------------

const reading = /^\/api\/session$/

for (const between of ['another name', 'a sign-out'])
  it(`a change of person while the session is read, after ${between}, is followed`, async () => {
    const fx = await boot(withOthers)
    await settle(() => at().startsWith('/s/'), 'the app')
    const [dora, emil] = fx.data.auth.users.slice(-2)
    const { currentUserId } = await import('@/api/client')
    const read = gate('GET', reading, holdAnswer)
    await become(fx, between === 'a sign-out' ? '' : dora.id)
    await become(fx, emil.id)
    await read.letGo()
    await settle(() => currentUserId() === emil.id && text().includes(t.auth.otherPerson(emil.name)), 'the other one')
    await wait(800)
    expect(localStorage.getItem('pb.signedIn')).toBe(emil.id)
    expect(currentUserId()).toBe(emil.id)
    expect(text()).toContain(t.auth.otherPerson(emil.name))
    // The reading ends: usually the read that was out and one more, on a busy machine a few. (After a sign-out the
    // sign-in page is drawn meanwhile and reads for itself.) One that goes on would not come to rest, nor stay below ten.
    let n: number
    do {
      n = read.tried.length
      await wait(600)
    } while (read.tried.length > n && read.tried.length < 10)
    expect(read.tried.length).toBeLessThan(10)
  })

async function visible() {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' })
  await act(async () => void document.dispatchEvent(new Event('visibilitychange')))
  await wait(300)
}

it('without storage, a tab looked at again while the session is read reads it once more', async () => {
  const fx = await boot(withOthers)
  await settle(() => at().startsWith('/s/'), 'the app')
  const [dora, emil] = fx.data.auth.users.slice(-2)
  const get = Storage.prototype.getItem
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(function (this: Storage, k: string) {
    if (k === 'pb.signedIn') throw new Error('blocked')
    return get.call(this, k)
  })
  const { currentUserId } = await import('@/api/client')
  const read = gate('GET', reading, holdAnswer)
  fx.data.auth.signedIn = dora.id
  await visible()
  fx.data.auth.signedIn = emil.id
  await visible()
  await read.letGo()
  await wait(800)
  expect(currentUserId()).toBe(emil.id)
  expect(read.tried).toHaveLength(2)
})

it('a session that cannot be read sends nothing, and is read again when the tab is looked at', async () => {
  const fx = await boot(withOthers)
  await settle(() => at().startsWith('/s/'), 'the app')
  const dora = fx.data.auth.users.at(-2)!
  const { currentUserId, spaceApi } = await import('@/api/client')
  const first = currentUserId()!
  const page = spaceApi('default')
  let away = true
  const through = globalThis.fetch
  globalThis.fetch = (i, init) => (away ? Promise.reject(new TypeError('Failed to fetch')) : through(i, init))
  fx.data.auth.signedIn = dora.id
  await otherTab(dora.id)
  const n = fx.requests.length
  await act(async () => void (await expect(page.createFolder('x')).rejects.toMatchObject({ lost: 'notSent' })))
  expect(currentUserId()).toBe(first)
  away = false
  await visible()
  await settle(() => currentUserId() === dora.id, 'the other person')
  expect(fx.requests.slice(n).filter((r) => r.method !== 'GET')).toEqual([])
}, 30_000)

// --- signed in again in another tab ---------------------------------------------------------------------

const reads = (fx: FixtureServer, from: number) => fx.requests.slice(from).filter((r) => r.url === '/api/session')

async function signedOutElsewhere(scene: (d: FixtureData) => void = withOthers, path = '/s/default') {
  const fx = await boot(scene, path)
  await settle(() => at() === path, 'the app')
  await wait(300)
  const first = fx.data.auth.signedIn!
  await become(fx, '')
  await settle(() => at() === '/login' && document.querySelector('form input') !== null, 'the sign-in page')
  await wait()
  return { fx, first }
}

for (const how of ['another tab says so', 'it is looked at again', 'after a sign-out made here'])
  it(`the same person signed in again elsewhere is taken back where they were: ${how}`, async () => {
    const here = how === 'after a sign-out made here'
    const { fx, first } = here
      ? await (async () => {
          const fx = await boot(withOthers, '/s/default')
          await settle(() => at() === '/s/default', 'the app')
          await wait(300)
          const first = fx.data.auth.signedIn!
          await signOut()
          await settle(() => at() === '/login' && document.querySelector('form input') !== null, 'the sign-in page')
          await wait()
          return { fx, first }
        })()
      : await signedOutElsewhere()
    const n = fx.requests.length
    fx.data.auth.signedIn = first
    if (how === 'it is looked at again') {
      localStorage.setItem('pb.signedIn', first)
      await visible()
    } else await otherTab(first)
    await settle(() => at().startsWith('/s/'), 'back')
    if (!here) expect(at()).toBe('/s/default')
    expect(reads(fx, n)).toHaveLength(1)
    expect(text()).not.toContain(t.auth.otherPerson(''))
  })

async function toPassword(name: string) {
  const user = () => document.querySelector<HTMLInputElement>('input[autocomplete^="username"]:not(.sr-only)')
  const secret = () => document.querySelector<HTMLInputElement>('input[type="password"]:not(.sr-only)')
  await type(user()!, name)
  if (!secret()) await click(document.querySelector('form button[type="submit"]'))
  await settle(() => secret() !== null, 'the password')
  return secret()!
}

it('a sign-in page with a password typed is left as it is', async () => {
  const { fx, first } = await signedOutElsewhere()
  const secret = await toPassword('someone')
  await type(secret, 'half typed')
  const n = fx.requests.length
  await become(fx, first)
  await visible()
  expect(reads(fx, n)).toEqual([])
  expect({ at: at(), typed: secret.value }).toEqual({ at: '/login', typed: 'half typed' })
})

it('a session read out when typing begins changes nothing', async () => {
  const { fx, first } = await signedOutElsewhere()
  const secret = await toPassword('someone')
  const read = gate('GET', reading)
  await become(fx, first)
  await settle(() => read.tried.length === 1, 'the read')
  await type(secret, 'half typed')
  await read.letGo()
  await wait(500)
  expect({ at: at(), typed: secret.value, aborted: aborted.length }).toEqual({
    at: '/login',
    typed: 'half typed',
    aborted: 1,
  })
})

it('a passkey prompt under way is not taken away', async () => {
  vi.stubGlobal('PublicKeyCredential', class {})
  Object.defineProperty(navigator, 'credentials', {
    configurable: true,
    value: { get: () => new Promise(() => {}) },
  })
  const { fx, first } = await signedOutElsewhere()
  const passkey = () =>
    [...document.querySelectorAll('button')].find((b) => b.textContent?.includes(ts.login.passkeyButton))
  await settle(() => passkey() !== undefined, 'the passkey button')
  await click(passkey())
  await wait()
  const n = fx.requests.length
  await become(fx, first)
  await visible()
  expect(reads(fx, n)).toEqual([])
  expect(at()).toBe('/login')
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'credentials')
})

it('with nobody signed in a look reads the session once, and the sign-in steps still go out', async () => {
  const { fx } = await signedOutElsewhere()
  let n = fx.requests.length
  await visible()
  expect(reads(fx, n)).toEqual([])
  localStorage.removeItem('pb.signedIn')
  n = fx.requests.length
  for (let i = 0; i < 5; i++) await visible()
  expect(reads(fx, n)).toHaveLength(5)
  const { api } = await import('@/api/client')
  await act(async () => void (await api.discover('someone@example.test')))
  expect(fx.requests.filter((r) => r.url === '/api/auth/discover')).toHaveLength(1)
})

for (const to of ['//evil.example', 'https://evil.example/'])
  it(`signed in again elsewhere, a return to ${to} leads to the front page`, async () => {
    const { fx, first } = await signedOutElsewhere()
    await go(`/login?return=${encodeURIComponent(to)}`)
    await wait()
    await become(fx, first)
    await settle(() => at().startsWith('/s/'), 'the app')
    expect(window.location.hostname).toBe('localhost')
  })

// --- a session read out through a change of person -------------------------------------------------------

// Has the app read the session again (as a switch of organization does), and holds that one answer.
async function readSessionLate() {
  const tried: string[] = []
  let letGo!: () => void
  holdAnswer(
    (me, u) => me === 'GET' && reading.test(u) && !tried.length && tried.push(u) > 0,
    new Promise<void>((r) => (letGo = r)),
  )
  const { activeTenantClient } = await import('@/lib/tenantClient')
  await act(async () => void activeTenantClient()!.invalidateQueries({ queryKey: ['session'] }))
  await settle(() => tried.length === 1, 'the read')
  return () => act(async () => letGo())
}

it('a session answer from before a sign-out made here does not bring the app back', async () => {
  const fx = await boot(twoOrgs)
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  await wait(300)
  const letGo = await readSessionLate()
  await signOut()
  await settle(() => at() === '/login', 'the sign-in page')
  await letGo()
  await wait(800)
  expect(at()).toBe('/login')
  expect(fx.data.auth.signedIn).toBeNull()
})

it('a session answer from before another person signed in elsewhere does not show the one before', async () => {
  const fx = await boot((d) => {
    twoOrgs(d)
    withOthers(d)
  })
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  await wait(300)
  const emil = fx.data.auth.users.at(-1)!
  const letGo = await readSessionLate()
  await become(fx, emil.id)
  await settle(() => text().includes(t.auth.otherPerson(emil.name)), 'the other person')
  await letGo()
  await wait(800)
  const { activeTenantClient } = await import('@/lib/tenantClient')
  const { currentUserId } = await import('@/api/client')
  expect(activeTenantClient()?.getQueryData<SessionInfo>(['session'])?.user?.id).toBe(emil.id)
  expect(currentUserId()).toBe(emil.id)
})

it('the verification dialog of one person is closed when the next signs in', async () => {
  const fx = await boot(withOthers)
  await settle(() => at().startsWith('/s/'), 'the app')
  await wait(500)
  const { spaceApi } = await import('@/api/client')
  fx.fail('POST', '/api/spaces/:space/folders', 403, { code: 'reverify_required' }, { times: 1 })
  let refused: unknown
  await act(async () => {
    void spaceApi('default')
      .createFolder('x')
      .catch((e: unknown) => (refused = e))
  })
  const dialog = () => pageIn('[data-testid="reverify-dialog"]')
  await settle(() => dialog() !== null, 'the dialog')
  await become(fx, fx.data.auth.users.at(-1)!.id)
  expect(dialog()).toBeNull()
  expect(refused).toMatchObject({ code: 'reverify_required' })
})

it('a profile saved by one person, answered after another signed in elsewhere, is not put on the next', async () => {
  const fx = await boot((d) => {
    twoOrgs(d)
    withOthers(d)
  }, '/settings/profile')
  const edit = () => button(tp.profile.editProfile)
  await settle(() => edit() !== null, 'the profile')
  await click(edit())
  const name = () => document.querySelector<HTMLInputElement>('[role="dialog"] form input[value]:not([type="file"])')
  await settle(() => name() !== null, 'the dialog')
  await type(name()!, 'New name')
  const { tried, letGo } = gate('PATCH', /^\/api\/account$/, holdAnswer)
  await act(async () => name()!.form!.requestSubmit())
  await settle(() => tried.length === 1, 'the save')
  const emil = fx.data.auth.users.at(-1)!
  await become(fx, emil.id)
  await settle(() => text().includes(t.auth.otherPerson(emil.name)), 'the other person')
  await letGo()
  await wait(800)
  const { activeTenantClient } = await import('@/lib/tenantClient')
  expect(activeTenantClient()?.getQueryData<SessionInfo>(['session'])?.user).toMatchObject({
    id: emil.id,
    name: emil.name,
  })
})

// The session is ended on purpose while the page stays (as the browser's Back brings one back that was left for a
// provider's own sign-out).
async function endAndStay() {
  const { api } = await import('@/api/client')
  await act(async () => void (await api.logout(false)))
}
async function refreshShown() {
  const { activeTenantClient } = await import('@/lib/tenantClient')
  await act(async () => void activeTenantClient()!.invalidateQueries({ queryKey: ['spaces'] }))
}

it('a page left to sign in again, and come back to, goes on for the person who did', async () => {
  const fx = await boot(twoOrgs)
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  await wait(500)
  const me = fx.data.auth.signedIn!
  await endAndStay()
  await become(fx, me)
  const from = fx.requests.length
  await refreshShown()
  // The very first thing asked goes out, once the session has said who is signed in.
  await settle(() => fx.requests.slice(from).some((r) => r.url === '/api/spaces'), 'the list')
  expect(at()).toMatch(/^\/o\/acme\/s\//)
})

it('the same, with nobody signed in since, leads to the sign-in page', async () => {
  await boot(twoOrgs)
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  await wait(500)
  await endAndStay()
  await refreshShown()
  await settle(() => at().startsWith('/login'), 'the sign-in page')
})

it('the same, with another person signed in since, shows theirs', async () => {
  const fx = await boot((d) => {
    twoOrgs(d)
    withOthers(d)
  })
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  await wait(500)
  await endAndStay()
  const emil = fx.data.auth.users.at(-1)!
  await become(fx, emil.id)
  await refreshShown()
  await settle(() => text().includes(t.auth.otherPerson(emil.name)), 'the other person')
})

it('what is sent from a page left so is not sent in the name of another who signed in since', async () => {
  const fx = await boot((d) => {
    twoOrgs(d)
    withOthers(d)
  }, '/settings/profile')
  const edit = () => button(tp.profile.editProfile)
  await settle(() => edit() !== null, 'the profile')
  await wait(500)
  await click(edit())
  const name = () => document.querySelector<HTMLInputElement>('[role="dialog"] form input[value]:not([type="file"])')
  await settle(() => name() !== null, 'the form')
  await endAndStay()
  await type(name()!, 'New name')
  const emil = fx.data.auth.users.at(-1)!
  const before = emil.name
  await become(fx, emil.id)
  await act(async () => name()!.form!.requestSubmit())
  await settle(() => text().includes(t.auth.otherPerson(before)), 'the other person')
  expect(fx.requests.filter((r) => r.method === 'PATCH' && r.url === '/api/account')).toEqual([])
  expect(emil.name).toBe(before)
})

it.each([
  ['refused', 409],
  ['made', 200],
])('a save of the settings, %s after the next person signed in, is not told to them', async (_, status) => {
  const fx = await boot((d) => {
    twoOrgs(d)
    withOthers(d)
  }, '/settings/types')
  const add = () => button(tpr.types.newType)
  await settle(() => add() !== null, 'the types')
  await click(add())
  await settle(() => pageIn('#type-name') !== null, 'the form')
  await type(pageIn('#type-name') as HTMLInputElement, 'fresh')
  if (status !== 200) fx.fail('PUT', '/api/spaces/:space/types/:name', status, { code: 'no_permission' }, { times: 1 })
  const { tried, letGo } = gate('PUT', /\/types\/fresh$/, holdAnswer)
  await click(button(tpr.types.create))
  await settle(() => tried.length === 1, 'the save')
  const emil = fx.data.auth.users.at(-1)!
  await become(fx, emil.id)
  await settle(() => text().includes(t.auth.otherPerson(emil.name)), 'the other person')
  await letGo()
  await wait(500)
  expect(document.querySelectorAll('[data-sonner-toast]')).toHaveLength(1)
})

it('a sign-in page that goes on for a sign-in elsewhere forgets where the last sign-out led', async () => {
  const { fx, first } = await signedOutElsewhere()
  const { signOutTo, signedOutUrl } = await import('@/lib/auth')
  signOutTo('/login?local=1')
  sessionStorage.setItem('petalbook.signinMethod', JSON.stringify({ at: Date.now() }))
  await become(fx, first)
  await settle(() => at().startsWith('/s/'), 'back')
  expect(signedOutUrl('/')).toBe('/login')
  expect(sessionStorage.getItem('petalbook.signinMethod')).toBeNull()
})

it.each([
  ['the end of a session', 401, 'unauthenticated'],
  ['a passkey asked for', 403, 'passkey_required'],
  ['a new password asked for', 403, 'password_change_required'],
] as const)('%s, said late to one person, is not taken for the next', async (_, status, code) => {
  const fx = await boot((d) => {
    twoOrgs(d)
    withOthers(d)
  })
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  await wait(500)
  const { spaceApi, isSignedOut } = await import('@/api/client')
  fx.fail('POST', '/api/spaces/:space/folders', status, { code }, { times: 1 })
  const { tried, letGo } = gate('POST', /\/folders$/, holdAnswer)
  await act(async () => {
    void spaceApi(fx.data.spaces[0].info.id)
      .createFolder('x')
      .catch(() => undefined)
  })
  await settle(() => tried.length === 1, 'the request')
  const emil = fx.data.auth.users.at(-1)!
  await become(fx, emil.id)
  await settle(() => text().includes(t.auth.otherPerson(emil.name)), 'the other person')
  await letGo()
  await wait(500)
  const { activeTenantClient } = await import('@/lib/tenantClient')
  expect(isSignedOut()).toBe(false)
  const session = activeTenantClient()?.getQueryData<SessionInfo>(['session'])
  expect(session?.user?.id).toBe(emil.id)
  expect(session?.hold ?? null).toBeNull()
})

// --- done on a page that shows one person while the tab does not know who is signed in --------------------

function passkeyPrompt() {
  vi.stubGlobal('PublicKeyCredential', class {})
  const create = vi.fn(async () => ({ toJSON: () => ({ id: 'made-here', response: {} }) }))
  Object.defineProperty(navigator, 'credentials', { configurable: true, value: { create } })
  return create
}
const noPasskeyPrompt = () => {
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'credentials')
}
const passkeyCalls = (fx: FixtureServer) => fx.requests.filter((r) => r.url.startsWith('/api/account/passkeys/'))

it('a passkey asked for on a page left so is not registered for another who signed in since', async () => {
  const create = passkeyPrompt()
  const said = vi.spyOn(toast, 'success')
  const fx = await boot(withOthers, '/settings/security')
  const add = () => button(ts.methods.addTitle)
  await settle(() => add() !== null, 'the passkeys')
  await wait(500)
  const before = fx.data.auth.reverify
  await endAndStay()
  fx.data.auth.reverify = before
  const emil = fx.data.auth.users.at(-1)!
  await become(fx, emil.id)
  await click(add())
  const passkey = () =>
    [...document.querySelectorAll('[data-slot="methods-add"] button')].find((b) => b.textContent === ts.methods.passkey)
  await settle(() => passkey() !== undefined, 'what can be added')
  await click(passkey()!)
  await settle(() => text().includes(t.auth.otherPerson(emil.name)), 'the other person')
  await wait(800)
  expect({ calls: passkeyCalls(fx), prompts: create.mock.calls.length }).toEqual({ calls: [], prompts: 0 })
  expect(said).not.toHaveBeenCalled()
  noPasskeyPrompt()
})

it('the check before a high-risk action does not let it go on when another person has signed in', async () => {
  const fx = await boot(withOthers)
  await settle(() => at().startsWith('/s/'), 'the app')
  await wait(500)
  const before = fx.data.auth.reverify
  await endAndStay()
  fx.data.auth.reverify = before
  await become(fx, fx.data.auth.users.at(-1)!.id)
  const { ensureFresh } = await import('@/api/client')
  let fresh: boolean | undefined
  await act(async () => void (fresh = await ensureFresh()))
  expect(fresh).toBe(false)
})

// The first answer to PATCH /api/account is lost on the way, once `letGo` is called.
function loseAccountAnswer() {
  const through = globalThis.fetch
  const tried: string[] = []
  let letGo!: () => void
  const until = new Promise<void>((r) => (letGo = r))
  globalThis.fetch = async (input, init) => {
    const answer = await through(input, init)
    if (init?.method !== 'PATCH' || !String(input).endsWith('/api/account') || tried.push(String(input)) > 1)
      return answer
    await until
    throw new TypeError('Failed to fetch')
  }
  return { tried, letGo: () => act(async () => letGo()) }
}

it('a write sent again for want of an answer is not sent in the name of the next person', async () => {
  const fx = await boot(withOthers)
  await settle(() => at().startsWith('/s/'), 'the app')
  await wait(500)
  const me = fx.data.auth.signedIn!
  await endAndStay()
  await become(fx, me)
  const { api } = await import('@/api/client')
  const answer = loseAccountAnswer()
  let ended: unknown
  await act(async () => {
    void api.updateAccount({ name: 'For the first' }).then(
      () => (ended = 'made'),
      (e: unknown) => (ended = e),
    )
  })
  await settle(() => answer.tried.length === 1, 'the write')
  const emil = fx.data.auth.users.at(-1)!
  const name = emil.name
  await become(fx, emil.id)
  await answer.letGo()
  await settle(() => ended !== undefined, 'the end of the write')
  expect(answer.tried).toHaveLength(1)
  expect(emil.name).toBe(name)
})

it.each([
  ['the same person', false],
  ['another person', true],
])('a sign-out pressed on a page left so reads the session first: %s signed in since', async (_, other) => {
  const fx = await boot(withOthers)
  await settle(() => at().startsWith('/s/'), 'the app')
  await wait(500)
  const me = fx.data.auth.signedIn!
  await endAndStay()
  const next = other ? fx.data.auth.users.at(-1)!.id : me
  await become(fx, next)
  const n = fx.requests.length
  await signOut()
  await wait(500)
  const urls = fx.requests.slice(n).map((r) => r.url)
  const out = urls.indexOf('/api/logout')
  if (other) {
    expect(out).toBe(-1)
    expect(fx.data.auth.signedIn).toBe(next)
  } else {
    expect(urls.slice(0, out)).toContain('/api/session')
    expect(fx.data.auth.signedIn).toBeNull()
    expect(at()).toBe('/login')
  }
})

it('a sign-out pressed on a page left so by the same person ends the session, with a setting still to be sent', async () => {
  const fx = await boot(withOthers)
  await settle(() => at().startsWith('/s/'), 'the app')
  await wait(500)
  const me = fx.data.auth.signedIn!
  await endAndStay()
  await become(fx, me)
  const { prefsStore } = await import('@/lib/prefsStore')
  await act(async () => prefsStore().write('pb.table.x', { w: 1 }))
  await signOut()
  await settle(() => at() === '/login', 'the sign-in page')
  expect(fx.data.auth.signedIn).toBeNull()
})

it('what was begun in a space on a page left so stays the shown person’s through all of its requests', async () => {
  const fx = await boot(withOthers)
  await settle(() => at().startsWith('/s/'), 'the app')
  await wait(500)
  await endAndStay()
  const { spaceApi } = await import('@/api/client')
  const begun = spaceApi('default')
  await become(fx, fx.data.auth.users.at(-1)!.id)
  const n = fx.requests.length
  const refused: unknown[] = []
  // The first of them reads the session; the second is made when the other person is known.
  for (const name of ['one', 'two'])
    await act(async () => void (await begun.createFolder(name).catch((e: unknown) => refused.push(e))))
  expect(refused).toHaveLength(2)
  expect(fx.requests.slice(n).filter((r) => r.method === 'POST' && r.url.includes('/folders'))).toEqual([])
})
