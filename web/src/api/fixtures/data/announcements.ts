// The site's announcements as the fixtures keep them (docs/api.md, "Announcements"). Who read and closed one is by
// person, so a test can look at it from another device.
import type {
  AnnouncementColor,
  AnnouncementConditions,
  AnnouncementKind,
  AnnouncementPlatform,
  AnnouncementState,
  AnnouncementText,
} from '../../announcementTypes.ts'

export interface AnnouncementRec {
  id: string
  state: AnnouncementState
  kind: AnnouncementKind
  color: AnnouncementColor
  bar: boolean
  barDays: number
  barUntil: number | null
  lang: string
  texts: Record<string, AnnouncementText>
  // null: kept, and not readable.
  conditions: AnnouncementConditions | null
  reach: { people: number; devices: number } | null
  rev: number
  published: number | null
  withdrawn: number | null
  sentBy: { id: string; name: string } | null
  created: number
  updated: number
  read: string[]
  closed: string[]
}

export interface DeviceRec {
  platform: AnnouncementPlatform
  // "": not known.
  version: string
}
// Someone the counts know who is no account of the fixtures: a crowd to write to.
export interface CrowdPerson {
  lang: string
  orgAdmin: boolean
  devices: DeviceRec[]
}
// A draft shown to its writer alone.
export interface ShownDraft {
  id: string
  user: string
  draft: string
  at: number
  until: number
  kind: AnnouncementKind
  color: AnnouncementColor
  bar: boolean
  lang: string
  text: AnnouncementText
  read: boolean
}
export interface AnnouncingData {
  crowd: CrowdPerson[]
  // The devices of the fixtures' own accounts, by their id; one that is not named has the web alone.
  devices: Record<string, DeviceRec[]>
  shown: ShownDraft[]
}
export const createAnnouncing = (): AnnouncingData => ({ crowd: [], devices: {}, shown: [] })

export const noConditions = (): AnnouncementConditions => ({ platforms: [], role: '', langs: [] })

const DAY = 86_400_000

export function announcement(patch: Partial<AnnouncementRec> & { id: string }): AnnouncementRec {
  const now = patch.updated ?? patch.published ?? Date.now()
  const kind = patch.kind ?? 'general'
  const barDays = patch.barDays ?? (kind === 'urgent' ? 30 : 7)
  const published = patch.published ?? null
  return {
    state: published === null ? 'draft' : 'live',
    kind,
    color: kind === 'warning' ? 'amber' : kind === 'urgent' ? 'red' : 'blue',
    bar: kind !== 'general',
    barDays,
    barUntil: published !== null && kind !== 'general' ? published + barDays * DAY : null,
    lang: 'en-US',
    texts: {},
    conditions: noConditions(),
    reach: published === null ? null : { people: 1, devices: 1 },
    rev: 1,
    published,
    withdrawn: null,
    sentBy: published === null ? null : { id: '01FXADMIN0', name: 'Wu' },
    created: now,
    updated: now,
    read: [],
    closed: [],
    ...patch,
  }
}

// A sent one with its texts in both languages.
export const sentAnnouncement = (
  id: string,
  kind: AnnouncementKind,
  zh: [string, string],
  en: [string, string],
  published = Date.now() - 3_600_000,
) =>
  announcement({
    id,
    kind,
    published,
    lang: 'zh-CN',
    texts: { 'zh-CN': { title: zh[0], body: zh[1] }, 'en-US': { title: en[0], body: en[1] } },
  })

// A thousand and more people on the versions in use, the same at every start (the dev mock's MOCK_ANNOUNCEMENTS).
export function seedCrowd(d: AnnouncingData) {
  const versions: Partial<Record<AnnouncementPlatform, [version: string, share: number][]>> = {
    android: [
      ['1.4.0', 6],
      ['1.3.2', 9],
      ['1.3.0', 4],
      ['1.2.5', 1],
      ['', 1],
    ],
    ios: [
      ['1.4.0', 14],
      ['1.3.2', 5],
      ['1.3.0', 1],
    ],
    windows: [
      ['1.4.1', 5],
      ['1.4.0', 9],
      ['1.3.1', 3],
    ],
    macos: [
      ['1.4.1', 8],
      ['1.3.1', 2],
    ],
    linux: [['1.4.0', 1]],
  }
  const on = (platform: AnnouncementPlatform, n: number): DeviceRec => {
    const of = versions[platform]
    if (!of) return { platform, version: '' }
    let at = n % of.reduce((sum, [, share]) => sum + share, 0)
    for (const [version, share] of of) if ((at -= share) < 0) return { platform, version }
    return { platform, version: '' }
  }
  for (let i = 0; i < 1240; i++) {
    const devices: DeviceRec[] = []
    if (i % 5 !== 0) devices.push({ platform: 'web', version: '' })
    if (i % 6 === 0) devices.push(on('android', i / 6))
    if (i % 4 === 1) devices.push(on('ios', (i - 1) / 4))
    if (i % 7 === 0) devices.push(on('windows', i / 7))
    if (i % 9 === 2) devices.push(on('macos', (i - 2) / 9))
    if (i % 90 === 5) devices.push(on('linux', i))
    d.crowd.push({ lang: i % 5 === 3 ? 'en-US' : i % 97 === 0 ? '' : 'zh-CN', orgAdmin: i % 8 === 0, devices })
  }
}
