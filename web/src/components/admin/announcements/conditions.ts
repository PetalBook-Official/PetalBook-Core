// The conditions of an announcement in words, and the small things done with them. Who meets them is the server's to say.
import type { AnnouncementConditions, AnnouncementPlatform, PlatformCondition } from '@/api/announcements'
import { languages } from '@/i18n'
import { tan } from '@/i18n/announcements'
import { compareVersions } from '@/lib/versions'

const w = tan.who

export const PLATFORMS: AnnouncementPlatform[] = ['ios', 'android', 'windows', 'macos', 'linux', 'web']
export const NONE: AnnouncementConditions = { platforms: [], role: '', langs: [] }
export const hasAny = (c: AnnouncementConditions) => c.platforms.length > 0 || c.role !== '' || c.langs.length > 0

// As the server takes one (docs/api.md, "Versions of a platform").
const VERSION = /^\d+(\.\d+){0,3}(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?(\+[0-9A-Za-z.+-]*)?$/
export const versionOk = (v: string) => v.length <= 32 && VERSION.test(v)

export const languageName = (code: string) => languages.find((l) => l.code === code)?.name ?? code

export function versionWords({ from, below }: PlatformCondition): string {
  if (from && below) return w.between(from, below)
  return from ? w.from(from) : below ? w.below(below) : ''
}

// The platforms whose range of versions holds none. The server refuses to send such an announcement.
const emptyRanges = (c: AnnouncementConditions) =>
  c.platforms.filter((p) => p.from && p.below && compareVersions(p.from, p.below) >= 0)
export const cannotBeMet = (c: AnnouncementConditions | null) => c === null || emptyRanges(c).length > 0

// Platforms with the same versions are named together, in the order they were chosen.
function groups(platforms: PlatformCondition[]): { version: string; names: string[] }[] {
  const out: { version: string; names: string[] }[] = []
  for (const p of platforms) {
    const version = versionWords(p)
    const name = w.platforms[p.platform]
    const same = out.find((g) => g.version === version)
    if (same) same.names.push(name)
    else out.push({ version, names: [name] })
  }
  return out
}

// "Android、iOS 低于 1.4.0，组织管理员": for a list and the summary.
export function conditionsShort(c: AnnouncementConditions | null): string {
  if (!c) return w.unreadable
  if (!hasAny(c)) return w.everyone
  return [
    ...groups(c.platforms).map((g) => [g.names.join(w.joinPlatforms), g.version].filter(Boolean).join(' ')),
    c.role && w.orgAdmin,
    c.langs.map(languageName).join(w.joinPlatforms),
  ]
    .filter(Boolean)
    .join(w.joinParts)
}

// Who sees it, as a sentence.
export function conditionsSentence(c: AnnouncementConditions | null): string {
  if (!c) return w.unreadable
  if (!hasAny(c)) return w.all
  const empty = emptyRanges(c)
  if (empty.length) return tan.version.nobody(empty.map((p) => w.platforms[p.platform]).join(w.or))
  const devices = groups(c.platforms)
    .map((g) => w.onDevices(g.version, g.names.join(w.or)))
    .join(w.or)
  const said = w.sentence(devices, c.langs.map(languageName).join(w.or), c.role !== '')
  return c.platforms.some((p) => p.below) ? w.sentences(said, w.updates) : said
}
