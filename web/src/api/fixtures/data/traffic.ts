// What public sites sent (docs/api.md, "Traffic of public sites"): the counters of a space, and the made-up sites a
// demo or a test lists. A counter whose space is not there is a space that was deleted for good: it is never listed.

import type { TrafficBytes } from '../../types.ts'
import { DEFAULT_TENANT } from './admin.ts'
import { emptySpace, type FixtureData, type SpaceData } from './model.ts'

export interface TrafficCounter {
  space: string
  today: TrafficBytes
  days30: TrafficBytes
}

const MB = 1024 ** 2
const bytes = (sent: number, pictures = 0, downloads = 0): TrafficBytes => ({
  sent: Math.round(sent * MB),
  pictures: Math.round(pictures * MB),
  downloads: Math.round(downloads * MB),
})

export interface SiteInit {
  id: string
  name: string
  // '' for a space that has no public name now.
  slug: string
  tenant?: string
  // In MB: sent, pictures, downloads.
  today?: [number, number?, number?]
  days30?: [number, number?, number?]
  down?: 'site' | 'organisation'
}

// A space with a public name (or one that gave it up) and what it sent.
export function addSite(d: FixtureData, init: SiteInit): SpaceData {
  const s = emptySpace({ id: init.id, name: init.name })
  s.tenant = init.tenant ?? DEFAULT_TENANT
  s.publishing.section = { ...s.publishing.section, site: init.slug !== '', slug: init.slug }
  if (init.down) s.publishing.takenDown = { at: Date.now() - 3_600_000, reason: 'A complaint', by: init.down }
  d.admin.otherSpaces.push(s)
  const [a, b, c] = init.today ?? [0]
  const [x, y, z] = init.days30 ?? [0]
  d.admin.traffic.push({ space: init.id, today: bytes(a, b, c), days30: bytes(x, y, z) })
  return s
}

// The demo's sites: several, in two organizations, one taken down by each layer, one without a public name, one with a very long
// name, and counters left over from a space that was deleted for good.
export function seedTraffic(d: FixtureData, tenant = DEFAULT_TENANT) {
  addSite(d, {
    id: '01SPSITE01',
    name: 'Team handbook',
    slug: 'handbook',
    today: [184, 121, 36],
    days30: [5230, 3900, 720],
  })
  addSite(d, {
    id: '01SPSITE02',
    name: '摄影作品集',
    slug: 'photos',
    tenant,
    today: [1430, 1402, 0],
    days30: [2900, 2850, 0],
  })
  addSite(d, {
    id: '01SPSITE03',
    name: 'Downloads of the spring workshop with a rather long name that has to wrap on a narrow phone',
    slug: 'spring-workshop-materials-and-recordings',
    today: [62, 1, 58],
    days30: [18600, 220, 18100],
  })
  addSite(d, {
    id: '01SPSITE04',
    name: 'Free prizes',
    slug: 'free-prizes',
    tenant,
    today: [12, 3, 2],
    days30: [940, 210, 400],
    down: 'site',
  })
  addSite(d, {
    id: '01SPSITE07',
    name: 'Old flyers',
    slug: 'old-flyers',
    tenant,
    today: [8, 2, 1],
    days30: [120, 40, 10],
    down: 'organisation',
  })
  addSite(d, { id: '01SPSITE05', name: '旧课程笔记', slug: '', days30: [48, 12, 0] })
  addSite(d, { id: '01SPSITE06', name: 'Quiet garden', slug: 'garden', today: [0.02], days30: [3.4, 1.1, 0] })
  d.admin.traffic.push({ space: '01SPGONE01', today: bytes(5), days30: bytes(500) })
}
