// The site's announcements (docs/api.md, "Announcements"): writing, previewing, sending with the number confirmed,
// withdrawing, and what a person reads and closes. As everywhere in the fixtures there is no permission check; the
// text is rendered by a small stand-in for the server's renderer.
import type { AnnouncementBar, AnnouncementInput, AnnouncementProblem } from '../../announcementTypes.ts'
import type { NotificationItem } from '../../types.ts'
import { announcement, type AnnouncementRec } from '../data/announcements.ts'
import { find, newId, reply, Refusal, rfc3339, type Ctx, type Route } from '../kit.ts'
import { current } from './auth.ts'

const DAY = 86_400_000
const time = (ms: number | null) => (ms === null ? null : rfc3339(ms))
const chars = (s: string) => [...s].length

// Where the person can see it: accounts mode, not as someone they are viewing.
const person = (c: Ctx) =>
  c.data.auth.mode === 'accounts' && !c.headers?.get('petalbook-view-as') ? current(c.data.auth) : undefined
const live = (c: Ctx) =>
  c.data.announcements
    .filter((a) => a.state === 'live' && c.now() - a.published! < 180 * DAY)
    .sort((a, b) => b.published! - a.published!)
const textFor = (c: Ctx, a: AnnouncementRec) => {
  const lang = person(c)?.lang ?? ''
  const at = a.texts[lang] ? lang : a.lang
  return { lang: at, ...a.texts[at]! }
}

export function announcementItems(c: Ctx): NotificationItem[] {
  const u = person(c)
  if (!u) return []
  return live(c).map((a) => {
    const t = textFor(c, a)
    return {
      id: `announcement:${a.id}`,
      kind: 'announcement',
      ref: a.id,
      derived: true,
      payload: { level: a.kind, color: a.color, title: t.title, lang: t.lang },
      at: rfc3339(a.published!),
      read: a.read.includes(u.id),
    }
  })
}

export function barsOf(c: Ctx): AnnouncementBar[] {
  const u = person(c)
  if (!u) return []
  return live(c)
    .filter((a) => a.barUntil !== null && a.barUntil > c.now() && !a.closed.includes(u.id))
    .sort((a, b) => Number(b.kind === 'urgent') - Number(a.kind === 'urgent') || b.published! - a.published!)
    .slice(0, 3)
    .map((a) => {
      const t = textFor(c, a)
      return { id: a.id, level: a.kind, color: a.color, title: t.title, lang: t.lang, until: rfc3339(a.barUntil!) }
    })
}

export function markRead(c: Ctx, id: string) {
  const u = person(c)
  const a = c.data.announcements.find((x) => x.id === id)
  if (u && a && !a.read.includes(u.id)) a.read.push(u.id)
}

const escape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const LINK = /\[([^\]]+)\]\(([^)\s]+)\)/g
// As the server: no parameters in a mailto, no "." or ".." in a path of the app.
const okLink = (href: string) =>
  /^(https:\/\/|mailto:[^?]*$|\/(?!\/))/.test(href) && !(href.startsWith('/') && /\/\.\.?(\/|$|[?#])/.test(href))

function inline(s: string): string {
  return escape(s)
    .replace(LINK, (_, label: string, href: string) => {
      if (!okLink(href)) return label
      const host = href.startsWith('https://') ? ` (${new URL(href).host})` : ''
      return `<a href="${href}">${label}</a>${host}`
    })
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/g, '<em>$1</em>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
}

export function renderNotice(body: string): string {
  return body
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      const heading = /^(#{1,2}) (.*)$/.exec(block)
      if (heading) return `<h${heading[1]!.length + 1}>${inline(heading[2]!)}</h${heading[1]!.length + 1}>`
      const lines = block.split('\n')
      for (const [mark, tag] of [
        [/^[-*] /, 'ul'],
        [/^\d+\. /, 'ol'],
      ] as const)
        if (lines.every((l) => mark.test(l)))
          return `<${tag}>${lines.map((l) => `<li>${inline(l.replace(mark, ''))}</li>`).join('')}</${tag}>`
      return `<p>${lines.map(inline).join('<br>')}</p>`
    })
    .join('\n')
}

function problemsOf(input: AnnouncementInput): AnnouncementProblem[] {
  const out: AnnouncementProblem[] = []
  const add = (lang: string, code: string) => out.push({ lang, code, text: code })
  if (!input.texts[input.lang]?.title || !input.texts[input.lang]?.body) add(input.lang, 'text_missing')
  for (const [lang, t] of Object.entries(input.texts)) {
    if (chars(t.title) > 80) add(lang, 'title_long')
    if (chars(t.body) > 5000) add(lang, 'body_long')
    if (/<\/?[a-z]|!\[|^\||^> |^```/im.test(t.body)) add(lang, 'markup')
    if ([...t.body.matchAll(LINK)].some((m) => !okLink(m[2]!))) add(lang, 'link')
  }
  return out
}

const hostsOf = (texts: AnnouncementInput['texts']) => [
  ...new Set(
    Object.values(texts).flatMap((t) =>
      [...t.body.matchAll(LINK)].filter((m) => m[2]!.startsWith('https://')).map((m) => new URL(m[2]!).host),
    ),
  ),
]

const summary = (a: AnnouncementRec) => ({
  id: a.id,
  state: a.state,
  kind: a.kind,
  color: a.color,
  audience: 'all',
  bar: a.bar,
  barDays: a.barDays,
  barUntil: time(a.barUntil),
  mail: false,
  lang: a.lang,
  starts: null,
  ends: null,
  zone: '',
  rev: a.rev,
  published: time(a.published),
  withdrawn: time(a.withdrawn),
  sentBy: a.sentBy,
  created: rfc3339(a.created),
  updated: rfc3339(a.updated),
})
const full = (a: AnnouncementRec) => ({
  ...summary(a),
  texts: structuredClone(a.texts),
  tenants: [],
  people: [],
  reads: a.read.length,
})

const one = (c: Ctx) => find(c.data.announcements, (a) => a.id === c.params.id, 'the announcement')
const inState = (a: AnnouncementRec, state: AnnouncementRec['state']) => {
  if (a.state !== state) throw new Refusal(409, 'announcement_state', 'Not possible in this state.', { state: a.state })
  return a
}
const people = (c: Ctx) => c.data.auth.users.length

// What a confirmation was made for: the draft as it was.
const confirms = new WeakMap<object, Map<string, string>>()
const made = (c: Ctx) => confirms.get(c.data) ?? confirms.set(c.data, new Map()).get(c.data)!

export function confirmAnnouncement(c: Ctx) {
  const a = inState(
    find(c.data.announcements, (x) => x.id === c.body.announcement, 'the announcement'),
    'draft',
  )
  if (typeof c.body.rev !== 'number') throw new Refusal(400, 'invalid', 'rev is required.')
  if (c.body.rev !== a.rev) throw new Refusal(409, 'conflict', 'It was changed.')
  const problems = problemsOf({ ...a, audience: 'all', mail: false })
  if (problems.length) throw new Refusal(400, 'announcement_problems', 'It cannot be sent yet.', { problems })
  const token = newId(c.data, 'c_')
  made(c).set(token, `${a.id} ${a.rev}`)
  const langs = new Map<string, number>()
  for (const u of c.data.auth.users) langs.set(u.lang ?? '', (langs.get(u.lang ?? '') ?? 0) + 1)
  return {
    confirm: token,
    expires: rfc3339(c.now() + 600_000),
    count: people(c),
    plan: [
      {
        people: people(c),
        mails: 0,
        noAddress: 0,
        newsOff: 0,
        disabled: 0,
        languages: [...langs].map(([lang, n]) => ({ lang, people: n, gets: a.texts[lang] ? lang : a.lang })),
        hosts: hostsOf(a.texts),
        minutes: 0,
      },
    ],
    bytes: 0,
    needsHeir: [],
    blockers: [],
  }
}

const applyInput = (a: AnnouncementRec, b: Partial<AnnouncementInput>) => {
  if (b.kind) a.kind = b.kind
  const colors = a.kind === 'general' ? ['blue', 'white'] : [a.kind === 'warning' ? 'amber' : 'red']
  if (b.color && !colors.includes(b.color)) throw new Refusal(400, 'invalid', 'Not a color of this level.')
  a.color = b.color ?? (colors[0] as AnnouncementRec['color'])
  a.bar = a.kind === 'urgent' ? true : (b.bar ?? a.kind === 'warning')
  a.barDays = b.barDays ?? (a.kind === 'urgent' ? 30 : 7)
  if (b.lang) a.lang = b.lang
  if (b.texts) a.texts = structuredClone(b.texts)
}

export const announcementRoutes: Route[] = [
  [
    'GET',
    '/api/admin/announcements',
    (c) => {
      const state = c.query.get('state')
      const q = (c.query.get('q') ?? '').toLowerCase()
      const limit = Number(c.query.get('limit')) || 50
      const from = Number(c.query.get('cursor')) || 0
      const found = [...c.data.announcements]
        .sort((a, b) => b.updated - a.updated || (a.id < b.id ? 1 : -1))
        .filter((a) => !state || a.state === state)
        .filter((a) => !q || Object.values(a.texts).some((t) => t.title.toLowerCase().includes(q)))
      return {
        items: found.slice(from, from + limit).map((a) => ({ ...summary(a), title: a.texts[a.lang]?.title ?? '' })),
        next: found.length > from + limit ? String(from + limit) : '',
      }
    },
  ],
  [
    'POST',
    '/api/admin/announcements',
    (c) => {
      const from = c.body.from ? find(c.data.announcements, (a) => a.id === c.body.from, 'the announcement') : undefined
      const lang = current(c.data.auth)?.lang || 'en-US'
      const a = announcement({ id: newId(c.data, 'an_'), updated: c.now(), lang: from?.lang ?? lang })
      applyInput(a, from ? { ...from, audience: 'all', mail: false } : c.body)
      c.data.announcements.push(a)
      return reply(201, full(a))
    },
  ],
  [
    'POST',
    '/api/admin/announcements/preview',
    (c) => {
      const input = c.body as AnnouncementInput
      return {
        color: input.color ?? (input.kind === 'warning' ? 'amber' : input.kind === 'urgent' ? 'red' : 'blue'),
        languages: Object.fromEntries(
          Object.entries(input.texts).map(([lang, t]) => [lang, { title: t.title, html: renderNotice(t.body) }]),
        ),
        problems: problemsOf(input),
        hosts: hostsOf(input.texts),
      }
    },
  ],
  ['GET', '/api/admin/announcements/:id', (c) => full(one(c))],
  [
    'PUT',
    '/api/admin/announcements/:id',
    (c) => {
      const a = inState(one(c), 'draft')
      if (c.body.rev !== a.rev) throw new Refusal(409, 'conflict', 'It was changed.')
      applyInput(a, c.body)
      a.rev++
      a.updated = c.now()
      return full(a)
    },
  ],
  [
    'DELETE',
    '/api/admin/announcements/:id',
    (c) => {
      const a = inState(one(c), 'draft')
      c.data.announcements.splice(c.data.announcements.indexOf(a), 1)
      return reply(204)
    },
  ],
  [
    'POST',
    '/api/admin/announcements/:id/send',
    (c) => {
      const a = inState(one(c), 'draft')
      if (made(c).get(c.body.confirm) !== `${a.id} ${a.rev}`) throw new Refusal(409, 'confirm_stale', 'Confirm again.')
      made(c).delete(c.body.confirm)
      const me = current(c.data.auth)!
      a.state = 'live'
      a.published = a.updated = c.now()
      a.sentBy = { id: me.id, name: me.name }
      a.barUntil = a.bar ? a.published + a.barDays * DAY : null
      return full(a)
    },
  ],
  [
    'PATCH',
    '/api/admin/announcements/:id/bar',
    (c) => {
      const a = inState(one(c), 'live')
      a.barUntil = Date.parse(c.body.until)
      a.updated = c.now()
      return full(a)
    },
  ],
  [
    'POST',
    '/api/admin/announcements/:id/withdraw',
    (c) => {
      const a = inState(one(c), 'live')
      a.state = 'withdrawn'
      a.withdrawn = a.updated = c.now()
      return full(a)
    },
  ],
  [
    'GET',
    '/api/announcements/:id',
    (c) => {
      const a = find(live(c), (x) => x.id === c.params.id, 'the announcement')
      if (!person(c)) throw new Refusal(404, 'not_found', 'No such announcement.')
      if (c.query.get('peek') !== '1') markRead(c, a.id)
      const t = textFor(c, a)
      return {
        id: a.id,
        level: a.kind,
        color: a.color,
        title: t.title,
        html: renderNotice(t.body),
        lang: t.lang,
        at: rfc3339(a.published!),
      }
    },
  ],
  [
    'POST',
    '/api/announcements/:id/close',
    (c) => {
      const a = find(live(c), (x) => x.id === c.params.id, 'the announcement')
      const u = person(c)!
      if (!a.closed.includes(u.id)) a.closed.push(u.id)
      markRead(c, a.id)
      return reply(204)
    },
  ],
]
