// @vitest-environment jsdom
// The session of an app's page (docs/api.md, "The sign-in of an app"): the app makes it again when it ends, and what
// was asked meanwhile goes on.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { badWire } from '@/testing/badWire'
import { apiErrorText } from '@/i18n/apiErrors'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { ours } from '@/testing/ours'
import {
  api as accountApi,
  isSignedOut,
  markSignedIn,
  onOtherPerson,
  rememberUser,
  spaceApi,
  watchAccount,
  type ApiError,
} from './client'
import { DEMO_MEMBER, MOCK_ADMIN } from './fixtures/data/people'
import { fixtureFetch } from './fixtures/fetch'
import { createFixtureServer, type FixtureServer } from './fixtures/server'

const real = globalThis.fetch
let fx: FixtureServer
let net: ReturnType<typeof badWire>
let shell: FakeShell
let renew: () => unknown
// The answers of the server wait for it.
let hold: Promise<void> | undefined
const me = () => fx.data.auth.users.find((u) => u.username === MOCK_ADMIN.username)!.id
const named = (name: string) => shell.calls.filter((c) => c.name === name)
let api: ReturnType<typeof spaceApi>

beforeEach(async () => {
  localStorage.clear()
  markSignedIn()
  fx = createFixtureServer({ mode: 'accounts', signedIn: true })
  const served = fixtureFetch(fx)
  // As the server does, and the fixture does not: nothing but a sign-in without a session.
  net = badWire(async (input, init) => {
    const nobody = fx.data.auth.signedIn === null && !/\/api\/(session|login|logout|ping)/.test(String(input))
    await hold
    return nobody ? ours(JSON.stringify({ error: 'unauthenticated' }), { status: 401 }) : served(input, init)
  })
  globalThis.fetch = net.wire
  renew = () => {
    fx.data.auth.signedIn = me()
    return { result: 'ok' }
  }
  shell = installFakeShell({
    platform: 'ios',
    calls: ['account.renew', 'account.signIn', 'account.signOut'],
    events: ['account.changed'],
    answers: { 'account.renew': () => renew(), 'account.signIn': { result: 'ok' }, 'account.signOut': {} },
  })
  const s = await accountApi.session()
  expect(s.user).not.toBeNull()
  api = spaceApi((await accountApi.spaces()).spaces[0].id)
  net.asked.length = 0
})
afterEach(() => {
  shell.remove()
  globalThis.fetch = real
  rememberUser(null)
  markSignedIn()
})

describe('a session that ended', () => {
  it('is made again once for all who ask, and each is answered', async () => {
    fx.data.auth.signedIn = null
    const all = await Promise.all([api.listPages({}), api.listPages({ limit: 5 }), accountApi.spaces()])
    expect(all).toHaveLength(3)
    expect(named('account.renew')).toHaveLength(1)
    expect(isSignedOut()).toBe(false)
  })

  it('one that was refused late does not have it made once more', async () => {
    fx.data.auth.signedIn = null
    let letGo = () => {}
    hold = new Promise<void>((done) => (letGo = done))
    const slow = accountApi.spaces()
    await expect.poll(() => net.asked.length).toBe(1)
    hold = undefined
    await accountApi.account()
    letGo()
    await slow
    expect(named('account.renew')).toHaveLength(1)
  })

  it('a write goes out again as the same one', async () => {
    fx.data.auth.signedIn = null
    await accountApi.updateAccount({ name: 'New name' })
    const sent = net.asked.filter((a) => a.method === 'PATCH')
    expect(sent).toHaveLength(2)
    expect(sent[0].id).toBeTruthy()
    expect(sent[1]).toEqual(sent[0])
  })

  it('a session that ends again at once is not made for ever', async () => {
    fx.data.auth.signedIn = null
    renew = () => ({ result: 'ok' })
    await expect(accountApi.spaces()).rejects.toMatchObject({ status: 401 })
    expect(named('account.renew')).toHaveLength(1)
    expect(isSignedOut()).toBe(true)
  })

  it('without a connection nobody is signed out: the request did not get through', async () => {
    fx.data.auth.signedIn = null
    for (const answer of [() => ({ result: 'offline' }), () => Promise.reject({ code: 'failed' }), () => undefined]) {
      renew = answer
      await expect(accountApi.spaces()).rejects.toMatchObject({ code: 'network', lost: 'read' })
      await expect(accountApi.updateAccount({ name: 'x' })).rejects.toMatchObject({ code: 'network', lost: 'notSent' })
      await expect(accountApi.session()).rejects.toMatchObject({ code: 'network' })
    }
    expect(isSignedOut()).toBe(false)
  })

  it('only the word that the app itself is signed out signs out', async () => {
    fx.endSession('expired')
    renew = () => ({ result: 'ended' })
    await expect(accountApi.spaces()).rejects.toMatchObject({ status: 401 })
    expect(isSignedOut()).toBe(true)
  })

  it('the first read of the session makes it as well', async () => {
    fx.data.auth.signedIn = null
    expect((await accountApi.session()).user?.id).toBe(me())
  })
})

describe('what makes a session', () => {
  it('waits for the app to begin a sign-in, and begins another when the server knows that one no more', async () => {
    rememberUser(null)
    fx.data.auth.signedIn = null
    fx.fail('POST', '/api/login', 409, { code: 'signin_expired' }, { times: 1 })
    await accountApi.login({ identifier: MOCK_ADMIN.username, password: MOCK_ADMIN.password })
    expect(named('account.signIn').map((c) => c.payload)).toEqual([{}, { again: true }])
  })

  it.each([['app_refused'], [undefined]])('stops where the server takes no app (%s), and says so', async (code) => {
    rememberUser(null)
    fx.data.auth.signedIn = null
    shell.remove()
    shell = installFakeShell({
      platform: 'ios',
      calls: ['account.signIn'],
      answers: { 'account.signIn': { result: 'refused', code } },
    })
    const e = await accountApi
      .login({ identifier: MOCK_ADMIN.username, password: MOCK_ADMIN.password })
      .catch((err: unknown) => err)
    expect(e).toMatchObject({ status: 403, code: 'app_refused', message: apiErrorText('app_refused', {}) })
    expect(net.asked.filter((r) => r.method === 'POST')).toHaveLength(0)
  })

  it('a step before it goes out again too when the server knows the sign-in no more, once', async () => {
    fx.fail('POST', '/api/auth/email/begin', 409, { code: 'signin_expired' }, { times: 1 })
    await accountApi
      .emailCodeBegin({ email: 'somebody@example.com' })
      .catch((e: ApiError) => expect(e.code).not.toBe('signin_expired'))
    expect(named('account.signIn').map((c) => c.payload)).toEqual([{ again: true }])
    fx.fail('POST', '/api/auth/email/begin', 409, { code: 'signin_expired' }, { times: 5 })
    await expect(accountApi.emailCodeBegin({ email: 'somebody@example.com' })).rejects.toMatchObject({
      code: 'signin_expired',
    })
    expect(named('account.signIn')).toHaveLength(2)
  })

  // An invitation, or a link that confirms an account, may be opened where somebody is signed in: without a sign-in of
  // the app the new person would have a browser's session in it.
  it.each([
    ['an invitation', () => accountApi.acceptInvite({ token: 'invite', password: 'a long password' })],
    ['a confirmed registration', () => accountApi.registerConfirm('token')],
  ])('waits for the app too while somebody is signed in: %s', async (_, make) => {
    let asked: number | undefined
    shell.remove()
    shell = installFakeShell({
      platform: 'ios',
      calls: ['account.renew', 'account.signIn', 'account.signOut'],
      answers: {
        'account.signIn': () => {
          asked = net.asked.length
          return { result: 'ok' }
        },
      },
    })
    await make().catch(() => undefined)
    expect(named('account.signIn').map((c) => c.payload)).toEqual([{}])
    expect(asked).toBe(0)
    expect(net.asked.filter((r) => r.method === 'POST')).toHaveLength(1)
  })
})

it('signing out is the app’s to do', async () => {
  expect(await accountApi.logout(false)).toBeNull()
  expect(named('account.signOut')).toHaveLength(1)
  expect(net.asked).toEqual([])
})

it('another person in the app: the page starts over as theirs', async () => {
  const seen: (string | undefined)[] = []
  const off = [watchAccount(), onOtherPerson((s) => seen.push(s.user?.id))]
  const other = fx.data.auth.users.find((u) => u.id !== me()) ?? DEMO_MEMBER
  if (!fx.data.auth.users.includes(other)) fx.data.auth.users.push(other)
  fx.data.auth.signedIn = other.id
  shell.emit('account.changed', { user: other.id })
  await expect.poll(() => seen).toEqual([other.id])
  off.forEach((fn) => fn())
})
