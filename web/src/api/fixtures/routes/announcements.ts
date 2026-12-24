// The site's announcements (docs/api.md, "Announcements"): writing, previewing, sending with the number confirmed,
// withdrawing, whom conditions choose, and what a person reads and closes. As everywhere in the fixtures there is no
// permission check; the text is rendered by a small stand-in for the server's renderer.
import type {
  AnnouncementAudience,
  AnnouncementBar,
  AnnouncementConditions,
  AnnouncementDevices,
  AnnouncementInput,
  AnnouncementPlatform,
  AnnouncementProblem,
} from '../../announcementTypes.ts'
import { contentOf, isLanguage, offered, resolveAcceptLanguage } from '../../../i18n/languages.ts'
import type { NotificationItem } from '../../types.ts'
import { clientOf } from '../clients.ts'
import {
  announcement,
  noConditions,
  type AnnouncementRec,
  type DeviceRec,
  type ShownDraft,
} from '../data/announcements.ts'
import { find, newId, reply, Refusal, rfc3339, type Ctx, type Route } from '../kit.ts'
import { HOME_ID, membershipsOf } from '../places.ts'
import { current } from './auth.ts'

const DAY = 86_400_000
const SHOWN = 180 * DAY
const HOUR = 3_600_000
const time = (ms: number | null) => (ms === null ? null : rfc3339(ms))
const chars = (s: string) => [...s].length

// Where the person can see it: accounts mode, not as someone they are viewing.
const person = (c: Ctx) =>
  c.data.auth.mode === 'accounts' && !c.headers?.get('petalbook-view-as') ? current(c.data.auth) : undefined

// --- conditions ---------------------------------------------------------------------------------------------------

const PLATFORMS: AnnouncementPlatform[] = ['ios', 'android', 'windows', 'macos', 'linux', 'web']
const VERSION = /^\d+(\.\d+){0,3}(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?(\+[0-9A-Za-z.+-]*)?$/
const isVersion = (v: string) => v.length <= 32 && VERSION.test(v)

// The server's order of versions (docs/api.md, "Versions of a platform"), for two that are version numbers.
export function compareVersions(a: string, b: string): number {
  const parts = (v: string) => {
    const [core] = v.split('+')
    const dash = core!.indexOf('-')
    const numbers = (dash < 0 ? core! : core!.slice(0, dash)).split('.').map(Number)
    return { numbers, pre: dash < 0 ? null : core!.slice(dash + 1).split('.') }
  }
  const x = parts(a)
  const y = parts(b)
  for (let i = 0; i < 4; i++) {
    const d = (x.numbers[i] ?? 0) - (y.numbers[i] ?? 0)
    if (d) return Math.sign(d)
  }
  if (!x.pre || !y.pre) return Number(!x.pre) - Number(!y.pre)
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const p = x.pre[i]
    const q = y.pre[i]
    if (p === undefined || q === undefined) return p === undefined ? -1 : 1
    const [pn, qn] = [/^\d+$/.test(p), /^\d+$/.test(q)]
    const d = pn && qn ? Number(p) - Number(q) : pn !== qn ? (pn ? -1 : 1) : p < q ? -1 : p > q ? 1 : 0
    if (d) return Math.sign(d)
  }
  return 0
}

const hasConditions = (w: AnnouncementConditions | null) =>
  w === null || w.platforms.length > 0 || w.role !== '' || w.langs.length > 0

// The conditions of a request with every key there; what cannot be one is refused.
function conditionsOf(v: any): AnnouncementConditions {
  const no = () => new Refusal(400, 'invalid', 'These conditions cannot be read.')
  const object = (o: any, keys: string[]) =>
    typeof o === 'object' && o !== null && !Array.isArray(o) && Object.keys(o).every((k) => keys.includes(k))
  if (!object(v, ['platforms', 'role', 'langs'])) throw no()
  const { platforms = [], role = '', langs = [] } = v
  if (!Array.isArray(platforms) || !Array.isArray(langs) || !['', 'org_admin'].includes(role)) throw no()
  const seen = new Set<string>()
  const list = platforms.map((p: any) => {
    if (!object(p, ['platform', 'from', 'below']) || !PLATFORMS.includes(p.platform) || seen.has(p.platform)) throw no()
    seen.add(p.platform)
    const { platform, from = '', below = '' } = p
    for (const x of [from, below])
      if (typeof x !== 'string' || (x !== '' && (platform === 'web' || !isVersion(x)))) throw no()
    return { platform, from, below }
  })
  if (langs.some((l: any) => !offered().some((x) => x.tag === l))) throw no()
  return { platforms: list, role, langs: [...new Set<string>(langs)] }
}

const deviceMeets = (w: AnnouncementConditions, d: DeviceRec | null) =>
  w.platforms.length === 0 ||
  w.platforms.some(
    (p) =>
      d?.platform === p.platform &&
      ((!p.from && !p.below) ||
        (isVersion(d.version) &&
          (!p.from || compareVersions(d.version, p.from) >= 0) &&
          (!p.below || compareVersions(d.version, p.below) < 0))),
  )
const personMeets = (w: AnnouncementConditions, p: { lang: string; orgAdmin: boolean }) =>
  (w.role === '' || p.orgAdmin) && (w.langs.length === 0 || (isLanguage(p.lang) && w.langs.includes(contentOf(p.lang))))

// The device a request comes from; null when it does not say.
function deviceOf(c: Ctx): DeviceRec | null {
  const client = clientOf(c.headers)
  const platform = client?.platform === 'desktop' ? client.os : client?.platform
  if (!client || !PLATFORMS.includes(platform as AnnouncementPlatform)) return null
  return { platform: platform as AnnouncementPlatform, version: client.version }
}
const orgAdmin = (c: Ctx, id: string) =>
  membershipsOf(c.data, id).some((m) => m.id !== HOME_ID && m.role === 'admin' && m.state === 'active')

// Everybody the counts know: the accounts that are not disabled, and the crowd.
const everybody = (c: Ctx) => [
  ...c.data.auth.users
    .filter((u) => !u.disabled)
    .map((u) => ({
      lang: u.lang ?? '',
      orgAdmin: orgAdmin(c, u.id),
      devices: c.data.announcing.devices[u.id] ?? [{ platform: 'web' as const, version: '' }],
    })),
  ...c.data.announcing.crowd,
]
function reached(c: Ctx, w: AnnouncementConditions) {
  const people = everybody(c)
    .filter((p) => personMeets(w, p))
    .map((p) => ({ lang: p.lang, devices: p.devices.filter((d) => deviceMeets(w, d)) }))
    .filter((p) => w.platforms.length === 0 || p.devices.length > 0)
  return { people, devices: people.reduce((n, p) => n + p.devices.length, 0) }
}

function devicesInUse(c: Ctx): AnnouncementDevices {
  const all = everybody(c).flatMap((p) => p.devices)
  return {
    days: 30,
    platforms: PLATFORMS.map((platform) => {
      const here = all.filter((d) => d.platform === platform)
      const known = here.filter((d) => platform !== 'web' && isVersion(d.version)).map((d) => d.version)
      const versions = [...new Set(known)]
        .sort((a, b) => compareVersions(b, a) || (a < b ? -1 : 1))
        .filter((v, i, list) => i === 0 || compareVersions(list[i - 1]!, v) !== 0)
      return {
        platform,
        devices: here.length,
        unknown: here.length - known.length,
        versions: versions.map((version) => ({
          version,
          devices: known.filter((v) => compareVersions(v, version) === 0).length,
          older: known.filter((v) => compareVersions(v, version) < 0).length,
        })),
      }
    }),
  }
}

// --- what a person is shown ---------------------------------------------------------------------------------------

const live = (c: Ctx) => {
  const u = person(c)
  const device = deviceOf(c)
  const me = u && {
    lang: u.lang || resolveAcceptLanguage(c.headers?.get('accept-language') ?? ''),
    orgAdmin: orgAdmin(c, u.id),
  }
  return c.data.announcements
    .filter((a) => a.state === 'live' && c.now() - a.published! < SHOWN)
    .filter((a) => {
      const w = a.conditions
      return !!me && w !== null && personMeets(w, me) && deviceMeets(w, device)
    })
    .sort((a, b) => b.published! - a.published!)
}
// The draft the person shows to themselves, while it lasts.
const ownShown = (c: Ctx): ShownDraft[] => {
  const u = person(c)
  return c.data.announcing.shown.filter((s) => s.user === u?.id && s.until > c.now())
}
const textFor = (c: Ctx, a: AnnouncementRec) => {
  const lang = person(c)?.lang ?? ''
  const at = a.texts[lang] ? lang : a.lang
  return { lang: at, ...a.texts[at]! }
}

export function announcementItems(c: Ctx): NotificationItem[] {
  const u = person(c)
  if (!u) return []
  const own = ownShown(c).map((s) => ({
    id: `announcement:${s.id}`,
    kind: 'announcement',
    ref: s.id,
    derived: true,
    payload: { level: s.kind, color: s.color, title: s.text.title, lang: s.lang, test: true },
    at: rfc3339(s.at),
    read: s.read,
  }))
  const sent = live(c).map((a) => {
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
  return [...own, ...sent]
}

export function barsOf(c: Ctx): AnnouncementBar[] {
  const u = person(c)
  if (!u) return []
  const own = ownShown(c)
    .filter((s) => s.bar)
    .map((s) => ({
      id: s.id,
      level: s.kind,
      color: s.color,
      title: s.text.title,
      lang: s.lang,
      until: rfc3339(s.until),
      test: true as const,
    }))
  const sent = live(c)
    .filter((a) => a.barUntil !== null && a.barUntil > c.now() && !a.closed.includes(u.id))
    .sort((a, b) => Number(b.kind === 'urgent') - Number(a.kind === 'urgent') || b.published! - a.published!)
    .map((a) => {
      const t = textFor(c, a)
      return { id: a.id, level: a.kind, color: a.color, title: t.title, lang: t.lang, until: rfc3339(a.barUntil!) }
    })
  return [...own, ...sent].slice(0, 3)
}

export function markRead(c: Ctx, id: string) {
  const u = person(c)
  for (const s of ownShown(c)) if (s.id === id) s.read = true
  const a = c.data.announcements.find((x) => x.id === id)
  if (u && a && !a.read.includes(u.id)) a.read.push(u.id)
}

const escape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const LINK = /\[([^\]]+)\]\(([^)\s]+)\)/g
// As the server: no parameters in a mailto, no "." or ".." in a path of the app.
const okLink = (href: string) =>
  /^(https:\/\/|mailto:[^?]*$|\/(?!\/))/.test(href) && !(href.startsWith('/') && /\/\.\.?(\/|$|[?#])/.test(href))

// A sign after a backslash is a sign: it waits as a character of its own while the rest is read.
const HELD = 0xe000
const hold = (s: string) =>
  s.replace(/\\([!-/:-@[-`{-~])/g, (_, sign: string) => String.fromCharCode(HELD + sign.charCodeAt(0)))
const release = (s: string) => s.replace(/[\ue000-\ue07f]/g, (x) => escape(String.fromCharCode(x.charCodeAt(0) - HELD)))

function inline(s: string): string {
  return release(
    escape(hold(s))
      .replace(LINK, (_, label: string, href: string) => {
        if (!okLink(href)) return label
        const host = href.startsWith('https://') ? ` (${new URL(href).host})` : ''
        return `<a href="${href}">${label}</a>${host}`
      })
      .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
      .replace(/\*([^*]+)\*/g, '<em>$1</em>')
      .replace(/`([^`]+)`/g, '<code>$1</code>'),
  )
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

function problemsOf(input: Draft): AnnouncementProblem[] {
  const out: AnnouncementProblem[] = []
  const add = (lang: string, code: string) => out.push({ lang, code, text: code })
  if (!input.texts[input.lang]?.title || !input.texts[input.lang]?.body) add(input.lang, 'text_missing')
  for (const [lang, t] of Object.entries(input.texts)) {
    if (chars(t.title) > 80) add(lang, 'title_long')
    if (chars(t.body) > 5000) add(lang, 'body_long')
    if (/<\/?[a-z]|!\[|^\||^> |^```/im.test(hold(t.body))) add(lang, 'markup')
    if ([...t.body.matchAll(LINK)].some((m) => !okLink(m[2]!))) add(lang, 'link')
  }
  const w = input.conditions
  if (w === null || w?.platforms.some((p) => p.from && p.below && compareVersions(p.from, p.below) >= 0))
    add('', 'conditions')
  return out
}

type Draft = Omit<AnnouncementInput, 'conditions'> & { conditions?: AnnouncementConditions | null }
const asInput = (a: AnnouncementRec): Draft => ({ ...a, audience: 'all', mail: false })

const hostsOf = (texts: AnnouncementInput['texts']) => [
  ...new Set(
    Object.values(texts).flatMap((t) =>
      [...t.body.matchAll(LINK)].filter((m) => m[2]!.startsWith('https://')).map((m) => new URL(m[2]!).host),
    ),
  ),
]

const showsUntil = (a: AnnouncementRec) => (a.state !== 'live' ? null : a.bar ? a.barUntil : a.published! + SHOWN)
type Group = 'showing' | 'draft' | 'ended'
const GROUPS: Group[] = ['showing', 'draft', 'ended']
const groupOf = (c: Ctx, a: AnnouncementRec): Group =>
  a.state === 'draft' ? 'draft' : (showsUntil(a) ?? 0) > c.now() ? 'showing' : 'ended'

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
  conditions: structuredClone(a.conditions),
  reach: a.reach,
  reads: a.read.length,
  showsUntil: time(showsUntil(a)),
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
})

const one = (c: Ctx) => find(c.data.announcements, (a) => a.id === c.params.id, 'the announcement')
const inState = (a: AnnouncementRec, state: AnnouncementRec['state']) => {
  if (a.state !== state) throw new Refusal(409, 'announcement_state', 'Not possible in this state.', { state: a.state })
  return a
}

// What a confirmation was made for: the draft as it was.
const confirms = new WeakMap<object, Map<string, string>>()
const made = (c: Ctx) => confirms.get(c.data) ?? confirms.set(c.data, new Map()).get(c.data)!

// Refuses a draft that has problems; else its conditions, which can be read then.
function sendable(a: AnnouncementRec): AnnouncementConditions {
  const problems = problemsOf(asInput(a))
  if (problems.length) throw new Refusal(400, 'announcement_problems', 'It cannot be sent yet.', { problems })
  return a.conditions!
}
function sameRev(c: Ctx, a: AnnouncementRec) {
  if (typeof c.body.rev !== 'number') throw new Refusal(400, 'invalid', 'rev is required.')
  if (c.body.rev !== a.rev) throw new Refusal(409, 'conflict', 'It was changed.')
}

export function confirmAnnouncement(c: Ctx) {
  const a = inState(
    find(c.data.announcements, (x) => x.id === c.body.announcement, 'the announcement'),
    'draft',
  )
  sameRev(c, a)
  const conditions = sendable(a)
  const token = newId(c.data, 'c_')
  made(c).set(token, `${a.id} ${a.rev}`)
  const langs = new Map<string, number>()
  const { people, devices } = reached(c, conditions)
  for (const p of people) langs.set(p.lang, (langs.get(p.lang) ?? 0) + 1)
  return {
    confirm: token,
    expires: rfc3339(c.now() + 600_000),
    count: people.length,
    plan: [
      {
        people: people.length,
        devices,
        estimate: hasConditions(conditions),
        typeCount: a.kind === 'urgent' && !hasConditions(conditions),
        mails: 0,
        noAddress: 0,
        newsOff: 0,
        disabled: c.data.auth.users.filter(
          (u) => u.disabled && personMeets(conditions, { lang: u.lang ?? '', orgAdmin: orgAdmin(c, u.id) }),
        ).length,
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

const applyInput = (a: AnnouncementRec, b: Partial<Draft>) => {
  if (b.kind) a.kind = b.kind
  const colors = a.kind === 'general' ? ['blue', 'white'] : [a.kind === 'warning' ? 'amber' : 'red']
  if (b.color && !colors.includes(b.color)) throw new Refusal(400, 'invalid', 'Not a color of this level.')
  a.color = b.color ?? (colors[0] as AnnouncementRec['color'])
  a.bar = a.kind === 'urgent' ? true : (b.bar ?? a.kind === 'warning')
  a.barDays = b.barDays ?? (a.kind === 'urgent' ? 30 : 7)
  if (b.lang) a.lang = b.lang
  if (b.texts) a.texts = structuredClone(b.texts)
}
// What a request says of conditions; one that says nothing leaves them.
const applyConditions = (a: AnnouncementRec, body: any) => {
  if ('conditions' in body) a.conditions = conditionsOf(body.conditions)
}
const stopShowing = (c: Ctx, is: (s: ShownDraft) => boolean) => {
  c.data.announcing.shown = c.data.announcing.shown.filter((s) => !is(s))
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
      const rank = (a: AnnouncementRec) => GROUPS.indexOf(groupOf(c, a))
      const at = (a: AnnouncementRec) => (groupOf(c, a) === 'showing' ? a.published! : a.updated)
      const searched = c.data.announcements.filter(
        (a) => !q || Object.values(a.texts).some((t) => t.title.toLowerCase().includes(q)),
      )
      const found = searched
        .filter((a) => !state || a.state === state || groupOf(c, a) === state)
        .sort((a, b) => rank(a) - rank(b) || at(b) - at(a) || (a.id < b.id ? 1 : -1))
      return {
        counts: Object.fromEntries(GROUPS.map((g) => [g, searched.filter((a) => groupOf(c, a) === g).length])),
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
      applyInput(a, from ? asInput(from) : {})
      if (!from || c.body.kind || c.body.texts || c.body.lang)
        applyInput(a, from ? { ...asInput(a), color: undefined, ...c.body } : c.body)
      if (from) a.conditions = structuredClone(from.conditions)
      applyConditions(a, c.body)
      c.data.announcements.push(a)
      return reply(201, full(a))
    },
  ],
  [
    'POST',
    '/api/admin/announcements/preview',
    (c) => {
      const input: Draft = { ...c.body }
      if ('conditions' in c.body) input.conditions = conditionsOf(c.body.conditions)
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
  ['GET', '/api/admin/announcements/devices', (c) => devicesInUse(c)],
  [
    'POST',
    '/api/admin/announcements/audience',
    (c): AnnouncementAudience => {
      const w = conditionsOf(c.body.conditions)
      const { people, devices } = reached(c, w)
      return {
        people: people.length,
        devices,
        everyone: reached(c, noConditions()).people.length,
        estimate: hasConditions(w),
      }
    },
  ],
  [
    'POST',
    '/api/admin/announcements/:id/show-me',
    (c) => {
      const a = inState(one(c), 'draft')
      sameRev(c, a)
      sendable(a)
      const me = person(c)!
      const lang = c.body.lang ?? textFor(c, a).lang
      if (!a.texts[lang]) throw new Refusal(400, 'invalid', 'There is no text in this language.')
      stopShowing(c, (s) => s.user === me.id)
      const { kind, color, bar } = a
      const shown: ShownDraft = {
        id: newId(c.data, 'an_'),
        user: me.id,
        draft: a.id,
        at: c.now(),
        until: c.now() + HOUR,
        kind,
        color,
        bar,
        lang,
        text: { ...a.texts[lang]! },
        read: false,
      }
      c.data.announcing.shown.push(shown)
      return { id: shown.id, until: rfc3339(shown.until) }
    },
  ],
  ['GET', '/api/admin/announcements/:id', (c) => full(one(c))],
  [
    'PUT',
    '/api/admin/announcements/:id',
    (c) => {
      const a = inState(one(c), 'draft')
      if (c.body.rev !== a.rev) throw new Refusal(409, 'conflict', 'It was changed.')
      applyConditions(a, c.body)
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
      stopShowing(c, (s) => s.draft === a.id)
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
      const reach = reached(c, a.conditions ?? noConditions())
      a.reach = { people: reach.people.length, devices: reach.devices }
      stopShowing(c, (s) => s.draft === a.id)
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
      const shown = ownShown(c).find((s) => s.id === c.params.id)
      if (shown) {
        if (c.query.get('peek') !== '1') shown.read = true
        const { id, kind, color, text, lang, at } = shown
        const html = renderNotice(text.body)
        return { id, level: kind, color, title: text.title, html, lang, at: rfc3339(at), test: true }
      }
      const a = find(live(c), (x) => x.id === c.params.id, 'the announcement')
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
      if (ownShown(c).some((s) => s.id === c.params.id)) {
        stopShowing(c, (s) => s.id === c.params.id)
        return reply(204)
      }
      const a = find(live(c), (x) => x.id === c.params.id, 'the announcement')
      const u = person(c)!
      if (!a.closed.includes(u.id)) a.closed.push(u.id)
      markRead(c, a.id)
      return reply(204)
    },
  ],
]
