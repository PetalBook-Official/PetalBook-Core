// Where a space is stored, and where it may go (docs/api.md, "Storage modes" and "When the mode changes").

import type { Job, Remote, StorageMode } from '@/api/types'
import { tm } from '@/i18n/moves'

// Where the space is stored, from what its remote says: no remote, the server; a repository made at the organization's
// storage target, that target; any other remote, one of its own.
export function modeOf(remote: Remote | null): StorageMode {
  if (!remote) return 'server'
  const c = remote.credential
  if (c.type !== 'connection') return 'own'
  return c.via === 'tenant' || c.via === 'site' ? c.via : 'own'
}

// The name of a repository and its host, from any address the server takes: https://host/path, ssh://user@host:port/path
// and user@host:path.
export function repositoryOf(address: string): { name: string; host: string } {
  const m =
    /^[a-z+]+:\/\/(?:[^/@]*@)?([^/:]+)(?::\d+)?\/(.+)$/i.exec(address) ?? /^(?:[^/@]+@)?([^/:]+):(.+)$/.exec(address)
  if (!m) return { name: address, host: '' }
  return { name: m[2].replace(/\/+$/, '').replace(/\.git$/, ''), host: m[1] }
}

export interface Choice {
  mode: StorageMode
  // Why it cannot be chosen now, in one line.
  why?: string
  // The reason is only that some time has to pass, or that another choice comes first: no reason to open the dialog.
  idle?: boolean
}

// The places the space may go to from where it is. What the rules leave out, or cannot be used, is not among them.
export function choicesFrom({
  from,
  places,
  mayMove,
  wait,
  assetsApart,
}: {
  from: StorageMode
  // What the rules allow and can be used; null when the server does not say.
  places: StorageMode[] | null
  // The person may move this space.
  mayMove: boolean
  // The words of the cooldown while one runs.
  wait: string
  // Its attachments are in a repository or a bucket of their own.
  assetsApart: boolean
}): Choice[] {
  const open = (mode: StorageMode) => mode !== from && (places?.includes(mode) ?? false)
  const held = wait ? { why: wait, idle: true } : {}
  const list: Choice[] = []
  for (const mode of ['tenant', 'site'] as const) if (mayMove && open(mode)) list.push({ mode, ...held })
  const toServer = mayMove && open('server')
  if (toServer) list.push({ mode: 'server', ...(assetsApart ? { why: tm.change.assetsFirst } : held) })
  if (from === 'server') {
    if (places === null || places.includes('own')) list.push({ mode: 'own' })
  } else if (from !== 'own' && toServer && open('own')) {
    list.push({ mode: 'own', why: tm.change.serverFirst, idle: true })
  }
  return list
}

// A move's job does not say where it goes. One that was started here is remembered; for any other it follows from where
// the space is and what the move does. Null when that leaves it open.
const goingKey = (space: string) => `pb.move-to.${space}`
export function rememberMove(space: string, job: string, to: StorageMode) {
  try {
    localStorage.setItem(goingKey(space), `${job} ${to}`)
  } catch {
    // Then it is worked out like one that was started elsewhere.
  }
}
export function destinationOf(
  space: string,
  job: Job,
  from: StorageMode,
  effective: { mode: StorageMode; places: StorageMode[] } | null,
): StorageMode | null {
  try {
    const [id, to] = (localStorage.getItem(goingKey(space)) ?? '').split(' ')
    if (id === job.id) return to as StorageMode
  } catch {
    // As above.
  }
  // It has arrived, and what it made is looked at once more.
  if (job.step === 'verify' && from === effective?.mode) return from
  const hosted = (m: StorageMode) => m === 'tenant' || m === 'site'
  const may = effective ? [effective.mode, ...effective.places].filter((m) => m !== from && m !== 'own') : []
  // Only a move to a repository makes one and uploads to it.
  if (from === 'server' || job.step === 'create' || job.step === 'upload') {
    const to = [...new Set(may.filter(hosted))]
    return to.length === 1 || (effective && to[0] === effective.mode) ? to[0] : null
  }
  return effective && may[0] === effective.mode ? effective.mode : null
}
