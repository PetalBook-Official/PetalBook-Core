// Moving spaces between storage modes, as the mock plays it (docs/api.md, "When the mode changes"). A space is in a
// mode (`server`: no remote; `tenant`: a remote made at the organization's target; `own`: any other remote). A move to
// `tenant` or `server` is a job of kind `storage.move` that has MOVE_STEPS steps and lasts MOVE_SECONDS on the mock's
// clock; it ends with the space in its new mode. A move to `own` moves nothing: the owner connects.

import type { Job, MoveStep, StorageMode } from '../../types.ts'
import type { FixtureData } from './model.ts'

export const MOVE_STEPS = 5
export const MOVE_SECONDS = 5
// The step a move is at once so many of its five are done. One to the server makes no repository and uploads nothing.
const TO_TARGET: MoveStep[] = ['history', 'create', 'upload', 'switch', 'verify']
const TO_SERVER: MoveStep[] = ['history', 'history', 'attachments', 'switch', 'verify']
// The organization's storage target the mock moves spaces to.
export const MOCK_TARGET = 'tgt-acme'

export interface MoveRun {
  job: string
  space: string
  to: StorageMode
  since: number
  // Held as a scene left it: the clock does not move it on.
  held?: boolean
}

const stamp = (at: number) => new Date(at).toISOString().replace(/\.\d{3}Z$/, 'Z')

// When the space may be moved again, as an RFC 3339 time: a day (the default of storage.moveCooldownHours) after its
// last move that was done, but for those an administrator made of a space they do not own.
export const COOLDOWN_HOURS = 24
export function retryAtOf(d: FixtureData, id: string, at: number): string | undefined {
  const last = d.admin.jobs
    .filter((j) => j.kind === 'storage.move' && j.subject === id && j.state === 'done')
    .filter((j) => !d.admin.exemptMoves.includes(j.id))
    .at(-1)
  const until = last ? Date.parse(last.updated) + COOLDOWN_HOURS * 3600_000 : 0
  return until > at ? stamp(until) : undefined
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
    if (!job || run.held) continue
    const share = Math.min(1, (at - run.since) / (MOVE_SECONDS * 1000))
    const done = share >= 1 ? MOVE_STEPS : Math.floor(share * MOVE_STEPS)
    job.state = done >= MOVE_STEPS ? 'done' : 'running'
    job.done = done
    job.step = (run.to === 'server' ? TO_SERVER : TO_TARGET)[Math.min(done, MOVE_STEPS - 1)]
    job.started ??= stamp(run.since)
    job.updated = stamp(at)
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

export const MOVE_SCENES = [
  'running',
  'uploading',
  'waiting',
  'queued',
  'failed',
  'either',
  'moved',
  'cooldown',
] as const
export type MoveScene = (typeof MOVE_SCENES)[number]

// The space's latest move held in one state, begun some minutes ago by the first person. `moved` ended where new spaces
// go; `cooldown` moved the space back to the server an hour ago, so that it could be moved again but for the wait.
export function sceneOfMove(d: FixtureData, space: string, scene: MoveScene, now: number): Job {
  const by = d.auth.users[0]
  const began = stamp(now - 12 * 60_000)
  const mb = 1024 * 1024
  const failure = (code: NonNullable<Job['code']>, error: string): Partial<Job> => ({
    code,
    error,
    failed: [{ id: space, error, code }],
  })
  const states: Record<MoveScene, Partial<Job>> = {
    running: { step: 'create', done: 1 },
    uploading: { step: 'upload', done: 2, bytesDone: 412 * mb, bytesTotal: 1290 * mb },
    waiting: { state: 'queued', step: 'create', done: 1, notBefore: stamp(now + 40 * 60_000) },
    queued: { state: 'queued', started: undefined },
    failed: {
      state: 'failed',
      step: 'upload',
      done: 2,
      ...failure('stalled', 'The move made no progress in several tries, so it was given up.'),
    },
    either: {
      state: 'failed',
      step: 'verify',
      done: 4,
      ...failure(
        'may_follow_either',
        'The space could not be put back on its old remote: until the server is started again it may follow either repository. Nothing is lost. An administrator has to start the server again.',
      ),
    },
    moved: { state: 'done', step: 'verify', done: MOVE_STEPS },
    cooldown: { state: 'done', step: 'verify', done: MOVE_STEPS, updated: stamp(now - 3600_000) },
  }
  const job: Job = {
    id: `01JBMOVE${d.admin.jobs.length}`,
    kind: 'storage.move',
    subject: space,
    state: 'running',
    total: MOVE_STEPS,
    done: 0,
    bytesTotal: 0,
    bytesDone: 0,
    failed: [],
    error: '',
    created: began,
    started: began,
    updated: stamp(now),
    expires: null,
    madeBy: { id: by.id, username: by.username },
    ...states[scene],
  }
  d.admin.jobs.push(job)
  if (job.state === 'queued' || job.state === 'running')
    d.admin.storageMoves[space] = { job: job.id, space, to: effectiveStorage(d).mode, since: now, held: true }
  if (scene === 'moved') arrive(d, space, effectiveStorage(d).mode)
  if (scene === 'cooldown') arrive(d, space, 'server')
  return job
}
