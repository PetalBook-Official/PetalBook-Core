// What the number of a setting counts, and the lengths, numbers and sizes people usually give it. A setting with usual
// values offers them to press, then any other under "Custom"; one without keeps its field, with the unit beside it.

import { SIZE_UNIT_BYTES } from '@/lib/bytes'

export type Unit =
  | 'days'
  | 'minutes'
  | 'hours'
  | 'people'
  | 'spaces'
  | 'pages'
  | 'organizations'
  | 'exports'
  | 'jobs'
  | 'times'
  | 'requests'
  | 'mails'
  | 'records'
  | 'repositories'
  | 'registrations'
  | 'percent'

const { MB, GB, TB } = SIZE_UNIT_BYTES

const of = (unit: Unit, ...keys: string[]) => keys.map((k) => [k, unit] as const)

export const UNITS: Readonly<Record<string, Unit>> = Object.fromEntries([
  ...of(
    'days',
    'recycle.days',
    'sessions.maxDays',
    'sessions.idleDays',
    'apps.maxDays',
    'apps.idleDays',
    'thirdParty.maxDays',
    'tokens.maxDays',
    'exports.days',
    'moderation.keepDays',
    'attachments.autoCleanupDays',
    'storage.remotes.graceDays',
    'storage.assets.graceDays',
    'storage.advanced.evictDays',
    'storage.advanced.evictDaysElevated',
    'storage.advanced.archiveDays',
    'storage.advanced.archiveDaysHigh',
    'storage.advanced.prefetch.activeDays',
    'sharing.guest.logDays',
    'audit.keepDays',
    'audit.retentionDays',
    'audit.optionalKeepDays',
    'audit.keepDays.security',
    'audit.keepDays.admin',
    'audit.keepDays.data',
    'audit.keepDays.system',
    'audit.keepDays.signins',
    'audit.keepDays.reads',
    'audit.keepDays.downloads',
    'audit.keepDays.api',
  ),
  ...of('minutes', 'signin.lockout.minutes', 'signin.windowMinutes'),
  ...of('hours', 'moderation.respondHours', 'storage.moveCooldownHours'),
  ...of(
    'people',
    'quota.people',
    'sharing.newPeoplePerHour',
    'sharing.peoplePerPage',
    'sharing.guest.perPage',
    'sharing.guest.editors',
  ),
  ...of('spaces', 'quota.spaces', 'quota.spacesPerPerson'),
  ...of('pages', 'quota.pages', 'quota.pagesPerPerson'),
  ...of('organizations', 'orgCreation.perPerson', 'orgCreation.perHour'),
  ...of('exports', 'exports.queueMax', 'exports.activePerPerson', 'exports.keptPerPerson'),
  ...of('jobs', 'jobs.maxRunning', 'jobs.perTenant'),
  ...of(
    'times',
    'signin.perMinute',
    'signin.maxFailures',
    'signin.maxAddressFailures',
    'domains.checksPerMinute',
    'sharing.guest.writesPerHour',
  ),
  ...of(
    'requests',
    'rate.apiPerMinute',
    'rate.mcpPerMinute',
    'rate.outboundPerMinute',
    'limits.credentialPerMinute',
    'outbound.perMinute',
    'outbound.tenantPerMinute',
  ),
  ...of('mails', 'rate.mailPerDay'),
  ...of('records', 'audit.keepRows'),
  ...of('repositories', 'storage.target.createsPerHour'),
  ...of('registrations', 'registration.perHour'),
  ...of('percent', 'exports.diskShare'),
])

// The keys whose numbers are a length of time: a stricter value of theirs is a shorter one.
export const isTime = (key: string) => ['days', 'minutes', 'hours'].includes(UNITS[key] ?? '')

// The keys whose 0 is "none of it", the strictest value, and not "no limit".
export const ZERO_IS_NONE: ReadonlySet<string> = new Set([
  'storage.remotes.graceDays',
  'storage.assets.graceDays',
  'storage.target.createsPerHour',
  'storage.pinnedBytes',
  'orgCreation.perPerson',
])

// `null` is no limit (or, for a key that says so, the rule above it); 0 is what some keys say it with.
export const USUAL: Readonly<Record<string, readonly (number | null)[]>> = {
  'sessions.idleDays': [7, 14, 30, 90],
  'sessions.maxDays': [30, 90, 180, 365],
  'apps.idleDays': [7, 30, 60, 90],
  'apps.maxDays': [90, 180, 365, null],
  'thirdParty.maxDays': [30, 90, 365, null],
  'tokens.maxDays': [30, 90, 365, null],
  'recycle.days': [7, 30, 90, 180],
  'sharing.guest.perPage': [5, 20, 50, 100],
  'sharing.guest.writesPerHour': [30, 60, 300, 1000],
  'sharing.guest.editors': [50, 100, 200],
  'sharing.guest.logDays': [7, 30, 90, 180],
  'exports.days': [1, 7, 30],
  'moderation.keepDays': [90, 180, 365],
  'moderation.respondHours': [24, 48, 72],
  'attachments.autoCleanupDays': [7, 30, 90, 365],
  'storage.remotes.graceDays': [7, 30, 90],
  'storage.assets.graceDays': [7, 30, 90],
  'storage.advanced.evictDays': [7, 14, 30, 90],
  'storage.advanced.evictDaysElevated': [7, 14, 30],
  'storage.advanced.archiveDays': [90, 180, 365, null],
  'storage.advanced.archiveDaysHigh': [30, 90, 180, null],
  'storage.advanced.prefetch.activeDays': [7, 30, 90, null],
  'storage.moveCooldownHours': [0, 1, 24, 72],
  'audit.keepDays': [30, 90, 365, 0],
  'audit.retentionDays': [0, 90, 180, 365],
  'audit.optionalKeepDays': [7, 30, 90],
  ...Object.fromEntries(
    ['security', 'admin', 'data', 'system', 'signins', 'reads', 'downloads', 'api'].map((k) => [
      `audit.keepDays.${k}`,
      [null, 30, 90, 365, 0],
    ]),
  ),
  'signin.lockout.minutes': [5, 15, 30, 60],
  'signin.windowMinutes': [5, 15, 60],
  'signin.perMinute': [10, 30, 60],
  'signin.maxFailures': [5, 10, 20],
  'signin.maxAddressFailures': [20, 50, 100],
  'orgCreation.perPerson': [1, 3, 10],
  'orgCreation.perHour': [null],
  'quota.spacesPerPerson': [3, 10, 50, 0],
  'quota.bytesPerPerson': [GB, 5 * GB, 20 * GB, null],
  'quota.pagesPerPerson': [1000, 10000, null],
  'quota.people': [null],
  'quota.spaces': [null],
  'quota.bytes': [10 * GB, 100 * GB, TB, null],
  'quota.pages': [null],
  'rate.apiPerMinute': [null],
  'rate.mcpPerMinute': [null],
  'rate.mailPerDay': [null],
  'rate.outboundPerMinute': [null],
  'files.maxBytes': [10 * MB, 25 * MB, 100 * MB, 256 * MB],
  'drop.maxBytes': [GB, 5 * GB, 10 * GB],
  'drop.maxFileBytes': [100 * MB, 500 * MB, GB],
  'exports.bytesPerPerson': [GB, 2 * GB, 10 * GB],
  'exports.maxBytes': [10 * GB, 20 * GB, 50 * GB],
}
