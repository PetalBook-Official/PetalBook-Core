// How an app gets its sign-in (docs/api.md, "Sign-in for the apps"): it begins an attempt and gets a secret, the
// person signs in on the page's own routes, whose requests the app sends with the secret, and `finish` turns the session
// that makes into the sign-in of a device. From that the app makes the session of its page. Unlike the rest of the
// fixtures this refuses as the server does, so that a phone's app can be tried against the mock.
//
// A session is a cookie here only for an app: the fixture has one person signed in, whoever asks. Not here: the sheet of
// a provider (/oauth/authorize, /api/app/signin/code and /apple), as the fixture has no provider to go to.

import type { AppAttemptRec, AppDeviceRec, AppSignInRec, FixtureData } from '../data/model.ts'
import { membershipsOf } from '../places.ts'
import { newId, Refusal, reply, rfc3339, type Ctx, type Reply, type Route } from '../kit.ts'
import { termsDue } from './terms.ts'

const SIGN_IN_FOR = 30 * 60_000
const BEGINS_A_MINUTE = 30
const FINISHES = 10
const FINISH_REPEAT = 60_000
const DEVICES = 20
const ACCESS_SECONDS = 10 * 60

const SYSTEMS: Record<string, string[]> = {
  desktop: ['windows', 'macos', 'linux'],
  ios: ['ios'],
  android: ['android'],
}
const NAMES: Record<string, string> = {
  windows: 'Windows computer',
  macos: 'Mac',
  linux: 'Linux computer',
  ios: 'iPhone or iPad',
  android: 'Android device',
}

// The routes that make a session of a person who was nobody before.
const MAKES = new Set([
  '/api/setup',
  '/api/login',
  '/api/register/confirm',
  '/api/invites/accept',
  '/api/auth/passkey/finish',
  '/api/auth/email/finish',
  '/api/auth/email/signup',
])

const appOf = (d: FixtureData): AppSignInRec =>
  (d.auth.app ??= { attempts: {}, begins: [], devices: [], sessions: {}, lifetime: SIGN_IN_FOR })

const expired = () => new Refusal(409, 'signin_expired', 'This sign-in took too long, or has ended. Start again.')
const nobody = () => new Refusal(401, 'unauthenticated', 'Sign in to continue.')

const cookieOf = (h: Headers | null) => /(?:^|;\s*)petalbook_session=([^;]+)/.exec(h?.get('cookie') ?? '')?.[1]
const cookie = (value: string, seconds?: number) => ({
  'Cache-Control': 'no-store',
  'Set-Cookie': `petalbook_session=${value}; Path=/; HttpOnly; SameSite=Lax${seconds === undefined ? '' : `; Max-Age=${seconds}`}`,
})
const attemptOf = (d: FixtureData, h: Headers | null, now: number): AppAttemptRec | undefined => {
  const a = d.auth.app?.attempts[h?.get('petalbook-signin') ?? '']
  return a && now <= a.expires ? a : undefined
}

function refusesApps(d: FixtureData, client: string): boolean {
  const site = (key: string) => d.admin.settings.find((s) => s.key === key)?.site.value
  const platforms = site('apps.platforms')
  return (
    site('apps.access') === 'refuse' ||
    (Array.isArray(platforms) && !platforms.includes('*') && !platforms.includes(client))
  )
}
const refused = () =>
  new Refusal(
    403,
    'app_refused',
    'This server does not allow the PetalBook app on this device. Ask its administrators.',
  )

// What is wrong with a token is the app's to hear: these codes are none of the page's (`ErrorCode`).
const ofToken = (status: number, code: string, message: string) => new Refusal(status, code as 'invalid', message)

// The device whose access token the request carries, or none where it carries no credential.
export function deviceOf(c: Ctx): AppDeviceRec | null {
  const token = /^Bearer (.+)$/.exec(c.headers?.get('authorization') ?? '')?.[1]
  if (!token) return null
  const device = c.data.auth.app?.devices.find((d) => d.access === token)
  if (!device) throw ofToken(401, 'token_invalid', 'This is not a token this server issued.')
  if (c.now() >= device.accessUntil) throw ofToken(401, 'token_expired', 'This access token has expired.')
  return device
}

function renew(d: FixtureData, device: AppDeviceRec, now: number) {
  device.access = newId(d, 'pba_')
  device.accessUntil = now + ACCESS_SECONDS * 1000
  device.refresh = newId(d, 'pbr_')
  return {
    access_token: device.access,
    token_type: 'Bearer',
    expires_in: ACCESS_SECONDS,
    refresh_token: device.refresh,
  }
}

// Before a route: the refusal of a secret that is none, or too old. In the page of an app where somebody is signed in, a
// route that makes a session needs a good one, and on every other route a bad one is ignored.
export function signInRefusal(d: FixtureData, method: string, path: string, h: Headers | null, now: number) {
  const makes = method === 'POST' && MAKES.has(path)
  const secret = h?.get('petalbook-signin')
  if (path.startsWith('/api/app/') || attemptOf(d, h, now)) return null
  const inApp = d.auth.app?.sessions[cookieOf(h) ?? ''] === 'app'
  return (secret ? makes || !inApp : makes && inApp) ? expired() : null
}

// After a route: a session that was made with the secret is that of a sign-in, and the app is given its cookie.
export function afterSignIn(
  d: FixtureData,
  method: string,
  path: string,
  h: Headers | null,
  now: number,
  answer: Reply,
): Reply {
  if (method !== 'POST' || answer.status >= 300) return answer
  const made = MAKES.has(path) && typeof answer.body === 'object' && answer.body !== null && 'user' in answer.body
  const { app } = d.auth
  if (!app || !(made || path === '/api/logout')) return answer
  delete app.sessions[cookieOf(h) ?? '']
  const attempt = made ? attemptOf(d, h, now) : undefined
  d.auth.client = attempt && 'signin'
  if (!attempt) return answer
  attempt.session = newId(d, 'ses')
  app.sessions[attempt.session] = 'signin'
  return { ...answer, headers: { ...answer.headers, ...cookie(attempt.session) } }
}

export const appSignInRoutes: Route[] = [
  [
    'POST',
    '/api/app/signin',
    (c) => {
      const { data: d, body } = c
      if (d.auth.mode !== 'accounts' || !d.auth.publicUrl)
        throw new Refusal(404, 'not_found', 'This server has no public address, so apps cannot sign in to it.')
      const app = appOf(d)
      const now = c.now()
      const device = deviceOf(c)
      app.begins = app.begins.filter((at) => at > now - 60_000)
      if (app.begins.length >= BEGINS_A_MINUTE)
        return reply(
          429,
          { error: 'rate_limited', message: 'Too many requests. Try again later.' },
          { 'Retry-After': '2' },
        )
      app.begins.push(now)
      const { client, os, device: was = '' } = body
      if (!SYSTEMS[client]?.includes(os) || (was !== '' && !/^[A-Za-z0-9_-]{1,64}$/.test(was)))
        throw new Refusal(400, 'invalid', 'Say which app it is (desktop, ios or android) and on which system.')
      if (refusesApps(d, client)) throw refused()
      const { tenant = '', link = '' } = body
      if (!device && (tenant || link)) throw nobody()
      if (device && device.client !== client)
        throw ofToken(403, 'token_scope', 'Begin with the credential of the app itself.')
      // The one ticket the fixture gives (routes/account.ts, routes/reverify.ts).
      if (link && (link !== 'ticket-1' || tenant)) throw expired()
      if (
        tenant &&
        !membershipsOf(d, device!.user).some((m) => m.state === 'active' && (m.id === tenant || m.slug === tenant))
      )
        throw new Refusal(404, 'not_found', 'There is no such organization.')
      const name = [...String(body.deviceName ?? '').trim()].slice(0, 80).join('').trim()
      const secret = newId(d, 'pbs_')
      const attempt = newId(d, 'att')
      const expires = now + app.lifetime
      app.attempts[secret] = {
        client,
        os,
        name: name || NAMES[os],
        was: device?.id ?? was,
        expires,
        ...(device ? { who: device.user } : {}),
        proves: !!(tenant || link),
        finishes: 0,
      }
      return reply(200, { secret, attempt, expires: rfc3339(expires) }, { 'Cache-Control': 'no-store' })
    },
  ],
  [
    'POST',
    '/api/app/signin/finish',
    (c) => {
      const { data: d } = c
      const now = c.now()
      const a = attemptOf(d, c.headers, now)
      if (!a) throw expired()
      const session = cookieOf(c.headers)
      if (!session) throw nobody()
      const app = appOf(d)
      const mine = a.session === session
      if (a.answer) {
        if (mine && now - a.answer.at <= FINISH_REPEAT) return a.answer.body
        throw expired()
      }
      if (a.proves) throw expired()
      if (++a.finishes > FINISHES)
        return reply(
          429,
          { error: 'rate_limited', message: 'Too many requests. Try again later.' },
          { 'Retry-After': String(Math.ceil((a.expires - now) / 1000)) },
        )
      const user = d.auth.signedIn
      if (!user || !app.sessions[session]) throw nobody()
      if (!mine) throw new Refusal(403, 'forbidden', 'This session was not made in this sign-in.')
      if (a.who && a.who !== user)
        throw new Refusal(403, 'forbidden', 'Sign in with the account that is signed in on this device.')
      const unfinished = (needs: string, more = {}) =>
        new Refusal(409, 'signin_unfinished', 'Finish signing in first.', { needs, ...more })
      if (d.auth.hold) throw unfinished(d.auth.hold)
      const due = termsDue(d, user, 'site')
      if (due) throw unfinished('terms', due)
      if (refusesApps(d, a.client)) throw refused()
      const own = app.devices.filter((x) => x.user === user)
      let device = own.find((x) => x.id === a.was)
      if (!device) {
        if (own.length >= DEVICES)
          throw new Refusal(409, 'device_limit', 'You are signed in on too many devices. Sign out of one first.')
        device = { id: newId(d, 'dev'), name: '', user, client: a.client, access: '', accessUntil: 0, refresh: '' }
        app.devices.push(device)
      }
      Object.assign(device, { name: a.name, client: a.client })
      const body = { device: { id: device.id, name: device.name }, ...renew(d, device, now) }
      a.answer = { at: now, body }
      // The session of the sign-in has ended.
      delete app.sessions[session]
      d.auth.signedIn = null
      d.auth.client = undefined
      return reply(200, body, cookie('', 0))
    },
  ],
  [
    'POST',
    '/api/app/session',
    (c) => {
      const device = deviceOf(c)
      if (!device) throw nobody()
      const { data: d } = c
      if (refusesApps(d, device.client)) throw refused()
      const session = newId(d, 'ses')
      appOf(d).sessions[session] = 'app'
      Object.assign(d.auth, { signedIn: device.user, client: 'app', ended: undefined, scoped: undefined })
      return reply(204, undefined, cookie(session, 86_400))
    },
  ],
  // What the app does with its refresh token: a new pair, and the end of the sign-in.
  [
    'POST',
    '/oauth/token',
    (c) => {
      const form = formOf(c)
      const device = c.data.auth.app?.devices.find((x) => x.refresh === form.get('refresh_token'))
      if (form.get('grant_type') !== 'refresh_token' || !device) return reply(400, { error: 'invalid_grant' })
      return reply(200, renew(c.data, device, c.now()), { 'Cache-Control': 'no-store' })
    },
  ],
  [
    'POST',
    '/oauth/revoke',
    (c) => {
      const { app } = c.data.auth
      if (app) app.devices = app.devices.filter((x) => x.refresh !== formOf(c).get('token'))
      return reply(200, {})
    },
  ],
]
const formOf = (c: Ctx) => new URLSearchParams(new TextDecoder().decode(c.raw))
