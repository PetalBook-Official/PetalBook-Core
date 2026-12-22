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
  PublishTraffic,
  TrafficSite,
  TrafficSort,
} from '../../types.ts'
import registries from '../../generated/registries.json' with { type: 'json' }
import type { SpaceData, StoredPage } from '../data/model.ts'
import { find, Refusal, reply, rfc3339, type Ctx, type Route } from '../kit.ts'
import { actsAsSite, HOME_ID, refuseSites, tenantOfSpace } from '../places.ts'
import { pageOf, spaceOf } from './files.ts'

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
const addressOf = (s: SpaceData, slug: string): string => {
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

function answer(s: SpaceData, after: string): Publishing {
  const slugs = slugsOf(s)
  const order = s.publishing.order.filter((id) => slugs.has(id))
  const from = after ? order.indexOf(after) + 1 : 0
  const slice = order.slice(from, from + 200)
  const pages: PublishedPage[] = slice.map((id) => {
    const p = s.pages.find((x) => x.id === id) as StoredPage
    const slug = slugs.get(id) as string
    return {
      id,
      title: typeof p.meta.title === 'string' && p.meta.title ? p.meta.title : 'Untitled',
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
    takenDown: takenDown ? { at: rfc3339(takenDown.at), reason: takenDown.reason, by: takenDown.by } : null,
    pages,
    next: from + 200 < order.length ? (slice[slice.length - 1] ?? '') : '',
    githubPages: gh,
  }
}

const SLUG = /^[a-z0-9-]{1,63}$/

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
  const changed = JSON.stringify(next.githubPages) !== JSON.stringify(s.publishing.section.githubPages)
  s.publishing.section = next
  if (next.githubPages === null) delete s.publishing.gh
  else if (changed) pushNow(c, s)
}

// The public sites by what they sent (docs/api.md, "Traffic of public sites"). A site administrator sees every site,
// an organization's its own; inside a scope the person holds what the scope lists for them.
function traffic(c: Ctx): PublishTraffic {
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
  const sort = c.query.get('sort') ?? 'today'
  if (sort !== 'today' && sort !== 'days30') throw new Refusal(400, 'invalid', 'sort is "today" or "days30".')
  const limit = Number(c.query.get('limit') ?? 50)
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new Refusal(400, 'invalid', 'limit is 1 to 200.')
  const other: TrafficSort = sort === 'today' ? 'days30' : 'today'
  const spaces = [...d.spaces, ...d.admin.otherSpaces]
  const sites = d.admin.traffic
    .filter((t) => t.days30.sent > 0 || t.today.sent > 0)
    .flatMap((t): TrafficSite[] => {
      const s = spaces.find((x) => x.info.id === t.space)
      if (!s || (only !== null && tenantOfSpace(s) !== only)) return []
      const slug = s.publishing.section.slug
      return [
        {
          space: t.space,
          name: s.info.name,
          tenant: tenantOfSpace(s),
          slug,
          url: slug ? `${ORIGIN}/p/${slug}/` : '',
          down: s.publishing.takenDown !== null,
          downBy: s.publishing.takenDown?.by ?? null,
          today: { ...t.today },
          days30: { ...t.days30 },
        },
      ]
    })
    .sort(
      (a, b) => b[sort].sent - a[sort].sent || b[other].sent - a[other].sent || a.space.localeCompare(b.space, 'en'),
    )
  return { day: rfc3339(c.now()).slice(0, 10), sites: sites.slice(0, limit), more: sites.length > limit }
}

export const publishRoutes: Route[] = [
  ['GET', '/api/spaces/:space/publishing', (c): Publishing => answer(spaceOf(c), c.query.get('after') ?? '')],
  [
    'GET',
    '/api/spaces/:space/publishing/name',
    (c): PublishNameCheck => {
      const s = spaceOf(c)
      needManage(s)
      const name = (c.query.get('name') ?? '').trim()
      if (!SLUG.test(name)) return { available: false, reason: 'invalid' }
      return nameTaken(c, s, name) ? { available: false, reason: 'taken' } : { available: true }
    },
  ],
  [
    'PUT',
    '/api/spaces/:space/publishing',
    (c): Publishing => {
      const s = spaceOf(c)
      needManage(s)
      setSection(c, s)
      return answer(s, '')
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
      if (slug !== undefined && /[/\\?#%\s"<>]/.test(slug))
        throw new Refusal(400, 'invalid', 'slug cannot be an address.')
      if (c.body.publish) {
        if (!serving(s) && !pushing(s)) throw new Refusal(409, 'publishing_off', 'Publishing is off for this space.')
        const slugs = slugsOf(s)
        if (slug && [...slugs].some(([id, v]) => id !== p.id && v.toLowerCase() === slug.toLowerCase()))
          throw new Refusal(409, 'slug_taken', 'Another public page of this space has that slug.')
        p.meta.publish = true
        if (slug) p.meta.slug = slug
        if (!s.publishing.order.includes(p.id)) s.publishing.order.push(p.id)
        const now = slugsOf(s).get(p.id) as string
        return { publish: true, slug: now, url: addressOf(s, now) }
      }
      delete p.meta.publish
      s.publishing.order = s.publishing.order.filter((id) => id !== p.id)
      return { publish: false, slug: typeof p.meta.slug === 'string' ? p.meta.slug : '', url: '' }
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
