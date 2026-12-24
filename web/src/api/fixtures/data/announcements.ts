// The site's announcements as the fixtures keep them (docs/api.md, "Announcements"). Who read and closed one is by
// person, so a test can look at it from another device.
import type {
  AnnouncementColor,
  AnnouncementKind,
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
  rev: number
  published: number | null
  withdrawn: number | null
  sentBy: { id: string; name: string } | null
  created: number
  updated: number
  read: string[]
  closed: string[]
}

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
