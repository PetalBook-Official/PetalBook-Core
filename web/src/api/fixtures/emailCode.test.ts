import { describe, expect, it } from 'vitest'
import { MOCK_ADMIN } from './data/people.ts'
import { EMAIL_CODE } from './routes/auth.ts'
import { createFixtureServer } from './server.ts'

// The demo administrator's address (data/people.ts).
const ADMIN_EMAIL = 'admin@example.test'

// The fixture's sign-in with a mailed code (docs/api.md, "Signing in with a mailed code"): the same answer for every
// address, a code that signs in the account holding the address, and a sign-up where registration takes it.

describe('the fixture server, signing in with a mailed code', () => {
  it('answers the same for every address and mails only where the server would', () => {
    const fx = createFixtureServer({ mode: 'accounts' })
    expect(fx.call('GET', '/api/auth/providers').body).toMatchObject({ emailCode: true })
    const known = fx.call('POST', '/api/auth/email/begin', { email: ADMIN_EMAIL })
    const unknown = fx.call('POST', '/api/auth/email/begin', { email: 'nobody@example.org' })
    expect(known.status).toBe(202)
    expect(unknown.status).toBe(202)
    expect(Object.keys(known.body as object)).toEqual(Object.keys(unknown.body as object))
    // Registration is closed: only the account's address is sent a code.
    expect(fx.sent.mail.map((m) => [m.to, m.kind])).toEqual([[ADMIN_EMAIL, 'signin_code']])
    expect(fx.call('POST', '/api/auth/email/begin', { email: 'not an address' }).status).toBe(400)
  })

  it('signs in with the right code once, and refuses a wrong one the same as none', () => {
    const fx = createFixtureServer({ mode: 'accounts' })
    fx.call('POST', '/api/auth/email/begin', { email: ADMIN_EMAIL })
    const wrong = fx.call('POST', '/api/auth/email/finish', { email: ADMIN_EMAIL, code: '000000' })
    expect(wrong.status).toBe(401)
    expect(wrong.body).toMatchObject({ error: 'email_code_failed' })
    const ok = fx.call('POST', '/api/auth/email/finish', { email: ADMIN_EMAIL, code: ` ${EMAIL_CODE} ` })
    expect(ok.status).toBe(200)
    expect(ok.body).toMatchObject({ user: { username: MOCK_ADMIN.username }, hold: null })
    // Used up.
    expect(fx.call('POST', '/api/auth/email/finish', { email: ADMIN_EMAIL, code: EMAIL_CODE }).status).toBe(401)
  })

  it('opens a sign-up for an address no account has where registration is open', () => {
    const fx = createFixtureServer({ mode: 'accounts', data: (d) => void (d.auth.register = true) })
    fx.call('POST', '/api/auth/email/begin', { email: 'New.Person@example.org' })
    expect(fx.sent.mail.at(-1)).toMatchObject({ to: 'new.person@example.org', kind: 'signup_code' })
    const r = fx.call('POST', '/api/auth/email/finish', { email: 'new.person@example.org', code: EMAIL_CODE })
    expect(r.status).toBe(200)
    const { signup } = r.body as { signup: { ticket: string; email: string; org: string } }
    // The sign-up is for the address as it was asked for.
    expect(signup).toMatchObject({ email: 'New.Person@example.org', org: '' })
    const made = fx.call('POST', '/api/auth/email/signup', { ticket: signup.ticket, acceptTerms: true })
    expect(made.status).toBe(201)
    expect(made.body).toMatchObject({ user: { username: 'user-10000', emailVerified: true } })
    expect(fx.call('POST', '/api/auth/email/signup', { ticket: signup.ticket, acceptTerms: true }).body).toMatchObject({
      error: 'signup_expired',
    })
  })

  it('is refused where the setting is off', () => {
    const fx = createFixtureServer({ mode: 'accounts', data: (d) => void (d.auth.emailCode = false) })
    expect(fx.call('GET', '/api/auth/providers').body).toMatchObject({ emailCode: false })
    expect(fx.call('POST', '/api/auth/email/begin', { email: ADMIN_EMAIL }).body).toMatchObject({
      error: 'email_code_off',
    })
  })
})
