// @vitest-environment jsdom

// What a change of organization or of person must not do to the other: the terms page's way elsewhere, the switcher
// while a page asks before it is left, and what one person left in the tab when the next one comes.

import { act } from 'react'
import { toast } from 'sonner'
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import type { FixtureData } from '@/api/fixtures/data/model'
import type { FixtureServer } from '@/api/fixtures/server'
import { t } from '@/i18n'
import { ts } from '@/i18n/signin'
import { addPerson } from '@/testing/adminScene'
import { aborted, at, boot, closeApp, enter, hold, member, orgTerms, signInAs, text, wait } from '@/testing/appScene'
import { click, installDomShims, settle, type } from '@/testing/harness'

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())
afterEach(closeApp)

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
  const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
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
  await wait(500)
  expect({ asked: ask.mock.calls.length, aborted }).toEqual({ asked: 1, aborted: [] })
})

it('import in an organization: once the person agrees to leave, the tab is in the one they chose', async () => {
  vi.spyOn(window, 'confirm').mockReturnValue(true)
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
  const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
  const fx = await boot(twoOrgs)
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  await startImport()
  await signOut()
  expect(ask.mock.calls).toEqual([[t.import.leaveWhileRunning]])
  expect(fx.requests.filter((r) => r.url === '/api/logout')).toEqual([])
  expect(aborted).toEqual([])
  ask.mockReturnValue(true)
  await signOut()
  await settle(() => at() === '/login', 'the sign-in page')
  expect(ask).toHaveBeenCalledTimes(2)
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
  vi.spyOn(window, 'confirm').mockReturnValue(false)
  const fx = await boot(twoOrgs)
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  await enter('Globex')
  await settle(() => at().startsWith('/o/globex/s/'), 'Globex')
  await wait(300)
  await startImport()
  const n = fx.requests.length
  await act(async () => window.history.back())
  await wait(800)
  expect(at()).toMatch(/^\/o\/globex\/.*\/import$/)
  expect(fx.requests.slice(n).filter((r) => r.tenant === tenantId(fx, 'acme'))).toEqual([])
  expect(aborted).toEqual([])
})

it('a switch refused once is not remembered when the tab gets there another way', async () => {
  const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
  const fx = await boot(twoOrgs)
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  await startImport()
  await enter('Globex')
  await wait(300)
  ask.mockReturnValue(true)
  const n = fx.requests.length
  await act(async () => {
    const idx = ((window.history.state as { idx?: number } | null)?.idx ?? 0) + 1
    window.history.pushState({ idx }, '', `/o/globex/s/${spaceId(fx, 'Globex space')}`)
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }))
  })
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
  vi.spyOn(window, 'confirm').mockReturnValue(true)
  await boot((d) => {
    member(d, 'globex', 'Globex', 'Globex space')
    orgTerms(d)
  }, '/o/globex/')
  await settle(() => at().startsWith('/o/globex/s/'), 'Globex')
  await startImport()
  await enter('Acme')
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
  const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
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
  await wait(500)
  expect({ asked: ask.mock.calls.length, aborted, at: at() }).toEqual({ asked: 1, aborted: [], at: page })
  ask.mockReturnValue(true)
  vi.unstubAllGlobals()
  Reflect.deleteProperty(navigator, 'credentials')
})

it('changed settings are asked about when the history jumps to the same page of another organization', async () => {
  const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
  await boot(twoOrgs, '/o/acme/admin/security')
  const field = () => document.querySelector<HTMLInputElement>('#security-limit-maxFailures')
  await settle(() => field() !== null, 'the form')
  await wait()
  await type(field()!, '12')
  await act(async () => {
    const idx = ((window.history.state as { idx?: number } | null)?.idx ?? 0) + 1
    // An entry of the router's own has a key.
    window.history.pushState({ idx, key: 'globex' }, '', '/o/globex/admin/security')
    window.dispatchEvent(new PopStateEvent('popstate', { state: window.history.state }))
  })
  await wait(500)
  expect(ask).toHaveBeenCalledTimes(1)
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
  await settle(() => at() === '/login', 'the sign-in page')
  expect(localStorage.getItem(`pb.source.old.${ref}`)).toContain('only on screen')
})

it('signing out asks when unreadable source text cannot be set aside', async () => {
  const ask = vi.spyOn(window, 'confirm').mockReturnValue(false)
  const fx = await boot(twoOrgs)
  await settle(() => at().startsWith('/o/acme/s/'), 'Acme')
  await breakSource(fx)
  const set = Storage.prototype.setItem
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, k: string, v: string) {
    if (k.startsWith('pb.source.old.')) throw new Error('full')
    set.call(this, k, v)
  })
  await signOut()
  expect(ask.mock.calls).toEqual([[t.modes.leaveBroken]])
  expect(fx.requests.filter((r) => r.url === '/api/logout')).toEqual([])
})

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
