// The welcome pages (docs/api.md, "Welcome pages"): the template in effect for the site or for an organisation, measured
// against the caps, and the checks the server makes of a space named as the template (it exists, is not personal, is of
// the site's scope or of the organisation whose layer names it, only the organisation's own when its own administrator
// names it, and fits the caps). The value itself is the
// ordinary setting `welcome.space`, written by the settings' routes.

import type { WelcomeStatus, WelcomeTemplate } from '../../types.ts'
import { LANGUAGE_TAGS } from '../../../i18n/languages.ts'
import { HOME_ID, tenantOfSpace } from '../places.ts'
import { Refusal, newId, reply, type Ctx, type Route } from '../kit.ts'
import { emptySpace } from '../data/model.ts'
import { current } from './auth.ts'

export const WELCOME_KEY = 'welcome.space'
export const WELCOME_MAX_PAGES = 200
export const WELCOME_MAX_BYTES = 50 << 20

const spacesOf = (c: Ctx) => [...c.data.spaces, ...c.data.admin.otherSpaces]
const spaceOf = (c: Ctx, id: string) => spacesOf(c).find((s) => s.info.id === id)
const isPersonal = (s: { info: { personal?: boolean } }) => s.info.personal === true

// What a space holds: its pages (the fixture's pages carry no attachments, so no bytes).
const measure = (pages: number) => ({ pages, bytes: 0 })

// A template's language folders: the top-level folders named by a tag of the registry, exactly (docs/api.md, "Welcome
// pages"). The caps hold for each of them, not for the template, and pages outside them are not counted.
function folders(pages: { folder: string }[]) {
  const top = (p: { folder: string }) => p.folder.split('/')[0]
  const languages = LANGUAGE_TAGS.map((tag) => ({
    tag: tag as string,
    pages: pages.filter((p) => top(p) === tag).length,
  })).filter((l) => l.pages > 0)
  return { languages, outside: pages.length - languages.reduce((n, l) => n + l.pages, 0) }
}
// The most pages a template may hold: each language folder up to the cap, and the pages outside them as one more.
const ceiling = () => WELCOME_MAX_PAGES * (LANGUAGE_TAGS.length + 1)
const tooLarge = (pages: { folder: string }[]) => {
  const f = folders(pages)
  if (f.languages.length === 0) return pages.length > WELCOME_MAX_PAGES
  return pages.length > ceiling() || f.languages.some((l) => l.pages > WELCOME_MAX_PAGES)
}

// The refusals of naming `id` as the template of a layer: `tenant` is the organisation of the layer ("" for the site's).
// The site's own value takes a space of the site's scope only; an organisation's layer that and the organisation's own
// spaces, and only its own when its own administrator writes it. (The server also asks that the writer can read the space
// through its membership; the fixture's caller is taken to.)
export function welcomeCheck(c: Ctx, tenant: string, id: unknown) {
  if (id === null || id === undefined || id === '') return
  const s = typeof id === 'string' ? spaceOf(c, id) : undefined
  const own = tenant !== '' && current(c.data.auth)?.siteAdmin !== true
  const of = s ? tenantOfSpace(s) : ''
  const allowed = own ? of === tenant : of === HOME_ID || (tenant !== '' && of === tenant)
  if (!s || isPersonal(s) || !allowed)
    throw new Refusal(400, 'welcome_space_unknown', 'There is no such space to use for the welcome pages.')
  if (tooLarge(s.pages))
    throw new Refusal(
      409,
      'welcome_too_large',
      `That space has ${s.pages.length} pages; a template holds at most ${WELCOME_MAX_PAGES}.`,
    )
}

// The template as a console reads it. `console` is the organisation of an organisation's console ("" for the site's):
// it never shows another organisation's space, id or name (not_allowed, with nothing else).
function templateOf(c: Ctx, id: string, console: string): WelcomeTemplate | null {
  if (id === '') return null
  const s = spaceOf(c, id)
  if (!s || isPersonal(s)) return { id, name: '', state: 'missing', pages: 0, bytes: 0, tenant: null, builtin: false }
  const t = tenantOfSpace(s)
  const allowed = t === HOME_ID || (console !== '' && t === console)
  if (!allowed && console !== '')
    return { id: '', name: '', state: 'not_allowed', pages: 0, bytes: 0, tenant: null, builtin: false }
  const org = console !== '' || t === HOME_ID ? undefined : c.data.admin.tenants.find((x) => x.id === t)
  const f = folders(s.pages)
  const m = measure(f.languages.length > 0 ? f.languages.reduce((n, l) => n + l.pages, 0) + f.outside : s.pages.length)
  return {
    id,
    name: s.info.name,
    state: !allowed
      ? 'not_allowed'
      : s.info.disabled
        ? 'disabled'
        : tooLarge(s.pages) || m.bytes > WELCOME_MAX_BYTES
          ? 'too_large'
          : 'ok',
    ...m,
    languages: f.languages,
    builtin: id === c.data.admin.builtinWelcome,
    outside: f.languages.length > 0 ? f.outside : 0,
    tenant: org ? { id: org.id, name: org.name } : null,
  }
}

const site = (c: Ctx) => c.data.admin.settings.find((x) => x.key === WELCOME_KEY)

function status(
  c: Ctx,
  console: string,
  own: string,
  follows: boolean,
  space: string,
  source: 'site' | 'tenant' | 'none',
  locked: boolean,
): WelcomeStatus {
  return {
    own,
    follows,
    effective: { space, source: space === '' ? 'none' : source },
    locked,
    template: templateOf(c, space, console),
    caps: { pages: WELCOME_MAX_PAGES, bytes: WELCOME_MAX_BYTES },
  }
}

// The built-in welcome pages: one folder per language with content, the pages written in it.
const BUILTIN: Record<string, string[]> = {
  'en-US': ['Start here', 'Write a page', 'Find things'],
  'zh-CN': ['从这里开始', '写一页', '查找内容'],
}

export const welcomeRoutes: Route[] = [
  [
    'POST',
    '/api/admin/welcome/builtin',
    (c) => {
      let s = c.data.admin.builtinWelcome ? spaceOf(c, c.data.admin.builtinWelcome) : undefined
      const created = !s
      if (!s) {
        const info = { id: newId(c.data, '01SP'), name: 'Welcome pages' }
        s = emptySpace(info)
        for (const [folder, titles] of Object.entries(BUILTIN))
          titles.forEach((title, i) =>
            s!.pages.push({
              id: `${info.id}P${folder}${i}`,
              folder,
              file: `${title}.md`,
              meta: { id: `${info.id}P${folder}${i}`, title, created: '2026-12-17' },
              body: 'x\n',
              updated: c.now(),
            }),
          )
        c.data.spaces.push(s)
        c.data.admin.builtinWelcome = info.id
      }
      const entry = site(c)
      if (entry) entry.site.value = s.info.id
      return reply(created ? 201 : 200, {
        space: { id: s.info.id, name: s.info.name },
        created,
        welcome: status(c, '', s.info.id, false, s.info.id, 'site', entry?.site.lower.mode === 'lock'),
      })
    },
  ],
  [
    'GET',
    '/api/admin/welcome',
    (c) => {
      const s = site(c)
      const own = typeof s?.site.value === 'string' ? s.site.value : ''
      return status(c, '', own, false, own, 'site', s?.site.lower.mode === 'lock')
    },
  ],
  [
    'GET',
    '/api/admin/tenants/:id/welcome',
    (c) => {
      const s = site(c)
      const siteValue = typeof s?.site.value === 'string' ? s.site.value : ''
      const mine = c.data.admin.tenantRules[c.params.id]?.[WELCOME_KEY]
      const siteLocked = s?.site.lower.mode === 'lock'
      // The site's lock over everyone, or for this organisation, beats the organisation's own value.
      const forced = siteLocked || mine?.siteLocked === true
      const ruleValue = mine?.rules?.find((r) => r.inEffect)?.value
      // The organisation's own layer holds a value ("" is none, which does not follow the site's) or nothing (follows).
      const follows = typeof mine?.value !== 'string'
      const own = typeof mine?.value === 'string' ? mine.value : ''
      let space = siteValue
      let source: 'site' | 'tenant' = 'site'
      if (siteLocked) space = siteValue
      else if (mine?.siteLocked && typeof ruleValue === 'string') space = ruleValue
      else if (!follows) [space, source] = [own, 'tenant']
      return status(c, c.params.id, own, follows, space, source, forced)
    },
  ],
]
