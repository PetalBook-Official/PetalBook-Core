// In-app feedback (docs/api.md, "Feedback"): sending (with an optional screenshot uploaded first) and the administration's
// reading, detail, screenshot and closing. The fixture keeps the contract's limits (5,000 characters, ten a day, 2 MiB,
// five uploads waiting, PNG and JPEG by their bytes) and the reading rules (an organization's feedback is read in its
// console only, the site's in the site's); it checks no permission key, as the rest of the fixtures do, and tells nobody
// by notification.

import type { FeedbackDetail, FeedbackItem, FeedbackKind, FeedbackTo } from '../../types.ts'
import { clientOf } from '../clients.ts'
import { DEMO_SHOT, type FeedbackRec } from '../data/feedback.ts'
import { actingTenant, HOME_ID } from '../places.ts'
import { newId, paged, reply, Refusal, rfc3339, type Ctx, type Route } from '../kit.ts'
import { current } from './auth.ts'

export const FEEDBACK_MAX_CHARS = 5000
export const FEEDBACK_REPLY_MAX = 2000
export const FEEDBACK_PER_DAY = 10
export const FEEDBACK_MAX_IMAGE = 2 << 20
const WAITING_UPLOADS = 5
const DAY = 24 * 3_600_000

const KINDS: FeedbackKind[] = ['problem', 'idea', 'question']
const chars = (s: string) => [...s].length

export const me = (c: Ctx) => {
  const u = current(c.data.auth)
  if (!u) throw new Refusal(401, 'unauthenticated', 'sign in first')
  return u
}
export const person = (u: { id: string; username: string; name: string }) => ({
  id: u.id,
  username: u.username,
  name: u.name,
})

// The scope the console acts in: the header, or `?scope=` for what an address fetches (a screenshot in an <img>).
export function scopeOf(c: Ctx): string | null {
  const v = c.headers?.get('petalbook-scope') ?? c.query.get('scope') ?? ''
  return /^tenant:(.+)$/.exec(v)?.[1] ?? null
}

// What the caller reads: the organization's feedback (in its console: the scope's, or the administrator's own) or the
// site's (in the site's scope only). A site administrator in the site's scope does not read organizations' feedback.
function reading(c: Ctx, to: FeedbackTo): (f: FeedbackRec) => boolean {
  const scope = scopeOf(c)
  const siteScope = scope === null && me(c).siteAdmin === true
  if (to === 'site') {
    if (scope !== null) throw new Refusal(403, 'forbidden', 'The site’s feedback is read in the site’s console.')
    return (f) => f.to === 'site'
  }
  if (siteScope) throw new Refusal(400, 'invalid', 'An organization’s feedback is read in its own console.')
  const tenant = scope ?? actingTenant(c)
  return (f) => f.to === 'organisation' && f.tenant === tenant
}

const itemOf = (f: FeedbackRec): FeedbackItem => ({
  id: f.id,
  to: f.to,
  kind: f.kind,
  state: f.state,
  excerpt: f.excerpt,
  page: f.page,
  from: f.from,
  created: f.created,
  hasScreenshot: f.hasScreenshot,
  replied: f.replied,
})
const detailOf = (f: FeedbackRec): FeedbackDetail => ({
  ...itemOf(f),
  text: f.text,
  diagnostics: f.diagnostics,
  reply: f.reply,
  closed: f.closed,
  screenshot: f.screenshot,
})

// Any of the caller's readings: the site's, then the organization's they are in (the id says which they may read).
function readable(c: Ctx, id: string): FeedbackRec {
  for (const to of ['site', 'organisation'] as const) {
    let is: (f: FeedbackRec) => boolean
    try {
      is = reading(c, to)
    } catch {
      continue
    }
    const f = c.data.admin.feedback.items.find((x) => x.id === id && is(x))
    if (f) return f
  }
  throw new Refusal(404, 'not_found', 'There is no such feedback.')
}

// A control character is any code under 0x20 or 0x7f: tested by code, as a pattern for it is a lint error.
const PATH_BAD = /[?#\\\s]/
const hasControl = (s: string) => [...s].some((ch) => ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f)
function send(c: Ctx) {
  const u = me(c)
  if (c.data.auth.mode !== 'accounts') throw new Refusal(404, 'not_found', 'Not offered in single-user mode.')
  const b = c.body ?? {}
  if (c.data.features['features.feedback'] === false)
    throw new Refusal(403, 'feature_off', 'Feedback is off.', { feature: 'features.feedback' })
  const invalid = (m: string) => new Refusal(400, 'invalid', m)
  const to = b.to as FeedbackTo
  if (to !== 'organisation' && to !== 'site') throw invalid('`to` is organization or site.')
  if (!KINDS.includes(b.kind)) throw invalid('`kind` is problem, idea or question.')
  const text = typeof b.text === 'string' ? b.text : ''
  if (text.trim() === '' || chars(text) > FEEDBACK_MAX_CHARS || text.includes('\u0000'))
    throw invalid('The text is 1 to 5,000 characters.')
  const tenant = actingTenant(c)
  if (to === 'organisation' && tenant === HOME_ID) throw invalid('Your own spaces have no organization to send it to.')
  let page = ''
  if (b.page !== undefined) {
    if (
      typeof b.page !== 'string' ||
      !b.page.startsWith('/') ||
      b.page.length > 300 ||
      PATH_BAD.test(b.page) ||
      hasControl(b.page)
    )
      throw invalid('`page` is an app path without a query or a fragment.')
    page = b.page
  }
  const diagnostics = b.diagnostics === true
  if (b.diagnostics !== undefined && !diagnostics) throw invalid('`diagnostics` is true or absent.')
  if (!diagnostics && (b.screen !== undefined || b.language !== undefined))
    throw invalid('`screen` and `language` need `diagnostics`.')
  if (b.screen !== undefined && !(typeof b.screen === 'string' && /^\d{1,6}x\d{1,6}$/.test(b.screen)))
    throw invalid('`screen` is WxH in digits.')
  if (b.language !== undefined && !(typeof b.language === 'string' && /^[A-Za-z0-9-]{1,35}$/.test(b.language)))
    throw invalid('`language` is a language tag.')

  const store = c.data.admin.feedback
  const since = c.now() - DAY
  const mine = store.items.filter((f) => f.senderId === u.id && Date.parse(f.created) > since)
  if (mine.length >= FEEDBACK_PER_DAY) {
    const oldest = Math.min(...mine.map((f) => Date.parse(f.created)))
    const wait = Math.max(1, Math.ceil((oldest + DAY - c.now()) / 1000))
    return reply(
      429,
      { error: 'rate_limited', message: 'At most ten feedback items a day.' },
      { 'Retry-After': String(wait) },
    )
  }
  let shotBytes: Uint8Array | undefined
  let shot: FeedbackRec['shot'] = null
  if (b.screenshot !== undefined) {
    const up = store.uploads.find((x) => x.id === b.screenshot && x.owner === u.id)
    if (!up) throw invalid('That upload is not yours to attach, or is used or gone.')
    store.uploads.splice(store.uploads.indexOf(up), 1)
    shotBytes = up.bytes
    shot = up.type === 'image/png' ? 'png' : 'jpeg'
  }
  const id = newId(c.data, '01FB')
  store.items.push({
    id,
    to,
    kind: b.kind,
    state: 'open',
    excerpt: [...text].slice(0, 200).join(''),
    text,
    page,
    from: person(u),
    created: rfc3339(c.now()),
    hasScreenshot: shot !== null,
    replied: false,
    diagnostics: diagnostics
      ? {
          // The build's version goes on feedback to the site only (docs/api.md, "Feedback").
          ...(to === 'site' ? { version: 'fixture' } : {}),
          client: clientOf(c.headers),
          userAgent: (c.headers?.get('user-agent') ?? 'fixture').slice(0, 300),
          ...(b.screen ? { screen: b.screen } : {}),
          ...(b.language ? { language: b.language } : {}),
        }
      : null,
    reply: '',
    closed: null,
    screenshot: shot ? `/api/admin/feedback/${id}/screenshot` : null,
    tenant: to === 'organisation' ? tenant : null,
    senderId: u.id,
    shot,
    shotBytes,
  })
  return reply(201, { id })
}

// The image's type from its bytes, never from the request's Content-Type.
function sniff(b: Uint8Array): 'image/png' | 'image/jpeg' | null {
  if (b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)) return 'image/png'
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  return null
}

function upload(c: Ctx) {
  const u = me(c)
  // A call made with no headers and no bytes (a test that only calls the route): the stand-in picture.
  const raw = c.raw ?? (c.headers === null ? DEMO_SHOT : new Uint8Array())
  if (raw.length > FEEDBACK_MAX_IMAGE)
    throw new Refusal(413, 'image_too_large', 'The image is over 2 MiB.', { limit: FEEDBACK_MAX_IMAGE })
  const type = sniff(raw)
  if (!type) throw new Refusal(415, 'image_type', 'Only PNG and JPEG images can be attached.')
  // A header the standard library reads: a PNG starts with its IHDR chunk, a JPEG needs more than its marker.
  const readable =
    type === 'image/png' ? raw.length >= 33 && String.fromCharCode(...raw.slice(12, 16)) === 'IHDR' : raw.length >= 11
  if (!readable) throw new Refusal(422, 'image_invalid', 'The image cannot be read.')
  const store = c.data.admin.feedback
  if (store.uploads.filter((x) => x.owner === u.id).length >= WAITING_UPLOADS)
    return reply(
      429,
      { error: 'rate_limited', message: 'Too many screenshots wait for their feedback.' },
      { 'Retry-After': '3600' },
    )
  const id = newId(c.data, '01FU')
  store.uploads.push({ id, owner: u.id, type, bytes: raw })
  return reply(201, { id, bytes: raw.length, type })
}

export const feedbackRoutes: Route[] = [
  ['POST', '/api/feedback', send],
  ['POST', '/api/feedback/uploads', upload],
  [
    'GET',
    '/api/admin/feedback',
    (c) => {
      const to = c.query.get('to')
      if (to !== 'organisation' && to !== 'site') throw new Refusal(400, 'invalid', '`to` is organization or site.')
      const state = c.query.get('state')
      if (state !== null && state !== 'open' && state !== 'closed')
        throw new Refusal(400, 'invalid', '`state` is open or closed.')
      const is = reading(c, to)
      const all = c.data.admin.feedback.items
        .filter((f) => is(f) && (state === null || f.state === state))
        .sort((a, b) => (a.created < b.created ? 1 : a.created > b.created ? -1 : a.id < b.id ? 1 : -1))
      const page = paged(all, c.query)
      return { items: page.items.map(itemOf), next: page.next || null }
    },
  ],
  ['GET', '/api/admin/feedback/:id', (c) => detailOf(readable(c, c.params.id))],
  [
    'GET',
    '/api/admin/feedback/:id/screenshot',
    (c) => {
      const f = readable(c, c.params.id)
      if (!f.shot) throw new Refusal(404, 'not_found', 'There is no screenshot.')
      return Object.assign(reply(200), {
        bytes: f.shotBytes ?? DEMO_SHOT,
        headers: {
          'Content-Type': f.shot === 'png' ? 'image/png' : 'image/jpeg',
          'X-Content-Type-Options': 'nosniff',
          'Content-Disposition': `inline; filename="feedback-${f.id}.${f.shot === 'png' ? 'png' : 'jpg'}"`,
          'Content-Security-Policy': "sandbox; default-src 'none'",
          'Cache-Control': 'private, no-store',
        },
      })
    },
  ],
  [
    'PATCH',
    '/api/admin/feedback/:id',
    (c) => {
      const f = readable(c, c.params.id)
      const b = c.body ?? {}
      if (b.state !== 'closed') throw new Refusal(400, 'invalid', '`state` must be closed.')
      const text = b.reply === undefined ? '' : b.reply
      if (typeof text !== 'string' || chars(text) > FEEDBACK_REPLY_MAX)
        throw new Refusal(400, 'invalid', 'A reply is at most 2,000 characters.')
      if (f.state === 'closed') throw new Refusal(409, 'conflict', 'This feedback is closed already.')
      f.state = 'closed'
      f.reply = text
      f.replied = text !== ''
      f.closed = { at: rfc3339(c.now()), by: person(me(c)) }
      return detailOf(f)
    },
  ],
]
