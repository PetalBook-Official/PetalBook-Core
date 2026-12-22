// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureOptions } from '@/api/fixtures/data/model'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import type { DiscoveredSSO } from '@/api/types'
import { t } from '@/i18n'
import { ts } from '@/i18n/signin'
import { signinEn } from '@/i18n/signin/en-US'
import { signinZhCN } from '@/i18n/signin/zh-CN'
import { clearPendingMethod, pendingRoute } from '@/lib/lastAccount'
import { click, installDomShims, locationText, mount, settle, type, type FxMounted } from '@/testing/harness'
import { ssoName } from '@/components/auth/ssoName'
import LoginPage from './LoginPage'
import { SsoEntry } from './SsoEntry'
import { RegisterPage } from './MailPages'
import InvitePage from './InvitePage'

// Identifier-first sign-in (3.6 d4): the address (or username) first; a domain the server routes to
// an organization's single sign-on goes there, with the address as the hint; anything else goes on to the password
// (here, where mailed codes are off; emailFirst.test.tsx has the page with them).

beforeAll(installDomShims)
beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const routes = (
  <Routes>
    <Route path="/login" element={<LoginPage />} />
    <Route path="/login/sso" element={<SsoEntry />} />
    <Route path="/register" element={<RegisterPage />} />
    <Route path="/invite" element={<InvitePage />} />
    <Route path="*" element={<div data-testid="elsewhere">elsewhere</div>} />
  </Routes>
)
const text = () => document.body.textContent ?? ''
const passwordInput = () => document.querySelector<HTMLInputElement>('input[type="password"]')
const identifierInput = () => document.querySelector<HTMLInputElement>('input[autocomplete="username webauthn"]')
const buttonWith = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('button')].find(
    (b) => b.textContent?.includes(label) || b.getAttribute('aria-label') === label,
  )
const linkWith = (label: string) =>
  [...document.querySelectorAll<HTMLAnchorElement>('a')].find(
    (a) => a.textContent?.includes(label) || a.getAttribute('aria-label') === label,
  )

const acme: DiscoveredSSO = {
  slug: 'acme-entra',
  kind: 'oidc',
  name: 'Acme',
  icon: 'preset:microsoft',
  start: '/api/auth/oidc/acme-entra/start',
  enforced: true,
}
const beta: DiscoveredSSO = { ...acme, slug: 'beta-sso', name: 'Beta', icon: '', enforced: false }
const routed: FixtureOptions = { ssoDomains: { 'acme.example': acme, 'beta.example': beta } }

async function open(path: string, fixtures: FixtureOptions = routed) {
  m = await mount(routes, {
    entries: [path],
    fixtures: {
      mode: 'accounts',
      emailFirst: false,
      ...fixtures,
      data: (d) => {
        d.auth.emailCode = false
        fixtures.data?.(d)
      },
    },
  })
  await settle(() => document.querySelector('main') !== null, 'the page')
}

async function identify(value: string) {
  await settle(() => identifierInput() !== null, 'the first step')
  await type(identifierInput()!, value)
  await click(buttonWith(ts.login.next))
}

describe('identifier-first sign-in', () => {
  it('asks for the address or username first, with no password field', async () => {
    await open('/login')
    await settle(() => identifierInput() !== null, 'the first step')
    expect(passwordInput()).toBeNull()
    expect(text()).toContain(ts.login.identifier)
    // Continue finds the organization by the domain: nothing here asks for a single sign-on.
    expect(document.querySelector('a[href*="sso"]')).toBeNull()
    expect(text()).not.toMatch(/SSO|单点登录/)
  })

  it('without a routed domain the page is the form it was', async () => {
    await open('/login', {})
    await settle(() => passwordInput() !== null, 'the form')
  })

  it('a username goes to the password step without asking where it signs in, and signs in', async () => {
    await open('/login')
    await identify(MOCK_ADMIN.username)
    await settle(() => passwordInput() !== null, 'the password step')
    expect(m!.requests.some((r) => r.url === '/api/auth/discover')).toBe(false)
    expect(document.activeElement).toBe(passwordInput())
    expect(text()).toContain(MOCK_ADMIN.username)
    await type(passwordInput()!, MOCK_ADMIN.password)
    await click(buttonWith(t.login.submit))
    await settle(() => locationText() === '/', 'signed in')
  })

  it('an address of another domain goes to the password step; "Change" goes back to the first', async () => {
    await open('/login')
    await identify('someone@else.example')
    await settle(() => passwordInput() !== null, 'the password step')
    expect(linkWith(ts.ended.continueWith('Acme'))).toBeUndefined()
    await click(buttonWith(ts.login.change))
    await settle(() => identifierInput() !== null && passwordInput() === null, 'the first step again')
  })

  it('a refusal to wait is said, with the time', async () => {
    await open('/login')
    m!.fx.fail('POST', '/api/auth/discover', 429, { code: 'rate_limited' }, { headers: { 'Retry-After': '30' } })
    await identify('tang@acme.example')
    await settle(() => text().includes(t.auth.wait(30)) || /\d+ ?秒/.test(text()), 'the wait')
    expect(passwordInput()).toBeNull()
  })
})

const rows = () => [...document.querySelectorAll('[data-slot="tiles"] > *')].map((r) => r.textContent)
// The other ways in of an organization's step wait behind a button.
async function openWays() {
  expect(rows()).toEqual([])
  const ways = buttonWith(ts.login.moreWays)!
  expect(ways.getAttribute('aria-expanded')).toBe('false')
  await click(ways)
  expect(ways.getAttribute('aria-expanded')).toBe('true')
}
const ssoLink = (name: string) => linkWith(ts.login.ssoSignIn(name))
const ACME_START = '/api/auth/oidc/acme-entra/start?return=%2Fs%2Fabc&login_hint=tang%40acme.example'

function stubLocation() {
  const assign = vi.fn()
  vi.stubGlobal('location', { ...window.location, assign })
  window.stop = vi.fn()
  return assign
}

const google = { slug: 'google', kind: 'oidc' as const, name: 'Google', icon: 'preset:google' }

describe('an organization where single sign-on is optional', () => {
  it('has its single sign-on as the one main button, and the other ways in one list behind a button', async () => {
    await open('/login', { ...routed, providers: [google] })
    await identify('ann@beta.example')
    await settle(() => ssoLink('Beta') !== undefined, 'the SSO step')
    expect(ssoLink('Beta')!.getAttribute('href')).toBe(
      '/api/auth/oidc/beta-sso/start?return=%2F&login_hint=ann%40beta.example',
    )
    expect(document.activeElement).toBe(ssoLink('Beta'))
    expect(document.querySelector('[data-slot="identifier-row"]')!.textContent).toContain('ann@beta.example')
    await openWays()
    // Codes are off here: no row for one.
    expect(rows()).toEqual([ts.login.passwordSignIn, ts.login.withBrand.google, ts.login.passkeyButton])
    expect(text()).not.toContain(ts.login.ssoNotDone)
  })

  it('offers only what is on', async () => {
    await open('/login', { ...routed, passkeys: false })
    await identify('ann@beta.example')
    await settle(() => ssoLink('Beta') !== undefined, 'the SSO step')
    await openWays()
    expect(rows()).toEqual([ts.login.passwordSignIn])
  })

  it('does not list the single sign-on of the main button a second time', async () => {
    await open('/login', { ...routed, providers: [{ slug: 'beta-sso', kind: 'oidc', name: 'Beta' }, google] })
    await identify('ann@beta.example')
    await settle(() => ssoLink('Beta') !== undefined, 'the SSO step')
    await openWays()
    expect(rows()).toEqual([ts.login.passwordSignIn, ts.login.withBrand.google, ts.login.passkeyButton])
  })

  it('the password row opens the password step, where the single sign-on is still a row', async () => {
    await open('/login')
    await identify('ann@beta.example')
    await settle(() => ssoLink('Beta') !== undefined, 'the SSO step')
    await openWays()
    await click(buttonWith(ts.login.passwordSignIn))
    await settle(() => passwordInput() !== null, 'the password step')
    expect(document.activeElement).toBe(passwordInput())
    expect(rows()).toEqual([ts.login.ssoSignIn('Beta'), ts.login.passkeyButton])
  })

  it('under the password the single sign-on is one of the three ways that show; Google and Apple always do', async () => {
    const apple = { slug: 'apple', kind: 'oidc' as const, name: 'Apple', icon: 'preset:apple' }
    const github = { slug: 'github', kind: 'github' as const, name: 'GitHub', icon: 'preset:github' }
    await open('/login', { ...routed, providers: [github, google, apple] })
    await identify('ann@beta.example')
    await settle(() => ssoLink('Beta') !== undefined, 'the SSO step')
    await openWays()
    await click(buttonWith(ts.login.passwordSignIn))
    await settle(() => passwordInput() !== null, 'the password step')
    const three = [ts.login.ssoSignIn('Beta'), ts.login.withBrand.google, ts.login.withBrand.apple]
    expect(rows()).toEqual(three)
    await click(buttonWith(ts.login.moreWays))
    expect(rows()).toEqual([...three, ts.login.withProvider('GitHub'), ts.login.passkeyButton])
  })

  it('a long name of the organization wraps in the button, so its end is never cut', async () => {
    const name = 'The International Institute for Applied Botany and Garden History'
    await open('/login', { ssoDomains: { 'beta.example': { ...beta, name } } })
    await identify('ann@beta.example')
    await settle(() => ssoLink(name) !== undefined, 'the SSO step')
    const button = ssoLink(name)!
    expect(button.className).toMatch(/\bmin-h-11\b/)
    expect(button.className).toMatch(/\bh-auto\b/)
    expect(button.className).not.toMatch(/\bwhitespace-nowrap\b/)
    expect(button.querySelector('.truncate')).toBeNull()
  })

  it('back from a failure all its ways in are there, whatever the mode of the site', async () => {
    stubLocation()
    const site: FixtureOptions = { ...routed, providers: [google], loginMode: 'sso_redirect' }
    await open('/login?local=1', site)
    await identify('ann@beta.example')
    await settle(() => ssoLink('Beta') !== undefined, 'the SSO step')
    await click(ssoLink('Beta'))
    await m!.unmount()
    await open('/login?sso_error=idp_error', site)
    await settle(() => ssoLink('Beta') !== undefined, 'the SSO step again')
    expect(text()).toContain(ts.ssoErrors.idp_error)
    expect(document.querySelector('[data-slot="identifier-row"]')!.textContent).toContain('ann@beta.example')
    await openWays()
    expect(rows()).toEqual([ts.login.passwordSignIn, ts.login.withBrand.google, ts.login.passkeyButton])
  })

  it('a captcha the page knows is needed is there before the first try of a code', async () => {
    stubLocation()
    const site: FixtureOptions = {
      ...routed,
      data: (d) => {
        d.auth.emailCode = true
        d.auth.captcha = { provider: 'image', id: 'cap-1', image: 'data:image/png;base64,iVBORw0KGgo=' }
      },
    }
    await open('/login', { ...routed, data: (d) => void (d.auth.emailCode = true) })
    await identify('ann@beta.example')
    await settle(() => ssoLink('Beta') !== undefined, 'the SSO step')
    await click(ssoLink('Beta'))
    await m!.unmount()
    await open('/login?sso_error=idp_error', site)
    await settle(() => ssoLink('Beta') !== undefined, 'the SSO step again')
    await openWays()
    await settle(() => document.querySelector('[data-slot="captcha"] input') !== null, 'the captcha')
    expect((buttonWith(ts.login.codeSignIn) as HTMLButtonElement).disabled).toBe(true)
  })

  it('a captcha the server asks for before a code is shown on this step, and sent with the next try', async () => {
    await open('/login', { ...routed, data: (d) => void (d.auth.emailCode = true) })
    await identify('ann@beta.example')
    await settle(() => ssoLink('Beta') !== undefined, 'the SSO step')
    expect(document.querySelector('[data-slot="captcha"]')).toBeNull()
    m!.fx.data.auth.captcha = { provider: 'image', id: 'cap-1', image: 'data:image/png;base64,iVBORw0KGgo=' }
    m!.fx.fail('POST', '/api/auth/email/begin', 400, { code: 'captcha_failed' }, { times: 1 })
    await openWays()
    await click(buttonWith(ts.login.codeSignIn))
    const answer = () => document.querySelector<HTMLInputElement>('[data-slot="captcha"] input')
    await settle(() => answer() !== null, 'the captcha')
    expect((buttonWith(ts.login.codeSignIn) as HTMLButtonElement).disabled).toBe(true)
    await type(answer()!, '4821')
    await click(buttonWith(ts.login.codeSignIn))
    await settle(() => document.querySelector('[data-slot="email-code-step"]') !== null, 'the code step')
    const sent = m!.requests.filter((r) => r.url === '/api/auth/email/begin').at(-1)!
    expect(JSON.parse(sent.body!).captcha).toEqual({ id: 'cap-1', answer: '4821' })
  })
})

// From here on the document is another one, which the browser's Back loaded.
function loadedWithBack(type = 'back_forward') {
  const at = performance.timeOrigin + 1000
  Object.defineProperty(performance, 'timeOrigin', { value: at, configurable: true })
  vi.spyOn(performance, 'getEntriesByType').mockReturnValue([{ type }] as unknown as PerformanceEntry[])
}
afterEach(() => void Reflect.deleteProperty(performance, 'timeOrigin'))

describe('an organization that requires its single sign-on', () => {
  // On the way there, stopped with Cancel.
  async function canceled() {
    const assign = stubLocation()
    await open('/login?return=%2Fs%2Fabc')
    await identify('tang@acme.example')
    await settle(() => assign.mock.calls.length > 0, 'the way there')
    await click(buttonWith(ts.login.goingCancel))
    await settle(() => ssoLink('Acme') !== undefined, 'the SSO step')
    return assign
  }

  it('is gone to at once, with the address as the hint', async () => {
    const assign = stubLocation()
    await open('/login?return=%2Fs%2Fabc')
    await identify('tang@acme.example')
    await settle(() => assign.mock.calls.length > 0, 'the way there')
    expect(assign.mock.calls).toEqual([[ACME_START]])
    expect(text()).toContain(ts.login.goingTo('Acme'))
  })

  it('after Cancel says why the step is there, with the same button and a quiet one for a password', async () => {
    const assign = await canceled()
    expect(assign).toHaveBeenCalledTimes(1)
    expect(text()).toContain(ts.login.ssoNotDone)
    expect(ssoLink('Acme')!.getAttribute('href')).toBe(ACME_START)
    expect(document.activeElement).toBe(ssoLink('Acme'))
    expect(ssoLink('Acme')!.getAttribute('aria-describedby')).toBe(
      [...document.querySelectorAll('p')].find((p) => p.textContent === ts.login.ssoNotDone)!.id,
    )
    // Nothing else, and nothing that says who may use a password.
    expect(rows()).toEqual([])
    const main = [...document.querySelectorAll('main button, main a')].map((b) => b.textContent)
    expect(main).toEqual([ts.login.change, ts.login.ssoSignIn('Acme'), ts.login.passwordSignIn])
  })

  it('a password that works signs in to the account', async () => {
    await canceled()
    await click(buttonWith(ts.login.passwordSignIn))
    await settle(() => passwordInput() !== null, 'the password step')
    m!.fx.data.auth.users[0].email = 'tang@acme.example'
    await type(passwordInput()!, MOCK_ADMIN.password)
    await click(buttonWith(t.login.submit))
    await settle(() => locationText() === '/s/abc', 'signed in, where they were going')
  })

  it('a password the site refuses (its own ssoOnly) says why and leads back to the main button', async () => {
    await canceled()
    await click(buttonWith(ts.login.passwordSignIn))
    await settle(() => passwordInput() !== null, 'the password step')
    // Before the password is sent the page says nothing about whose may be used.
    expect(text()).not.toContain(ts.login.passwordRefused)
    expect(rows()).toEqual([ts.login.ssoSignIn('Acme')])
    m!.fx.fail('POST', '/api/login', 403, { code: 'local_login_refused' })
    await type(passwordInput()!, 'a-right-password')
    await click(buttonWith(t.login.submit))
    await settle(() => text().includes(ts.login.passwordRefused), 'the refusal')
    expect(passwordInput()).toBeNull()
    expect(ssoLink('Acme')).toBeDefined()
    expect(text()).not.toContain(ts.login.ssoNotDone)
  })

  it('a wrong password stays on the password step and tells nothing', async () => {
    await canceled()
    await click(buttonWith(ts.login.passwordSignIn))
    await settle(() => passwordInput() !== null, 'the password step')
    m!.fx.fail('POST', '/api/login', 401, { code: 'unauthenticated' })
    await type(passwordInput()!, 'wrong-password')
    await click(buttonWith(t.login.submit))
    await settle(() => document.querySelector('[role="alert"]') !== null, 'the refusal')
    expect(passwordInput()).not.toBeNull()
    expect(text()).not.toContain(ts.login.passwordRefused)
  })

  it('back from a failure the step is there again, with the address and what went wrong', async () => {
    await canceled()
    await m!.unmount()
    // The provider's page sent the browser back with a new page load.
    await open('/login?sso_error=idp_error')
    await settle(() => ssoLink('Acme') !== undefined, 'the SSO step')
    expect(text()).toContain(ts.ssoErrors.idp_error)
    expect(document.querySelector('[data-slot="identifier-row"]')!.textContent).toContain('tang@acme.example')
    expect(buttonWith(ts.login.passwordSignIn)).toBeDefined()
    expect(buttonWith(ts.login.ssoRetry)).toBeUndefined()
    // The page the person was on their way to is not lost.
    expect(ssoLink('Acme')!.getAttribute('href')).toBe(ACME_START)
    await click(buttonWith(ts.login.change))
    await settle(() => identifierInput() !== null, 'the first step')
  })

  it('"Try again" of the site\'s own provider is not offered for the organization\'s failure', async () => {
    await canceled()
    await m!.unmount()
    await open('/login?sso_error=idp_error', { ...routed, providers: [google] })
    await settle(() => ssoLink('Acme') !== undefined, 'the SSO step')
    await click(buttonWith(ts.login.passwordSignIn))
    await settle(() => passwordInput() !== null, 'the password step')
    expect(text()).not.toContain(ts.ssoErrors.idp_error)
    m!.fx.fail('POST', '/api/login', 401, { code: 'unauthenticated' })
    await type(passwordInput()!, 'wrong-password')
    await click(buttonWith(t.login.submit))
    await settle(() => document.querySelector('[role="alert"]') !== null, 'the refusal')
    expect(buttonWith(ts.login.ssoRetry)).toBeUndefined()
  })

  it("the browser's Back from the provider is the step again, also when the page is loaded anew", async () => {
    const assign = await canceled()
    await m!.unmount()
    loadedWithBack()
    await open('/login?return=%2Fs%2Fabc', { ...routed, providers: [google], loginMode: 'sso_redirect' })
    await settle(() => ssoLink('Acme') !== undefined, 'the SSO step')
    expect(text()).toContain(ts.login.ssoNotDone)
    expect(assign).toHaveBeenCalledTimes(1)
  })

  it('after Back, a later visit to the page is the first step', async () => {
    await canceled()
    await m!.unmount()
    loadedWithBack()
    await open('/login')
    await settle(() => ssoLink('Acme') !== undefined, 'the SSO step')
    // Another page of the app and back: the document, and how it was loaded, are the same.
    await m!.unmount()
    await open('/login')
    await settle(() => identifierInput() !== null, 'the first step')
    // Forward to the provider again, where it fails: the address is still known.
    await m!.unmount()
    loadedWithBack('navigate')
    await open('/login?sso_error=idp_error')
    await settle(() => ssoLink('Acme') !== undefined, 'the SSO step after the failure')
  })

  it('a try again of a site provider stays on the page of the organization', async () => {
    const providers = [google, { slug: 'b', kind: 'oidc' as const, name: 'B' }]
    await open('/login?tenant=acme&sso_error=idp_error', { ...routed, providers })
    await settle(() => buttonWith(ts.login.ssoRetry) !== undefined, 'the way to try again')
    await click(buttonWith(ts.login.ssoRetry))
    await settle(() => locationText() === '/login?tenant=acme', 'the page of the organization')
  })

  it('back from a failure the page is as it was asked for: another account, the organization, where to go', async () => {
    const assign = stubLocation()
    await open('/login?other=1&tenant=acme&return=%2Fs%2Fabc')
    await identify('tang@acme.example')
    await settle(() => assign.mock.calls.length > 0, 'the way there')
    await m!.unmount()
    await open('/login?sso_error=idp_error')
    await settle(() => ssoLink('Acme') !== undefined, 'the SSO step')
    expect(Object.fromEntries(new URLSearchParams(locationText()!.split('?')[1]))).toEqual({
      sso_error: 'idp_error',
      other: '1',
      tenant: 'acme',
      return: '/s/abc',
    })
  })

  it('a failure of a site provider keeps where the person was going too', async () => {
    await open('/login?return=%2Fs%2Fabc', { ...routed, providers: [google] })
    await settle(() => linkWith(ts.login.withBrand.google) !== undefined, 'the providers')
    await click(linkWith(ts.login.withBrand.google))
    await m!.unmount()
    await open('/login?sso_error=idp_error', { ...routed, providers: [google] })
    await settle(() => identifierInput() !== null, 'the first step')
    expect(linkWith(ts.login.withBrand.google)!.getAttribute('href')).toContain('return=%2Fs%2Fabc')
  })

  it('a new visit is the first step', async () => {
    await canceled()
    await m!.unmount()
    await open('/login')
    await settle(() => identifierInput() !== null, 'the first step')
    expect(ssoLink('Acme')).toBeUndefined()
  })

  it('keeps the passkey button after a prompt that failed, when the account needs a passkey', async () => {
    await canceled()
    await click(buttonWith(ts.login.passwordSignIn))
    await settle(() => passwordInput() !== null, 'the password step')
    m!.fx.fail('POST', '/api/login', 403, { code: 'passkey_required' })
    await type(passwordInput()!, 'a-right-password')
    await click(buttonWith(t.login.submit))
    await settle(() => buttonWith(ts.login.passkeyButton) !== undefined, 'the passkey button')
    // No passkeys in this browser: the prompt fails.
    await click(buttonWith(ts.login.passkeyButton))
    await settle(() => document.querySelector('[role="alert"]') !== null, 'the failure')
    await new Promise((r) => setTimeout(r, 400))
    expect(buttonWith(ts.login.passkeyButton)).toBeDefined()
  })

  it('a failure of a provider chosen after it is the first step', async () => {
    stubLocation()
    await open('/login', { ...routed, providers: [google] })
    await identify('tang@acme.example')
    await settle(() => buttonWith(ts.login.goingCancel) !== undefined, 'the way there')
    // The page loaded again: the ordinary first step, and another provider from it.
    await m!.unmount()
    await open('/login', { ...routed, providers: [google] })
    await settle(() => linkWith(ts.login.withBrand.google) !== undefined, 'the providers')
    await click(linkWith(ts.login.withBrand.google))
    await m!.unmount()
    await open('/login?sso_error=idp_error', { ...routed, providers: [google] })
    await settle(() => identifierInput() !== null, 'the first step')
    expect(text()).toContain(ts.ssoErrors.idp_error)
    expect(ssoLink('Acme')).toBeUndefined()
  })

  it('a provider chosen on an invitation replaces it too', async () => {
    await canceled()
    expect(pendingRoute()).not.toBeNull()
    await m!.unmount()
    window.location.hash = '#inv-1'
    await open('/invite', { ...routed, providers: [google], invite: { token: 'inv-1', role: 'editor' as never } })
    const label = ts.inviteSso.withProvider('Google')
    await settle(() => buttonWith(label) !== undefined, 'the invitation')
    await click(buttonWith(label))
    await settle(() => pendingRoute() === null, 'nothing kept')
  })

  it('a failure with nothing kept is the first step', async () => {
    await canceled()
    await m!.unmount()
    clearPendingMethod()
    await open('/login?sso_error=idp_error')
    await settle(() => identifierInput() !== null, 'the first step')
    expect(text()).toContain(ts.ssoErrors.idp_error)
  })
})

describe('where the page does not ask for the address first', () => {
  it('a routed domain makes it ask all the same: the organization is found by it', async () => {
    const providers = [
      { slug: 'a', kind: 'oidc' as const, name: 'A' },
      { slug: 'b', kind: 'oidc' as const, name: 'B' },
    ]
    await open('/login?local=1', { ...routed, providers, loginMode: 'sso_redirect' })
    await identify('ann@beta.example')
    await settle(() => ssoLink('Beta') !== undefined, 'the SSO step')
  })

  it.each(['sso_first', 'sso_redirect'] as const)(
    '%s: the folded form is offered for the address, not only for a password',
    async (loginMode) => {
      const providers = [google, { slug: 'b', kind: 'oidc' as const, name: 'B' }]
      await open('/login', { ...routed, providers, loginMode })
      const label = ts.login.useAddress
      await settle(() => (buttonWith(label) ?? linkWith(label)) !== undefined, 'the way to the form')
      expect(text()).not.toContain(ts.login.usePassword)
      await click(buttonWith(label) ?? linkWith(label))
      await identify('ann@beta.example')
      await settle(() => ssoLink('Beta') !== undefined, 'the SSO step')
    },
  )
})

describe('the old address of the single sign-on page', () => {
  it('leads to the sign-in page, with the page to come back to', async () => {
    await open('/login/sso?return=%2Fs%2Fabc')
    await settle(() => identifierInput() !== null, 'the first step')
    expect(locationText()).toBe('/login?return=%2Fs%2Fabc&local=1')
  })

  it("asks for the address also where the page would go to the site's provider by itself", async () => {
    const assign = stubLocation()
    await open('/login/sso', { ...routed, providers: [google], loginMode: 'sso_redirect' })
    await settle(() => identifierInput() !== null, 'the first step')
    expect(assign).not.toHaveBeenCalled()
  })
})

describe('the words of the button', () => {
  it('name the organization, and say SSO once', () => {
    expect(signinEn.login.ssoSignIn('Acme')).toBe('Sign in with Acme SSO')
    expect(signinZhCN.login.ssoSignIn('Acme')).toBe('通过 Acme SSO 登录')
    expect(signinZhCN.login.ssoSignIn('示例公司')).toBe('通过示例公司 SSO 登录')
    expect(ssoName({ ...acme, name: 'Acme SSO' })).toBe('Acme')
    expect(ssoName({ ...acme, name: '示例单点登录' })).toBe('示例')
    expect(ssoName({ ...acme, name: 'Acme-SSO' })).toBe('Acme')
    expect(ssoName({ ...acme, name: '示例SSO' })).toBe('示例')
    // A name that only ends in the same letters is whole.
    expect(ssoName({ ...acme, name: 'Picasso' })).toBe('Picasso')
    expect(ssoName({ ...acme, name: 'Entra', organization: { name: 'Acme' } })).toBe('Acme')
    expect(signinEn.login.ssoSignIn(ssoName({ ...acme, name: 'SSO' }))).toBe('Sign in with SSO')
    expect(signinZhCN.login.ssoSignIn(ssoName({ ...acme, name: '单点登录' }))).toBe('通过 SSO 登录')
  })
})

describe('registration on a domain that requires SSO', () => {
  it('answers with the way to sign in through it', async () => {
    await open('/register', {
      ...routed,
      data: (d) => {
        d.auth.register = true
      },
    })
    await settle(() => document.querySelector('input[type="email"]') !== null, 'the form')
    const inputs = [...document.querySelectorAll<HTMLInputElement>('input')]
    const byAuto = (a: string) => inputs.find((i) => i.autocomplete === a)!
    await type(byAuto('username'), 'tang')
    await type(document.querySelector<HTMLInputElement>('input[type="email"]')!, 'tang@acme.example')
    for (const p of document.querySelectorAll<HTMLInputElement>('input[type="password"]'))
      await type(p, 'a-long-password')
    await click(document.querySelector<HTMLInputElement>('input[type="checkbox"]')!)
    await click(document.querySelector('form button[type="submit"]'))
    await settle(() => linkWith(ts.ended.continueWith('Acme')) !== undefined, 'the SSO link')
    expect(linkWith(ts.ended.continueWith('Acme'))!.getAttribute('href')).toBe(
      '/api/auth/oidc/acme-entra/start?return=%2F&login_hint=tang%40acme.example',
    )
    // A failure comes back to the sign-in page's step for this address.
    await click(linkWith(ts.ended.continueWith('Acme')))
    expect(pendingRoute()).toMatchObject({ address: 'tang@acme.example', sso: { slug: 'acme-entra' } })
  })
})
