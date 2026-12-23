// What public sites sent (docs/api.md, "Traffic of public sites"): the counters of a space, and the made-up sites a
// demo or a test lists. A counter whose space is not there is a space that was deleted for good: it is never listed.

import type { SpaceIcon, TrafficNumbers } from '../../types.ts'
import { DEFAULT_TENANT } from './admin.ts'
import { emptySpace, type FixtureData, type SpaceData } from './model.ts'

export interface TrafficCounter {
  space: string
  // One entry a UTC day, the oldest first and the last one today; at most 35.
  days: TrafficNumbers[]
}

// The server keeps 35 days.
export const KEPT_DAYS = 35
const MB = 1024 ** 2

// What one day sent: sent, pictures, downloads (in MB) and how often a page was opened.
export type DayInit = [sent: number, pictures?: number, downloads?: number, views?: number]

const numbers = ([sent, pictures = 0, downloads = 0, views = 0]: DayInit): TrafficNumbers => ({
  sent: Math.round(sent * MB),
  pictures: Math.round(pictures * MB),
  downloads: Math.round(downloads * MB),
  views: Math.round(views),
})

export interface SiteInit {
  id: string
  name: string
  // '' for a space that has no public name now.
  slug: string
  tenant?: string
  icon?: SpaceIcon
  down?: 'site' | 'organisation'
  // The days that had something, by how many days ago (0 is today).
  on?: Record<number, DayInit>
}

// A space with a public name (or one that gave it up) and what it sent.
export function addSite(d: FixtureData, init: SiteInit): SpaceData {
  const s = emptySpace({ id: init.id, name: init.name, icon: init.icon ?? null })
  s.tenant = init.tenant ?? DEFAULT_TENANT
  s.publishing.section = { ...s.publishing.section, site: init.slug !== '', slug: init.slug }
  if (init.down) s.publishing.takenDown = { at: Date.now() - 3_600_000, reason: 'A complaint', by: init.down }
  d.admin.otherSpaces.push(s)
  d.admin.traffic.push({
    space: init.id,
    days: Array.from({ length: KEPT_DAYS }, (_, i) => numbers(init.on?.[KEPT_DAYS - 1 - i] ?? [0])),
  })
  return s
}

// A number from 0.8 to 1.2 that is the same every time for the same site and day.
function wobble(seed: string, ago: number): number {
  let h = 2166136261
  for (const c of `${seed}:${ago}`) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return 0.8 + ((h >>> 0) % 401) / 1000
}

// 35 days of one site. `weekend` is how much of a working day a Saturday or a Sunday brings; `factor` shapes the whole
// by how long ago the day was (0 takes it to nothing).
function lively(
  id: string,
  base: DayInit,
  now: number,
  weekend: number,
  factor: (ago: number) => number = () => 1,
): Record<number, DayInit> {
  return Object.fromEntries(
    Array.from({ length: KEPT_DAYS }, (_, ago) => {
      const day = new Date(now - ago * 86_400_000).getUTCDay()
      const k = (day === 0 || day === 6 ? weekend : 1) * wobble(id, ago) * factor(ago)
      return [ago, base.map((v) => (v ?? 0) * k) as DayInit]
    }),
  )
}

// The demo's sites: several, in two organizations, busier on some days of the week, one with a sudden jump, one taken
// down by each layer (they fall to nothing), one that gave up its public name, one with a very long name, and counters
// left over from a space that was deleted for good.
export function seedTraffic(d: FixtureData, tenant = DEFAULT_TENANT, now = Date.now()) {
  const site = (init: Omit<SiteInit, 'on'>, base: DayInit, weekend: number, factor?: (ago: number) => number) =>
    addSite(d, { ...init, on: lively(init.id, base, now, weekend, factor) })
  site(
    { id: '01SPSITE01', name: 'Team handbook', slug: 'handbook', icon: { icon: 'book-open', color: 'blue' } },
    [170, 104, 32, 420],
    0.25,
  )
  site(
    { id: '01SPSITE02', name: '摄影作品集', slug: 'photos', tenant, icon: { emoji: '📷' } },
    [92, 86, 0, 150],
    1.8,
    (ago) => (ago === 0 ? 11 : ago === 1 ? 6 : 1),
  )
  site(
    {
      id: '01SPSITE03',
      name: 'Downloads of the spring workshop with a rather long name that has to wrap on a narrow phone',
      slug: 'spring-workshop-materials-and-recordings',
      icon: { emoji: '🌱' },
    },
    [610, 6, 590, 85],
    0.5,
  )
  site(
    { id: '01SPSITE04', name: 'Free prizes', slug: 'free-prizes', tenant, down: 'site' },
    [70, 16, 30, 260],
    1.2,
    (ago) => (ago < 4 ? 0 : ago < 8 ? 2.5 : 1),
  )
  site(
    { id: '01SPSITE07', name: 'Old flyers', slug: 'old-flyers', tenant, down: 'organisation' },
    [6, 2, 1, 24],
    0.7,
    (ago) => (ago < 12 ? 0 : 1),
  )
  site(
    { id: '01SPSITE05', name: '旧课程笔记', slug: '', icon: { icon: 'graduation-cap', color: 'green' } },
    [3, 0.8, 0, 14],
    0.4,
    (ago) => (ago < 9 ? 0 : 1),
  )
  site({ id: '01SPSITE06', name: 'Quiet garden', slug: 'garden' }, [0.11, 0.03, 0, 4], 1.5)
  d.admin.traffic.push({ space: '01SPGONE01', days: [numbers([5, 0, 0, 3])] })
}
