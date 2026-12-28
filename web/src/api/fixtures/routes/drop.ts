// The drop area (docs/api.md, "Drop area"): a person's own text, links and files, their expiry and a move to the inbox.
// The fixture keeps the contract's rules (the limits, the types of a file by its bytes, a download unless a safe picture
// is asked to be shown, items found only by their person, 413 and 409 refusals) and answers the stream as an empty one:
// the live channel is the server's and the mock server's (dev/mock.ts) own.

import type { DropExpiryDays } from '../../types.ts'
import { DEMO_PNG, type DropRec, personOf } from '../data/drop.ts'
import { newId, reply, Refusal, rfc3339, type Ctx, type Route } from '../kit.ts'
import { current } from './auth.ts'

export const DROP_MAX_TEXT = 20000
export const DROP_MAX_BYTES = 1 << 30
export const DROP_MAX_FILE = 100 << 20
export const DROP_MAX_ITEMS = 1000
const PAGE = 50
const DAY = 24 * 3_600_000
const CHOICES = [0, 1, 7, 30]

const me = (c: Ctx) => {
  const u = current(c.data.auth)
  if (!u) throw new Refusal(401, 'unauthenticated', 'sign in first')
  if (c.data.auth.mode !== 'accounts') throw new Refusal(404, 'not_found', 'Not offered in single-user mode.')
  return u
}
const chars = (s: string) => [...s].length
const invalid = (m: string) => new Refusal(400, 'invalid', m)

const KEY = /^[a-z0-9-]{1,80}$/
const keyOf = (v: unknown): string => {
  if (typeof v !== 'string' || !KEY.test(v)) throw invalid('A key is 1 to 80 of a-z, 0-9 and "-".')
  return v
}
// The person's item with the key, as far as it has not expired: what a repeat is answered with.
const keyed = (c: Ctx, key: string) => live(c).find((x) => x.key === key)

const view = (r: DropRec) => {
  const { created, expiresAt, fresh: _fresh, bytesData: _bytes, ...rest } = r
  void _bytes
  void _fresh
  return { ...rest, expires: expiresAt === null ? null : rfc3339(expiresAt), created: rfc3339(created) }
}

// An item of the caller's, as far as it has not expired (an expired item is gone from the API before the sweep).
function mine(c: Ctx, id: string): DropRec {
  const now = c.now()
  const r = personOf(c.data.drop, me(c).id).items.find(
    (x) => x.id === id && (x.expiresAt === null || x.expiresAt > now),
  )
  if (!r) throw new Refusal(404, 'not_found', 'No such item.')
  return r
}

const live = (c: Ctx) => {
  const now = c.now()
  return personOf(c.data.drop, me(c).id).items.filter((x) => x.expiresAt === null || x.expiresAt > now)
}
const usageOf = (c: Ctx) => {
  const items = personOf(c.data.drop, me(c).id).items
  return {
    bytes: items.reduce((n, x) => n + x.bytes, 0),
    items: items.length,
    maxBytes: DROP_MAX_BYTES,
    maxFileBytes: DROP_MAX_FILE,
    maxItems: DROP_MAX_ITEMS,
  }
}

// The same order as the server's: pinned first, then newest first (ids sort by time in the server; here by creation).
const order = (a: DropRec, b: DropRec) =>
  a.pinned !== b.pinned ? (a.pinned ? -1 : 1) : b.created !== a.created ? b.created - a.created : a.id < b.id ? 1 : -1

function room(c: Ctx, bytes: number) {
  const u = usageOf(c)
  if (u.items >= DROP_MAX_ITEMS) throw new Refusal(409, 'drop_full', 'The drop area is full.')
  if (u.bytes + bytes > DROP_MAX_BYTES)
    throw new Refusal(413, 'drop_quota_exceeded', 'No room.', { limit: DROP_MAX_BYTES, used: u.bytes })
}

function expiryFor(c: Ctx, now: number): number | null {
  const days = personOf(c.data.drop, me(c).id).expiryDays
  return days === 0 ? null : now + days * DAY
}

function add(c: Ctx, rec: Omit<DropRec, 'id' | 'created' | 'expiresAt' | 'pinned'>) {
  // An expired item gives up its key.
  const items = personOf(c.data.drop, me(c).id).items
  const gone = rec.key === undefined ? -1 : items.findIndex((x) => x.key === rec.key)
  if (gone >= 0) items.splice(gone, 1)
  room(c, rec.bytes)
  const now = c.now()
  const full: DropRec = { ...rec, id: newId(c.data, '01FD'), pinned: false, created: now, expiresAt: expiryFor(c, now) }
  personOf(c.data.drop, me(c).id).items.push(full)
  return reply(201, view(full))
}

const isHttp = (u: string) => {
  // The host comes right after the two slashes (a parser of the web reads "https:///x" as the host x; the server does not).
  if (!/^https?:\/\/[^/?#\s]/i.test(u)) return false
  try {
    const p = new URL(u)
    return (p.protocol === 'http:' || p.protocol === 'https:') && p.hostname !== ''
  } catch {
    return false
  }
}

function sniff(b: Uint8Array): string {
  const is = (...v: number[]) => v.every((x, i) => b[i] === x)
  if (is(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png'
  if (is(0xff, 0xd8, 0xff)) return 'image/jpeg'
  if (is(0x47, 0x49, 0x46, 0x38)) return 'image/gif'
  if (b.length >= 12 && is(0x52, 0x49, 0x46, 0x46) && String.fromCharCode(...b.slice(8, 12)) === 'WEBP')
    return 'image/webp'
  if (is(0x25, 0x50, 0x44, 0x46)) return 'application/pdf'
  return b.every((x) => x === 9 || x === 10 || x === 13 || (x >= 32 && x < 127) || x >= 128)
    ? 'text/plain'
    : 'application/octet-stream'
}

// A name as filename* writes it (RFC 6266 and 5987), as the server does: UTF-8, every byte but a letter, a digit and
// !#$&+-.^_`|~ as %XX. (encodeURIComponent leaves '()* alone and encodes #$&+^`|, so it is not the same.)
const filenameStar = (n: string) =>
  Array.from(new TextEncoder().encode(n), (b) =>
    /[0-9A-Za-z]/.test(String.fromCharCode(b)) || '!#$&+-.^_`|~'.includes(String.fromCharCode(b))
      ? String.fromCharCode(b)
      : `%${b.toString(16).toUpperCase().padStart(2, '0')}`,
  ).join('')

// The types a file may be shown inline as, and linked with the picture mark: by its first bytes, never by its name.
const IMAGES = ['image/png', 'image/jpeg', 'image/gif', 'image/webp']

const fileName = (raw: string) => {
  const last = raw.split(/[\\/]/).pop() ?? ''
  // eslint-disable-next-line no-control-regex
  const n = last.replace(/[\u0000-\u001f\u007f]/g, '').trim()
  return n === '' || n === '.' || n === '..' ? 'file' : [...n].slice(0, 200).join('')
}

export const dropRoutes: Route[] = [
  [
    'GET',
    '/api/drop',
    (c) => {
      let all = live(c).sort(order)
      const cursor = c.query.get('cursor')
      const asked = c.query.get('keys')
      if (asked !== null) {
        const keys = asked.split(',')
        if (keys.length > 25 || c.query.get('cursor') !== null)
          throw invalid('"keys" is 1 to 25 keys, separated by commas, and comes without "cursor".')
        keys.forEach(keyOf)
        all = all.filter((x) => x.key !== undefined && keys.includes(x.key))
      }
      let from = 0
      if (cursor) {
        const i = all.findIndex((x) => x.id === cursor.split(':')[1])
        if (i < 0 || !/^[01]:/.test(cursor)) throw invalid('That cursor is not one this list gave.')
        from = i + 1
      }
      const slice = all.slice(from, from + PAGE)
      const last = slice[slice.length - 1]
      const more = from + PAGE < all.length
      return {
        items: slice.map(view),
        next: more && last ? `${last.pinned ? 1 : 0}:${last.id}` : null,
        usage: usageOf(c),
        expiryDays: personOf(c.data.drop, me(c).id).expiryDays,
      }
    },
  ],
  [
    'POST',
    '/api/drop',
    (c) => {
      me(c)
      const b = c.body ?? {}
      // Looked up before the rest is judged: a repeat answers the item whatever else it says.
      const key = b.key === undefined || b.key === null ? undefined : keyOf(b.key)
      const there = key === undefined ? undefined : keyed(c, key)
      if (there) return view(there)
      const named = key === undefined ? {} : { key }
      if (b.kind === 'text') {
        if (
          typeof b.text !== 'string' ||
          b.text.trim() === '' ||
          chars(b.text) > DROP_MAX_TEXT ||
          b.text.includes('\u0000')
        )
          throw invalid('A text is 1 to 20,000 characters, with something in it.')
        return add(c, { kind: 'text', text: b.text, bytes: new TextEncoder().encode(b.text).length, ...named })
      }
      if (b.kind === 'link') {
        if (typeof b.url !== 'string' || chars(b.url) > 2048 || /\s/.test(b.url) || !isHttp(b.url))
          throw invalid('A link is one http or https address of at most 2,048 characters.')
        const title = typeof b.title === 'string' ? b.title.trim() : ''
        if (b.title !== undefined && (typeof b.title !== 'string' || chars(title) > 200))
          throw invalid('A title is at most 200 characters on one line.')
        return add(c, {
          kind: 'link',
          url: b.url,
          ...(title ? { title } : {}),
          bytes: b.url.length + title.length,
          ...named,
        })
      }
      throw invalid('"kind" is "text" or "link".')
    },
  ],
  [
    'POST',
    '/api/drop/files',
    (c) => {
      me(c)
      const name = c.query.get('name') ?? ''
      if (name.trim() === '') throw invalid("Give the file's name in the name parameter.")
      const asked = c.query.get('key')
      const key = asked === null ? undefined : keyOf(asked)
      const there = key === undefined ? undefined : keyed(c, key)
      if (there) return view(there)
      // A call made with no headers and no bytes (a test that only calls the route): the stand-in picture.
      const raw = c.raw ?? (c.headers === null ? DEMO_PNG : new Uint8Array())
      if (raw.length === 0) throw invalid('The file is empty.')
      if (raw.length > DROP_MAX_FILE)
        throw new Refusal(413, 'drop_file_too_large', 'Too large.', { limit: DROP_MAX_FILE })
      return add(c, {
        kind: 'file',
        name: fileName(name),
        type: sniff(raw),
        bytes: raw.length,
        bytesData: raw,
        ...(key === undefined ? {} : { key }),
      })
    },
  ],
  // The live stream is the server's; a test of a page that listens makes its own (see components/drop).
  ['GET', '/api/drop/events', () => Object.assign(reply(200), { headers: { 'Content-Type': 'text/event-stream' } })],
  [
    'PUT',
    '/api/drop/expiry',
    (c) => {
      const u = me(c)
      const days = c.body?.days
      if (!CHOICES.includes(days)) throw invalid('"days" is 1, 7, 30, or 0 for never.')
      const p = personOf(c.data.drop, u.id)
      p.expiryDays = days as DropExpiryDays
      for (const x of p.items) if (!x.pinned) x.expiresAt = days === 0 ? null : (x.fresh ?? x.created) + days * DAY
      return { expiryDays: p.expiryDays }
    },
  ],
  [
    'PATCH',
    '/api/drop/:id',
    (c) => {
      const r = mine(c, c.params.id)
      if (typeof c.body?.pinned !== 'boolean') throw invalid('Send "pinned": true or false.')
      r.pinned = c.body.pinned
      r.expiresAt = r.pinned ? null : expiryFor(c, c.now())
      // The days of an unpinned item begin again, and a later change of the expiry counts from here.
      if (!r.pinned) r.fresh = c.now()
      return view(r)
    },
  ],
  [
    'DELETE',
    '/api/drop/:id',
    (c) => {
      const r = mine(c, c.params.id)
      const items = personOf(c.data.drop, me(c).id).items
      items.splice(items.indexOf(r), 1)
      return reply(204)
    },
  ],
  [
    'GET',
    '/api/drop/:id/file',
    (c) => {
      const r = mine(c, c.params.id)
      if (r.kind !== 'file') throw new Refusal(404, 'not_found', 'That item has no file.')
      const inline = (c.query.get('inline') ?? '') !== '' && c.query.get('inline') !== '0'
      const safe = inline && IMAGES.includes(r.type ?? '')
      const ascii = (r.name ?? '').replace(/[^\x20-\x7e]|["\\%]/g, '_')
      return Object.assign(reply(200), {
        bytes: r.bytesData ?? new Uint8Array(),
        headers: {
          'Content-Type': safe ? (r.type as string) : 'application/octet-stream',
          'Content-Disposition': safe
            ? 'inline'
            : `attachment; filename="${ascii}"; filename*=UTF-8''${filenameStar(r.name ?? '')}`,
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "sandbox; default-src 'none'",
          'Cache-Control': 'private, no-store',
          'Cross-Origin-Resource-Policy': 'same-origin',
        },
      })
    },
  ],
  [
    'POST',
    '/api/drop/:id/inbox',
    (c) => {
      const r = mine(c, c.params.id)
      const space = c.data.spaces[0]
      const folder = space.info.inbox || 'Inbox'
      const line =
        (r.text ?? '')
          .split('\n')
          .find((l) => l.trim() !== '')
          ?.trim() ?? ''
      const title =
        r.kind === 'text'
          ? [...line].slice(0, 80).join('')
          : r.kind === 'link'
            ? (r.title ?? r.url ?? '')
            : (r.name ?? '')
      const body =
        r.kind === 'text'
          ? (r.text ?? '')
          : r.kind === 'link'
            ? `[${r.title || r.url}](${r.url})\n`
            : `${IMAGES.includes(r.type ?? '') ? '!' : ''}[${r.name}](/assets/page/${encodeURIComponent(r.name ?? '')})\n`
      const made = c.fx.call('POST', `/api/spaces/${space.info.id}/pages`, {
        folder,
        meta: title ? { title } : {},
        body,
      })
      const items = personOf(c.data.drop, me(c).id).items
      items.splice(items.indexOf(r), 1)
      return { space: space.info.id, page: (made.body as { id: string }).id, removed: true }
    },
  ],
]
