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
import { HOME_ID, tenantOfSpace } from '../places.ts'
import type { FixtureData, SpaceData } from './model.ts'

// The choice as the fixtures keep it: one word, as the server stores one role.
export type SharingAccess = 'none' | 'read' | 'edit'
export const ACCESS: SharingAccess[] = ['none', 'read', 'edit']
// The word as the pair the API says, and back (undefined: no such pair).
export const generalOf = (a: SharingAccess): GeneralAccess =>
  a === 'none' ? { who: 'members', access: '' } : { who: 'organization', access: a }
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
const PERMISSIONS: Record<SharingAccess, Permission[]> = { none: [], read: ['read'], edit: ['read', 'write'] }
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
function settingOf(d: FixtureData, tenant: string, key: string): Rule {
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
  // Nothing of an organization: a personal space, or one of the personal home.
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
  if (tenant === HOME_ID || personal)
    return { home: true, forced: false, allowed: ['none'], reason: null, effect: () => 'none', start: 'none' }
  const open = settingOf(d, tenant, 'sharing.maxOpen')
  const edit = settingOf(d, tenant, 'sharing.maxEdit')
  const dflt = settingOf(d, tenant, 'sharing.spaceDefault')
  const cut = (a: SharingAccess): SharingAccess =>
    open.value === 'members' ? 'none' : a === 'edit' && edit.value === 'members' ? 'read' : a
  const value = OF_SETTING[dflt.value]
  if (dflt.mode === 'lock') {
    const forced = cut(value)
    const reason: SharingReason = { key: 'sharing.spaceDefault', by: dflt.modeBy, mode: 'lock', note: '' }
    return { home: false, forced: true, allowed: [forced], reason, effect: () => forced, start: forced }
  }
  const byRule = ACCESS.filter(
    (a) =>
      a === 'none' ||
      (dflt.mode === 'tighten'
        ? rank(a) <= rank(value)
        : dflt.mode === 'restrict'
          ? (dflt.options ?? []).some((o) => OF_SETTING[String(o)] === a)
          : true),
  )
  const loosest = (a: SharingAccess) => byRule.filter((x) => rank(x) <= rank(a)).at(-1)!
  const limit = (key: string, by: 'site' | 'tenant', mode: SharingReason['mode']): SharingReason => ({
    key,
    by,
    mode,
    note: '',
  })
  return {
    home: false,
    forced: false,
    allowed: byRule.filter((a) => cut(a) === a),
    reason:
      open.value === 'members'
        ? limit('sharing.maxOpen', open.by, 'tighten')
        : edit.value === 'members'
          ? limit('sharing.maxEdit', edit.by, 'tighten')
          : byRule.length < ACCESS.length
            ? limit('sharing.spaceDefault', dflt.modeBy, dflt.mode as 'tighten' | 'restrict')
            : null,
    effect: (stored) => cut(loosest(stored)),
    start: cut(loosest(value)),
  }
}

const rulesOf = (d: FixtureData, s: SpaceData) => sharingRules(d, tenantOfSpace(s), s.info.personal)
export const accessOf = (d: FixtureData, s: SpaceData): SharingAccess => rulesOf(d, s).effect(s.access ?? 'none')
export const openToOf = (d: FixtureData, s: SpaceData): OpenTo => {
  const a = accessOf(d, s)
  return a === 'none' ? null : generalOf(a)
}

// The role kept for a space is the person's own or their groups'; '' for a space they are no member of.
export const isMember = (s: SpaceData) => s.info.role !== ''
const standsIn = (d: FixtureData, tenant: string) =>
  (d.admin.members[tenant] ?? []).some((m) => m.userId === d.auth.signedIn && m.state === 'active')

// The Space with what its organization adds. For a person who is no member the role names what they hold.
export function withSharing(d: FixtureData, s: SpaceData, info: SpaceInfo): SpaceInfo {
  const openTo = d.auth.local ? null : openToOf(d, s)
  const access = d.auth.local ? 'none' : accessOf(d, s)
  const via = openTo !== null && standsIn(d, tenantOfSpace(s))
  const member = isMember(s)
  const out: SpaceInfo = { ...info, viaOrganization: via, added: !member && !!info.added, openTo }
  if (!via || member) return out
  // An administrator who is no member keeps the role '' and their own permissions beside the organization's.
  if (info.permissions.includes('members'))
    return { ...out, permissions: [...new Set([...PERMISSIONS[access], ...info.permissions])] }
  return { ...out, role: access === 'edit' ? 'editor' : 'viewer', permissions: PERMISSIONS[access] }
}

// Whether the space is in the person's list: as a member, or added and open now.
export const inList = (d: FixtureData, s: SpaceData): boolean =>
  isMember(s) || (!!s.info.added && withSharing(d, s, s.info).viaOrganization === true)

export function sharingOf(d: FixtureData, s: SpaceData): SpaceSharing {
  const r = rulesOf(d, s)
  const tenant = d.admin.tenants.find((t) => t.id === tenantOfSpace(s))
  const { permissions } = withSharing(d, s, s.info)
  return {
    organization: r.home || !tenant ? null : { id: tenant.id, name: tenant.name },
    general: generalOf(r.home ? 'none' : (s.access ?? 'none')),
    inEffect: generalOf(accessOf(d, s)),
    choices: choicesOf(r.allowed),
    reason: r.reason,
    canChange: !r.home && !r.forced && permissions.includes('members'),
    narrowOnly: s.info.role === '' && permissions.includes('members'),
  }
}
