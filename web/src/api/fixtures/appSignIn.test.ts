import { afterEach, describe, expect, it } from 'vitest'
import type { FixtureOptions } from './data/model'
import { createFixtureServer } from './server'

// The sign-in of an app against the dev mock (routes/appSignIn.ts), as the apps of the phones do it.

const DEV_MOCK = '../../../dev/mock.ts'
const { optionsFromEnv } = (await import(/* @vite-ignore */ DEV_MOCK)) as { optionsFromEnv: () => FixtureOptions }
declare const process: { env: Record<string, string | undefined> }

afterEach(() => {
  delete process.env.MOCK_APP_SIGNIN
})

const PHONE = { client: 'ios', os: 'ios', deviceName: 'My phone' }

// An app: it keeps the cookie, and sends the secret with the requests of its page while a sign-in is open.
function app(how?: string) {
  Object.assign(process.env, { MOCK_MODE: 'accounts', ...(how ? { MOCK_APP_SIGNIN: how } : {}) })
  const fx = createFixtureServer(optionsFromEnv())
  fx.data.auth.signedIn = null
  const person = fx.data.auth.users[0]
  const state = { fx, person, secret: '', cookie: '' }
  const send = (method: string, path: string, body?: object, more: Record<string, string> = {}) => {
    const form = body instanceof URLSearchParams
    const headers = new Headers({
      ...(state.secret ? { 'PetalBook-Signin': state.secret } : {}),
      ...(state.cookie ? { Cookie: `petalbook_session=${state.cookie}` } : {}),
      'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json',
      ...more,
    })
    const text = form ? body.toString() : body && JSON.stringify(body)
    const out = fx.handle(method, path, text, headers, new TextEncoder().encode(text ?? ''))
    const set = /petalbook_session=([^;]*)/.exec(out.headers?.['Set-Cookie'] ?? '')
    if (set) state.cookie = set[1]
    return { status: out.status, headers: out.headers, body: out.body as Record<string, any> }
  }
  const begin = (body: object = PHONE, more?: Record<string, string>) => {
    const out = send('POST', '/api/app/signin', body, more)
    if (out.status === 200) state.secret = out.body.secret
    return out
  }
  const login = () => send('POST', '/api/login', { identifier: person.username, password: 'x' })
  const finish = () => send('POST', '/api/app/signin/finish')
  return Object.assign(state, { send, begin, login, finish })
}
const said = (out: { status: number; body: Record<string, any> }) => [out.status, out.body?.error]

describe("an app's sign-in", () => {
  it('goes from the first request to the session of the page', () => {
    const a = app()
    const begun = a.begin()
    expect(begun.status).toBe(200)
    expect(begun.body).toEqual({
      secret: expect.stringMatching(/^pbs_/),
      attempt: expect.any(String),
      expires: expect.any(String),
    })
    expect(begun.headers).toMatchObject({ 'Cache-Control': 'no-store' })

    expect(a.login().status).toBe(200)
    expect(a.send('GET', '/api/session').body.client).toBe('signin')

    const done = a.finish()
    expect(done.status).toBe(200)
    expect(done.body).toMatchObject({ device: { name: 'My phone' }, token_type: 'Bearer', expires_in: 600 })
    a.secret = ''
    a.cookie = ''

    const bearer = { Authorization: `Bearer ${done.body.access_token}` }
    const whose = a.send('GET', '/api/session', undefined, bearer).body
    expect(whose.user.id).toBe(a.person.id)
    expect(whose.client).toBeUndefined()
    expect(said(a.send('GET', '/api/session', undefined, { Authorization: 'Bearer none' }))).toEqual([
      401,
      'token_invalid',
    ])
    expect(a.send('POST', '/api/app/session', undefined, bearer).status).toBe(204)
    expect(a.cookie).not.toBe('')
    expect(a.send('GET', '/api/session').body).toMatchObject({ client: 'app', user: { id: a.person.id } })

    const form = new URLSearchParams({ grant_type: 'refresh_token', refresh_token: done.body.refresh_token })
    const renewed = a.send('POST', '/oauth/token', form)
    expect(renewed.status).toBe(200)
    expect(renewed.body.refresh_token).not.toBe(done.body.refresh_token)
  })

  it('says the same again when the answer of the end was lost', () => {
    const a = app()
    a.begin()
    a.login()
    const session = a.cookie
    const first = a.finish()
    a.cookie = session
    expect(a.finish().body).toEqual(first.body)
  })

  it('refuses an app it does not know, one the server keeps out, and a server without an address', () => {
    expect(said(app().begin({ client: 'ios', os: 'windows' }))).toEqual([400, 'invalid'])
    expect(said(app().begin({ ...PHONE, device: 'no id' }))).toEqual([400, 'invalid'])
    expect(said(app('refused').begin())).toEqual([403, 'app_refused'])
    expect(said(app('no-address').begin())).toEqual([404, 'not_found'])
  })

  it('refuses too many in a minute', () => {
    const a = app()
    for (let i = 0; i < 30; i++) expect(a.begin().status).toBe(200)
    const out = a.begin()
    expect(said(out)).toEqual([429, 'rate_limited'])
    expect(out.headers?.['Retry-After']).toBeTruthy()
  })

  it('refuses a secret that has ended, and one it never gave', () => {
    const late = app('expired')
    expect(late.begin().status).toBe(200)
    expect(said(late.login())).toEqual([409, 'signin_expired'])
    const a = app()
    a.secret = 'pbs_none'
    expect(said(a.login())).toEqual([409, 'signin_expired'])
    expect(said(a.finish())).toEqual([409, 'signin_expired'])
  })

  it('does not end before somebody has signed in, or while something is still needed', () => {
    const a = app()
    a.begin()
    expect(said(a.finish())).toEqual([401, 'unauthenticated'])
    a.login()
    a.fx.data.auth.hold = 'password'
    const out = a.finish()
    expect(said(out)).toEqual([409, 'signin_unfinished'])
    expect(out.body.needs).toBe('password')
    a.fx.data.auth.hold = null
    expect(a.finish().status).toBe(200)
  })

  it('leaves the sign-in of a browser as it is', () => {
    const a = app()
    expect(a.login().status).toBe(200)
    expect(a.cookie).toBe('')
    expect(a.send('GET', '/api/session').body.client).toBeUndefined()
  })
})
