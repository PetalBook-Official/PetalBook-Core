// What an app's engine says of the room it takes (docs/api.md, "The room a device gives"), for the tests and the mock dev
// server: invented sizes for given spaces.

import type { DeviceStorage, DeviceStorageSpace } from '../types.ts'

const MB = 1024 * 1024
const DOWNLOADED_LIMIT = 1024 * MB

export function deviceStorage(spaces: DeviceStorageSpace[], more: Partial<DeviceStorage> = {}): DeviceStorage {
  const downloaded = spaces.reduce((n, s) => n + (s.attachments ?? 0), 0)
  return {
    measured: Date.now(),
    measuring: false,
    base: MB,
    attachments: {
      bytes: downloaded,
      removable: spaces.reduce((n, s) => n + (s.onlyHere ? 0 : (s.attachments ?? 0)), 0),
      limit: DOWNLOADED_LIMIT,
      keepDays: 0,
    },
    spaces,
    device: { total: 128 * 1024 * MB, free: 41 * 1024 * MB },
    ...more,
  }
}

/** A measured space of an account: the larger `n`, the smaller. */
export const measuredSpace = (space: string, n: number, onlyHere = 0): DeviceStorageSpace => ({
  space,
  bytes: Math.round((90 * MB) / (n + 1)),
  attachments: Math.round((120 * MB) / (n + 2)),
  onlyHere,
})

const NAMES = [
  '研究资料与历年会议纪要归档（含扫描件和附件）',
  'My notes',
  'Team handbook',
  'Travel',
  '读书笔记',
  'Recipes',
]

/**
 * The engine of a phone's account place with `n` kept spaces (MOCK_STORAGE): what it answers below `/device/api`. The
 * second space has changes that do not go by themselves, the fourth is not shared with the person any more. Null: no such route.
 */
export function mockDeviceEngine(n = 6) {
  const ids = Array.from({ length: n }, (_, i) => `01MOCKKEPT${String(i).padStart(4, '0')}`)
  const name = (i: number) => NAMES[i] ?? `Archive ${i + 1} — quarterly reports and supplier correspondence`
  // One small space and nothing else, on a computer.
  const one: DeviceStorage = {
    ...deviceStorage([{ space: ids[0], bytes: 300 * 1024, attachments: 0, onlyHere: 0 }], { base: 48 * 1024 }),
    device: { total: 1920 * 1024 * MB, free: 800 * 1024 * MB },
  }
  // With more than one space, two other accounts have left their folders too.
  let storage =
    n === 1
      ? one
      : deviceStorage(
          ids.map((id, i) => measuredSpace(id, i, i === 1 ? 12 * MB : 0)),
          {
            others: [
              { id: '9f2c4e1ab07d5c33', bytes: 200 * MB },
              { id: '0b1d2f3a4c5e6f70', bytes: 14 * MB },
            ],
          },
        )
  const items = ['周报', 'Ideas for the offsite', 'Budget'].map((title, i) => ({
    page: `01MOCKPAGE000${i}`,
    path: `${title}.md`,
    kind: 'changed',
    held: i ? undefined : 'name',
  }))
  return (method: string, path: string, body?: string): unknown => {
    if (path === '/storage/attachments' && method === 'PUT') {
      const a = { ...storage.attachments!, ...(JSON.parse(body || '{}') as object) }
      storage = { ...storage, attachments: a }
      return { limit: a.limit, keepDays: a.keepDays, freed: 0, kept: a.bytes }
    }
    if (path === '/storage' && method === 'GET') return storage
    if (path.startsWith('/storage/others/') && method === 'DELETE') {
      const gone = storage.others?.find((x) => path === `/storage/others/${x.id}`)
      if (!gone) return null
      storage = { ...storage, others: storage.others!.filter((x) => x !== gone) }
      return { freed: gone.bytes ?? 0 }
    }
    if (path === '/storage/attachments' && method === 'DELETE') {
      const a = storage.attachments!
      storage = { ...storage, attachments: { ...a, bytes: a.bytes - a.removable, removable: 0 } }
      return { freed: a.removable, kept: a.bytes - a.removable }
    }
    if (path === '/copies')
      return {
        copies: ids.map((space, i) => ({
          space,
          name: name(i),
          personal: false,
          state: i === 1 ? 'unsent' : i === 3 ? 'readonly' : 'ok',
          ...(i === 3 ? { reason: 'unshared', keptUntil: Date.now() + 23 * 86_400_000 } : {}),
          files: 0,
          of: 0,
          unsent: i === 1 ? items.length : 0,
          held: i === 1 ? 1 : 0,
          conflicts: 0,
          synced: 1,
        })),
      }
    if (path.endsWith('/unsent')) return { items, conflicts: [] }
    if (path.endsWith('/settle')) return { settled: false, reason: 'held', unsent: items.length }
    return null
  }
}
