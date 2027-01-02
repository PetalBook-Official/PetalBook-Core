// The numbers the server takes for the settings (docs/api.md, "The settings"; `null` where a key may be it), held
// against what is offered to press and how a value that means something else than its number reads.
import { describe, expect, it } from 'vitest'
import { tt } from '@/i18n/tenants'
import { USUAL, ZERO_IS_NONE } from './units'

// [lowest, highest, may be null]
type Range = readonly [number, number, boolean?]
const days: Range = [1, 3650]
const grace: Range = [0, 365]
const KB = 1024
const ANY = 2 ** 50

const RANGES: Readonly<Record<string, Range>> = {
  'sessions.idleDays': [1, 365],
  'sessions.maxDays': days,
  'apps.idleDays': [1, 90],
  'apps.maxDays': [1, 3650, true],
  'thirdParty.maxDays': [1, 3650, true],
  'tokens.maxDays': [1, 3650, true],
  'recycle.days': [1, 365],
  'sharing.guest.perPage': [1, 100],
  'sharing.guest.writesPerHour': [1, 1000],
  'sharing.guest.editors': [1, 200],
  'sharing.guest.logDays': [1, 180],
  'exports.days': [1, 365],
  'moderation.keepDays': [30, 3650],
  'moderation.respondHours': [1, 720],
  'attachments.autoCleanupDays': [7, 365],
  'storage.remotes.graceDays': grace,
  'storage.assets.graceDays': grace,
  'storage.advanced.evictDays': [1, 365],
  'storage.advanced.evictDaysElevated': [1, 365],
  // The controller's document says "never" with 0; the setting of each key holds that as null and refuses 0.
  'storage.advanced.archiveDays': [1, 3650, true],
  'storage.advanced.archiveDaysHigh': [1, 3650, true],
  'storage.advanced.prefetch.activeDays': [1, 365, true],
  'storage.moveCooldownHours': [0, 720],
  'audit.keepDays': [0, 3650],
  'audit.retentionDays': [0, 3650],
  'audit.optionalKeepDays': days,
  ...Object.fromEntries(
    ['security', 'admin', 'data', 'system', 'signins', 'reads', 'downloads', 'api'].map((k) => [
      `audit.keepDays.${k}`,
      [0, 3650, true] as Range,
    ]),
  ),
  'signin.lockout.minutes': [1, 10080],
  'signin.windowMinutes': [1, 10080],
  'signin.perMinute': [1, 100000],
  'signin.maxFailures': [1, 100000],
  'signin.maxAddressFailures': [1, 100000],
  'orgCreation.perPerson': [0, 100],
  'orgCreation.perHour': [1, 100000, true],
  'quota.spacesPerPerson': [0, 10000],
  'quota.bytesPerPerson': [1, ANY, true],
  'quota.pagesPerPerson': [1, ANY, true],
  'quota.people': [0, ANY, true],
  'quota.spaces': [0, ANY, true],
  'quota.bytes': [0, ANY, true],
  'quota.pages': [0, ANY, true],
  'rate.apiPerMinute': [0, ANY, true],
  'rate.mcpPerMinute': [0, ANY, true],
  'rate.mailPerDay': [0, ANY, true],
  'rate.outboundPerMinute': [0, ANY, true],
  'files.maxBytes': [1, 256 * KB * KB],
  'drop.maxBytes': [1, ANY],
  'drop.maxFileBytes': [1, ANY],
  'exports.bytesPerPerson': [KB * KB, ANY],
  'exports.maxBytes': [KB * KB, ANY],
}

// The keys of a number whose 0 is not that many of it, or is best not read as a count.
const ZERO_SAYS = [
  'quota.spacesPerPerson',
  'storage.moveCooldownHours',
  'storage.advanced.archiveDays',
  'storage.advanced.archiveDaysHigh',
  'audit.keepDays',
  'audit.retentionDays',
  'audit.keepDays.security',
  'audit.keepDays.api',
  'orgCreation.perPerson',
  'storage.remotes.graceDays',
  'storage.assets.graceDays',
  'storage.target.createsPerHour',
  'storage.pinnedBytes',
]

describe('the numbers of the settings', () => {
  it.each(Object.entries(USUAL))('%s offers only what the server takes', (key, usual) => {
    const range = RANGES[key]
    expect(range, `${key} has no range here`).toBeDefined()
    const [min, max, nullable = false] = range!
    for (const v of usual) {
      if (v === null) expect(nullable, `${key}: null`).toBe(true)
      else expect(v >= min && v <= max, `${key}: ${v}`).toBe(true)
    }
  })

  it.each(ZERO_SAYS)('a 0 of %s reads in words', (key) => {
    expect(tt.settings.emptyValues[key]?.zero).toBeTruthy()
  })

  it('knows which zeros are none of it, each with words of its own', () => {
    for (const key of ZERO_IS_NONE) {
      expect(ZERO_SAYS).toContain(key)
    }
  })

  it('says "never" for the archive days as the server holds it', () => {
    for (const key of ['storage.advanced.archiveDays', 'storage.advanced.archiveDaysHigh']) {
      expect(USUAL[key]).toContain(null)
      expect(tt.settings.emptyValues[key]).toEqual({
        none: tt.settings.emptyValues[key]!.none,
        zero: expect.any(String),
      })
      expect(tt.settings.emptyValues[key]!.none).toBe(tt.settings.emptyValues[key]!.zero)
    }
  })
})
