// Public pages (docs/api.md, "Public pages"): how a space is published, which of its pages are public, and an
// administrator's takedown. The mock keeps what the server keeps: the space's section, the pages in the order they were
// made public (the header's `publish` and `slug` are the page's own), and what the layers above allow.

import type {
  GithubPagesState,
  GithubPagesTarget,
  Page,
  PageSummary,
  PublishedPage,
  PublishNameCheck,
  Publishing,
  PublishPageResult,
  PublishSection,
  PublishSiteTraffic,
  PublishTraffic,
  TrafficDay,
  TrafficNumbers,
  TrafficSite,
  TrafficSiteInfo,
} from '../../types.ts'
import registries from '../../generated/registries.json' with { type: 'json' }
import type { FixtureData, SpaceData, StoredPage } from '../data/model.ts'
import { pageTexts, refusedIn, refuseText } from '../data/words.ts'
import { find, paged, Refusal, reply, rfc3339, type Ctx, type Route } from '../kit.ts'
import { actsAsSite, HOME_ID, refuseSites, tenantOfSpace } from '../places.ts'
import { pageOf, spaceOf } from './files.ts'
import { openWithSite, stepAllowed } from '../data/pageSharing.ts'

const ORIGIN = 'https://notes.example.test'

const canManage = (s: SpaceData) => s.info.permissions.includes('manage')
const needManage = (s: SpaceData) => {
  if (!canManage(s)) throw new Refusal(403, 'no_permission', 'You need the manage permission for this.')
}

// Whether the space's pages are served now: its target on, the layers above allowing it, no takedown.
export const serving = (s: SpaceData): boolean =>
  s.publishing.section.site && s.publishing.section.slug !== '' && s.publishing.targets.site && !s.publishing.takenDown

// Whether the space's pages are pushed to GitHub Pages: a target, the layers above allowing it, no takedown.
export const pushing = (s: SpaceData): boolean =>
  s.publishing.section.githubPages !== null && s.publishing.targets.githubPages && !s.publishing.takenDown

// The address GitHub gives a repository's site.
const pagesUrl = (g: GithubPagesTarget): string => {
  const [owner, name] = g.repository.split('/')
  return g.domain ? `https://${g.domain}/` : `https://${owner}.github.io/${name}/`
}

function githubState(s: SpaceData): GithubPagesState | null {
  const g = s.publishing.section.githubPages
  if (g === null) return null
  const st = s.publishing.gh
  const [, name = ''] = g.repository.split('/')
  // A repository whose name says so has GitHub's Pages setting off, as one the credential cannot turn on.
  const off = name.startsWith('nopages')
  return {
    repository: g.repository,
    branch: g.branch,
    state: 'idle',
    lastPush: st
      ? {
          at: rfc3339(st.pushedAt),
          commit: 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678',
          files: st.files,
          bytes: st.files * 2048,
        }
      : null,
    lastError: st?.error
      ? {
          at: rfc3339(st.pushedAt),
          code: st.error.code,
          message: st.error.message,
          since: rfc3339(st.error.since),
          attempts: st.error.attempts,
          next: rfc3339(st.pushedAt + 60_000),
        }
      : null,
    notPublished: st?.notPublished ?? [],
    pages: st
      ? { state: off ? 'off' : 'on', url: off ? '' : pagesUrl(g), branch: off ? '' : g.branch }
      : { state: '', url: '', branch: '' },
  }
}

function pushNow(c: Ctx, s: SpaceData) {
  s.publishing.gh = { pushedAt: c.now(), files: 2 + s.publishing.order.length }
}

// The slug each public page has, in the order they were made public: the one it asks for, or that with -2, -3.
export function slugsOf(s: SpaceData): Map<string, string> {
  const out = new Map<string, string>()
  const used = new Set<string>(['assets', 'sitemap.xml', '_static'])
  for (const id of s.publishing.order) {
    const p = s.pages.find((x) => x.id === id)
    if (!p) continue
    const asked =
      (typeof p.meta.slug === 'string' && p.meta.slug) ||
      (typeof p.meta.title === 'string' ? p.meta.title : '')
        .toLowerCase()
        .trim()
        .replace(/[\s_]+/g, '-')
        .replace(/[/\\?#%"<>]/g, '') ||
      'page'
    let slug = asked
    for (let n = 2; used.has(slug.toLowerCase()); n++) slug = `${asked}-${n}`
    used.add(slug.toLowerCase())
    out.set(id, slug)
  }
  return out
}

const urlOf = (s: SpaceData, slug: string) => `${ORIGIN}/p/${s.publishing.section.slug}/${encodeURIComponent(slug)}`

// Where a page is public: on this server, else on GitHub Pages ("" until a push has made the site).
export const addressOf = (s: SpaceData, slug: string): string => {
  if (serving(s) || !pushing(s)) return urlOf(s, slug)
  const g = s.publishing.section.githubPages as GithubPagesTarget
  return s.publishing.gh ? `${pagesUrl(g)}${encodeURIComponent(slug)}/` : ''
}

// The marker of a page in an answer: its address while it is public and served, else null.
export function publicOf(s: SpaceData, p: StoredPage): Page['public'] | PageSummary['public'] {
  if ((!serving(s) && !pushing(s)) || p.meta.publish !== true) return null
  const slug = slugsOf(s).get(p.id)
  if (!slug) return null
  if (serving(s)) return { url: urlOf(s, slug) }
  const g = s.publishing.section.githubPages as GithubPagesTarget
  return { url: s.publishing.gh ? `${pagesUrl(g)}${encodeURIComponent(slug)}/` : '' }
}

// The words that keep the latest version of a public page from being served, [] for none.
export const withheldOf = (d: FixtureData, s: SpaceData, p: StoredPage): string[] =>
  refusedIn(d, tenantOfSpace(s), pageTexts(s, p))?.words ?? []

function answer(c: Ctx, s: SpaceData, after: string): Publishing {
  const slugs = slugsOf(s)
  const all = s.publishing.order.filter((id) => slugs.has(id))
  // A page the filter refuses keeps its address and is not in the list of the served ones.
  const withheld = all.flatMap((id) => {
    const p = s.pages.find((x) => x.id === id) as StoredPage
    const words = withheldOf(c.data, s, p)
    return words.length ? [{ id, title: titleOf(p), words }] : []
  })
  const held = new Set(withheld.map((w) => w.id))
  const order = all.filter((id) => !held.has(id))
  const from = after ? order.indexOf(after) + 1 : 0
  const slice = order.slice(from, from + 200)
  const pages: PublishedPage[] = slice.map((id) => {
    const p = s.pages.find((x) => x.id === id) as StoredPage
    const slug = slugs.get(id) as string
    return {
      id,
      title: titleOf(p),
      slug,
      url: addressOf(s, slug),
    }
  })
  const { section, takenDown, targets } = s.publishing
  const gh = githubState(s)
  return {
    publish: structuredClone(section),
    targets: { ...targets },
    serving: serving(s),
    url: section.slug ? `${ORIGIN}/p/${section.slug}/` : '',
    notPublished: s.publishing.notPublished ?? 0,
    withheld: withheld.slice(0, 100),
    withheldCount: withheld.length,
    titleWithheld: refusedIn(c.data, tenantOfSpace(s), [{ field: 'title', value: section.title }])?.words ?? [],
    takenDown: takenDown ? { at: rfc3339(takenDown.at), reason: takenDown.reason, by: takenDown.by } : null,
    pages,
    next: from + 200 < order.length ? (slice[slice.length - 1] ?? '') : '',
    githubPages: gh,
  }
}

const SLUG = /^[a-z0-9-]{1,63}$/

const titleOf = (p: StoredPage): string =>
  typeof p.meta.title === 'string' && p.meta.title ? p.meta.title : 'Untitled'

// Whether another space is public under the name.
const nameTaken = (c: Ctx, s: SpaceData, name: string): boolean =>
  [...c.data.spaces, ...c.data.admin.otherSpaces].some(
    (x) => x !== s && x.publishing.section.slug !== '' && x.publishing.section.slug === name,
  )

function setSection(c: Ctx, s: SpaceData) {
  const b = c.body as Partial<PublishSection>
  const bad = (m: string) => new Refusal(400, 'invalid', m)
  let target: GithubPagesTarget | null = null
  if (b.githubPages !== undefined && b.githubPages !== null) {
    const g = b.githubPages as Partial<GithubPagesTarget>
    if (typeof g.repository !== 'string' || !/^[\w.-]+\/[\w.-]+$/.test(g.repository))
      throw bad('githubPages.repository is owner/name.')
    if (g.via !== 'app' && g.via !== 'user') throw bad('githubPages.via is "app" or "user".')
    target = {
      repository: g.repository,
      branch: typeof g.branch === 'string' && g.branch !== '' ? g.branch : 'gh-pages',
      via: g.via,
      domain: typeof g.domain === 'string' && g.domain !== '' ? g.domain : null,
    }
    if (!s.publishing.targets.githubPages && s.publishing.section.githubPages === null)
      throw new Refusal(409, 'setting_locked', 'Publishing to GitHub Pages is turned off.')
    // The repositories of this mock: the name says what GitHub would answer.
    const name = g.repository.split('/')[1] ?? ''
    for (const [prefix, reason] of [
      ['missing', 'not_found'],
      ['readonly', 'no_push'],
      ['empty', 'empty'],
      ['noconn', 'not_connected'],
    ] as const)
      if (name.startsWith(prefix))
        throw new Refusal(409, 'target_unreachable', 'The target cannot be used.', { reason })
  }
  const next: PublishSection = {
    site: b.site === true,
    githubPages: target,
    slug: typeof b.slug === 'string' ? b.slug.trim() : '',
    title: typeof b.title === 'string' ? b.title.trim() : '',
    home: typeof b.home === 'string' ? b.home : null,
    fields: Array.isArray(b.fields) ? b.fields.filter((f): f is string => typeof f === 'string') : [],
    showFolders: b.showFolders === true,
    index: b.index === true,
    theme: 'default',
  }
  if (b.theme !== undefined && b.theme !== 'default') throw bad('theme is "default".')
  if (next.slug !== '' && !SLUG.test(next.slug)) throw bad('slug is 1 to 63 characters of a-z, 0-9 and "-".')
  if (next.site && next.slug === '') throw bad('Give the slug the space is public under.')
  if (next.home !== null && !/^[0-9A-HJKMNP-TV-Z]{10}$/.test(next.home)) throw bad('home is the id of a page, or null.')
  if (next.site && !s.publishing.section.site && !s.publishing.targets.site)
    throw new Refusal(409, 'setting_locked', 'Serving public pages from this server is turned off.')
  if (nameTaken(c, s, next.slug)) throw new Refusal(409, 'slug_taken', 'Another space is public under that name.')
  // The filter reads the public title and name when they change and something is served under them.
  if (next.site || next.githubPages)
    for (const field of ['title', 'slug'] as const)
      if (next[field] !== s.publishing.section[field])
        refuseText(c.data, tenantOfSpace(s), [{ field, value: next[field] }])
  const changed = JSON.stringify(next.githubPages) !== JSON.stringify(s.publishing.section.githubPages)
  s.publishing.section = next
  if (next.githubPages === null) delete s.publishing.gh
  else if (changed) pushNow(c, s)
}

// The traffic of public sites (docs/api.md, "Traffic of public sites"). A site administrator sees every site, an
// organization's its own; inside a scope the person holds what the scope lists for them. Answers the sites in the
// caller's scope that are there now, each with its 35 days.
interface Counted {
  info: TrafficSiteInfo
  days: TrafficNumbers[]
}
function counted(c: Ctx): Counted[] {
  const d = c.data
  const me = d.auth.users.find((u) => u.id === d.auth.signedIn) ?? d.auth.users[0]
  const mine = me.permissions ?? []
  const scope = /^tenant:(.+)$/.exec(c.headers?.get('petalbook-scope') ?? '')?.[1] ?? null
  // As the list of scopes says: an organization's own roles give every tenant key unless the scene names fewer.
  const inScope = (id: string): string[] =>
    d.admin.scopeKeys[id] ??
    (d.admin.scopeTenants.includes(id)
      ? registries.permissions.filter((p) => p.scope === 'tenant').map((p) => p.name)
      : mine.filter((k) => !k.startsWith('site.')))
  const site = mine.some((k) => k.startsWith('site.'))
  const theirs =
    scope === null ||
    site ||
    scope === me.tenant?.id ||
    d.admin.scopeTenants.includes(scope) ||
    scope in d.admin.scopeKeys
  const keys: string[] = !theirs ? [] : scope ? inScope(scope) : mine
  if (!keys.includes('tenant.spaces.read')) throw new Refusal(403, 'forbidden', 'Only an administrator may do that.')
  const only = scope ?? (actsAsSite(c) ? null : (me.tenant?.id ?? HOME_ID))
  const spaces = [...d.spaces, ...d.admin.otherSpaces]
  return d.admin.traffic.flatMap((t): Counted[] => {
    const s = spaces.find((x) => x.info.id === t.space)
    if (!s || (only !== null && tenantOfSpace(s) !== only)) return []
    // A name is given for what is public under it now, and for what was taken down; one that is only kept is not.
    const cache = d.admin.spaceExtra[t.space]?.storage?.cache
    const off = !s.publishing.section.site || s.info.disabled || cache === 'archived' || cache === 'restoring'
    const slug = off && !s.publishing.takenDown ? '' : s.publishing.section.slug
    const info: TrafficSiteInfo = {
      space: t.space,
      name: s.info.name,
      icon: s.info.icon ?? null,
      tenant: tenantOfSpace(s),
      slug,
      url: slug ? `${ORIGIN}/p/${slug}/` : '',
      down: s.publishing.takenDown !== null,
      downBy: s.publishing.takenDown?.by ?? null,
    }
    return [{ info, days: t.days }]
  })
}

const NOTHING: TrafficNumbers = { sent: 0, pictures: 0, downloads: 0, views: 0 }
const sum = (all: TrafficNumbers[]): TrafficNumbers =>
  all.reduce(
    (a, b) => ({
      sent: a.sent + b.sent,
      pictures: a.pictures + b.pictures,
      downloads: a.downloads + b.downloads,
      views: a.views + b.views,
    }),
    NOTHING,
  )
// What `length` days brought, the last of them `ago` days ago.
const over = (days: TrafficNumbers[], length: number, ago = 0): TrafficNumbers =>
  sum(days.slice(Math.max(0, days.length - ago - length), Math.max(0, days.length - ago)))
const something = (n: TrafficNumbers) => n.sent > 0 || n.views > 0

// The last 30 days, the oldest first, a day with nothing as zeros.
const seriesOf = (now: number, sites: Counted[]): TrafficDay[] =>
  Array.from({ length: 30 }, (_, i) => ({
    day: rfc3339(now - (29 - i) * 86_400_000).slice(0, 10),
    ...sum(sites.map((s) => over(s.days, 1, 29 - i))),
  }))

const PERIOD_DAYS = { today: 1, days7: 7, days30: 30 }
const SORTS = ['sent', 'views', 'pictures', 'downloads', 'name'] as const

function oneOf<T extends string>(c: Ctx, name: string, all: readonly T[], otherwise: T): T {
  const v = c.query.get(name) ?? otherwise
  if (!(all as readonly string[]).includes(v)) throw new Refusal(400, 'invalid', `${name} is one of ${all.join(', ')}.`)
  return v as T
}

function traffic(c: Ctx): PublishTraffic {
  const all = counted(c)
  const period = oneOf(c, 'period', ['today', 'days7', 'days30'], 'today')
  const sort = oneOf(c, 'sort', SORTS, 'sent')
  const order = oneOf(c, 'order', ['asc', 'desc'], sort === 'name' ? 'asc' : 'desc')
  const state = oneOf(c, 'state', ['', 'up', 'down', 'none'], '')
  const q = (c.query.get('q') ?? '').trim().toLowerCase()
  const limit = Number(c.query.get('limit') ?? 50)
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new Refusal(400, 'invalid', 'limit is 1 to 200.')
  const length = PERIOD_DAYS[period]
  // 35 days are kept, so there is nothing to compare 30 days with.
  const earlier = (days: TrafficNumbers[]) => (period === 'days30' ? null : over(days, length, length))
  const sites = all.map((s) => ({
    ...s,
    now: over(s.days, length),
    before: earlier(s.days),
    month: over(s.days, 30),
  }))
  const rows = sites
    .filter((s) => something(s.month))
    .filter((s) => q === '' || [s.info.name, s.info.slug].some((v) => v.toLowerCase().includes(q)))
    .filter((s) =>
      state === 'up'
        ? s.info.slug !== '' && !s.info.down
        : state === 'down'
          ? s.info.down
          : state === 'none'
            ? s.info.slug === ''
            : true,
    )
    .sort((a, b) => {
      const first =
        sort === 'name'
          ? a.info.name.toLowerCase().localeCompare(b.info.name.toLowerCase(), 'en')
          : a.now[sort] - b.now[sort]
      return (
        (order === 'asc' ? first : -first) ||
        b.month.sent - a.month.sent ||
        a.info.space.localeCompare(b.info.space, 'en')
      )
    })
  const page = paged(rows, c.query, 50)
  const befores = sites.flatMap((s) => (s.before ? [s.before] : []))
  return {
    day: rfc3339(c.now()).slice(0, 10),
    period,
    total: {
      now: sum(sites.map((s) => s.now)),
      before: period === 'days30' ? null : sum(befores),
      sites: sites.filter((s) => something(s.now)).length,
    },
    series: seriesOf(c.now(), all),
    sites: page.items.map((s): TrafficSite => ({
      ...s.info,
      now: s.now,
      before: s.before,
      days: seriesOf(c.now(), [s]).map((d) => d.sent),
    })),
    count: rows.length,
    next: page.next || null,
  }
}

function siteTraffic(c: Ctx): PublishSiteTraffic {
  const site = find(counted(c), (s) => s.info.space === c.params.space, 'the space')
  return {
    ...site.info,
    day: rfc3339(c.now()).slice(0, 10),
    today: over(site.days, 1),
    yesterday: over(site.days, 1, 1),
    days7: over(site.days, 7),
    days30: over(site.days, 30),
    series: seriesOf(c.now(), [site]),
  }
}

function ownTraffic(c: Ctx): PublishSiteTraffic {
  const s = spaceOf(c)
  needManage(s)
  const days = c.data.admin.traffic.find((t) => t.space === s.info.id)?.days ?? []
  const slug = s.publishing.section.site ? s.publishing.section.slug : ''
  const info: TrafficSiteInfo = {
    space: s.info.id,
    name: s.info.name,
    icon: s.info.icon ?? null,
    tenant: tenantOfSpace(s),
    slug,
    url: slug ? `${ORIGIN}/p/${slug}/` : '',
    down: s.publishing.takenDown !== null,
    downBy: s.publishing.takenDown?.by ?? null,
  }
  return {
    ...info,
    day: rfc3339(c.now()).slice(0, 10),
    today: over(days, 1),
    yesterday: over(days, 1, 1),
    days7: over(days, 7),
    days30: over(days, 30),
    series: seriesOf(c.now(), [{ info, days }]),
  }
}

export function checkSlug(slug: string | undefined): void {
  if (slug !== undefined && /[/\\?#%\s"<>]/.test(slug)) throw new Refusal(400, 'invalid', 'slug cannot be an address.')
}
// Puts a page on the space's public site; the answer is the slug it has there.
export function putOnSite(s: SpaceData, p: StoredPage, slug?: string): string {
  if (!serving(s) && !pushing(s)) throw new Refusal(409, 'publishing_off', 'Publishing is off for this space.')
  if (slug && [...slugsOf(s)].some(([id, v]) => id !== p.id && v.toLowerCase() === slug.toLowerCase()))
    throw new Refusal(409, 'slug_taken', 'Another public page of this space has that slug.')
  p.meta.publish = true
  if (slug) p.meta.slug = slug
  if (!s.publishing.order.includes(p.id)) s.publishing.order.push(p.id)
  return slugsOf(s).get(p.id) as string
}
export function takeOffSite(s: SpaceData, p: StoredPage): void {
  delete p.meta.publish
  s.publishing.order = s.publishing.order.filter((id) => id !== p.id)
}

export const publishRoutes: Route[] = [
  ['GET', '/api/spaces/:space/publishing', (c): Publishing => answer(c, spaceOf(c), c.query.get('after') ?? '')],
  [
    'GET',
    '/api/spaces/:space/publishing/name',
    (c): PublishNameCheck => {
      const s = spaceOf(c)
      needManage(s)
      const name = (c.query.get('name') ?? '').trim()
      if (!SLUG.test(name)) return { available: false, reason: 'invalid' }
      if (nameTaken(c, s, name)) return { available: false, reason: 'taken' }
      if (name !== s.publishing.section.slug && refusedIn(c.data, tenantOfSpace(s), [{ field: 'slug', value: name }]))
        return { available: false, reason: 'refused' }
      return { available: true }
    },
  ],
  [
    'PUT',
    '/api/spaces/:space/publishing',
    (c): Publishing => {
      const s = spaceOf(c)
      needManage(s)
      setSection(c, s)
      return answer(c, s, '')
    },
  ],
  [
    'PUT',
    '/api/spaces/:space/pages/:id/publish',
    (c): PublishPageResult => {
      const s = spaceOf(c)
      needManage(s)
      const p = pageOf(s, c.params.id)
      if (typeof c.body.publish !== 'boolean') throw new Refusal(400, 'invalid', 'Say whether the page is public.')
      const slug = typeof c.body.slug === 'string' ? c.body.slug.trim() : undefined
      checkSlug(slug)
      if (!c.body.publish) {
        takeOffSite(s, p)
        return { publish: false, slug: typeof p.meta.slug === 'string' ? p.meta.slug : '', url: '' }
      }
      if (c.data.auth.mode === 'accounts' && !stepAllowed(c.data, s, 'anyone'))
        throw new Refusal(409, 'setting_restricted', 'The settings do not allow this.')
      // Checked also when the page is public already: how a withheld one is checked again.
      refuseText(c.data, tenantOfSpace(s), pageTexts(s, p, slug))
      const now = putOnSite(s, p, slug)
      if (c.data.auth.mode === 'accounts') openWithSite(c.data, s, p.id)
      return { publish: true, slug: now, url: addressOf(s, now) }
    },
  ],
  [
    'POST',
    '/api/spaces/:space/publishing/github-pages/publish',
    (c) => {
      const s = spaceOf(c)
      needManage(s)
      if (!pushing(s)) throw new Refusal(409, 'publishing_off', 'Publishing is off for this space.')
      pushNow(c, s)
      return reply(202, githubState(s))
    },
  ],
  ['GET', '/api/admin/publishing/traffic', (c): PublishTraffic => traffic(c)],
  ['GET', '/api/admin/publishing/traffic/:space', (c): PublishSiteTraffic => siteTraffic(c)],
  // The same for the space's own managers (docs/api.md, "Traffic of public sites").
  ['GET', '/api/spaces/:space/publishing/traffic', (c): PublishSiteTraffic => ownTraffic(c)],
  [
    'POST',
    '/api/admin/spaces/:id/publishing/takedown',
    (c) => {
      const s = find([...c.data.spaces, ...c.data.admin.otherSpaces], (x) => x.info.id === c.params.id, 'the space')
      const reason = typeof c.body.reason === 'string' ? c.body.reason.trim() : ''
      if (reason === '' || reason.length > 500) throw new Refusal(400, 'invalid', 'Give the reason.')
      const by = actsAsSite(c) ? 'site' : 'organisation'
      if (by === 'organisation') refuseSites(s.publishing.takenDown?.by === 'site')
      s.publishing.takenDown = { at: c.now(), reason, by }
      return reply(204, undefined)
    },
  ],
  [
    'DELETE',
    '/api/admin/spaces/:id/publishing/takedown',
    (c) => {
      const s = find([...c.data.spaces, ...c.data.admin.otherSpaces], (x) => x.info.id === c.params.id, 'the space')
      if (s.publishing.takenDown === null) throw new Refusal(404, 'not_found', 'That space is not taken down.')
      if (!actsAsSite(c)) refuseSites(s.publishing.takenDown.by === 'site')
      s.publishing.takenDown = null
      return reply(204, undefined)
    },
  ],
]
