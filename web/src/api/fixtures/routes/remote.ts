// The remote repository a space follows, and the separate repository for its attachments. Connecting stores what was
// sent; nothing here reaches a remote, and the answer is always "in sync". A test that needs a failure or a move in
// progress says so with `fx.fail`, `fx.reply` or by changing the record in `data.area.remotes`.

import type { AssetsRemote, Remote, RemoteCredential, RemoteUpdates, SyncResult } from '../../types.ts'
import { Refusal, rfc3339, type Ctx, type Route } from '../kit.ts'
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
    (c): Remote => {
      const rec = recordOf(c)
      const next = remoteFrom(c)
      localOutcome(c, next.url)
      if (c.data.auth.local) next.result = localResult(c, next.url, true)
      rec.remote = next
      spaceOf(c).info.sync = 'ok'
      return rec.remote
    },
  ],
  [
    'DELETE',
    '/api/spaces/:space/remote',
    (c) => {
      const rec = recordOf(c)
      rec.remote = null
      rec.assets = null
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
      const a = recordOf(c).assets
      if (!a) throw new Refusal(404, 'not_found', 'the space has no attachment repository')
      return a
    },
  ],
  [
    'PUT',
    '/api/spaces/:space/remote/assets',
    (c): AssetsRemote => {
      const rec = recordOf(c)
      rec.assets = { ...remoteFrom(c), move: null }
      return rec.assets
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
      a.move = { direction: 'in', state: 'copying', files: 1, filesDone: 0, bytes: 3, bytesDone: 0, error: '' }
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
