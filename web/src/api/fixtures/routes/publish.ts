// Public pages (docs/api.md, "Public pages"): how a space is published, which of its pages are public, and an
// administrator's takedown. The mock keeps what the server keeps: the space's section, the pages in the order they were
// made public (the header's `publish` and `slug` are the page's own), and what the layers above allow.

import type { Page, PageSummary, PublishedPage, Publishing, PublishPageResult, PublishSection } from '../../types.ts'
import type { SpaceData, StoredPage } from '../data/model.ts'
import { find, Refusal, reply, rfc3339, type Ctx, type Route } from '../kit.ts'
import { pageOf, spaceOf } from './files.ts'

const ORIGIN = 'https://notes.example.test'

const canManage = (s: SpaceData) => s.info.permissions.includes('manage')
const needManage = (s: SpaceData) => {
  if (!canManage(s)) throw new Refusal(403, 'no_permission', 'You need the manage permission for this.')
}

// Whether the space's pages are served now: its target on, the layers above allowing it, no takedown.
export const serving = (s: SpaceData): boolean =>
  s.publishing.section.site && s.publishing.section.slug !== '' && s.publishing.targets.site && !s.publishing.takenDown

// The slug each public page has, in the order they were made public: the one it asks for, or that with -2, -3.
function slugsOf(s: SpaceData): Map<string, string> {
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

// The marker of a page in an answer: its address while it is public and served, else null.
export function publicOf(s: SpaceData, p: StoredPage): Page['public'] | PageSummary['public'] {
  if (!serving(s) || p.meta.publish !== true) return null
  const slug = slugsOf(s).get(p.id)
  return slug ? { url: urlOf(s, slug) } : null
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
      url: urlOf(s, slug),
    }
  })
  const { section, takenDown, targets } = s.publishing
  return {
    publish: structuredClone(section),
    targets: { ...targets },
    serving: serving(s),
    url: section.slug ? `${ORIGIN}/p/${section.slug}/` : '',
    takenDown: takenDown ? { at: rfc3339(takenDown.at), reason: takenDown.reason } : null,
    pages,
    next: from + 200 < order.length ? (slice[slice.length - 1] ?? '') : '',
    githubPages: null,
  }
}

const SLUG = /^[a-z0-9-]{1,63}$/

function setSection(c: Ctx, s: SpaceData) {
  const b = c.body as Partial<PublishSection>
  const bad = (m: string) => new Refusal(400, 'invalid', m)
  const next: PublishSection = {
    site: b.site === true,
    githubPages: null,
    slug: typeof b.slug === 'string' ? b.slug.trim() : '',
    title: typeof b.title === 'string' ? b.title.trim() : '',
    home: typeof b.home === 'string' ? b.home : null,
    fields: Array.isArray(b.fields) ? b.fields.filter((f): f is string => typeof f === 'string') : [],
    showFolders: b.showFolders === true,
    index: b.index === true,
    theme: 'default',
  }
  if (b.githubPages !== undefined && b.githubPages !== null) throw bad('githubPages is not available yet: send null.')
  if (b.theme !== undefined && b.theme !== 'default') throw bad('theme is "default".')
  if (next.slug !== '' && !SLUG.test(next.slug)) throw bad('slug is 1 to 63 characters of a-z, 0-9 and "-".')
  if (next.site && next.slug === '') throw bad('Give the slug the space is public under.')
  if (next.home !== null && !/^[0-9A-HJKMNP-TV-Z]{10}$/.test(next.home)) throw bad('home is the id of a page, or null.')
  if (next.site && !s.publishing.section.site && !s.publishing.targets.site)
    throw new Refusal(409, 'setting_locked', 'Serving public pages from this server is turned off.')
  const other = [...c.data.spaces, ...c.data.admin.otherSpaces].find(
    (x) => x !== s && x.publishing.section.slug !== '' && x.publishing.section.slug === next.slug,
  )
  if (other) throw new Refusal(409, 'slug_taken', 'Another space is public under that name.')
  s.publishing.section = next
}

export const publishRoutes: Route[] = [
  ['GET', '/api/spaces/:space/publishing', (c): Publishing => answer(spaceOf(c), c.query.get('after') ?? '')],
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
        if (!serving(s)) throw new Refusal(409, 'publishing_off', 'Publishing is off for this space.')
        const slugs = slugsOf(s)
        if (slug && [...slugs].some(([id, v]) => id !== p.id && v.toLowerCase() === slug.toLowerCase()))
          throw new Refusal(409, 'slug_taken', 'Another public page of this space has that slug.')
        p.meta.publish = true
        if (slug) p.meta.slug = slug
        if (!s.publishing.order.includes(p.id)) s.publishing.order.push(p.id)
        const now = slugsOf(s).get(p.id) as string
        return { publish: true, slug: now, url: urlOf(s, now) }
      }
      delete p.meta.publish
      s.publishing.order = s.publishing.order.filter((id) => id !== p.id)
      return { publish: false, slug: typeof p.meta.slug === 'string' ? p.meta.slug : '', url: '' }
    },
  ],
  [
    'POST',
    '/api/admin/spaces/:id/publishing/takedown',
    (c) => {
      const s = find([...c.data.spaces, ...c.data.admin.otherSpaces], (x) => x.info.id === c.params.id, 'the space')
      const reason = typeof c.body.reason === 'string' ? c.body.reason.trim() : ''
      if (reason === '' || reason.length > 500) throw new Refusal(400, 'invalid', 'Give the reason.')
      if (s.publishing.section.slug === '') throw new Refusal(404, 'not_found', 'That space has no public pages.')
      s.publishing.takenDown = { at: c.now(), reason }
      return reply(204, undefined)
    },
  ],
  [
    'DELETE',
    '/api/admin/spaces/:id/publishing/takedown',
    (c) => {
      const s = find([...c.data.spaces, ...c.data.admin.otherSpaces], (x) => x.info.id === c.params.id, 'the space')
      if (s.publishing.section.slug === '') throw new Refusal(404, 'not_found', 'That space has no public pages.')
      s.publishing.takenDown = null
      return reply(204, undefined)
    },
  ],
]
