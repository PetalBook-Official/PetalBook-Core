// @vitest-environment jsdom
// Signing in inside an app (docs/design/apps.md §7.2, "Signing in"): the shell does what a browser would leave the page
// for, and the page goes by its answer.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { act } from 'react'
import { Route, Routes } from 'react-router'
import { markSignedIn, rememberUser } from '@/api/client'
import type { FixtureOptions } from '@/api/fixtures/data/model'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { keys } from '@/api/hooks'
import { SHEET_AFTER_MS } from '@/components/auth/going'
import type { SessionInfo } from '@/api/types'
import { t } from '@/i18n'
import { ts } from '@/i18n/signin'
import { click, installDomShims, locationText, mount, settle, type, type FxMounted } from '@/testing/harness'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { bootApp } from '@/testing/shellApp'
import type { FixtureData } from '@/api/fixtures/data/model'
import LoginPage from './LoginPage'
import InvitePage from './InvitePage'

beforeAll(installDomShims)
beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  rememberUser(null)
  markSignedIn()
})

const CALLS = ['signin.external', 'signin.finish', 'account.signIn', 'account.signOut', 'account.reauthenticate']
let m: FxMounted | undefined
let app: Awaited<ReturnType<typeof bootApp>> | undefined
let shell: FakeShell | undefined
afterEach(async () => {
  await m?.unmount()
  await app?.stop()
  shell?.remove()
  m = app = shell = undefined
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const text = () => document.body.textContent ?? ''
const button = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('button, a')].find((b) => b.textContent?.trim() === label)
const company = {
  slug: 'company',
  kind: 'oidc' as const,
  name: 'Company',
  icon: '',
  oidc: { issuer: 'https://login.example', clientId: 'id' },
}
const apple = {
  slug: 'apple',
  kind: 'oidc' as const,
  name: 'Apple',
  icon: 'preset:apple',
  native: 'apple' as const,
  oidc: { issuer: 'https://appleid.apple.com', clientId: 'id' },
}
const external = () => shell!.calls.filter((c) => c.name === 'signin.external').map((c) => c.payload)

async function open(path: string, answer: unknown, fixtures: FixtureOptions = {}) {
  const assign = vi.fn()
  vi.stubGlobal('location', { ...window.location, assign })
  shell = installFakeShell({ platform: 'ios', calls: CALLS, answers: { 'signin.external': answer } })
  m = await mount(
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/invite" element={<InvitePage />} />
      <Route path="*" element={<div>elsewhere</div>} />
    </Routes>,
    { entries: [path], fixtures: { mode: 'accounts', emailFirst: false, providers: [company], ...fixtures } },
  )
  await settle(() => document.querySelector('main') !== null, 'the page')
  return assign
}
const signedIn = () => {
  m!.fx.data.auth.signedIn = m!.fx.data.auth.users[0].id
  m!.fx.data.auth.client = 'signin'
  return { result: 'signedIn' }
}

describe('a provider, in an app', () => {
  it('is asked in the system’s sheet, once its name could be read, and the page never leaves', async () => {
    const assign = await open('/login?return=%2Fs%2Fabc', signedIn)
    await settle(() => !!button(ts.login.withProvider('Company')), 'the tile')
    await click(button(ts.login.withProvider('Company')))
    expect(text()).toContain(ts.login.goingTo('Company'))
    expect(button(ts.login.goingCancel)).toBeDefined()
    expect(external()).toEqual([])
    await settle(() => locationText() === '/s/abc', 'there')
    expect(external()).toEqual([{ provider: 'company' }])
    expect(assign).not.toHaveBeenCalled()
    expect(m!.qc.getQueryData<SessionInfo>(keys.session)?.client).toBe('signin')
  })

  it.each([
    ['closed: the form again, and no message', { result: 'canceled' }, ''],
    ['failed: the sentence for its code', { result: 'failed', code: 'disabled' }, ts.ssoErrors.disabled],
    ['failed with nothing said', undefined, ts.ssoErrors.unknown],
  ])('%s', async (_, answer, message) => {
    await open('/login', answer)
    await settle(() => !!button(ts.login.withProvider('Company')), 'the tile')
    await click(button(ts.login.withProvider('Company')))
    await settle(() => external().length === 1, 'the sheet')
    await settle(() => !!button(ts.login.withProvider('Company')), 'the form again')
    expect(document.querySelector('[role="alert"]')?.textContent ?? '').toContain(message)
    if (!message) expect(document.querySelector('[role="alert"]')).toBeNull()
  })

  it('Cancel before the sheet comes: it does not come', async () => {
    await open('/login', { result: 'canceled' })
    await settle(() => !!button(ts.login.withProvider('Company')), 'the tile')
    await click(button(ts.login.withProvider('Company')))
    await click(button(ts.login.goingCancel))
    expect(button(ts.login.withProvider('Company'))).toBeDefined()
    await act(() => new Promise((r) => setTimeout(r, SHEET_AFTER_MS + 100)))
    expect(external()).toEqual([])
  })

  it('a page that goes there by itself goes the same way, and shows its form afterwards', async () => {
    const assign = await open('/login', { result: 'failed', code: 'idp_error' }, { loginMode: 'sso_redirect' })
    await settle(() => text().includes(ts.login.goingTo('Company')), 'where it goes')
    await settle(() => text().includes(ts.ssoErrors.idp_error), 'the message')
    expect(external()).toEqual([{ provider: 'company' }])
    expect(document.querySelector('input[type="password"]')).not.toBeNull()
    expect(assign).not.toHaveBeenCalled()
  })

  it('an organization that requires its own is gone to with the address', async () => {
    const sso = {
      kind: 'oidc' as const,
      slug: 'acme',
      name: 'Acme',
      icon: '',
      enforced: true,
      start: '/api/auth/oidc/acme/start',
    }
    const assign = await open(
      '/login',
      { result: 'canceled' },
      { emailFirst: true, ssoDomains: { 'acme.example': sso } },
    )
    await settle(() => document.querySelector('input[autocomplete^="username"]') !== null, 'the address')
    await type(document.querySelector<HTMLInputElement>('input[autocomplete^="username"]')!, 'ada@acme.example')
    await click(button(ts.login.next))
    await settle(() => external().length === 1, 'the sheet')
    expect(external()).toEqual([{ provider: 'acme', address: 'ada@acme.example' }])
    expect(assign).not.toHaveBeenCalled()
  })

  it('an invitation goes with it', async () => {
    window.location.hash = ''
    const assign = await open('/invite', signedIn, { invite: { token: 'tok-1', role: 'member' } })
    await settle(() => document.querySelector('input') !== null, 'the token')
    await type(document.querySelector('input')!, 'tok-1')
    await click(button(t.invite.check))
    await settle(() => !!button(ts.inviteSso.withProvider('Company')), 'the ways in')
    await click(button(ts.inviteSso.withProvider('Company')))
    await settle(() => locationText() === '/', 'there')
    expect(external()).toEqual([{ provider: 'company', invite: 'tok-1' }])
    expect(assign).not.toHaveBeenCalled()
  })
})

// A provider whose list entry says `native` is asked with it: the shell then shows Apple's own sheet. The page only
// copies the member, so without it the call is as before (the cases above).
describe('Apple, where the server can take its own sheet', () => {
  it('says so to the shell from the sign-in page', async () => {
    await open('/login', { result: 'canceled' }, { providers: [apple] })
    await settle(() => !!button(ts.login.withBrand.apple), 'the tile')
    await click(button(ts.login.withBrand.apple))
    await settle(() => external().length === 1, 'the sheet')
    expect(external()).toEqual([{ provider: 'apple', native: 'apple' }])
  })

  it('and from a page that goes there by itself', async () => {
    await open('/login', { result: 'canceled' }, { providers: [apple], loginMode: 'sso_redirect' })
    await settle(() => external().length === 1, 'the sheet')
    expect(external()).toEqual([{ provider: 'apple', native: 'apple' }])
  })

  it('and with an invitation', async () => {
    window.location.hash = ''
    await open('/invite', signedIn, { providers: [apple], invite: { token: 'tok-1', role: 'member' } })
    await settle(() => document.querySelector('input') !== null, 'the token')
    await type(document.querySelector('input')!, 'tok-1')
    await click(button(t.invite.check))
    await settle(() => !!button(ts.inviteSso.withProvider('Apple')), 'the ways in')
    await click(button(ts.inviteSso.withProvider('Apple')))
    await settle(() => locationText() === '/', 'there')
    expect(external()).toEqual([{ provider: 'apple', invite: 'tok-1', native: 'apple' }])
  })
})

describe('the last step of a sign-in in an app', () => {
  // The whole app, whose session is one of a sign-in that is not finished.
  const boot = async (finish: (d: FixtureData) => unknown) => {
    let data!: FixtureData
    app = await bootApp({
      shell: { platform: 'ios', calls: CALLS, answers: { 'signin.finish': () => finish(data) } },
      data: (d) => {
        data = d
        d.auth.client = 'signin'
      },
    })
    shell = app.fake!
    return data
  }
  const done = (d: FixtureData) => {
    d.auth.client = 'app'
    return { result: 'done' }
  }
  const finishes = () => shell!.calls.filter((c) => c.name === 'signin.finish').length

  it('says that it signs in, and the app opens', async () => {
    let letGo = () => {}
    const wait = new Promise<void>((r) => (letGo = r))
    await boot(async (d) => {
      await wait
      return done(d)
    })
    await settle(() => text().includes(ts.finish.title), 'the last step')
    expect(document.querySelector('[data-slot="finishing"] .pb-going')).not.toBeNull()
    letGo()
    await settle(() => document.querySelector('[data-slot="auth-card"]') === null, 'the app')
    expect(finishes()).toBe(1)
  })

  it.each(['password', 'passkey'] as const)('a new %s that is needed is asked for on its page', async (needs) => {
    await boot(() => ({ needs }))
    await settle(() => text().includes(needs === 'password' ? ts.held.passwordTitle : ts.held.title), 'its page')
  })

  it('terms are agreed to, and then it is asked again', async () => {
    let asked = 0
    await boot((d) =>
      asked++
        ? done(d)
        : { needs: 'terms', layer: 'site', version: 'v2', termsUrl: 'https://x.example/t', privacyUrl: '' },
    )
    await settle(() => text().includes(ts.terms.title), 'the terms')
    expect(text()).toContain(ts.terms.version('v2'))
    await click(button(ts.terms.agree))
    await settle(() => document.querySelector('[data-slot="auth-card"]') === null, 'the app')
    expect(finishes()).toBe(2)
  })

  it('one that failed can be tried again; one that is over is started again', async () => {
    let answer: unknown = undefined
    await boot(() => answer)
    await settle(() => text().includes(ts.finish.failed), 'the message')
    answer = { result: 'failed', code: 'signin_expired' }
    await click(button(ts.finish.retry))
    await settle(() => !button(ts.finish.retry) && !!button(ts.finish.startAgain), 'only the way back')
    await click(button(ts.finish.startAgain))
    await settle(() => window.location.pathname === '/login', 'the sign-in page')
    expect(shell!.calls.some((c) => c.name === 'account.signOut')).toBe(true)
  })

  it('follows a password as well', async () => {
    let data!: FixtureData
    app = await bootApp({
      signIn: false,
      path: '/login',
      shell: {
        platform: 'android',
        calls: CALLS,
        answers: { 'account.signIn': { result: 'ok' }, 'signin.finish': () => done(data) },
      },
      data: (d) => {
        data = d
        d.auth.emailFirst = false
      },
    })
    shell = app.fake!
    await settle(() => document.querySelector('input[type="password"]') !== null, 'the form')
    await type(document.querySelector<HTMLInputElement>('input[autocomplete^="username"]')!, MOCK_ADMIN.username)
    await type(document.querySelector<HTMLInputElement>('input[type="password"]')!, MOCK_ADMIN.password!)
    await click(button(t.login.submit))
    await settle(() => document.querySelector('[data-slot="auth-card"]') === null, 'the app')
    const names = shell.calls.map((c) => c.name).filter((n) => CALLS.includes(n))
    expect(names).toEqual(['account.signIn', 'signin.finish'])
  })
})
