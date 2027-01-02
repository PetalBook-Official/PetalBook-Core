// The remote repository a space follows, and the separate repository for its attachments. Connecting stores what was
// sent; nothing here reaches a remote, and the answer is always "in sync". A test that needs a failure or a move in
// progress says so with `fx.fail`, `fx.reply` or by changing the record in `data.area.remotes`.

import type { AssetsRemote, Job, Remote, RemoteCredential, RemoteUpdates, SyncResult } from '../../types.ts'
import { movingIn, stayRefusal } from '../data/apart.ts'
import { newId, paged, Refusal, reply, rfc3339, type Ctx, type Route } from '../kit.ts'
import { connectActive, connectJobOf, playOf } from '../data/connect.ts'
import { activeMove, TOO_LARGE_LIMIT } from '../data/ownMoves.ts'
import { isMoving } from '../data/moves.ts'
import { spaceOf } from './files.ts'

const KEY = {
  publicKey: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIPetalBookFixtureKey petalbook',
  fingerprint: 'SHA256:fixturefixturefixturefixturefixturefixture00',
}

function credentialOf(input: Record<string, unknown> | undefined): RemoteCredential {
  const type = input?.type
  if (type === 'ssh') return { type: 'ssh', ...KEY }
  if (type === 'connection')
    return {
      type: 'connection',
      provider: String(input?.provider ?? ''),
      via: 'user',
      user: { id: '', username: '' },
      login: '',
    } as RemoteCredential
  return { type: 'token', username: typeof input?.username === 'string' ? input.username : '' }
}

function remoteFrom(c: Ctx): Remote {
  const body = c.body as { url: string; branch?: string; credential?: Record<string, unknown> }
  return {
    url: body.url,
    branch: body.branch || 'main',
    provider: 'git',
    credential: credentialOf(body.credential),
    state: 'ok',
    lastSync: rfc3339(c.now()),
    error: '',
    errorCode: '',
    rewritten: null,
    updates: updatesOf(c, body.url, body.credential),
  }
}

// How the space learns of changes, for the cases a page can reach: a connection through the App is told of pushes
// (an address with "pushoff" in it plays an App that does not send them), a person's own GitLab or Gitea connection has a hook
// ("nohook": the account may not make one, "silent": it has gone quiet, "unconfirmed": no delivery seen yet), and
// one to GitHub is covered only where the App is installed (a person's own token: not installed here), and a plain address polls. The engine of
// several local spaces has no public address and always polls.
function updatesOf(c: Ctx, url: string, cred?: Record<string, unknown>): RemoteUpdates {
  if (c.data.auth.local || /nopublic/.test(url)) return { mode: 'poll', reason: 'no_public_url' }
  if (cred?.type !== 'connection') return { mode: 'poll', reason: 'plain_git' }
  if (/unconfirmed/.test(url)) return { mode: 'poll', reason: 'hook_unconfirmed' }
  if (cred.via === 'app')
    return /pushoff/.test(url)
      ? { mode: 'poll', reason: 'app_push_off' }
      : { mode: 'push', via: 'app', lastDelivery: rfc3339(c.now() - 5 * 60_000) }
  if (cred.provider === 'github') return { mode: 'poll', reason: 'app_not_installed' }
  if (/nohook/.test(url)) return { mode: 'poll', reason: 'no_permission' }
  if (/silent/.test(url)) return { mode: 'poll', reason: 'hook_silent' }
  return { mode: 'push', via: 'hook', lastDelivery: rfc3339(c.now() - 90 * 60_000) }
}

// The engine of several local spaces (`serve --data`) syncs with a repository of the person's own and says what the
// sync did. The address plays the cases a page can reach: one that has "unrelated" in it shares no history with the
// space (409 sync_unrelated), "denied" is refused its credential (409 sync_auth), "offline" cannot be reached (503
// unavailable); a space connected to one with "conflict" in it finds two versions of a page on every sync.
function localOutcome(c: Ctx, url: string): void {
  if (!c.data.auth.local) return
  if (/unrelated/.test(url)) throw new Refusal(409, 'sync_unrelated', 'the repository and the space share no history')
  if (/denied/.test(url)) throw new Refusal(409, 'sync_auth', 'the repository refused the credential')
  if (/offline/.test(url)) throw new Refusal(503, 'unavailable', 'could not reach the repository')
}

function localResult(c: Ctx, url: string, first: boolean): SyncResult {
  const at = rfc3339(c.now())
  const conflict = /conflict/.test(url) && !first
  return {
    state: conflict ? 'merged' : first ? 'pushed' : 'equal',
    at,
    pushed: first || conflict ? 1 : 0,
    pulled: conflict ? 2 : 0,
    changed: conflict ? 2 : 0,
    conflictPages: conflict ? 1 : 0,
    conflicts: conflict
      ? [
          {
            kind: 'body',
            id: '01FSPAGEONE',
            path: 'Notes/Tang poems.md',
            copyId: '01FSCOPYONE',
            copyPath: 'Notes/Tang poems (conflict copy).md',
          },
        ]
      : [],
    files: [],
  }
}

// What a space whose attachments are in the site's bucket answers for its attachment place: no address, always in sync.
function bucketPlace(c: Ctx): AssetsRemote {
  return {
    url: '',
    branch: '',
    provider: 'bucket',
    credential: { type: 'token', username: '' },
    state: 'ok',
    lastSync: rfc3339(c.now()),
    error: '',
    errorCode: '',
    rewritten: null,
    move: null,
  }
}

const recordOf = (c: Ctx) => (c.data.area.remotes[spaceOf(c).info.id] ??= { remote: null, assets: null })

const signedIn = (d: Ctx['data']) => d.auth.users.find((u) => u.id === d.auth.signedIn) ?? d.auth.users[0]

// The server changes nothing else of a space's remote while it is being connected or moved.
function refuseWhileBusy(c: Ctx): void {
  const id = spaceOf(c).info.id
  if (connectActive(c.data, id))
    throw new Refusal(409, 'busy', 'it is being connected to a repository; wait for that to end')
  if (isMoving(c.data, id) || activeMove(c.data, id, c.now()))
    throw new Refusal(409, 'busy', 'it is being moved to another storage place; wait for the move to end')
}

// Every connection is a job of its own, one that is tried again too, and one that is answered at once.
function connectJob(c: Ctx, init: Partial<Job>): Job {
  const me = signedIn(c.data)
  const at = rfc3339(c.now())
  const job: Job = {
    id: newId(c.data, '01JB'),
    kind: 'remote.connect',
    subject: spaceOf(c).info.id,
    state: 'running',
    total: 0,
    done: 0,
    bytesTotal: 0,
    bytesDone: 0,
    failed: [],
    error: '',
    created: at,
    started: at,
    updated: at,
    expires: null,
    madeBy: { id: me.id, username: me.username },
    ...init,
  }
  c.data.admin.jobs.push(job)
  return job
}

function startConnect(c: Ctx, next: Remote, play: NonNullable<ReturnType<typeof playOf>>) {
  const job = connectJob(c, { step: 'check', address: next.url, branch: next.branch })
  c.data.area.connects[spaceOf(c).info.id] = { job: job.id, since: c.now(), play, remote: next }
  return reply(202, { job })
}

// An attachment repository, connected or moved to. A word in its name plays a case the page can reach: "large", files
// the platform would not take; "history", such files in old versions only; "full", a repository that is not empty. The
// old repository is gone when its address has "gone" in it, and cannot be reached now with "unreached".
// A move to another one ends by itself after a few seconds; with "stall" it stops.
function connectAssets(c: Ctx): AssetsRemote {
  const rec = recordOf(c)
  const space = spaceOf(c)
  const body = c.body as {
    url?: string
    sync?: { provider: string; owner: string; name: string }
    startAgain?: boolean
  }
  const host = c.data.area.connections.providers.find((p) => p.id === body.sync?.provider)?.host ?? 'github.com'
  const url = body.url ?? `https://${host}/${body.sync?.owner}/${body.sync?.name}.git`
  const name = url.slice(url.lastIndexOf('/') + 1)
  if (/large|history/.test(name))
    throw new Refusal(409, 'attachments_too_large', 'the platform would not take some attachments', {
      limit: TOO_LARGE_LIMIT,
      count: 1,
      files: [
        {
          path: 'assets/6JHSN35C73/film-cb1ad211.mp4',
          bytes: 157286400,
          ...(/history/.test(name) ? { inHistory: true } : {}),
        },
      ],
    })
  const old = rec.assets
  if (old?.move && (old.move.state === 'copying' || old.move.state === 'switching'))
    throw new Refusal(409, 'conflict', 'The attachments are being moved.')
  const another = !!old && old.provider !== 'bucket' && old.url !== url
  // A space made at a storage target keeps the attachment repository it has.
  const credential = rec.remote?.credential
  if (another && credential?.type === 'connection' && (credential.via === 'tenant' || credential.via === 'site'))
    throw new Refusal(409, 'conflict', "the space was made at the organization's storage target and stays at it")
  const followed = !!old && old.provider !== 'bucket'
  if (another && /unreached/.test(old.url))
    throw new Refusal(503, 'unavailable', 'could not reach the old attachment repository')
  // With "remade" in its address another repository was made there.
  const replaced = another && /remade/.test(old.url)
  const gone = replaced || (another && /gone/.test(old.url))
  if (followed && !gone && body.startAgain)
    throw new Refusal(
      409,
      'conflict',
      'The attachment repository the space has can be read; move to the new one without startAgain.',
    )
  // With "copied" in its address the server has a copy of every file the old one holds: it asks all the same.
  const lost = gone && /copied/.test(old.url) ? [] : [{ path: 'assets/6JHSN35C73/scan-0f3a92c1.pdf', bytes: 2097152 }]
  if (gone && !body.startAgain)
    throw new Refusal(409, 'attachments_unreachable', 'the old attachment repository cannot be read', {
      files: lost.length,
      bytes: lost.reduce((n, f) => n + f.bytes, 0),
      ...(replaced ? { replaced: true } : {}),
    })
  if (another && /full/.test(name))
    throw new Refusal(409, 'conflict', 'That repository has files. The attachments can only be moved to an empty one.')
  const through = body.sync ? { credential: { type: 'connection', provider: body.sync.provider } } : {}
  const made = remoteFrom({ ...c, body: { ...body, url, ...through } })
  if (another) {
    // A job: the space keeps the old one until the switch, and what is left out is listed then.
    const to = { ...made, move: null }
    rec.across = { to, lost: gone ? lost : [], since: c.now(), fails: /stall/.test(name) }
    rec.assets = { ...old, move: { ...movingIn(space), direction: 'across' } }
    return rec.assets
  }
  // The same repository again (a new token): the move it had is answered as it was.
  const move: AssetsRemote['move'] =
    old && old.url === url ? old.move : space.apart?.files || old?.provider === 'bucket' ? movingIn(space) : null
  rec.assets = { ...made, move }
  return rec.assets
}

// How long a move to another repository takes here.
const ACROSS_MS = 6000

// The attachment repository as it is now: a move to another one that has ended has switched to it.
function assetsOf(c: Ctx): AssetsRemote | null {
  const rec = recordOf(c)
  const going = rec.across
  const move = rec.assets?.move
  if (!going || move?.direction !== 'across') return rec.assets
  if (move.state === 'copying' && c.now() - going.since >= ACROSS_MS)
    rec.assets!.move = going.fails
      ? { ...move, state: 'failed', code: 'remote_unavailable', error: 'the new repository cannot be reached' }
      : { ...move, state: 'done', filesDone: move.files, bytesDone: move.bytes }
  if (rec.assets!.move!.state === 'done') {
    rec.missing = [...(rec.missing ?? []), ...going.lost]
    rec.assets = { ...going.to, move: rec.assets!.move }
    delete rec.across
  }
  return rec.assets
}

export const remoteRoutes: Route[] = [
  [
    'GET',
    '/api/spaces/:space/remote',
    (c): Remote => {
      const r = recordOf(c).remote
      if (!r) throw new Refusal(404, 'not_found', 'the space follows no remote repository')
      return r
    },
  ],
  [
    'PUT',
    '/api/spaces/:space/remote',
    (c) => {
      const rec = recordOf(c)
      refuseWhileBusy(c)
      const staying = stayRefusal(spaceOf(c), c.body)
      if (staying) throw staying
      const next = remoteFrom(c)
      localOutcome(c, next.url)
      const play = c.data.auth.local ? null : playOf(next.url)
      if (play) return startConnect(c, next, play)
      if (!c.data.auth.local) connectJob(c, { state: 'done', step: 'switch', address: next.url, branch: next.branch })
      if (c.data.auth.local) next.result = localResult(c, next.url, true)
      rec.remote = next
      spaceOf(c).info.sync = 'ok'
      return rec.remote
    },
  ],
  [
    'GET',
    '/api/spaces/:space/remote/job',
    (c) => {
      const job = connectJobOf(c.data, spaceOf(c).info.id)
      if (!job) throw new Refusal(404, 'no_connect', 'This space has not been connected to a repository by a job.')
      return { job }
    },
  ],
  [
    'POST',
    '/api/spaces/:space/remote/job/retry',
    (c) => {
      const id = spaceOf(c).info.id
      const job = connectJobOf(c.data, id)
      const run = c.data.area.connects[id]
      if (!job) throw new Refusal(404, 'no_connect', 'This space has not been connected to a repository by a job.')
      if (job.madeBy.id !== signedIn(c.data).id)
        throw new Refusal(403, 'no_permission', 'Only the person who started the connection can try it again.')
      if (job.state !== 'failed' || !job.retryable || !run)
        throw new Refusal(409, 'conflict', 'The connection cannot be tried again as it is.')
      if (run.play === 'expired')
        throw new Refusal(
          409,
          'credential_needed',
          'The credential of that connection is no longer kept: connect again and enter it.',
        )
      return startConnect(c, run.remote, 'slow')
    },
  ],
  [
    'DELETE',
    '/api/spaces/:space/remote',
    (c) => {
      refuseWhileBusy(c)
      const rec = recordOf(c)
      // An attachment repository stays connected; attachments in the bucket hold the remote.
      if (rec.assets?.provider === 'bucket') throw new Refusal(409, 'conflict', 'the attachments are in the bucket')
      rec.remote = null
      spaceOf(c).info.sync = 'local'
    },
  ],
  ['POST', '/api/spaces/:space/remote/key', () => KEY],
  [
    'POST',
    '/api/spaces/:space/remote/sync',
    (c): Remote => {
      const r = recordOf(c).remote
      if (!r) throw new Refusal(404, 'not_found', 'the space follows no remote repository')
      if (c.data.auth.local) {
        try {
          localOutcome(c, r.url)
        } catch (e) {
          r.state = 'offline'
          r.error = 'could not reach the repository'
          r.errorCode = 'offline'
          spaceOf(c).info.sync = 'offline'
          throw e
        }
        const res = localResult(c, r.url, false)
        r.state = 'ok'
        r.error = r.errorCode = ''
        spaceOf(c).info.sync = 'ok'
        if (res.state !== 'equal') r.result = res
        r.conflicts = res.conflictPages || undefined
        r.lastSync = rfc3339(c.now())
        return { ...r, result: res }
      }
      r.lastSync = rfc3339(c.now())
      return r
    },
  ],
  [
    'POST',
    '/api/spaces/:space/remote/accept',
    (c): Remote => {
      const r = recordOf(c).remote
      if (!r) throw new Refusal(404, 'not_found', 'the space follows no remote repository')
      r.state = 'ok'
      r.rewritten = null
      return r
    },
  ],

  // attachments
  [
    'GET',
    '/api/spaces/:space/remote/assets',
    (c): AssetsRemote => {
      const a = assetsOf(c)
      if (!a) throw new Refusal(404, 'not_found', 'the space has no attachment repository')
      return a
    },
  ],
  ['PUT', '/api/spaces/:space/remote/assets', connectAssets],
  [
    'GET',
    '/api/spaces/:space/assets/missing',
    (c) => {
      assetsOf(c)
      return paged(recordOf(c).missing ?? [], c.query)
    },
  ],
  [
    'DELETE',
    '/api/spaces/:space/assets/missing',
    (c) => {
      const rec = recordOf(c)
      const removed = rec.missing?.length ?? 0
      rec.missing = []
      return { removed, kept: 0 }
    },
  ],
  [
    'DELETE',
    '/api/spaces/:space/remote/assets',
    (c) => {
      recordOf(c).assets = null
    },
  ],
  [
    'POST',
    '/api/spaces/:space/remote/assets/move',
    (c): AssetsRemote => {
      // {"to": "repository" | "bucket"}: where the attachments go; the attachment repository when it says nothing.
      const to = (c.body as { to?: unknown } | undefined)?.to ?? 'repository'
      if (to === 'bucket' && spaceOf(c).apart) throw new Refusal(409, 'conflict', 'the attachments are on the server')
      const rec = recordOf(c)
      if (to === 'bucket') {
        if (!c.data.admin.siteBucket.bucket)
          throw new Refusal(409, 'setting_restricted', 'The site has no bucket for attachments.')
        if (rec.assets && rec.assets.provider !== 'bucket')
          throw new Refusal(409, 'conflict', 'The space has an attachment repository.')
        rec.assets = {
          ...(rec.assets ?? bucketPlace(c)),
          move: { direction: 'in', state: 'copying', files: 1, filesDone: 0, bytes: 3, bytesDone: 0, error: '' },
        }
        return rec.assets
      }
      if (to !== 'repository') throw new Refusal(400, 'invalid', 'to is "repository" or "bucket".')
      const a = rec.assets
      if (!a) throw new Refusal(404, 'not_found', 'the space has no attachment repository')
      if (a.provider === 'bucket')
        throw new Refusal(409, 'conflict', 'The attachments are in the bucket; move them back into the space first.')
      a.move = movingIn(spaceOf(c))
      return a
    },
  ],
  [
    'POST',
    '/api/spaces/:space/remote/assets/move-back',
    (c): AssetsRemote => {
      const a = recordOf(c).assets
      if (!a) throw new Refusal(409, 'conflict', 'the space has no attachment repository')
      a.move = { direction: 'back', state: 'copying', files: 1, filesDone: 0, bytes: 3, bytesDone: 0, error: '' }
      return a
    },
  ],
]
