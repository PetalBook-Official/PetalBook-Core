// Push (docs/api.md, "Push"): the person's choices, the addresses of their devices, and the site's services. It refuses
// what the server refuses; the test sends nothing and says it went well.

import { PUSH_GROUPS, type PushGroup, type PushKind, type PushPrefs, type PushServices } from '../../types.ts'
import type { PushTarget } from '../data/push.ts'
import { Refusal, reply, rfc3339, type Ctx, type Route } from '../kit.ts'
import { deviceOf } from './appSignIn.ts'

// The key a browser subscribes with: any point of P-256 does.
const BROWSER_KEY = 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4'
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /^web\.push\.apple\.com$/,
  /\.notify\.windows\.com$/,
]
const APNS = ['apns', 'apns_sandbox'] as const

const invalid = (message: string) => new Refusal(400, 'invalid', message)
const notFound = () => new Refusal(404, 'not_found', 'There is nothing here.')

function person(c: Ctx): string {
  if (c.data.auth.mode !== 'accounts') throw notFound()
  const user = c.data.auth.signedIn
  if (!user) throw new Refusal(401, 'unauthenticated', 'Sign in to continue.')
  return user
}

const isText = (v: unknown, max: number): v is string => typeof v === 'string' && v.length > 0 && v.length <= max
// Base64url without padding, of so many bytes.
const isBytes = (v: unknown, n: number) =>
  typeof v === 'string' && /^[A-Za-z0-9_-]+$/.test(v) && v.length === Math.ceil((n * 4) / 3)
const isKeys = (key: unknown, auth: unknown) => isBytes(key, 65) && (key as string).startsWith('B') && isBytes(auth, 16)
const isTime = (v: unknown) => v === undefined || (typeof v === 'string' && !Number.isNaN(Date.parse(v)))

const kindsOf = (c: Ctx): PushKind[] => {
  const s = c.data.push.services
  return [...APNS.filter((k) => s[k]), ...(s.fcm ? (['fcm'] as const) : []), 'webpush']
}
const prefsOf = (c: Ctx, user: string): PushPrefs => {
  const own = c.data.push.prefs[user]
  const groups = Object.fromEntries(PUSH_GROUPS.map((g) => [g, own?.groups[g] ?? g !== 'results']))
  return { groups: groups as Record<PushGroup, boolean>, details: own?.details ?? true, kinds: kindsOf(c) }
}

// One address belongs to one device, and a device has one address.
function put(c: Ctx, t: PushTarget) {
  const p = c.data.push
  p.targets = p.targets.filter(
    (x) => !(x.kind === t.kind && x.address === t.address) && !(x.user === t.user && x.device === t.device),
  )
  p.targets.push(t)
}
const drop = (c: Ctx, user: string, device: string) => {
  const p = c.data.push
  p.targets = p.targets.filter((x) => !(x.user === user && x.device === device))
}
const appDevice = (c: Ctx) => {
  if (c.data.auth.mode !== 'accounts') throw notFound()
  const device = deviceOf(c)
  if (!device) throw new Refusal(401, 'unauthenticated', 'Sign in to continue.')
  return device
}

const services = (c: Ctx): PushServices => {
  const p = c.data.push
  const count = (k: PushKind) => p.targets.filter((t) => t.kind === k).length
  return structuredClone({
    ...p.services,
    webpush: { key: BROWSER_KEY },
    devices: {
      apns: count('apns'),
      apns_sandbox: count('apns_sandbox'),
      fcm: count('fcm'),
      webpush: count('webpush'),
    },
    missed: 0,
  })
}

function fcmAccount(text: unknown) {
  try {
    const a = JSON.parse(text as string) as Record<string, unknown>
    if (a.type === 'service_account' && isText(a.project_id, 100) && isText(a.client_email, 320) && a.private_key)
      return { projectId: a.project_id, clientEmail: a.client_email }
  } catch {
    // Said below.
  }
  throw invalid('This is not the key file of a service account.')
}

export const pushRoutes: Route[] = [
  ['GET', '/api/account/notifications', (c) => prefsOf(c, person(c))],
  [
    'PATCH',
    '/api/account/notifications',
    (c) => {
      const user = person(c)
      const { groups = {}, details } = c.body ?? {}
      const known = Object.entries(groups).every(
        ([g, on]) => PUSH_GROUPS.includes(g as PushGroup) && typeof on === 'boolean',
      )
      if (!known || (details !== undefined && typeof details !== 'boolean'))
        throw invalid('Say which groups of notices are on.')
      const own = (c.data.push.prefs[user] ??= { groups: {} })
      Object.assign(own.groups, groups)
      if (details !== undefined) own.details = details
      return prefsOf(c, user)
    },
  ],

  // An app's own address, with the credential of its device.
  [
    'PUT',
    '/api/app/push',
    (c) => {
      const device = appDevice(c)
      const { kind, address, key, auth, asOf, until } = c.body ?? {}
      const kinds: string[] = device.client === 'ios' ? [...APNS] : device.client === 'android' ? ['fcm'] : []
      if (!kinds.includes(kind) || !isText(address, 4096) || !isKeys(key, auth) || !isTime(asOf) || !isTime(until))
        throw invalid('Give the address of this device and its keys.')
      if (!kindsOf(c).includes(kind))
        throw new Refusal(409, 'provider_not_configured', 'This server cannot send notices to this device.')
      put(c, { user: device.user, kind, device: device.id, address, key, auth })
      return reply(204)
    },
  ],
  [
    'DELETE',
    '/api/app/push',
    (c) => {
      const device = appDevice(c)
      drop(c, device.user, device.id)
      return reply(204)
    },
  ],

  // This browser's.
  [
    'GET',
    '/api/notifications/push',
    (c) => {
      person(c)
      return { key: BROWSER_KEY }
    },
  ],
  [
    'PUT',
    '/api/notifications/push',
    (c) => {
      const user = person(c)
      if (c.data.auth.client === 'app') throw new Refusal(403, 'forbidden', 'The app registers itself.')
      const { endpoint, keys } = c.body ?? {}
      const url = isText(endpoint, 2048) && URL.canParse(endpoint) ? new URL(endpoint) : null
      const known = url?.protocol === 'https:' && url.port === '' && PUSH_HOSTS.some((h) => h.test(url.hostname))
      if (!known || !isKeys(keys?.p256dh, keys?.auth)) throw invalid('This is not the subscription of a browser.')
      put(c, { user, kind: 'webpush', device: '', address: endpoint, key: keys.p256dh, auth: keys.auth })
      return reply(204)
    },
  ],
  [
    'DELETE',
    '/api/notifications/push',
    (c) => {
      drop(c, person(c), '')
      return reply(204)
    },
  ],

  ['GET', '/api/admin/push', (c) => (person(c), services(c))],
  [
    'PUT',
    '/api/admin/push',
    (c) => {
      person(c)
      const now = rfc3339(c.now())
      const next = { ...c.data.push.services }
      for (const k of APNS) {
        const given = c.body?.[k]
        if (given === undefined) continue
        if (given === null) {
          next[k] = null
          continue
        }
        const { key, keyId, teamId, topic } = given
        const ids = [keyId, teamId].every((v) => /^[A-Z0-9]{10}$/.test(v)) && /^[A-Za-z0-9.-]{1,155}$/.test(topic)
        if (!ids || (key === undefined ? !next[k] : !String(key).includes('PRIVATE KEY')))
          throw invalid("Give Apple's key, its id, the team's id and the app's bundle id.")
        next[k] = { keyId, teamId, topic, setAt: key === undefined ? next[k]!.setAt : now }
      }
      const fcm = c.body?.fcm
      if (fcm !== undefined) next.fcm = fcm && { ...fcmAccount(fcm.account), setAt: now }
      c.data.push.services = next
      return services(c)
    },
  ],
  [
    'POST',
    '/api/admin/push/test',
    (c) => {
      const user = person(c)
      const name = (id: string) => c.data.auth.app?.devices.find((d) => d.id === id)?.name ?? 'Firefox'
      return {
        results: c.data.push.targets
          .filter((t) => t.user === user)
          .map((t) => ({ kind: t.kind, device: name(t.device), ok: true, status: 200, reason: '' })),
      }
    },
  ],
]
