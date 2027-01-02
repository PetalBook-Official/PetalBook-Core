// How a space is open to its organization (docs/api.md, "Sharing: a space open to its organization"): the choice kept
// for the space, what the three settings make of it, and what the Space says. As everywhere in the fixtures no
// permission is checked; the settings are applied, since the pages show what they do.

import type {
  GeneralAccess,
  GeneralChoice,
  OpenTo,
  Permission,
  SharingReason,
  SpaceInfo,
  SpaceSharing,
} from '../../types.ts'
import { rfc3339 } from '../kit.ts'
import { HOME_ID, membershipsOf, tenantOfSpace } from '../places.ts'
import type { FixtureData, SpaceData } from './model.ts'

// The choice as the fixtures keep it: one word. The last two are the steps of the space's link.
export type SharingAccess = 'none' | 'read' | 'edit' | 'linkRead' | 'linkEdit'
export const ACCESS: SharingAccess[] = ['none', 'read', 'edit', 'linkRead', 'linkEdit']
const IN_ORG: SharingAccess[] = ACCESS.slice(0, 3)
export const byLink = (a: SharingAccess) => a === 'linkRead' || a === 'linkEdit'
export const edits = (a: SharingAccess) => a === 'edit' || a === 'linkEdit'
// What a choice gives without its link.
const withoutLink = (a: SharingAccess, home: boolean): SharingAccess =>
  !byLink(a) ? a : home ? 'none' : a === 'linkEdit' ? 'edit' : 'read'
// The word as the pair the API says, and back (undefined: no such pair).
export const generalOf = (a: SharingAccess): GeneralAccess =>
  a === 'none'
    ? { who: 'members', access: '' }
    : { who: byLink(a) ? 'signedIn' : 'organization', access: edits(a) ? 'edit' : 'read' }
export const accessOfGeneral = (g: Partial<GeneralAccess> | null | undefined) =>
  ACCESS.find((a) => generalOf(a).who === g?.who && generalOf(a).access === g?.access)
export function choicesOf(allowed: SharingAccess[]): GeneralChoice[] {
  const out: GeneralChoice[] = []
  for (const { who, access } of allowed.map(generalOf)) {
    const last = out.at(-1)
    if (last?.who === who) last.access.push(access)
    else out.push({ who, access: [access] })
  }
  return out
}
const OF_SETTING: Record<string, SharingAccess> = {
  members: 'none',
  organizationRead: 'read',
  organizationEdit: 'edit',
}
const permissionsOf = (a: SharingAccess): Permission[] => (a === 'none' ? [] : edits(a) ? ['read', 'write'] : ['read'])
const rank = (a: SharingAccess) => ACCESS.indexOf(a)

interface Rule {
  value: string
  by: 'site' | 'tenant'
  mode: string
  // Whose rule for the layers below `mode` is.
  modeBy: 'site' | 'tenant'
  options?: unknown[]
}
// A setting as the organization has it: the site's value and rule, then its own unless the site locked it.
export function settingOf(d: FixtureData, tenant: string, key: string): Rule {
  const site = d.admin.settings.find((s) => s.key === key)!.site
  const own = d.admin.tenantRules[tenant]?.[key]
  const out: Rule = {
    value: String(site.value),
    by: 'site',
    mode: site.lower.mode,
    modeBy: 'site',
    options: site.lower.options,
  }
  if (site.lower.mode === 'lock' || !own) return out
  if (own.value !== undefined && own.value !== null) Object.assign(out, { value: String(own.value), by: 'tenant' })
  if (own.lower) Object.assign(out, { mode: own.lower.mode, modeBy: 'tenant', options: own.lower.options })
  return out
}

// The widest step of a page, and whose value it is.
export const maxOpenOf = (d: FixtureData, tenant: string) => settingOf(d, tenant, 'sharing.maxOpen')
export const maxEditOf = (d: FixtureData, tenant: string) => settingOf(d, tenant, 'sharing.maxEdit')
export const numberOf = (d: FixtureData, tenant: string, key: string) => Number(settingOf(d, tenant, key).value)

interface Sharing {
  // Without an organization: a personal space, or one of the personal home.
  home: boolean
  forced: boolean
  allowed: SharingAccess[]
  reason: SharingReason | null
  // What a stored choice counts as.
  effect(stored: SharingAccess): SharingAccess
  // What a new space starts with.
  start: SharingAccess
}
export function sharingRules(d: FixtureData, tenant: string, personal = false): Sharing {
  const home = tenant === HOME_ID
  if (personal)
    return { home: true, forced: false, allowed: ['none'], reason: null, effect: () => 'none', start: 'none' }
  const open = settingOf(d, tenant, 'sharing.maxOpen')
  const edit = settingOf(d, tenant, 'sharing.maxEdit')
  const dflt = settingOf(d, tenant, 'sharing.spaceDefault')
  const linked = open.value === 'signedIn' || open.value === 'anyone'
  const cut = (a: SharingAccess): SharingAccess => {
    if (open.value === 'members') return 'none'
    if (byLink(a) && !linked) a = withoutLink(a, home)
    if (home && !byLink(a)) return 'none'
    // The organization's people may still edit where who came by the link may not.
    const max = home ? edit.value === 'signedIn' : edit.value !== 'members'
    return !edits(a) || max ? a : byLink(a) ? 'linkRead' : 'read'
  }
  // What can be chosen: editing by the link only where the link may give it.
  const offered = (a: SharingAccess) => cut(a) === a && (a !== 'linkEdit' || edit.value === 'signedIn')
  const value = OF_SETTING[dflt.value]
  if (dflt.mode === 'lock') {
    const forced = home ? 'none' : cut(value)
    const reason: SharingReason = { key: 'sharing.spaceDefault', by: dflt.modeBy, mode: 'lock', note: '' }
    return { home, forced: true, allowed: [forced], reason, effect: () => forced, start: forced }
  }
  // The setting has no value for the link: any rule for the layers below leaves it out.
  const byRule = (dflt.mode === 'allow' ? ACCESS : IN_ORG).filter(
    (a) =>
      a === 'none' ||
      (dflt.mode === 'tighten'
        ? rank(a) <= rank(value)
        : dflt.mode === 'restrict'
          ? (dflt.options ?? []).some((o) => OF_SETTING[String(o)] === a)
          : true),
  )
  const loosest = (a: SharingAccess) => {
    const b = byRule.includes(a) ? a : withoutLink(a, home)
    return byRule.filter((x) => rank(x) <= rank(b)).at(-1)!
  }
  const limit = (key: string, by: 'site' | 'tenant', mode: SharingReason['mode']): SharingReason => ({
    key,
    by,
    mode,
    note: '',
  })
  return {
    home,
    forced: false,
    allowed: byRule.filter(offered),
    reason: !linked
      ? limit('sharing.maxOpen', open.by, 'tighten')
      : edit.value !== 'signedIn'
        ? limit('sharing.maxEdit', edit.by, 'tighten')
        : byRule.length < ACCESS.length
          ? limit('sharing.spaceDefault', dflt.modeBy, dflt.mode as 'tighten' | 'restrict')
          : null,
    effect: (stored) => cut(loosest(stored)),
    start: home ? 'none' : cut(loosest(value)),
  }
}

const rulesOf = (d: FixtureData, s: SpaceData) => sharingRules(d, tenantOfSpace(s), s.info.personal)
// The general access in effect: a taken down space has no link.
export const effectOf = (d: FixtureData, s: SpaceData): SharingAccess => {
  const a = rulesOf(d, s).effect(s.access ?? 'none')
  return s.publishing.takenDown ? withoutLink(a, tenantOfSpace(s) === HOME_ID) : a
}
// What the space's organization has of it: 'none', 'read' or 'edit'.
export const accessOf = (d: FixtureData, s: SpaceData): SharingAccess =>
  withoutLink(effectOf(d, s), tenantOfSpace(s) === HOME_ID)
export const openToOf = (d: FixtureData, s: SpaceData): OpenTo => {
  const a = effectOf(d, s)
  return a === 'none' ? null : generalOf(a)
}

// The role kept for a space is the person's own or their groups'; '' for a space they are no member of.
export const isMember = (s: SpaceData) => s.info.role !== ''
const standsIn = (d: FixtureData, tenant: string) =>
  (d.admin.members[tenant] ?? []).some((m) => m.userId === d.auth.signedIn && m.state === 'active')

// What the link of the space gives the person who opened it: nothing to who stands in its organization.
export function linkGives(d: FixtureData, s: SpaceData, now = Date.now()): SharingAccess {
  const a = effectOf(d, s)
  const { link, openers } = s.sharing ?? { link: null, openers: [] }
  const who = d.auth.signedIn
  const org = tenantOfSpace(s) !== HOME_ID && membershipsOf(d, who ?? '').some((m) => m.id === tenantOfSpace(s))
  if (!who || org || !byLink(a) || !link || (link.ends !== null && link.ends <= now) || s.info.disabled) return 'none'
  if (!openers.some((o) => o.user === who && !o.blocked && o.link === link.id)) return 'none'
  return a === 'linkEdit' && maxEditOf(d, tenantOfSpace(s)).value === 'signedIn' ? 'edit' : 'read'
}

// Whether the link is all the person has of the space: they are no member, administer nothing of it and do not stand in
// its organization.
export function onlyByLink(d: FixtureData, s: SpaceData): boolean {
  return !isMember(s) && !s.info.permissions.includes('members') && linkGives(d, s) !== 'none'
}

// The routes of a space that are open to such a person (docs/api.md, "A whole space by its link"), as patterns of what
// follows `/api/spaces/{space}`. Every other route answers as if there were no such space.
const PAGE = '/pages/[^/]+'
const BY_LINK: [string[], RegExp][] = [
  [
    ['GET'],
    new RegExp(
      `^(|/pages|/pages/groups|${PAGE}|${PAGE}/(backlinks|links|headings)|/tree|/tags|/types|/views|/appearance|/sources|/templates|/templates/[^/]+|/files/.+)$`,
    ),
  ],
  [['PUT', 'DELETE'], /^\/(added|pin)$/],
  [['GET', 'PUT', 'DELETE', 'POST', 'PATCH'], /^\/favorites(\/.*)?$/],
  [['GET', 'PUT', 'DELETE'], new RegExp(`^${PAGE}/todo$`)],
  [['DELETE'], new RegExp(`^${PAGE}/draft$`)],
]
const BY_LINK_EDIT: [string[], RegExp][] = [
  [['POST'], /^\/pages$/],
  [['PUT', 'DELETE'], new RegExp(`^${PAGE}$`)],
  [['PUT'], new RegExp(`^${PAGE}/draft$`)],
  [['POST'], new RegExp(`^${PAGE}/(commit|move|assets)$`)],
  [['PATCH'], new RegExp(`^${PAGE}/props$`)],
  [['POST', 'PATCH', 'PUT', 'DELETE'], /^\/folders(\/(move|pins|style))?$/],
  [['POST'], /^\/pages\/batch$/],
  [['PUT'], /^\/views$/],
  [['PUT', 'DELETE'], /^\/tags(\/[^/]+)?$/],
  [['POST'], /^\/tags\/rename$/],
]
const HISTORY = new RegExp(`^${PAGE}/(history|versions/[^/]+)$`)

// What a request of a space answers a person who has only its link; null: the route answers it.
export function linkRefusal(d: FixtureData, method: string, path: string, body?: string) {
  const [, id, rest = ''] = /^\/api\/spaces\/([^/]+)(\/.*)?$/.exec(path) ?? []
  const s = id && [...d.spaces, ...d.admin.otherSpaces].find((x) => x.info.id === id)
  if (!s) return null
  const gone = { status: 404, code: 'not_found' as const, message: 'No such space.' }
  // The link was all of it, and no longer is anything: replaced, ended, given up or blocked.
  if (s.sharing?.link && !isMember(s) && withSharing(d, s, s.info).permissions.length === 0)
    return rest === '' ? null : gone
  if (!onlyByLink(d, s)) return null
  const edit = linkGives(d, s) === 'edit'
  const open = (list: [string[], RegExp][]) => list.some(([m, re]) => m.includes(method) && re.test(rest))
  // More pages in one change than somebody with only the link may ever make.
  if (edit && method === 'POST' && rest === '/pages/batch') {
    const { ids, op } = JSON.parse(body || '{}') as { ids?: unknown[]; op?: string }
    const max = op === 'set' || op === 'tags' ? 60 : 12
    if ((ids?.length ?? 0) > max)
      return { status: 409, code: 'link_pages_limit' as const, message: 'Too many pages.', extra: { current: { max } } }
  }
  if (open(BY_LINK) || (edit && open(BY_LINK_EDIT))) return null
  if (method === 'GET' && HISTORY.test(rest))
    return edit ? null : { status: 403, code: 'no_permission' as const, message: 'You need the write permission.' }
  return gone
}

// The Space with what its organization adds, or its link. For a person who is no member the role names what they hold.
export function withSharing(d: FixtureData, s: SpaceData, info: SpaceInfo): SpaceInfo {
  const openTo = d.auth.local ? null : openToOf(d, s)
  const access = d.auth.local ? 'none' : accessOf(d, s)
  const via = access !== 'none' && standsIn(d, tenantOfSpace(s))
  const linked = d.auth.local ? 'none' : linkGives(d, s)
  const member = isMember(s)
  const out: SpaceInfo = {
    ...info,
    viaOrganization: via,
    viaLink: linked !== 'none',
    added: !member && !!info.added,
    openTo,
  }
  if (linked !== 'none') {
    const permissions = [...new Set([...info.permissions, ...permissionsOf(linked)])]
    if (linked === 'edit' && !info.permissions.includes('write')) out.storeAfter = 6
    if (member || info.permissions.includes('members')) return { ...out, permissions }
    return {
      ...out,
      role: linked === 'edit' ? 'editor' : 'viewer',
      permissions,
      // Where the space is kept is not theirs to know.
      sync: 'local',
      storage: info.storage && { cache: info.storage.cache, assets: 'space', remote: null, assetsRemote: null },
    }
  }
  if (!via || member) return out
  // An administrator who is no member keeps the role '' and their own permissions beside the organization's.
  if (info.permissions.includes('members'))
    return { ...out, permissions: [...new Set([...permissionsOf(access), ...info.permissions])] }
  return { ...out, role: access === 'edit' ? 'editor' : 'viewer', permissions: permissionsOf(access) }
}

// Whether the space is in the person's list: as a member, or added and open now.
export const inList = (d: FixtureData, s: SpaceData): boolean => {
  const { viaOrganization, viaLink } = withSharing(d, s, s.info)
  return isMember(s) || (!!s.info.added && (!!viaOrganization || !!viaLink))
}

export function sharingOf(d: FixtureData, s: SpaceData): SpaceSharing {
  const r = rulesOf(d, s)
  const tenant = d.admin.tenants.find((t) => t.id === tenantOfSpace(s))
  const { permissions } = withSharing(d, s, s.info)
  const canLink = isMember(s) && permissions.includes('members') && permissions.includes('manage') && !s.info.personal
  const { link, openers } = s.sharing ?? { link: null, openers: [] }
  return {
    organization: r.home || !tenant ? null : { id: tenant.id, name: tenant.name },
    general: generalOf(s.info.personal ? 'none' : (s.access ?? 'none')),
    inEffect: generalOf(effectOf(d, s)),
    choices: choicesOf(r.allowed),
    reason: r.reason,
    link: link && {
      url: canLink ? `${d.auth.publicUrl}/l/${link.id}#${link.key}` : '',
      ends: link.ends === null ? null : rfc3339(link.ends),
      opened: permissions.includes('manage') ? openers.filter((o) => o.link === link.id && !o.blocked).length : 0,
    },
    takenDown: s.publishing.takenDown !== null,
    canChange: !s.info.personal && !r.forced && permissions.includes('members'),
    canLink,
    narrowOnly: s.info.role === '' && permissions.includes('members'),
  }
}
