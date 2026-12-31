// The archive the mock plays (docs/api.md, "Archive"): a space whose cache is `archived` has no clone and no index, and
// opening it, one of its pages or a search in it starts a restore and answers 503 restoring with `phase`, `eta` and
// Retry-After until it is back. A restore here lasts the seconds it was given (RESTORE_SECONDS by default) on the
// mock's clock; then the space is `full` again. The admin routes archive and restore (routes/admin.ts).

import { attachmentTypesOf } from './attachmentTypes.ts'
import { tenantOfSpace } from '../places.ts'
import type { AdminSpace, RestoreNote, SpaceInfo } from '../../types.ts'
import type { FixtureData } from './model.ts'
import { withSharing } from './sharing.ts'

export const RESTORE_SECONDS = 6
// How soon the mock asks a page to come back; the real server says 5, or a quarter of a long ETA.
const RETRY_AFTER = 2

export interface Restore {
  since: number
  eta: number
}

// What a request of a person's can reach while the space is away: its pages and search. Its people, roles and
// settings are records of the state database and answer as always.
const NEEDS_THE_SPACE =
  /^\/api\/spaces\/([^/]+)\/(pages|tree|search|tags|files|folders|favorites|history|daily|views)(\/|$)/

const phaseAt = (share: number) => (share < 0.3 ? 'fetching' : share < 0.7 ? 'light' : 'indexing')

// A restore that has run its time is over: the space is `full` again.
export function settleRestore(d: FixtureData, id: string, at: number): void {
  const r = d.admin.restores[id]
  if (!r || at < r.since + r.eta * 1000) return
  delete d.admin.restores[id]
  const cur = d.admin.spaceExtra[id]?.storage
  if (cur) d.admin.spaceExtra[id] = { ...d.admin.spaceExtra[id], storage: { ...cur, cache: 'full', archivedAt: null } }
}

export function startRestore(d: FixtureData, id: string, at: number, eta = RESTORE_SECONDS): void {
  const cur = d.admin.spaceExtra[id]?.storage
  if (!cur || (cur.cache !== 'archived' && cur.cache !== 'evicted')) return
  d.admin.restores[id] = { since: at, eta }
  d.admin.spaceExtra[id] = { ...d.admin.spaceExtra[id], storage: { ...cur, cache: 'restoring' } }
}

// Where a restore that runs for the space stands.
export function restoreNote(d: FixtureData, id: string, at: number): RestoreNote | undefined {
  const r = d.admin.restores[id]
  if (!r) return undefined
  const left = Math.max(1, Math.ceil((r.since + r.eta * 1000 - at) / 1000))
  return { phase: phaseAt((at - r.since) / (r.eta * 1000)), eta: left }
}

export function cacheOf(d: FixtureData, id: string): AdminSpace['storage']['cache'] | undefined {
  return d.admin.spaceExtra[id]?.storage?.cache
}

// The answer of a request that needs a space that is away, or nothing when it is there.
export function restoreGate(
  d: FixtureData,
  path: string,
  at: number,
): { status: 503; body: Record<string, unknown>; headers: Record<string, string> } | null {
  const m = NEEDS_THE_SPACE.exec(path)
  if (!m) return null
  const id = decodeURIComponent(m[1])
  settleRestore(d, id, at)
  if (cacheOf(d, id) === 'archived') startRestore(d, id, at)
  const note = restoreNote(d, id, at)
  if (!note) return null
  return {
    status: 503,
    body: { error: 'restoring', message: 'The space is being restored.', phase: note.phase, eta: note.eta },
    headers: { 'Retry-After': String(RETRY_AFTER) },
  }
}

// A space that is archived or being restored says so in its row of the list; any other has no storage block.
export function memberInfo(d: FixtureData, info: SpaceInfo, at: number): SpaceInfo {
  settleRestore(d, info.id, at)
  const space = d.spaces.find((s) => s.info === info)
  if (space) {
    info = withSharing(d, space, info)
    const types = attachmentTypesOf(d, tenantOfSpace(space))
    if (types) info = { ...info, attachmentTypes: types }
  }
  if (space?.apart) {
    const removedBytes = space.removedAttachments.reduce((n, r) => n + r.bytes, 0)
    info = {
      ...info,
      storage: {
        cache: 'local',
        remote: null,
        ...info.storage,
        assets: 'disk',
        ...(removedBytes ? { removedBytes } : {}),
      },
    }
  }
  const cache = cacheOf(d, info.id)
  if (cache !== 'archived' && cache !== 'restoring') return info
  const note = restoreNote(d, info.id, at)
  const archivedAt = d.admin.spaceExtra[info.id]?.storage?.archivedAt
  return {
    ...info,
    storage: {
      cache,
      assets: 'space',
      remote: null,
      ...(archivedAt ? { archivedAt } : {}),
      ...(note ? { restore: note } : {}),
    },
  }
}
