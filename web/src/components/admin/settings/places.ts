import type { AdminSection } from '@/lib/urls'

// Where each setting of the server can be edited: one place for the site, and one for an organization where it has a
// layer of its own. Keys are named one by one (a test holds the list to the server's registry), so that a new one cannot
// land anywhere unseen. Free of React and of the admin pages: links outside the console are built from it.

// The groups a long settings tab can have, each behind one line, in the order they are drawn.
export const FOLDS = [
  'people',
  'accounts',
  'features',
  'quota',
  'repos',
  'disk',
  'archive',
  'protection',
  'apps',
  'thirdParty',
  'retention',
] as const
export type FoldId = (typeof FOLDS)[number]

export type Group = 'first' | FoldId

export interface SettingPlace {
  section: AdminSection
  // The last part of the address: `settings`, or the page whose own editor holds the key.
  tab: string
  // Where on a settings tab: the block at the top (`first`), a group, or nowhere for a page's own editor.
  group?: Group
}

// A settings tab: its first block in order, then its groups in order.
export type TabGroups = Partial<Record<Group, readonly string[]>>

export const SITE_TABS: Partial<Record<AdminSection, TabGroups>> = {
  users: {
    first: [
      'registration.mode',
      'registration.approval',
      'registration.domains',
      'quota.spacesPerPerson',
      'quota.bytesPerPerson',
      'quota.pagesPerPerson',
      'language.default',
    ],
    people: [
      'people.showEmails',
      'people.homeSearch',
      'admin.viewAs.notify',
      'admin.viewAs.approval',
      'features.adminView',
      'groups.adminsAppoint',
    ],
    accounts: ['accounts.multipleEmails', 'accounts.disabledData', 'users.emailNonAscii', 'registration.perHour'],
  },
  tenants: {
    first: [
      'features.tenancy',
      'features.orgCreation',
      'orgCreation.perPerson',
      'orgCreation.perHour',
      'orgCreation.plan',
      'tenants.newAuditDefault',
      'domains.joinRole',
      'domains.checksPerMinute',
    ],
    features: [
      'features.ownSso',
      'features.domains',
      'features.idpAdmins',
      'features.scim',
      'features.ownCaptcha',
      'features.ownConnections',
      'features.ownGithub',
      'features.ownDaily',
      'features.customRoles',
    ],
    quota: ['quota.people', 'quota.spaces', 'quota.bytes', 'quota.pages'],
  },
  spaces: {
    first: [
      'sharing.maxOpen',
      'sharing.maxEdit',
      'sharing.spaceDefault',
      'publishing.site',
      'publishing.githubPages',
      'recycle.days',
      'sharing.newPeoplePerHour',
      'sharing.peoplePerPage',
      'features.offline',
    ],
  },
  storage: {
    first: [
      'storage.mode',
      'storage.assets',
      'files.maxBytes',
      'attachments.types',
      'drop.maxBytes',
      'drop.maxFileBytes',
      'features.githubConnect',
      'connections.useSiteApps',
    ],
    repos: [
      'storage.remotes.scope',
      'storage.remotes.graceDays',
      'storage.remotes.require',
      'storage.assets.separate',
      'storage.assets.scope',
      'storage.assets.graceDays',
      'storage.assets.ownStorageExempt',
      'storage.hosts',
      'storage.localSpaces.maxBytes',
      'storage.partial.unsupported',
      'storage.target.createsPerHour',
    ],
    disk: [
      'attachments.autoCleanup',
      'attachments.autoCleanupDays',
      'storage.pinnedBytes',
      'storage.moveCooldownHours',
    ],
  },
  exports: {
    first: [
      'exports.members',
      'exports.days',
      'exports.maxBytes',
      'exports.queueMax',
      'exports.diskShare',
      'exports.activePerPerson',
      'exports.keptPerPerson',
      'exports.bytesPerPerson',
    ],
  },
  statistics: { first: ['usage.overview'] },
  security: {
    first: [
      'signin.mode',
      'signin.social',
      'signin.emailCode',
      'signin.emailFirst',
      'features.passkeys',
      'sessions.maxDays',
      'sessions.idleDays',
    ],
    protection: [
      'signin.lockout.enabled',
      'signin.lockout.minutes',
      'signin.lockout.scope',
      'signin.perMinute',
      'signin.maxFailures',
      'signin.maxAddressFailures',
      'signin.windowMinutes',
      'signin.passkeyRoles',
      'signin.ssoOnly',
      'captcha.contexts',
    ],
    apps: [
      'apps.access',
      'apps.platforms',
      'apps.idleDays',
      'apps.maxDays',
      'apps.minVersion.desktop',
      'apps.minVersion.ios',
      'apps.minVersion.android',
    ],
    thirdParty: ['thirdParty.access', 'thirdParty.maxDays', 'tokens.access', 'tokens.maxDays'],
  },
  mail: { first: ['mail.useSite', 'mail.ownSender', 'todos.email'] },
  links: { first: ['legal.termsUrl', 'legal.privacyUrl', 'legal.contact', 'legal.version'] },
  daily: { first: ['daily.useSiteApis'] },
  audit: {
    first: [
      'audit.signins',
      'audit.reads',
      'audit.downloads',
      'audit.api',
      'features.tenantAudit',
      'features.auditDownload',
      'audit.keepDays',
    ],
    retention: [
      'audit.retentionDays',
      'audit.keepRows',
      'audit.keepMode',
      'audit.optionalKeepDays',
      'audit.keepDays.security',
      'audit.keepDays.admin',
      'audit.keepDays.data',
      'audit.keepDays.system',
      'audit.keepDays.signins',
      'audit.keepDays.reads',
      'audit.keepDays.downloads',
      'audit.keepDays.api',
    ],
  },
  reports: { first: ['moderation.filter', 'moderation.respondHours', 'moderation.keepDays'] },
  feedback: { first: ['features.feedback', 'feedback.publicUrl'] },
  status: {
    first: [
      'rate.apiPerMinute',
      'rate.mailPerDay',
      'jobs.maxRunning',
      'rate.mcpPerMinute',
      'rate.outboundPerMinute',
      'limits.credentialPerMinute',
      'outbound.perMinute',
      'outbound.tenantPerMinute',
      'jobs.perTenant',
    ],
  },
}

// Keys that at the site are typed in a form standing among the lines of their tab, not on a line of their own, with
// the id of the form's line. An organization has plain lines for those it has a layer of.
export const SITE_FORM: Readonly<Record<string, string>> = {
  'storage.remotes.scope': 'storage-line:scope',
  'storage.remotes.graceDays': 'storage-line:grace',
  'storage.remotes.require': 'storage-line:require',
  'storage.assets.separate': 'storage-line:separate',
  'storage.assets.scope': 'storage-line:assetsScope',
  'storage.assets.graceDays': 'storage-line:assetsGrace',
  'storage.assets.ownStorageExempt': 'site:storage.assets.ownStorageExempt',
  'storage.hosts': 'storage-line:hosts',
  'storage.localSpaces.maxBytes': 'storage-line:maxMiB',
}

// Keys whose only editor is a page of their own (not a settings tab).
export const SITE_OWN: Readonly<Record<string, SettingPlace>> = {
  'daily.own': { section: 'daily', tab: 'settings' },
  'daily.api': { section: 'daily', tab: 'settings' },
  'daily.default': { section: 'daily', tab: 'settings' },
  'daily.languages': { section: 'daily', tab: 'settings' },
  'welcome.space': { section: 'users', tab: 'welcome' },
  'storage.siteBudget': { section: 'storage', tab: 'usage' },
  'storage.advanced': { section: 'storage', tab: 'usage' },
  // At the site the controller's values are fields of its advanced settings, with the rule for organizations there.
  'storage.advanced.evictDays': { section: 'storage', tab: 'usage' },
  'storage.advanced.evictDaysElevated': { section: 'storage', tab: 'usage' },
  'storage.advanced.archiveDays': { section: 'storage', tab: 'usage' },
  'storage.advanced.archiveDaysHigh': { section: 'storage', tab: 'usage' },
  'storage.advanced.prefetch.enabled': { section: 'storage', tab: 'usage' },
  'storage.advanced.prefetch.activeDays': { section: 'storage', tab: 'usage' },
  'captcha.provider': { section: 'security', tab: 'captcha' },
  'thirdParty.apps': { section: 'security', tab: 'access' },
  'audit.places': { section: 'audit', tab: 'places' },
  'moderation.words': { section: 'reports', tab: 'words' },
}

const placed = new Map<string, SettingPlace>()
for (const [section, groups] of Object.entries(SITE_TABS))
  for (const [group, keys] of Object.entries(groups))
    for (const key of keys)
      placed.set(key, { section: section as AdminSection, tab: 'settings', group: group as Group })
for (const [key, place] of Object.entries(SITE_OWN)) placed.set(key, place)

export const sitePlace = (key: string): SettingPlace | undefined => placed.get(key)

const at = (section: AdminSection, tab: string, group?: Group): SettingPlace => ({ section, tab, group })

// Where an organization's console differs from the site's: sections it does not have, and pages of its own.
const ORG_MOVES: Readonly<Record<string, SettingPlace>> = {
  'storage.advanced.evictDays': at('storage', 'settings', 'archive'),
  'storage.advanced.evictDaysElevated': at('storage', 'settings', 'archive'),
  'storage.advanced.archiveDays': at('storage', 'settings', 'archive'),
  'storage.advanced.archiveDaysHigh': at('storage', 'settings', 'archive'),
  'storage.advanced.prefetch.enabled': at('storage', 'settings', 'archive'),
  'storage.advanced.prefetch.activeDays': at('storage', 'settings', 'archive'),
  'features.scim': at('security', 'scim'),
  'domains.joinRole': at('security', 'sso'),
  'limits.credentialPerMinute': at('security', 'settings', 'protection'),
  'mail.useSite': at('settings', 'mail'),
  'todos.email': at('settings', 'mail', 'first'),
  'legal.termsUrl': at('settings', 'general', 'first'),
  'legal.privacyUrl': at('settings', 'general', 'first'),
  'legal.contact': at('settings', 'general', 'first'),
  'legal.version': at('settings', 'general', 'first'),
  'daily.own': at('settings', 'daily', 'first'),
  'daily.api': at('settings', 'daily', 'first'),
  'daily.default': at('settings', 'daily', 'first'),
  'daily.useSiteApis': at('settings', 'daily'),
}

// Where an organization's page has a control of its own for the key, in place of a line. (An emergency session does not
// reach those pages, and has the line.)
export const ORG_FORM: ReadonlySet<string> = new Set(['mail.useSite', 'daily.useSiteApis'])

// An emergency session does not reach the pages below, so their keys are plain rows on a page it does reach.
const EMERGENCY_MOVES: Readonly<Record<string, SettingPlace>> = {
  'features.scim': at('security', 'settings', 'first'),
  'mail.useSite': at('settings', 'general', 'first'),
  'todos.email': at('settings', 'general', 'first'),
  'daily.own': at('settings', 'general', 'first'),
  'daily.api': at('settings', 'general', 'first'),
  'daily.default': at('settings', 'general', 'first'),
  'daily.useSiteApis': at('settings', 'general', 'first'),
}

// Keys an organization has a layer for that an emergency session has no editor for: their editors are pages of their own.
const NOT_IN_EMERGENCY = new Set(['welcome.space', 'thirdParty.apps', 'moderation.words'])

// The organization's place of a key that has a layer of its own there (the server's list says which do).
export function orgPlace(key: string, { emergency = false } = {}): SettingPlace | undefined {
  if (emergency) {
    if (NOT_IN_EMERGENCY.has(key)) return undefined
    const moved = EMERGENCY_MOVES[key]
    if (moved) return moved
  }
  return ORG_MOVES[key] ?? sitePlace(key)
}

// The address of a setting: its page, and the key for the page to open. `path` is the console's own (`useAdminPaths`).
export function settingPath(
  key: string,
  path: (section: AdminSection, tab: string) => string,
  { org = false } = {},
): string {
  const place = (org ? orgPlace(key) : sitePlace(key)) ?? { section: 'status', tab: 'settings' }
  return `${path(place.section, place.tab)}?setting=${key}`
}

// A page of up to this many lines shows them all.
export const ALL_SHOWN = 10
// A group of fewer lines than this is no group: they stand in the open.
export const GROUP_LEAST = 4

// The lines of a settings tab: those on show, in their order, and the groups. `items` are the lines the page really has,
// after whatever is hidden from this reader; `extra` counts the settings of a group's own form.
export function arrange<T>(
  items: readonly T[],
  groupOf: (item: T) => Group | undefined,
  extra: Partial<Record<FoldId, number>> = {},
): { shown: T[]; folds: { id: FoldId; items: T[] }[] } {
  const total = items.length + Object.values(extra).reduce((a, n) => a + n, 0)
  const size = (id: FoldId) => items.filter((it) => groupOf(it) === id).length + (extra[id] ?? 0)
  const grouped = total > ALL_SHOWN ? FOLDS.filter((id) => size(id) >= GROUP_LEAST || extra[id]) : []
  const inGroup = (it: T) => grouped.some((id) => groupOf(it) === id)
  const first = items.filter((it) => groupOf(it) === 'first')
  // What is in no group drawn follows the top lines, in the order of the groups.
  const rest = [...FOLDS, undefined].flatMap((id) => items.filter((it) => groupOf(it) === id && !inGroup(it)))
  return {
    shown: [...first, ...rest],
    folds: grouped.map((id) => ({ id, items: items.filter((it) => groupOf(it) === id) })),
  }
}
