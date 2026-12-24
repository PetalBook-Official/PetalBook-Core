// Connecting a space to a repository, as the mock plays it (docs/api.md, `PUT /api/spaces/{space}/remote`). Most
// addresses are connected at once. A word in the address plays the other cases:
//   slow        a job that runs for CONNECT_SECONDS on the mock's clock, then the space follows the repository
//   unreached   it ends without having reached the repository, and can be tried again (which then is `slow`)
//   expired     as unreached, but its token is no longer kept when it is tried again
//   denied      it ends with the credential refused: not to be tried again as it is
// A scene (sceneOfConnect) holds a job in one state.

import type { Job, Remote } from '../../types.ts'
import type { FixtureData } from './model.ts'

export const CONNECT_SECONDS = 20
const PARTS = 12
const PART_BYTES = 64 * 1024 * 1024

export interface ConnectRun {
  job: string
  since: number
  play: 'slow' | 'unreached' | 'expired' | 'denied'
  // What the space follows once it is done.
  remote: Remote
  // Held as a scene left it.
  held?: boolean
}

const stamp = (at: number) => new Date(at).toISOString().replace(/\.\d{3}Z$/, 'Z')

export const playOf = (url: string): ConnectRun['play'] | null =>
  (/slow|unreached|expired|denied/.exec(url)?.[0] as ConnectRun['play'] | undefined) ?? null

export function connectJobOf(d: FixtureData, space: string): Job | undefined {
  return d.admin.jobs.filter((j) => j.kind === 'remote.connect' && j.subject === space).at(-1)
}
export const connectActive = (d: FixtureData, space: string): boolean => {
  const s = connectJobOf(d, space)?.state
  return s === 'queued' || s === 'running'
}

const totals = (parts: number): Partial<Job> => ({
  total: PARTS,
  done: parts,
  bytesTotal: PARTS * PART_BYTES,
  bytesDone: parts * PART_BYTES,
})
const failure = (job: Job, code: NonNullable<Job['code']>, error: string, retryable: boolean): Partial<Job> => ({
  state: 'failed',
  code,
  error,
  retryable,
  failed: [{ id: job.subject, error, code }],
})
const UNREACHED = 'The repository could not be reached.'
const DENIED = 'The repository refused the credential or the push.'

// Every connection is where the clock has brought it.
export function settleConnects(d: FixtureData, at: number): void {
  for (const [space, run] of Object.entries(d.area.connects)) {
    const job = d.admin.jobs.find((j) => j.id === run.job)
    if (!job || run.held) continue
    const share = (at - run.since) / (CONNECT_SECONDS * 1000)
    job.updated = stamp(at)
    job.started ??= stamp(run.since)
    if (run.play !== 'slow' && share >= 0.25) {
      Object.assign(
        job,
        run.play === 'denied'
          ? failure(job, 'remote_refused', DENIED, false)
          : failure(job, 'remote_unavailable', UNREACHED, true),
      )
      continue
    }
    job.state = 'running'
    if (share < 0.1) job.step = 'check'
    else if (share < 0.2) job.step = 'history'
    else if (share < 0.85) Object.assign(job, { step: 'upload' }, totals(Math.floor(((share - 0.2) / 0.65) * PARTS)))
    else if (share < 1) Object.assign(job, { step: share < 0.93 ? 'confirm' : 'switch' }, totals(PARTS))
    else {
      Object.assign(job, { state: 'done', step: 'switch' }, totals(PARTS))
      delete d.area.connects[space]
      ;(d.area.remotes[space] ??= { remote: null, assets: null }).remote = run.remote
      const s = d.spaces.find((x) => x.info.id === space)
      if (s) s.info.sync = 'ok'
    }
  }
}

export const CONNECT_SCENES = [
  'running',
  'unknown',
  'waiting',
  'queued',
  'unreached',
  'stalled',
  'denied',
  'content',
  'token',
] as const
export type ConnectScene = (typeof CONNECT_SCENES)[number]

// The space's connection held in one state, begun some minutes ago by the first person.
export function sceneOfConnect(d: FixtureData, space: string, scene: ConnectScene, now: number): Job {
  const by = d.auth.users[0]
  const began = stamp(now - 12 * 60_000)
  const job: Job = {
    id: `01JBCONN${d.admin.jobs.length}`,
    kind: 'remote.connect',
    subject: space,
    state: 'running',
    step: 'upload',
    total: 0,
    done: 0,
    bytesTotal: 0,
    bytesDone: 0,
    failed: [],
    error: '',
    created: began,
    started: began,
    updated: stamp(now),
    expires: null,
    address: 'https://git.example.com/kazuha/notes.git',
    branch: 'main',
    madeBy: { id: by.id, username: by.username },
  }
  if (scene === 'unknown') job.step = 'history'
  else if (scene === 'queued') {
    job.state = 'queued'
    delete job.step
    delete job.started
  } else Object.assign(job, totals(5))
  if (scene === 'waiting') Object.assign(job, { state: 'queued', notBefore: stamp(now + 25 * 60_000) })
  if (scene === 'unreached' || scene === 'token')
    Object.assign(job, failure(job, 'remote_unavailable', UNREACHED, true))
  if (scene === 'stalled')
    Object.assign(
      job,
      failure(job, 'stalled', 'The connection made no progress in several tries, so it was given up.', true),
    )
  if (scene === 'denied') Object.assign(job, failure(job, 'remote_refused', DENIED, false))
  if (scene === 'content')
    Object.assign(
      job,
      failure(job, 'both_have_content', 'The space and the repository both have content of their own.', false),
    )
  d.admin.jobs.push(job)
  d.area.connects[space] = {
    job: job.id,
    since: now,
    play: scene === 'token' ? 'expired' : 'unreached',
    held: true,
    remote: {
      url: 'https://git.example.com/kazuha/notes.git',
      branch: 'main',
      provider: 'git',
      credential: { type: 'token', username: '' },
      state: 'ok',
      lastSync: stamp(now),
      error: '',
      errorCode: '',
      rewritten: null,
    },
  }
  return job
}
