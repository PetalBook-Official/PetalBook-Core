// The welcome pages (docs/api.md, "Welcome pages"): the template in effect for the site or for an organisation, measured
// against the caps, and the checks the server makes of a space named as the template (it exists, is not personal, belongs
// to the organisation when an organisation's own administrator names it, and fits the caps). The value itself is the
// ordinary setting `welcome.space`, written by the settings' routes.

import type { WelcomeStatus, WelcomeTemplate } from '../../types.ts'
import { HOME_ID, tenantOfSpace } from '../places.ts'
import { Refusal, type Ctx, type Route } from '../kit.ts'
import { current } from './auth.ts'

export const WELCOME_KEY = 'welcome.space'
export const WELCOME_MAX_PAGES = 200
export const WELCOME_MAX_BYTES = 50 << 20

const spacesOf = (c: Ctx) => [...c.data.spaces, ...c.data.admin.otherSpaces]
const spaceOf = (c: Ctx, id: string) => spacesOf(c).find((s) => s.info.id === id)
const isPersonal = (s: { info: { personal?: boolean } }) => s.info.personal === true

// What a space holds: its pages (the fixture's pages carry no attachments, so no bytes).
const measure = (pages: number) => ({ pages, bytes: 0 })

// The refusals of naming `id` as the template of a layer: `tenant` is the organisation of the layer ("" for the site's), and
// `own` is true when an organisation's own administrator writes it (the site may name any space).
export function welcomeCheck(c: Ctx, tenant: string, id: unknown) {
  if (id === null || id === undefined || id === '') return
  const s = typeof id === 'string' ? spaceOf(c, id) : undefined
  const own = tenant !== '' && current(c.data.auth)?.siteAdmin !== true
  if (!s || isPersonal(s) || (own && tenantOfSpace(s) !== tenant))
    throw new Refusal(400, 'welcome_space_unknown', 'There is no such space to use for the welcome pages.')
  if (s.pages.length > WELCOME_MAX_PAGES)
    throw new Refusal(
      409,
      'welcome_too_large',
      `That space has ${s.pages.length} pages; a template holds at most ${WELCOME_MAX_PAGES}.`,
    )
}

function templateOf(c: Ctx, id: string): WelcomeTemplate | null {
  if (id === '') return null
  const s = spaceOf(c, id)
  if (!s || isPersonal(s)) return { id, name: '', state: 'missing', pages: 0, bytes: 0, tenant: null }
  const t = tenantOfSpace(s)
  const org = t === HOME_ID ? undefined : c.data.admin.tenants.find((x) => x.id === t)
  const m = measure(s.pages.length)
  return {
    id,
    name: s.info.name,
    state: s.info.disabled
      ? 'disabled'
      : m.pages > WELCOME_MAX_PAGES || m.bytes > WELCOME_MAX_BYTES
        ? 'too_large'
        : 'ok',
    ...m,
    tenant: org ? { id: org.id, name: org.name } : null,
  }
}

const site = (c: Ctx) => c.data.admin.settings.find((x) => x.key === WELCOME_KEY)

function status(
  c: Ctx,
  own: string,
  space: string,
  source: 'site' | 'tenant' | 'none',
  locked: boolean,
): WelcomeStatus {
  return {
    own,
    effective: { space, source: space === '' ? 'none' : source },
    locked,
    template: templateOf(c, space),
    caps: { pages: WELCOME_MAX_PAGES, bytes: WELCOME_MAX_BYTES },
  }
}

export const welcomeRoutes: Route[] = [
  [
    'GET',
    '/api/admin/welcome',
    (c) => {
      const s = site(c)
      const own = typeof s?.site.value === 'string' ? s.site.value : ''
      return status(c, own, own, 'site', s?.site.lower.mode === 'lock')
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
      const own = typeof mine?.value === 'string' ? mine.value : ''
      let space = siteValue
      let source: 'site' | 'tenant' = 'site'
      if (siteLocked) space = siteValue
      else if (mine?.siteLocked && typeof ruleValue === 'string') space = ruleValue
      else if (typeof mine?.value === 'string') [space, source] = [own, 'tenant']
      return status(c, own, space, source, forced)
    },
  ],
]
