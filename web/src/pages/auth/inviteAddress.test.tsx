// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Route, Routes } from 'react-router'
import { click, installDomShims, mount, settle, type, type FxMounted } from '@/testing/harness'
import { EMAIL_CODE } from '@/api/fixtures/routes/auth'
import { t } from '@/i18n'
import { ts } from '@/i18n/signin'
import { torg } from '@/i18n/orgs'
import { tu } from '@/i18n/usage'
import type { FixtureOptions } from '@/api/fixtures/data/model'
import InvitePage from './InvitePage'

// An invitation that names an address (docs/api.md, "An invitation that names an address"): a mailed link proves it,
// any other asks for a code before anything is said of who holds it, and with mail off nothing is.

beforeAll(installDomShims)
beforeEach(() => localStorage.clear())

let m: FxMounted | undefined
afterEach(async () => {
  await m?.unmount()
  m = undefined
  window.location.hash = ''
})

const EMAIL = 'ann@example.org'
const gamma = { id: '01TNGAMMA', slug: 'gamma', name: 'Gamma Labs' }
type Invite = NonNullable<FixtureOptions['invite']>

const routes = (
  <Routes>
    <Route path="/invite" element={<InvitePage />} />
    <Route path="*" element={<div data-testid="elsewhere">elsewhere</div>} />
  </Routes>
)
const text = () => document.body.textContent ?? ''
const $ = (selector: string) => document.querySelector<HTMLElement>(selector)
const button = (label: string) =>
  [...document.querySelectorAll<HTMLElement>('button, a[data-slot="button"]')].find((b) => b.textContent === label)
const sent = (path: string) => m!.requests.filter((r) => r.url === path)
const bodyOf = (path: string) => JSON.parse(sent(path).at(-1)!.body!)
const codeField = () => $('input[autocomplete="one-time-code"]') as HTMLInputElement

async function open(invite: Partial<Invite>, signIn = false) {
  window.location.hash = '#inv-mail'
  m = await mount(routes, {
    signIn,
    entries: ['/invite'],
    fixtures: {
      mode: 'accounts',
      invite: { token: 'inv-mail', role: 'member', tenant: gamma, fill: { name: '', email: EMAIL }, ...invite },
    },
  })
}
const form = () => settle(() => $('form input[autocomplete="name"]') !== null, 'the form')
async function fill() {
  const pw = [...document.querySelectorAll<HTMLInputElement>('input[type="password"]')]
  await type(pw[0], 'a-long-password')
  await type(pw[1], 'a-long-password')
  await click($('form button[type="submit"]'))
}
async function toCode() {
  await settle(() => button(ts.inviteAddress.send) !== undefined, 'the button that sends the code')
  await click(button(ts.inviteAddress.send))
  await settle(() => codeField() !== null, 'the code step')
}

describe('a mailed link that proves the address', () => {
  it('shows the form at once, and makes an account with the address verified', async () => {
    await open({ proof: 'done' })
    await form()
    expect(text()).toContain(tu.invite.email(EMAIL))
    expect(sent('/api/invites/code/begin')).toHaveLength(0)
    await fill()
    await settle(() => $('[data-testid="elsewhere"]') !== null, 'signed in')
    expect(m!.fx.data.auth.users.at(-1)).toMatchObject({ email: EMAIL, emailVerified: true })
  })

  it('asks to sign in when an account has the address, and offers no form', async () => {
    await open({ proof: 'done', account: 'exists' })
    await settle(() => $('[data-slot="invite-exists"]') !== null, 'the answer')
    expect(text()).toContain(ts.inviteAddress.exists(EMAIL))
    expect(button(torg.accept.signIn)).toBeDefined()
    expect($('form')).toBeNull()
  })

  it('says whom to contact when the account is in the recycle bin', async () => {
    await open({ proof: 'done', account: 'deleted' })
    await settle(() => $('[data-slot="invite-deleted"]') !== null, 'the answer')
    expect(text()).toContain(ts.inviteAddress.deleted(EMAIL))
    expect($('form')).toBeNull()
    expect(button(torg.accept.signIn)).toBeUndefined()
  })
})

describe('any other link with an address', () => {
  it('sends a code only when asked, and looks the same whoever holds the address', async () => {
    const seen: string[] = []
    for (const account of ['none', 'exists', 'deleted'] as const) {
      await open({ proof: 'code', account })
      await settle(() => button(ts.inviteAddress.send) !== undefined, 'the button')
      expect(sent('/api/invites/code/begin')).toHaveLength(0)
      expect($('form input[type="password"]')).toBeNull()
      const first = $('[data-slot="auth-card"]')!.textContent!
      await click(button(ts.inviteAddress.send))
      await settle(() => codeField() !== null, 'the code step')
      seen.push(first + $('[data-slot="auth-card"]')!.textContent)
      expect(text()).not.toContain(ts.inviteAddress.exists(EMAIL))
      expect(button(ts.emailCode.other)).toBeUndefined()
      await m!.unmount()
    }
    expect(new Set(seen).size).toBe(1)
  })

  it('keeps the step after a wrong code, then goes on with the token the right one gives', async () => {
    await open({ proof: 'code' })
    await toCode()
    await type(codeField(), '000000')
    await settle(() => $('[role="alert"]') !== null && codeField().value === '', 'refused')
    await type(codeField(), EMAIL_CODE)
    await form()
    await fill()
    await settle(() => $('[data-testid="elsewhere"]') !== null, 'signed in')
    const token = bodyOf('/api/invites/accept').token
    expect(token).not.toBe('inv-mail')
    expect(m!.fx.data.auth.users.at(-1)).toMatchObject({ email: EMAIL, emailVerified: true })
  })

  it('says after the code that an account exists, or that it is in the recycle bin', async () => {
    for (const [account, words] of [
      ['exists', ts.inviteAddress.exists(EMAIL)],
      ['deleted', ts.inviteAddress.deleted(EMAIL)],
    ] as const) {
      await open({ proof: 'code', account })
      await toCode()
      await type(codeField(), EMAIL_CODE)
      await settle(() => $(`[data-slot="invite-${account}"]`) !== null, account)
      expect(text()).toContain(words)
      expect($('form')).toBeNull()
      await m!.unmount()
    }
  })

  it('reads the link again when the token of the code has run out, and asks for a code again', async () => {
    await open({ proof: 'code' })
    await toCode()
    await type(codeField(), EMAIL_CODE)
    await form()
    m!.fx.data.auth.inviteProved.length = 0
    await fill()
    await settle(() => button(ts.inviteAddress.send) !== undefined, 'the code step again')
    expect(text()).toContain(ts.inviteAddress.expired)
    expect(text()).not.toContain(t.invite.invalid)
    expect(bodyOf('/api/invites/check').token).toBe('inv-mail')
  })

  it('returns to the code step when the server wants the code', async () => {
    await open({ proof: 'done' })
    await form()
    m!.fx.data.auth.invite!.proof = 'code'
    await fill()
    await settle(() => button(ts.inviteAddress.send) !== undefined, 'the code step')
  })

  it('says only "try again later" at a limit', async () => {
    await open({ proof: 'code' })
    await settle(() => button(ts.inviteAddress.send) !== undefined, 'the button')
    m!.fx.fail('POST', '/api/invites/code/begin', 429, { code: 'rate_limited' }, { headers: { 'Retry-After': '900' } })
    await click(button(ts.inviteAddress.send))
    await settle(() => text().includes(ts.login.rateLimited), 'the limit')
    expect(text()).not.toContain('900')
    expect(codeField()).toBeNull()
  })

  it('takes a code that was mailed before the page was opened again, at a limit or without asking for another', async () => {
    for (const limited of [true, false]) {
      await open({ proof: 'code' })
      m!.fx.data.auth.inviteCode = { tries: 0, expires: Date.now() + 10 * 60_000 }
      await settle(() => button(ts.inviteAddress.haveCode) !== undefined, 'the way to enter a code')
      if (limited) {
        m!.fx.fail('POST', '/api/invites/code/begin', 429, { code: 'rate_limited' })
        await click(button(ts.inviteAddress.send))
        await settle(() => text().includes(ts.login.rateLimited), 'the limit')
      }
      await click(button(ts.inviteAddress.haveCode))
      await settle(() => codeField() !== null, 'the code step')
      // This page sent none: it does not say that it did.
      expect(text()).toContain(ts.inviteAddress.enter(EMAIL))
      expect(text()).not.toContain(ts.emailCode.sent(EMAIL))
      await type(codeField(), EMAIL_CODE)
      await form()
      expect(sent('/api/invites/code/begin')).toHaveLength(limited ? 1 : 0)
      await m!.unmount()
    }
  })

  it('offers a signed-in person their own account first, and the code step behind "use another account"', async () => {
    await open({ proof: 'code' }, true)
    await settle(() => $('[data-slot="invite-accept-account"]') !== null, 'the offer')
    await click(button(torg.accept.other))
    await settle(() => button(ts.inviteAddress.send) !== undefined, 'the code step')
  })
})

describe('with mail off', () => {
  it('offers signing in and the form together, and makes an account without the address', async () => {
    await open({ proof: 'off' })
    await form()
    expect(button(torg.accept.signIn)).toBeDefined()
    expect(text()).toContain(ts.inviteAddress.off(EMAIL))
    expect(sent('/api/invites/code/begin')).toHaveLength(0)
    await fill()
    await settle(() => $('[data-slot="account-made"]') !== null, 'the username')
    expect(m!.fx.data.auth.users.at(-1)).toMatchObject({ email: '', emailVerified: false })
  })
})
