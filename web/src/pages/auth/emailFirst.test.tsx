// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router'
import type { FixtureData, FixtureOptions } from '@/api/fixtures/data/model'
import { MOCK_ADMIN } from '@/api/fixtures/data/people'
import { EMAIL_CODE } from '@/api/fixtures/routes/auth'
import { lastAccount } from '@/lib/lastAccount'
import type { DiscoveredSSO } from '@/api/types'
import { t } from '@/i18n'
import { apiErrorText } from '@/i18n/apiErrors'
import { tm } from '@/i18n/mail'
import { ts } from '@/i18n/signin'
import { signinEn } from '@/i18n/signin/en-US'
import { signinZhCN } from '@/i18n/signin/zh-CN'
import { click, installDomShims, locationText, mount, settle, type, type FxMounted } from '@/testing/harness'
import LoginPage from './LoginPage'

// The sign-in page asks for the address first (signin.emailFirst, the default) and decides the next step from answers
// that are the same whether an account has the address (docs/api.md, "The sign-in page: the address first"): a domain
// routed to a single sign-on goes there; else, while mailed codes are on, a code is sent and asked for, which signs in
// an account or opens the sign-up of an address with none; else the password.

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
})

const routes = (
  <Routes>
    <Route path="/login" element={<LoginPage />} />
    <Route path="*" element={<div data-testid="elsewhere">elsewhere</div>} />
  </Routes>
)
// The demo administrator's verified address (data/people.ts).
const ADMIN_EMAIL = 'admin@example.test'
const text = () => document.body.textContent ?? ''
const passwordInput = () => document.querySelector<HTMLInputElement>('input[type="password"]')
const identifierInput = () => document.querySelector<HTMLInputElement>('input[autocomplete="username webauthn"]')
const codeInput = () => document.querySelector<HTMLInputElement>('input[autocomplete="one-time-code"]')
const codeStep = () => document.querySelector('[data-slot="email-code-step"]')
const signupStep = () => document.querySelector('[data-slot="email-signup-step"]')
const buttonWith = (label: string) =>
  [...document.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.includes(label))
const linkWith = (label: string) =>
  [...document.querySelectorAll<HTMLAnchorElement>('a')].find((a) => a.textContent?.includes(label))
const sentTo = (url: string) => m!.requests.filter((r) => r.url === url)

async function open(fixtures: FixtureOptions = {}, scene?: (d: FixtureData) => void) {
  m = await mount(routes, {
    entries: ['/login'],
    fixtures: { mode: 'accounts', ...fixtures, data: (d) => void scene?.(d) },
  })
  await settle(() => identifierInput() !== null, 'the address step')
}

async function continueWith(address: string) {
  await type(identifierInput()!, address)
  await click(buttonWith(ts.login.next))
}

describe('the address step', () => {
  it('is the only field: no password, the other ways in below it', async () => {
    await open()
    expect(passwordInput()).toBeNull()
    expect(text()).toContain(ts.login.identifier)
    expect(buttonWith(ts.login.next)).toBeDefined()
    expect(text()).toContain(ts.login.orSignInWith)
    expect(buttonWith(ts.login.passkeyButton)).toBeDefined()
  })

  it('with codes off goes to the password, and sends no code', async () => {
    await open({}, (d) => void (d.auth.emailCode = false))
    await continueWith(ADMIN_EMAIL)
    await settle(() => passwordInput() !== null, 'the password step')
    expect(sentTo('/api/auth/email/begin')).toHaveLength(0)
    await type(passwordInput()!, MOCK_ADMIN.password)
    await click(buttonWith(t.login.submit))
    await settle(() => locationText() === '/', 'signed in')
  })

  it('a username goes to the password, and sends no code', async () => {
    await open()
    await continueWith(MOCK_ADMIN.username)
    await settle(() => passwordInput() !== null, 'the password step')
    expect(sentTo('/api/auth/email/begin')).toHaveLength(0)
  })

  it('asks no domain where none routes to a single sign-on', async () => {
    await open()
    await continueWith(ADMIN_EMAIL)
    await settle(() => codeStep() !== null, 'the code step')
    expect(sentTo('/api/auth/discover')).toHaveLength(0)
  })
})

describe('the code step', () => {
  it('is the same for an address with an account and one without', async () => {
    await open()
    await continueWith(ADMIN_EMAIL)
    await settle(() => codeStep() !== null, 'the code step')
    const known = codeStep()!.textContent!.replace(ADMIN_EMAIL, '<address>')
    await click(buttonWith(ts.emailCode.other))
    await settle(() => identifierInput() !== null, 'the address step again')
    await continueWith('nobody@example.test')
    await settle(() => codeStep() !== null, 'the code step')
    expect(codeStep()!.textContent!.replace('nobody@example.test', '<address>')).toBe(known)
  })

  it('asks for the code the way a phone fills it in, and a pasted code signs in at once', async () => {
    await open()
    await continueWith(ADMIN_EMAIL)
    await settle(() => codeInput() !== null, 'the code step')
    expect(text()).toContain(ts.emailCode.sent(ADMIN_EMAIL))
    const input = codeInput()!
    expect(input.getAttribute('inputmode')).toBe('numeric')
    expect(input.getAttribute('name')).toBe('code')
    expect(document.activeElement).toBe(input)
    expect(JSON.parse(sentTo('/api/auth/email/begin')[0].body!)).toMatchObject({ email: ADMIN_EMAIL })
    // Pasted with a space in the middle, the way some mail shows it.
    await type(input, `${EMAIL_CODE.slice(0, 3)} ${EMAIL_CODE.slice(3)}`)
    await settle(() => locationText() === '/', 'signed in')
    const finish = sentTo('/api/auth/email/finish')
    expect(finish).toHaveLength(1)
    expect(JSON.parse(finish[0].body!)).toMatchObject({ email: ADMIN_EMAIL, code: EMAIL_CODE })
  })

  it('a wrong code says so and clears the field for the next', async () => {
    await open()
    await continueWith(ADMIN_EMAIL)
    await settle(() => codeInput() !== null, 'the code step')
    await type(codeInput()!, '000000')
    await settle(
      () => codeInput()!.value === '' && text().includes(apiErrorText('email_code_failed', {}, '') ?? ''),
      'the refusal',
    )
    await type(codeInput()!, EMAIL_CODE)
    await settle(() => locationText() === '/', 'signed in')
  })

  it('counts down before another code, then sends one', async () => {
    await open()
    await continueWith(ADMIN_EMAIL)
    await settle(() => codeStep() !== null, 'the code step')
    expect(text()).toMatch(/60|59/)
    expect(buttonWith(ts.emailCode.resend)).toBeUndefined()
    await m!.unmount()
    // A server that lets another code go at once.
    await open()
    m!.fx.reply(
      'POST',
      '/api/auth/email/begin',
      { sent: true, expires: '2026-12-21T10:10:00Z', resendAfter: 0 },
      { status: 202 },
    )
    await continueWith(ADMIN_EMAIL)
    await settle(() => buttonWith(ts.emailCode.resend) !== undefined, 'the resend button')
    await click(buttonWith(ts.emailCode.resend))
    await settle(() => text().includes(ts.emailCode.resent), 'a new code')
    expect(sentTo('/api/auth/email/begin')).toHaveLength(2)
  })

  it.each([0, 1])(
    'the wait before another code ends though the clock moves between two reads (%i s)',
    async (after) => {
      await open()
      m!.fx.reply(
        'POST',
        '/api/auth/email/begin',
        { sent: true, expires: '2026-12-21T10:10:00Z', resendAfter: after },
        { status: 202 },
      )
      // Every read of the clock is later than the one before, as when a millisecond passes between them.
      const real = Date.now
      let last = 0
      const clock = vi.spyOn(Date, 'now').mockImplementation(() => (last = Math.max(last + 1, real())))
      try {
        await continueWith(ADMIN_EMAIL)
        await settle(() => buttonWith(ts.emailCode.resend) !== undefined, 'the resend button')
      } finally {
        clock.mockRestore()
      }
    },
  )

  it('has its other choices in one quiet row: a password, another address, the other ways', async () => {
    await open()
    await continueWith(ADMIN_EMAIL)
    await settle(() => codeStep() !== null, 'the code step')
    const row = document.querySelector('[data-slot="code-choices"]')!
    expect([...row.children].map((b) => b.textContent)).toEqual([
      ts.emailCode.usePassword,
      ts.emailCode.other,
      ts.emailCode.moreWays,
    ])
    // Short to fit the row, by its whole name for a screen reader.
    expect(row.lastElementChild!.getAttribute('aria-label')).toBe(ts.login.moreWays)
    expect([signinEn.emailCode.moreWays, signinZhCN.emailCode.moreWays]).toEqual(['More ways', '更多登录方式'])
    for (const b of row.children) {
      expect(b.className).toMatch(/\btext-muted-foreground\b/)
      expect(b.className).not.toMatch(/\btext-brand\b/)
    }
    // Opened, the row stays as it is and says so.
    const ways = buttonWith(ts.login.moreWays)!
    expect(ways.getAttribute('aria-expanded')).toBe('false')
    await click(ways)
    expect(ways.isConnected).toBe(true)
    expect(ways.getAttribute('aria-expanded')).toBe('true')
    await click(ways)
    await settle(() => buttonWith(ts.login.passkeyButton) === undefined, 'closed again')
  })

  it('"Use a password" shows the password field for the address', async () => {
    await open()
    await continueWith(ADMIN_EMAIL)
    await settle(() => codeStep() !== null, 'the code step')
    await click(buttonWith(ts.emailCode.usePassword))
    await settle(() => passwordInput() !== null, 'the password step')
    expect(text()).toContain(ADMIN_EMAIL)
    await type(passwordInput()!, MOCK_ADMIN.password)
    await click(buttonWith(t.login.submit))
    await settle(() => locationText() === '/', 'signed in')
    expect(JSON.parse(sentTo('/api/login')[0].body!)).toMatchObject({ identifier: ADMIN_EMAIL })
  })

  it('a captcha the server asks for is shown on the address step, and sent with the next try', async () => {
    await open()
    // Asked for this address only (its failures), not by the site's rule: the page learns it from the refusal.
    m!.fx.data.auth.captcha = { provider: 'image', id: 'cap-1', image: 'data:image/png;base64,iVBORw0KGgo=' }
    m!.fx.fail('POST', '/api/auth/email/begin', 400, { code: 'captcha_failed' }, { times: 1 })
    await continueWith(ADMIN_EMAIL)
    await settle(() => document.querySelector('[data-slot="captcha"] input') !== null, 'the captcha')
    expect(text()).toContain(ts.captcha.required)
    await type(document.querySelector<HTMLInputElement>('[data-slot="captcha"] input')!, '4821')
    await click(buttonWith(ts.login.next))
    await settle(() => codeStep() !== null, 'the code step')
    expect(JSON.parse(sentTo('/api/auth/email/begin')[1].body!).captcha).toEqual({ id: 'cap-1', answer: '4821' })
  })

  it('a captcha the server asks for before another code is shown on the code step, and sent with it', async () => {
    await open()
    m!.fx.reply(
      'POST',
      '/api/auth/email/begin',
      { sent: true, expires: '2026-12-21T10:10:00Z', resendAfter: 0 },
      { status: 202 },
    )
    await continueWith(ADMIN_EMAIL)
    await settle(() => buttonWith(ts.emailCode.resend) !== undefined, 'the resend button')
    // Wrong codes counted against the address: the next code needs a captcha.
    m!.fx.data.auth.captcha = { provider: 'image', id: 'cap-2', image: 'data:image/png;base64,iVBORw0KGgo=' }
    m!.fx.fail('POST', '/api/auth/email/begin', 400, { code: 'captcha_failed' }, { times: 1 })
    await click(buttonWith(ts.emailCode.resend))
    await settle(
      () => codeStep()!.querySelector('[data-slot="captcha"] input') !== null,
      'the captcha on the code step',
    )
    expect(codeStep()!.textContent).toContain(ts.captcha.required)
    expect(buttonWith(ts.emailCode.resend)!.disabled).toBe(true)
    await type(codeStep()!.querySelector<HTMLInputElement>('[data-slot="captcha"] input')!, '7310')
    await click(buttonWith(ts.emailCode.resend))
    await settle(() => text().includes(ts.emailCode.resent), 'a new code')
    expect(JSON.parse(sentTo('/api/auth/email/begin').at(-1)!.body!).captcha).toEqual({ id: 'cap-2', answer: '7310' })
  })

  it('takes the digits of a pasted line with words around the code', async () => {
    await open()
    await continueWith(ADMIN_EMAIL)
    await settle(() => codeInput() !== null, 'the code step')
    // No length cut: "Code: 123456" would lose the last digits to it.
    expect(codeInput()!.hasAttribute('maxlength')).toBe(false)
    await type(codeInput()!, `Code: ${EMAIL_CODE}`)
    await settle(() => locationText() === '/', 'signed in')
  })

  it('does not read the countdown out every second; says when another code may be sent', async () => {
    await open()
    m!.fx.reply(
      'POST',
      '/api/auth/email/begin',
      { sent: true, expires: '2026-12-21T10:10:00Z', resendAfter: 1 },
      { status: 202 },
    )
    await continueWith(ADMIN_EMAIL)
    await settle(() => codeStep() !== null, 'the code step')
    const live = () => [...codeStep()!.querySelectorAll('[aria-live]')].map((e) => e.textContent).join('|')
    expect(live()).not.toMatch(/\d/)
    await settle(() => buttonWith(ts.emailCode.resend) !== undefined, 'the resend button', 3000)
    expect(live()).toContain(ts.emailCode.resendReady)
  })

  it('keeps the other ways in a click away', async () => {
    await open()
    await continueWith(ADMIN_EMAIL)
    await settle(() => codeStep() !== null, 'the code step')
    expect(buttonWith(ts.login.passkeyButton)).toBeUndefined()
    await click(buttonWith(ts.login.moreWays))
    await settle(() => buttonWith(ts.login.passkeyButton) !== undefined, 'the other ways in')
  })

  it('its buttons and links are 44px for a finger', async () => {
    await open()
    await continueWith(ADMIN_EMAIL)
    await settle(() => codeStep() !== null, 'the code step')
    // The links are 44 px; the Button has its tap area on a touch screen (touch-hit), as every Button.
    for (const b of codeStep()!.querySelectorAll('button:not([type="submit"])'))
      expect(b.className).toMatch(/\bmin-h-11\b/)
    expect(codeStep()!.querySelector('button[type="submit"]')!.className).toMatch(/\btouch-hit\b/)
  })
})

describe('the sign-up a code opens', () => {
  it('makes the account of an address with none where registration is open, and signs it in', async () => {
    await open({}, (d) => void (d.auth.register = true))
    await continueWith('New.Person@example.test')
    await settle(() => codeInput() !== null, 'the code step')
    await type(codeInput()!, EMAIL_CODE)
    await settle(() => signupStep() !== null, 'the sign-up step')
    expect(text()).toContain(ts.emailSignup.intro('New.Person@example.test'))
    await type(signupStep()!.querySelector<HTMLInputElement>('input[autocomplete="name"]')!, 'New Person')
    await click(signupStep()!.querySelector<HTMLInputElement>('input[type="checkbox"]')!)
    await click(buttonWith(ts.emailSignup.submit))
    await settle(() => locationText() === '/', 'signed in')
    expect(JSON.parse(sentTo('/api/auth/email/signup')[0].body!)).toMatchObject({ name: 'New Person' })
  })

  it('says at its field that a name is refused by the word filter, and keeps the sign-up', async () => {
    await open({}, (d) => void (d.auth.register = true))
    await continueWith('new@example.test')
    await settle(() => codeInput() !== null, 'the code step')
    await type(codeInput()!, EMAIL_CODE)
    await settle(() => signupStep() !== null, 'the sign-up step')
    const name = () => signupStep()!.querySelector<HTMLInputElement>('input[autocomplete="name"]')!
    // The mock's invented word.
    await type(name(), 'Zzrefuse')
    await click(signupStep()!.querySelector<HTMLInputElement>('input[type="checkbox"]')!)
    await click(buttonWith(ts.emailSignup.submit))
    await settle(() => name().getAttribute('aria-invalid') === 'true', 'the refusal')
    await type(name(), 'New Person')
    await click(buttonWith(ts.emailSignup.submit))
    await settle(() => locationText() === '/', 'signed in')
  })

  it('asks for the terms the site has set', async () => {
    await open({}, (d) => {
      d.auth.register = true
      d.auth.termsUrl = 'https://example.test/terms'
    })
    await continueWith('new@example.test')
    await settle(() => codeInput() !== null, 'the code step')
    await type(codeInput()!, EMAIL_CODE)
    await settle(() => signupStep() !== null, 'the sign-up step')
    await click(buttonWith(ts.emailSignup.submit))
    await settle(() => text().includes(tm.register.termsRequired), 'the terms asked for')
    expect(sentTo('/api/auth/email/signup')).toHaveLength(0)
    await click(signupStep()!.querySelector<HTMLInputElement>('input[type="checkbox"]')!)
    await click(buttonWith(ts.emailSignup.submit))
    await settle(() => locationText() === '/', 'signed in')
  })

  it('a domain whose organization approves its people files a request and signs nobody in', async () => {
    await open({}, (d) => {
      d.auth.joinDomains['acme.example'] = { mode: 'request', tenant: { slug: 'acme', name: 'Acme' } }
    })
    await continueWith('ann@acme.example')
    await settle(() => codeInput() !== null, 'the code step')
    await type(codeInput()!, EMAIL_CODE)
    await settle(() => signupStep() !== null, 'the sign-up step')
    expect(text()).toContain(ts.emailSignup.joins('Acme'))
    await click(signupStep()!.querySelector<HTMLInputElement>('input[type="checkbox"]')!)
    await click(buttonWith(ts.emailSignup.submit))
    await settle(() => text().includes(tm.waiting.pending('Acme')), 'the request')
    expect(locationText()).toBe('/login')
    // And back to the page, for another address or another way in.
    await click(buttonWith(ts.ended.backToSignIn))
    await settle(() => identifierInput() !== null, 'the address step again')
  })
})

describe('an address whose domain routes to a single sign-on', () => {
  const acme: DiscoveredSSO = {
    slug: 'acme-entra',
    kind: 'oidc',
    name: 'Acme',
    icon: '',
    start: '/api/auth/oidc/acme-entra/start',
    enforced: true,
  }
  const beta: DiscoveredSSO = { ...acme, slug: 'beta-sso', name: 'Beta', enforced: false }
  const routed: FixtureOptions = { ssoDomains: { 'acme.example': acme, 'beta.example': beta } }

  it('goes to the organization that requires it, and sends no code', async () => {
    const assign = vi.fn()
    vi.stubGlobal('location', { ...window.location, assign })
    await open(routed)
    await continueWith('tang@acme.example')
    await settle(() => assign.mock.calls.length > 0, 'the way there')
    expect(text()).toContain(ts.login.goingTo('Acme'))
    expect(m!.fx.sent.mail).toHaveLength(0)
  })

  it('goes to one that offers it in one request, with a code behind the other ways', async () => {
    await open(routed)
    await continueWith('ann@beta.example')
    await settle(() => linkWith(ts.login.ssoSignIn('Beta')) !== undefined, 'the SSO step')
    // One Continue, one request: begin answers where the domain signs in, and sends nothing.
    expect(sentTo('/api/auth/discover')).toHaveLength(0)
    expect(sentTo('/api/auth/email/begin').map((r) => JSON.parse(r.body!).route)).toEqual([true])
    expect(m!.fx.sent.mail).toHaveLength(0)
    await click(buttonWith(ts.login.moreWays))
    expect([...document.querySelectorAll('[data-slot="tiles"] > *')].map((r) => r.textContent)).toEqual([
      ts.login.codeSignIn,
      ts.login.passwordSignIn,
      ts.login.passkeyButton,
    ])
    await click(buttonWith(ts.login.codeSignIn))
    await settle(() => codeStep() !== null, 'the code step')
    expect(text()).toContain(ts.emailCode.sent('ann@beta.example'))
  })
})

describe('the way this device signed in last', () => {
  it('after a password, Continue on the address goes to the password, with a code a click away', async () => {
    await open()
    await continueWith(ADMIN_EMAIL)
    await settle(() => codeStep() !== null, 'the code step')
    await click(buttonWith(ts.emailCode.usePassword))
    await settle(() => passwordInput() !== null, 'the password step')
    await type(passwordInput()!, MOCK_ADMIN.password)
    await click(buttonWith(t.login.submit))
    await settle(() => locationText() === '/', 'signed in')
    await m!.unmount()
    // Signed out on purpose: the account is forgotten, the way in is not.
    localStorage.removeItem('petalbook.lastAccount')
    await open({}, (d) => void (d.auth.forgot = true))
    await continueWith(ADMIN_EMAIL.toUpperCase())
    await settle(() => passwordInput() !== null, 'the password step')
    expect(sentTo('/api/auth/email/begin')).toHaveLength(0)
    // With the way to a forgotten password in one quiet row, as the code step's own choices.
    const row = document.querySelector('[data-slot="password-choices"]')!
    expect([...row.children].map((c) => c.textContent)).toEqual([tm.links.forgot, ts.emailCode.useCode])
    for (const c of row.children) {
      expect(c.className).toMatch(/\bmin-h-11\b/)
      expect(c.className).not.toMatch(/\bunderline\b/)
    }
    await click(buttonWith(ts.emailCode.useCode))
    await settle(() => codeStep() !== null, 'the code step')
    // Another address is not this one: a code, as for anyone.
    await click(buttonWith(ts.emailCode.other))
    await continueWith('someone@example.test')
    await settle(() => codeStep() !== null, 'the code step for another address')
  })

  it('shows who is signing in as high as the password field under it', async () => {
    await open()
    await continueWith('admin')
    await settle(() => passwordInput() !== null, 'the password step')
    const row = document.querySelector('[data-slot="identifier-row"]')!
    expect(row.textContent).toContain('admin')
    expect(row.classList).toContain('h-10')
    expect(passwordInput()!.classList).toContain('h-10')
    // The link in it does not push it higher; it is easy to tap all the same.
    expect(row.querySelector('button')!.className).not.toMatch(/min-h-/)
    expect(row.querySelector('button')!.classList).toContain('touch-hit')
  })

  it('a code sign-in is remembered as "email"', async () => {
    await open()
    await continueWith(ADMIN_EMAIL)
    await settle(() => codeInput() !== null, 'the code step')
    await type(codeInput()!, EMAIL_CODE)
    await settle(() => locationText() === '/', 'signed in')
    expect(lastAccount()?.method).toEqual({ type: 'email' })
  })
})

describe('the captcha of the address step', () => {
  it('is there from the start where the site asks for it always', async () => {
    await open({}, (d) => {
      d.auth.captcha = { provider: 'image', id: 'cap-3', image: 'data:image/png;base64,iVBORw0KGgo=' }
    })
    await settle(() => document.querySelector('[data-slot="captcha"] input') !== null, 'the captcha')
    await type(identifierInput()!, ADMIN_EMAIL)
    expect(buttonWith(ts.login.next)!.disabled).toBe(true)
    await type(document.querySelector<HTMLInputElement>('[data-slot="captcha"] input')!, '1111')
    await click(buttonWith(ts.login.next))
    await settle(() => codeStep() !== null, 'the code step')
    expect(JSON.parse(sentTo('/api/auth/email/begin')[0].body!).captcha).toEqual({ id: 'cap-3', answer: '1111' })
  })

  it('is asked again, for no address, when the address changes, unless none was needed a moment ago', async () => {
    await open()
    await settle(() => sentTo('/api/captcha?ctx=login').length === 1, 'the first question')
    const other = async () => {
      await continueWith(ADMIN_EMAIL)
      await settle(() => codeStep() !== null, 'the code step')
      await click(buttonWith(ts.emailCode.other))
      await settle(() => identifierInput() !== null, 'the first step')
    }
    await other()
    expect(sentTo('/api/captcha?ctx=login')).toHaveLength(1)
    const later = Date.now() + 61_000
    const now = vi.spyOn(Date, 'now').mockImplementation(() => later)
    try {
      await other()
      await settle(() => sentTo('/api/captcha?ctx=login').length === 2, 'a new question for no address')
    } finally {
      now.mockRestore()
    }
  })
})

describe('the form with the username and the password together', () => {
  it('is the page while signin.emailFirst is off', async () => {
    m = await mount(routes, { entries: ['/login'], fixtures: { mode: 'accounts', emailFirst: false } })
    await settle(() => passwordInput() !== null, 'the form')
    expect(buttonWith(ts.login.next)).toBeUndefined()
  })
})
