// What the settings surface offers and where it lives in the address. Pure, so
// the rules (which sections a person sees, how an old address maps to one) are
// tested without rendering anything.

import { inLocalPlace, inShell, noticesByShell } from '@/lib/shell'
import { t } from '@/i18n'
import { tpl } from '@/i18n/places'

export type SectionId =
  | 'profile'
  | 'preferences'
  | 'notifications'
  | 'security'
  | 'tokens'
  | 'connections'
  | 'organizations'
  | 'general'
  | 'types'
  | 'templates'
  | 'members'
  | 'sync'
  | 'publishing'
  | 'import'
  | 'storage'
  | 'about'
export type GroupId = 'account' | 'space' | 'app'

export interface SectionDef {
  id: SectionId
  group: GroupId
}

// In the order of the navigation.
export const SECTIONS: readonly SectionDef[] = [
  { id: 'profile', group: 'account' },
  { id: 'preferences', group: 'account' },
  { id: 'notifications', group: 'account' },
  { id: 'security', group: 'account' },
  { id: 'tokens', group: 'account' },
  { id: 'connections', group: 'account' },
  { id: 'organizations', group: 'account' },
  { id: 'general', group: 'space' },
  { id: 'types', group: 'space' },
  { id: 'templates', group: 'space' },
  { id: 'members', group: 'space' },
  { id: 'sync', group: 'space' },
  { id: 'publishing', group: 'space' },
  { id: 'import', group: 'space' },
  // What an app takes on its device and what the person's spaces take on the server; then what this is and which version, last.
  { id: 'storage', group: 'app' },
  { id: 'about', group: 'app' },
]

export interface Visibility {
  // `undefined` until the session has been read.
  mode: 'single' | 'accounts' | undefined
  signedIn: boolean
  // A local engine whose spaces can follow a repository of the person's own (`local.sync`).
  localSync?: boolean
  // Whether the person administers a group (the account lists one with `admin`): its people are theirs to change.
  administersGroup?: boolean
  // Whether there is a space to show settings of.
  hasSpace: boolean
  // Whether the person may read that space (the people of a space are for its
  // members to see). Not the case for a disabled one.
  canRead: boolean
  // Whether the person may change that space's pages (an import writes them).
  canWrite: boolean
  // Whether the space lets the person export it (`canExport` of the space; absent is allowed).
  canExport?: boolean
  // Whether the person may manage that space (where its home page takes its text from is for them to say).
  canManage?: boolean
  // Whether the person may manage the people of that space: an administrator who is not a member may, and sees the names without reading the pages.
  canMembers?: boolean
  // That space is switched off: its members cannot be listed, but a member may
  // still leave it, and that is on the members section.
  disabled?: boolean
  // The spaces are still being read, so it is not yet known where Import & export belongs.
  spacesPending?: boolean
}

// Parts of a page that had a section of their own: its address (`/settings/blocked`) still leads to the part. Who may
// not have the part is led to the page without it.
export const MOVED = {
  blocked: { section: 'security', hash: '#blocked-heading', has: () => true },
  groups: {
    section: 'organizations',
    hash: '#my-admin-groups-heading',
    has: (v: Visibility) => hasGroupsPart(v),
  },
  home: { section: 'general', hash: '#home-heading', has: (v: Visibility) => hasHomePart(v) },
} as const satisfies Record<string, { section: SectionId; hash: string; has: (v: Visibility) => boolean }>
export type MovedId = keyof typeof MOVED
export const movedFrom = (v: string | undefined) =>
  v !== undefined && Object.hasOwn(MOVED, v) ? MOVED[v as MovedId] : undefined

// Under Organizations: the groups the person administers, whose people are theirs to change.
export const hasGroupsPart = (v: Visibility) => v.mode === 'accounts' && v.signedIn && v.administersGroup === true
// Under General: where the text on the space's home page comes from, for those who manage it to say.
export const hasHomePart = (v: Visibility) => v.hasSpace && v.canRead && v.canManage === true

// What Storage has: this device in an app, the cloud with an account.
export const hasStorageParts = (v: Pick<Visibility, 'mode' | 'signedIn'>): { device: boolean; cloud: boolean } => ({
  device: inShell(),
  cloud: v.mode === 'accounts' && v.signedIn && !inLocalPlace(),
})
// The part of it an address names: this device where none is.
export const STORAGE_PART = 'part'
export const CLOUD = 'cloud'
export const CLOUD_STORAGE_PATH = `/settings/storage?${STORAGE_PART}=${CLOUD}`

// Whether Import & export has something about the space: an import into it, or its export.
export const hasSpaceParts = (v: Visibility): boolean =>
  v.hasSpace && (v.canWrite || (v.canRead && v.canExport !== false))

// My exports and the copy of the account data: where each is on its page. `/settings/data`, the address of the section
// that held them before, still leads to My exports.
export const MY_EXPORTS_HASH = '#my-exports-heading'
export const MY_EXPORTS_PATH = `/settings/import${MY_EXPORTS_HASH}`
export const ACCOUNT_DATA_PATH = '/settings/profile#account-data-heading'
export const DELETE_ACCOUNT_PATH = '/settings/profile#delete-account-heading'

// The heading of a group of sections. The local place has no account: what stands under that one is the device's.
export const groupTitle = (group: SectionDef['group']): string =>
  group === 'account' && inLocalPlace() ? tpl.thisDevice : t.settingsUi.groups[group]

// Single-user mode has no account, no remote repository and no members: only
// what applies is listed. Accounts mode lists the space sections while there is
// a space. (The administration is not a section here: it has its own address,
// /admin.)
export function visibleSections(v: Visibility): SectionDef[] {
  if (v.mode === undefined) return []
  const account = v.mode === 'accounts' && v.signedIn
  const shown = SECTIONS.filter((s) => {
    switch (s.id) {
      // Tokens and connected apps can always be listed and revoked, so 'tokens' stays with the features off.
      case 'tokens':
      case 'profile':
      case 'security':
      case 'connections':
      case 'organizations':
        return v.mode === 'accounts' && v.signedIn
      case 'preferences':
      case 'about':
        return true
      // With an account there is what the server tells of; without one, the notices of this window, where it has any.
      case 'notifications':
        return (v.mode === 'accounts' && v.signedIn) || !inShell() || noticesByShell()
      case 'storage':
        return hasStorageParts(v).device || hasStorageParts(v).cloud
      case 'general':
        return v.hasSpace
      case 'types':
      case 'templates':
        // Reading the types is reading the space; changing them is for those who manage it.
        return v.hasSpace && v.canRead
      // Importing writes pages; exporting the space only reads them: the section is for whoever may do either. It also
      // holds the person's exports from every space, so a signed-in person always has it.
      case 'import':
        return hasSpaceParts(v) || (account && !v.spacesPending)
      case 'members':
        return v.mode === 'accounts' && v.hasSpace && (v.canRead || v.canMembers === true || v.disabled === true)
      case 'sync':
        return (v.mode === 'accounts' || v.localSync === true) && v.hasSpace
      // Public pages are served by the server: those who read the space see how it is published.
      case 'publishing':
        return v.mode === 'accounts' && v.hasSpace && v.canRead
    }
  })
  if (hasSpaceParts(v) || !shown.some((s) => s.id === 'import')) return shown
  // With nothing about a space on it, it is not listed under the heading of one: it goes with the account's sections.
  const rest = shown.filter((s) => s.id !== 'import')
  const at = rest.findIndex((s) => s.id === 'organizations')
  rest.splice(at, 0, { id: 'import', group: 'account' })
  return rest
}

// What this server cannot offer, as far as it is known now: a field is left out while it is not known (nothing is hidden
// on a guess). Such a section is not listed in the navigation, but its address still opens it, with the short explanation
// of why there is nothing to do.
export interface Availability {
  // The platforms the person can connect an account to and the server has set up.
  connectable?: number
  // Tokens and connected apps are both switched off; what the person made before can still be revoked, so the section stays
  // while `kept` (their tokens and connected apps) is not zero.
  tokensOff?: boolean
  kept?: number
  // Neither public site nor GitHub Pages is allowed for the space, and nothing of it is set up or published.
  publishingOff?: boolean
}

export function unavailableSections(a: Availability): SectionId[] {
  const out: SectionId[] = []
  if (a.connectable === 0) out.push('connections')
  if (a.tokensOff === true && a.kept === 0) out.push('tokens')
  if (a.publishingOff === true) out.push('publishing')
  return out
}

export const groupsOf = (sections: readonly SectionDef[]): { group: GroupId; sections: SectionDef[] }[] => {
  const out: { group: GroupId; sections: SectionDef[] }[] = []
  for (const s of sections) {
    const last = out[out.length - 1]
    if (last && last.group === s.group) last.sections.push(s)
    else out.push({ group: s.group, sections: [s] })
  }
  return out
}

export const isSectionId = (v: unknown): v is SectionId => SECTIONS.some((s) => s.id === v)

// With a space, the address is that space's settings wherever it is opened, in another tab too (useHeldSettingsSpace).
export const settingsPath = (section: SectionId, space?: string) =>
  `/settings/${section}${space ? `?space=${encodeURIComponent(space)}` : ''}`

// Where `/settings` goes: the first section there is.
export const defaultSection = (v: Visibility): SectionId => visibleSections(v)[0]?.id ?? 'preferences'

// The section an address asks for, or what to show instead when it names one
// that does not exist or that this person does not have (a member asking for
// the administrator's page).
export function resolveSection(requested: string | undefined, v: Visibility): SectionId {
  const shown = visibleSections(v)
  if (isSectionId(requested) && shown.some((s) => s.id === requested)) return requested
  return defaultSection(v)
}

// The pages below a section, each at an address under the section's: `/settings/security/add`.
export type BelowId = 'add'
const BELOW: Partial<Record<SectionId, readonly BelowId[]>> = { security: ['add'] }

export const belowPath = (section: SectionId, below: BelowId) => `/settings/${section}/${below}`

// What an address of the settings names: a section, by any name, and a page below it. null: not an address of the
// settings, which nothing deeper than these is.
export function settingsPlace(pathname: string): { section?: string; below?: BelowId } | null {
  const m = /^\/settings(?:\/([^/]+)(?:\/([^/]+))?)?\/?$/.exec(pathname)
  if (!m) return null
  const [, section, deeper] = m
  if (deeper === undefined) return { section }
  const below = isSectionId(section) ? BELOW[section]?.find((b) => b === deeper) : undefined
  return below ? { section, below } : null
}

// `/settings/<section>` (or a page below it) -> the section; `/settings` -> null (no section named);
// anything else is not a settings address.
export function sectionFromPath(pathname: string): SectionId | null | undefined {
  const place = settingsPlace(pathname)
  if (!place) return undefined
  return isSectionId(place.section) ? place.section : null
}
