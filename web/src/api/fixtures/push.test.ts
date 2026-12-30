import { describe, expect, it } from 'vitest'
import { createFixtureServer, type FixtureServer } from './server'

// The fixture's push (docs/api.md, "Push"): the choices and their defaults, one address for each device, and that no key
// is ever answered.

type R = { status: number; body: any }
const KEY = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'
const AUTH = 'BTBZMqHH6r4Tts7J_aSIgg'
const PEM = '-----BEGIN PRIVATE KEY-----\nmade up\n-----END PRIVATE KEY-----\n'
const APNS = { keyId: 'ABCDE12345', teamId: 'TEAM123456', topic: 'app.example.ios' }
const FCM = {
  account: JSON.stringify({ type: 'service_account', project_id: 'p', client_email: 'a@p.test', private_key: PEM }),
}

const server = (mode: 'accounts' | 'single' = 'accounts') =>
  createFixtureServer({ mode, signedIn: true, empty: true, now: () => Date.parse('2026-12-30T08:00:00Z') })
const call = (fx: FixtureServer, method: string, path: string, body?: unknown, token?: string) =>
  fx.handle(
    method,
    path,
    body === undefined ? undefined : JSON.stringify(body),
    new Headers({ 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }),
  ) as R
// A signed-in app, as `finish` leaves it.
function device(fx: FixtureServer, id: string, client: string) {
  const app = (fx.data.auth.app ??= { attempts: {}, begins: [], devices: [], sessions: {}, lifetime: 0 })
  const user = fx.data.auth.signedIn!
  app.devices.push({ id, name: id, user, client, access: `t-${id}`, accessUntil: Infinity, refresh: '' })
  return `t-${id}`
}

describe('push', () => {
  it('has every group on but the results, and keeps what is changed', () => {
    const fx = server()
    const on = { shares: true, reminders: true, account: true, announcements: true, results: false }
    expect(call(fx, 'GET', '/api/account/notifications').body).toEqual({
      groups: on,
      details: true,
      kinds: ['webpush'],
    })
    call(fx, 'PATCH', '/api/account/notifications', { groups: { results: true }, details: false })
    expect(call(fx, 'GET', '/api/account/notifications').body).toMatchObject({
      groups: { ...on, results: true },
      details: false,
    })
    expect(call(fx, 'PATCH', '/api/account/notifications', { groups: { other: true } }).status).toBe(400)
  })

  it('keeps one address for a device, and none it cannot send to', () => {
    const fx = server()
    const phone = device(fx, 'phone', 'ios')
    const mine = { kind: 'apns', address: 'a1', key: KEY, auth: AUTH }
    expect(call(fx, 'PUT', '/api/app/push', mine).status).toBe(401)
    expect(call(fx, 'PUT', '/api/app/push', mine, phone).body.error).toBe('provider_not_configured')
    call(fx, 'PUT', '/api/admin/push', { apns: { ...APNS, key: PEM }, fcm: FCM })
    expect(call(fx, 'PUT', '/api/app/push', mine, phone).status).toBe(204)
    expect(call(fx, 'PUT', '/api/app/push', { ...mine, address: 'a2' }, phone).status).toBe(204)
    expect(call(fx, 'PUT', '/api/app/push', { ...mine, kind: 'fcm' }, phone).status).toBe(400)
    expect(call(fx, 'PUT', '/api/app/push', { ...mine, auth: '' }, phone).status).toBe(400)
    // The address moves with the app that has it now.
    const other = device(fx, 'other', 'ios')
    call(fx, 'PUT', '/api/app/push', { ...mine, address: 'a2' }, other)
    expect(fx.data.push.targets.map((t) => [t.device, t.address])).toEqual([['other', 'a2']])
    expect(call(fx, 'POST', '/api/admin/push/test').body.results).toEqual([
      { kind: 'apns', device: 'other', ok: true, status: 200, reason: '' },
    ])
    for (let i = 0; i < 2; i++) expect(call(fx, 'DELETE', '/api/app/push', undefined, other).status).toBe(204)
    expect(fx.data.push.targets).toEqual([])
  })

  it('takes a browser at a push service only', () => {
    const fx = server()
    const keys = { p256dh: KEY, auth: AUTH }
    const put = (endpoint: string) => call(fx, 'PUT', '/api/notifications/push', { endpoint, keys }).status
    expect(put('https://example.test/x')).toBe(400)
    expect(put('http://fcm.googleapis.com/x')).toBe(400)
    expect(put('https://fcm.googleapis.com.example.test/x')).toBe(400)
    expect(put('https://fcm.googleapis.com/fcm/send/x')).toBe(204)
    expect(call(fx, 'GET', '/api/admin/push').body.devices.webpush).toBe(1)
    // The page of an app is none: the app registers itself.
    fx.data.auth.client = 'app'
    expect(put('https://fcm.googleapis.com/fcm/send/x')).toBe(403)
  })

  it('never answers a key, keeps it when only the rest is changed, and removes a service with null', () => {
    const fx = server()
    expect(call(fx, 'PUT', '/api/admin/push', { apns: APNS }).status).toBe(400)
    expect(call(fx, 'PUT', '/api/admin/push', { fcm: { account: '{}' } }).status).toBe(400)
    call(fx, 'PUT', '/api/admin/push', { apns: { ...APNS, key: PEM }, fcm: FCM })
    const got = call(fx, 'PUT', '/api/admin/push', { apns: { ...APNS, topic: 'app.example.other' } })
    expect(got.body).toMatchObject({
      apns: { topic: 'app.example.other' },
      fcm: { projectId: 'p' },
      apns_sandbox: null,
    })
    expect(JSON.stringify(got.body)).not.toContain('PRIVATE')
    expect(call(fx, 'GET', '/api/account/notifications').body.kinds).toEqual(['apns', 'fcm', 'webpush'])
    expect(call(fx, 'PUT', '/api/admin/push', { apns: null }).body.apns).toBeNull()
  })

  it('is not there without accounts', () => {
    const fx = server('single')
    for (const path of ['/api/account/notifications', '/api/notifications/push', '/api/admin/push'])
      expect(call(fx, 'GET', path).status).toBe(404)
  })
})
