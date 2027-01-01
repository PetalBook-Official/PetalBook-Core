import type { AdminSection } from '@/lib/urls'

// Where each setting of the server can be edited: one place for the site, and one for an organization where it has a
// layer of its own. Keys are named one by one (a test holds the list to the server's registry), so that a new one cannot
// land anywhere unseen. Free of React and of the admin pages: links outside the console are built from it.

// The groups of lines a settings tab has under its first block, each behind one line.
export type FoldId =
  | 'people'
  | 'admin'
  | 'accounts'
  | 'features'
  | 'quota'
  | 'rules'
  | 'files'
  | 'connections'
  | 'cache'
  | 'protection'
  | 'apps'
  | 'thirdParty'
  | 'captcha'
  | 'scope'
  | 'retention'
  | 'perKind'
  | 'more'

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
    ],
    people: ['people.showEmails', 'people.homeSearch'],
    admin: ['admin.viewAs.notify', 'admin.viewAs.approval', 'features.adminView'],
    accounts: ['accounts.multipleEmails', 'accounts.disabledData', 'users.emailNonAscii'],
    more: ['registration.perHour', 'groups.adminsAppoint', 'language.default'],
  },
  tenants: {
    first: ['features.tenancy', 'features.orgCreation', 'orgCreation.perPerson', 'orgCreation.plan'],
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
    more: ['orgCreation.perHour', 'tenants.newAuditDefault', 'domains.joinRole', 'domains.checksPerMinute'],
  },
  spaces: {
    first: [
      'sharing.maxOpen',
      'sharing.maxEdit',
      'sharing.spaceDefault',
      'publishing.site',
      'publishing.githubPages',
      'recycle.days',
    ],
    more: ['sharing.newPeoplePerHour', 'sharing.peoplePerPage', 'features.offline'],
  },
  storage: {
    first: ['storage.mode', 'storage.assets', 'files.maxBytes', 'attachments.types'],
    rules: [
      'storage.remotes.scope',
      'storage.remotes.graceDays',
      'storage.remotes.require',
      'storage.assets.separate',
      'storage.assets.scope',
      'storage.assets.graceDays',
      'storage.assets.ownStorageExempt',
      'storage.hosts',
      'storage.localSpaces.maxBytes',
    ],
    files: ['attachments.autoCleanup', 'attachments.autoCleanupDays', 'drop.maxBytes', 'drop.maxFileBytes'],
    connections: ['connections.useSiteApps', 'features.githubConnect', 'storage.partial.unsupported'],
    more: ['storage.moveCooldownHours', 'storage.target.createsPerHour', 'storage.pinnedBytes'],
  },
  exports: {
    first: ['exports.members', 'exports.days', 'exports.maxBytes'],
    more: [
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
    captcha: ['captcha.contexts'],
    more: ['signin.ssoOnly', 'signin.passkeyRoles', 'signin.emailFirst'],
  },
  mail: { first: ['mail.useSite', 'mail.ownSender', 'todos.email'] },
  links: { first: ['legal.termsUrl', 'legal.privacyUrl', 'legal.contact', 'legal.version'] },
  daily: { first: ['daily.own', 'daily.api', 'daily.languages', 'daily.default', 'daily.useSiteApis'] },
  audit: {
    first: ['audit.signins', 'audit.keepDays', 'features.tenantAudit'],
    scope: ['audit.reads', 'audit.downloads', 'audit.api', 'features.auditDownload'],
    retention: ['audit.retentionDays', 'audit.keepRows', 'audit.keepMode', 'audit.optionalKeepDays'],
    perKind: [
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
    first: ['rate.apiPerMinute', 'rate.mailPerDay', 'jobs.maxRunning'],
    more: [
      'rate.mcpPerMinute',
      'rate.outboundPerMinute',
      'limits.credentialPerMinute',
      'outbound.perMinute',
      'outbound.tenantPerMinute',
      'jobs.perTenant',
    ],
  },
}

// Keys whose only editor is a page of their own (not a settings tab).
export const SITE_OWN: Readonly<Record<string, SettingPlace>> = {
  'welcome.space': { section: 'users', tab: 'welcome' },
  'storage.siteBudget': { section: 'storage', tab: 'usage' },
  'storage.advanced': { section: 'storage', tab: 'usage' },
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
  'features.scim': at('security', 'scim'),
  'domains.joinRole': at('security', 'sso'),
  'limits.credentialPerMinute': at('security', 'settings', 'more'),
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
  'storage.advanced.evictDays': at('storage', 'settings', 'cache'),
  'storage.advanced.evictDaysElevated': at('storage', 'settings', 'cache'),
  'storage.advanced.archiveDays': at('storage', 'settings', 'cache'),
  'storage.advanced.archiveDaysHigh': at('storage', 'settings', 'cache'),
  'storage.advanced.prefetch.enabled': at('storage', 'settings', 'cache'),
  'storage.advanced.prefetch.activeDays': at('storage', 'settings', 'cache'),
}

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
