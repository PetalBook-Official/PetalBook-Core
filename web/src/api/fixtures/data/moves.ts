// Moving spaces between storage modes, as the mock plays it (docs/api.md, "When the mode changes"). A space is in a
// mode (`server`: no remote; `tenant`: a remote made at the organisation's target; `own`: any other remote). A move to
// `tenant` or `server` is a job of kind `storage.move` that has MOVE_STEPS steps and lasts MOVE_SECONDS on the mock's
// clock; it ends with the space in its new mode. A move to `own` moves nothing: the owner connects.

import type { StorageMode } from '../../types.ts'
import type { FixtureData } from './model.ts'

export const MOVE_STEPS = 5
export const MOVE_SECONDS = 5
// The organisation's storage target the mock moves spaces to.
export const MOCK_TARGET = 'tgt-acme'

export interface MoveRun {
  job: string
  space: string
  to: StorageMode
  since: number
}

// Where new spaces go. Without a scene, the server (as /api/settings has always said).
export function effectiveStorage(d: FixtureData): { mode: StorageMode; target: string; usable: boolean } {
  return d.admin.storageEffective ?? { mode: 'server', target: '', usable: true }
}

// Where a space is stored now: what a scene or a finished move set, else what its remote says.
export function modeOfSpace(d: FixtureData, id: string): { mode: StorageMode; target: string } {
  const set = d.admin.spaceModes[id]
  if (set) return set
  const remote = d.area.remotes[id]?.remote
  if (!remote) return { mode: 'server', target: '' }
  const c = remote.credential
  if (c.type === 'connection' && (c.via === 'tenant' || c.via === 'site')) return { mode: c.via, target: c.target }
  return { mode: 'own', target: '' }
}

// A move that has run its time is over: the space is where it went.
export function settleMoves(d: FixtureData, at: number): void {
  for (const run of Object.values(d.admin.storageMoves)) {
    const job = d.admin.jobs.find((j) => j.id === run.job)
    if (!job) continue
    const share = Math.min(1, (at - run.since) / (MOVE_SECONDS * 1000))
    const done = share >= 1 ? MOVE_STEPS : Math.floor(share * MOVE_STEPS)
    job.state = done >= MOVE_STEPS ? 'done' : 'running'
    job.done = done
    job.updated = new Date(at).toISOString().replace(/\.\d{3}Z$/, 'Z')
    if (done < MOVE_STEPS) continue
    delete d.admin.storageMoves[run.space]
    arrive(d, run.space, run.to)
  }
}

// The space is in its new mode, and its remote says so.
export function arrive(d: FixtureData, id: string, to: StorageMode): void {
  const target =
    to === 'tenant'
      ? effectiveStorage(d).target || MOCK_TARGET
      : to === 'site'
        ? (d.admin.siteStorage.target?.id ?? '')
        : ''
  d.admin.spaceModes[id] = { mode: to, target }
  const rec = (d.area.remotes[id] ??= { remote: null, assets: null })
  if (to === 'server') rec.remote = null
  else if (to === 'tenant' || to === 'site')
    rec.remote = {
      url: `https://github.com/${to === 'site' ? (d.admin.siteStorage.target?.owner ?? 'acme') : 'acme'}/${id.toLowerCase()}.git`,
      branch: 'main',
      provider: 'github',
      credential: {
        type: 'connection',
        provider: 'github',
        via: to,
        target,
        installationId: 1,
        account: to === 'site' ? (d.admin.siteStorage.target?.owner ?? 'acme') : 'acme',
        repoId: 1,
      },
      state: 'ok',
      error: '',
      errorCode: '',
      rewritten: null,
    }
  const space = [...d.spaces, ...d.admin.otherSpaces].find((s) => s.info.id === id)
  if (space) space.info.sync = rec.remote ? 'ok' : 'local'
}

export function isMoving(d: FixtureData, id: string): boolean {
  return id in d.admin.storageMoves
}
