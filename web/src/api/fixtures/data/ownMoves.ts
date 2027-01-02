// Moving several of one's own spaces to one's own repositories, and who is not done with it, as the mock plays it
// (docs/api.md, "Moving several spaces to one's own repositories", "Prolonging a last day", "Who is not done").
//
// What could move are the spaces of the default organization that the signed-in person owns. A space has a last day
// only once a scene gives it one. A move lasts OWN_MOVE_SECONDS on the mock's clock, two at a time; a word in the
// repository name plays a failure:
//   large   the platform would not take some attachments (`attachments_too_large`)
//   taken   the name is taken (`name_taken`)

import type {
  MissingPart,
  OwnMove,
  OwnMovesSummary,
  OwnSpace,
  Remote,
  RemoteNotice,
  StorageDue,
  TooLargeFile,
} from '../../types.ts'
import { addNotification } from './area.ts'
import { emptySpace, type FixtureData, type SpaceData } from './model.ts'
import { DEFAULT_TENANT } from './admin.ts'

export const OWN_MOVE_SECONDS = 10
export const OWN_MOVES_AT_ONCE = 2
export const TOO_LARGE_LIMIT = 100 * 1024 * 1024
// Where a move that fails stops, as a share of its time: before a repository is made.
const FAIL_AT = 0.25
const KEPT_MS = 30 * 86_400_000

// What a scene says of a space beyond what the space itself holds.
export interface OwnSpaceRec {
  bytes?: number
  assetFiles?: number
  assetBytes?: number
  // The last days; they count only while the part is not done.
  deadline?: string
  assetsDeadline?: string
  // Attachments the platform would not take: such a space is skipped.
  tooLarge?: TooLargeFile[]
}
export interface OwnMoveRec {
  space: { id: string; name: string }
  what: MissingPart[]
  name: string
  assetsName: string
  owner: string
  // When it gets its turn.
  since: number
  play: 'ok' | 'large' | 'taken' | 'history'
  canceled?: boolean
  // What it did has been written to the space.
  applied?: boolean
}
export interface OwnStorageState {
  spaces: Record<string, OwnSpaceRec>
  moves: OwnMoveRec[]
  // When the last start was, for the estimate; whether its end has been told.
  began: number
  told: boolean
  limitedUntil: string | null
  // The day given to a person or an organization, by `kind:id`.
  extensions: Record<string, string>
  // Who is not done, as a scene says it, by user id and by tenant id. The signed-in person's is worked out.
  people: Record<string, StorageDue>
  organizations: Record<string, StorageDue>
}

export const createOwnStorage = (): OwnStorageState => ({
  spaces: {},
  moves: [],
  began: 0,
  told: true,
  limitedUntil: null,
  extensions: {},
  people: {},
  organizations: {},
})

const stamp = (at: number) => new Date(at).toISOString().replace(/\.\d{3}Z$/, 'Z')

export const ownedSpaces = (d: FixtureData): SpaceData[] =>
  d.spaces.filter((s) => s.info.role === 'owner' && (s.tenant ?? DEFAULT_TENANT) === DEFAULT_TENANT)

export function sizesOf(d: FixtureData, s: SpaceData) {
  const rec = d.area.own.spaces[s.info.id]
  return {
    bytes: rec?.bytes ?? s.pages.reduce((n, p) => n + p.body.length, 0),
    assetFiles: rec?.assetFiles ?? s.apart?.files ?? 0,
    assetBytes: rec?.assetBytes ?? s.apart?.bytes ?? 0,
  }
}

// What is not in a repository of one's own. Files of a space in its own repository are with the notes; those on the
// server's disk are not.
export function missingOf(d: FixtureData, s: SpaceData): MissingPart[] {
  const at = d.area.remotes[s.info.id]
  const rec = d.area.own.spaces[s.info.id]
  const out: MissingPart[] = []
  // One that is asked for a platform lacks it also while it is connected with an address alone.
  const named = requiredOf(d) !== 'any'
  const plain = (r: Remote | null | undefined) => named && !!r && r.credential.type !== 'connection'
  if (!at?.remote || (rec?.deadline && plain(at.remote))) out.push('notes')
  // One without any attachment lacks a repository for them all the same, though it is not asked for one.
  if ((!at?.assets && (!at?.remote || s.apart)) || (rec?.assetsDeadline && plain(at?.assets))) out.push('assets')
  return out
}

export function lastDaysOf(d: FixtureData, s: SpaceData) {
  const rec = d.area.own.spaces[s.info.id]
  const missing = missingOf(d, s)
  return {
    deadline: (missing.includes('notes') && rec?.deadline) || null,
    assetsDeadline: (missing.includes('assets') && rec?.assetsDeadline) || null,
  }
}

const requiredOf = (d: FixtureData) =>
  (d.admin.settings.find((x) => x.key === 'storage.remotes.require')?.site.value as string | undefined) || 'any'

// The session's `storageDue`: there while a space of the person's own has a last day.
export function storageDueOf(d: FixtureData) {
  const due = ownedSpaces(d).some((s) => {
    const days = lastDaysOf(d, s)
    return days.deadline || days.assetsDeadline
  })
  return due ? { required: requiredOf(d) } : undefined
}

// The notices of a space's storage, for the list of spaces.
export function noticesOf(d: FixtureData, id: string, at: number) {
  const s = d.spaces.find((x) => x.info.id === id)
  const days = s ? lastDaysOf(d, s) : { deadline: null, assetsDeadline: null }
  const required = requiredOf(d)
  const notice = (deadline: string | null): RemoteNotice | null =>
    deadline ? { required, deadline, overdue: Date.parse(deadline) < at } : null
  return {
    remote: notice(days.deadline),
    assetsRemote: notice(days.assetsDeadline),
    ...(d.area.own.spaces[id]?.assetsDeadline ? { assetsRequired: required } : {}),
  }
}

// A name in small letters, digits and dashes; '' for one with letters other than Latin ones.
function slug(name: string): string {
  if (/(?!\p{Script=Latin})\p{L}/u.test(name)) return ''
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
}

// What the repositories of each owned space would be called, no two the same: the username for a personal space, else
// the name, else the last four characters of the id; a taken one gets -2 to -9, then those four characters.
export function namesOf(d: FixtureData): Map<string, string> {
  const me = d.auth.users.find((u) => u.id === d.auth.signedIn)
  const taken = new Set<string>()
  const free = (name: string) => !taken.has(name) && !taken.has(`${name}-assets`)
  return new Map(
    ownedSpaces(d).map((s) => {
      const tail = s.info.id.slice(-4).toLowerCase()
      const base = `petalbook-${(s.info.personal && me ? slug(me.username) : slug(s.info.name)) || tail}`
      const numbered = [base, ...[2, 3, 4, 5, 6, 7, 8, 9].map((n) => `${base}-${n}`), `${base}-${tail}`]
      const name = numbered.find(free) ?? `petalbook-${s.info.id.toLowerCase()}`
      taken.add(name).add(`${name}-assets`)
      return [s.info.id, name]
    }),
  )
}

export function ownSpaceOf(d: FixtureData, s: SpaceData, at: number, names = namesOf(d)): OwnSpace {
  const name = names.get(s.info.id)!
  const days = lastDaysOf(d, s)
  return {
    space: { id: s.info.id, name: s.info.name },
    missing: missingOf(d, s),
    ...days,
    overdue: [days.deadline, days.assetsDeadline].some((x) => x !== null && Date.parse(x) < at),
    ...sizesOf(d, s),
    name,
    assetsName: `${name}-assets`,
  }
}

const endOf = (m: OwnMoveRec) => m.since + OWN_MOVE_SECONDS * 1000 * (m.play === 'ok' ? 1 : FAIL_AT)

export function moveOf(d: FixtureData, m: OwnMoveRec, at: number): OwnMove {
  const s = d.spaces.find((x) => x.info.id === m.space.id)
  const sizes = s ? sizesOf(d, s) : { bytes: 0, assetBytes: 0 }
  const notes = m.what.includes('notes')
  // Attachments in the space's own files go with its notes.
  const total = (notes ? sizes.bytes : 0) + (m.what.includes('assets') || (notes && !s?.apart) ? sizes.assetBytes : 0)
  const out: OwnMove = {
    space: m.space,
    what: m.what,
    state: 'waiting',
    bytesDone: 0,
    bytesTotal: null,
    repo: null,
    assetsRepo: null,
  }
  if (m.canceled) return { ...out, state: 'cancelled' }
  if (at < m.since) return out
  const share = (at - m.since) / (OWN_MOVE_SECONDS * 1000)
  // Measured once the repository is there; what the platform would not take was measured to be found.
  if (share >= 0.1 || m.play === 'large') out.bytesTotal = total
  if (m.play !== 'ok' && share >= FAIL_AT) {
    Object.assign(out, { state: 'failed', step: 'create' })
    if (m.play === 'taken') return { ...out, code: 'name_taken', retryable: true }
    if (m.play === 'history') return { ...out, code: 'history_incomplete', retryable: false }
    const files = [{ path: 'assets/6JHSN35C73/film-cb1ad211.mp4', bytes: 157286400 }]
    return { ...out, code: 'attachments_too_large', retryable: false, limit: TOO_LARGE_LIMIT, count: 1, files }
  }
  out.state = share >= 1 ? 'done' : 'running'
  out.step =
    share < 0.1
      ? 'create'
      : share < 0.7
        ? 'upload'
        : share < 0.9 && m.what.includes('assets')
          ? 'attachments'
          : 'switch'
  out.bytesDone = Math.round(total * Math.max(0, Math.min(1, (share - 0.1) / 0.8)))
  if (share >= 0.1) {
    const repo = (name: string) => ({
      fullName: `${m.owner}/${name}`,
      htmlUrl: `https://github.com/${m.owner}/${name}`,
    })
    if (m.what.includes('notes')) out.repo = repo(m.name)
    if (m.what.includes('assets')) out.assetsRepo = repo(m.assetsName)
  }
  return out
}

export const activeMove = (d: FixtureData, space: string, at: number): boolean =>
  d.area.own.moves.some((m) => m.space.id === space && !m.canceled && at < endOf(m))

// When the next one to be started gets its turn.
export function nextTurn(d: FixtureData, at: number): number {
  const ends = d.area.own.moves
    .filter((m) => !m.canceled && at < endOf(m))
    .map(endOf)
    .sort((a, b) => b - a)
  return ends[OWN_MOVES_AT_ONCE - 1] ?? at
}

export function summaryOf(d: FixtureData, at: number): OwnMovesSummary | null {
  const { moves, began, limitedUntil } = d.area.own
  if (!moves.length) return null
  const rows = moves.map((m) => moveOf(d, m, at))
  const count = (state: OwnMove['state']) => rows.filter((m) => m.state === state).length
  const left = Math.max(0, ...moves.filter((m) => !m.canceled).map((m) => endOf(m) - at))
  const going = rows.some((m) => (m.state === 'running' || m.state === 'waiting') && m.bytesTotal === null)
  return {
    total: rows.length,
    done: count('done'),
    failed: count('failed'),
    cancelled: count('cancelled'),
    running: count('running'),
    waiting: count('waiting'),
    bytesDone: rows.reduce((n, m) => n + m.bytesDone, 0),
    bytesTotal: going ? null : rows.reduce((n, m) => n + (m.bytesTotal ?? 0), 0),
    // No estimate in the first seconds.
    secondsLeft: left > 0 && at - began >= 2000 ? Math.ceil(left / 1000) : null,
    limitedUntil,
  }
}

function arrive(d: FixtureData, m: OwnMoveRec): void {
  const s = d.spaces.find((x) => x.info.id === m.space.id)
  if (!s) return
  const at = (d.area.remotes[m.space.id] ??= { remote: null, assets: null })
  const remote = (name: string): Remote => ({
    url: `https://github.com/${m.owner}/${name}.git`,
    branch: 'main',
    provider: 'github',
    credential: { type: 'token', username: '' },
    state: 'ok',
    error: '',
    errorCode: '',
    rewritten: null,
  })
  if (m.what.includes('notes')) {
    at.remote = remote(m.name)
    s.info.sync = 'ok'
  }
  if (m.what.includes('assets')) {
    at.assets = { ...remote(m.assetsName), move: null }
    delete s.apart
  }
}

// Every move is where the clock has brought it; the end of the last one is told once, and all are forgotten 30 days
// after it.
export function settleOwnMoves(d: FixtureData, at: number): void {
  const own = d.area.own
  for (const m of own.moves)
    if (!m.applied && moveOf(d, m, at).state === 'done') {
      arrive(d, m)
      m.applied = true
    }
  if (!own.moves.length || own.moves.some((m) => !m.canceled && at < endOf(m))) return
  const ended = Math.max(...own.moves.map(endOf))
  if (at - ended > KEPT_MS) {
    own.moves = []
    return
  }
  if (own.told) return
  own.told = true
  const states = own.moves.map((m) => moveOf(d, m, at).state)
  const done = states.filter((x) => x === 'done').length
  const failed = states.filter((x) => x === 'failed').length
  // Nothing is said when all were canceled.
  if (done + failed > 0) addNotification(d, 'storage_moved', '', { done, failed }, stamp(at))
}

const nearest = (days: (string | null)[]) => (days.filter(Boolean) as string[]).sort()[0] ?? null

// One person's part in "Who is not done"; undefined when they are done.
export function dueOfPerson(d: FixtureData, user: string, at: number): StorageDue | undefined {
  const set = d.area.own.people[user]
  if (set) return set
  if (user !== d.auth.signedIn) return undefined
  const days = ownedSpaces(d).map((s) => lastDaysOf(d, s))
  const notes = days.filter((x) => x.deadline)
  const assets = days.filter((x) => x.assetsDeadline)
  if (!notes.length && !assets.length) return undefined
  const until = d.area.own.extensions[`user:${user}`] ?? null
  const failed = d.area.own.moves.some((m) => moveOf(d, m, at).state === 'failed')
  return {
    missing: [...(notes.length ? (['notes'] as const) : []), ...(assets.length ? (['assets'] as const) : [])],
    dueSpaces: notes.length,
    dueAssets: assets.length,
    deadline: nearest(notes.map((x) => x.deadline)),
    assetsDeadline: nearest(assets.map((x) => x.assetsDeadline)),
    until,
    reason: failed ? 'move_failed' : until ? 'extended' : '',
  }
}

// `count` spaces of the person's own with long names, each with a last day in 30 days (every ninth one past it), for
// pictures of long lists.
export function sceneOfOwnSpaces(d: FixtureData, count = 100, now = Date.now()): void {
  const names = [
    '二〇二六年秋季学期课程笔记与复习提纲（含期中和期末考试的重点整理）',
    'Field notes from the long walk along the northern coast, with every photograph we kept',
    '家庭旅行计划、行李清单和沿途的餐馆推荐，以及每一天的花费记录',
    'Quarterly planning, meeting minutes and follow-ups for the whole documentation team',
  ]
  for (let i = 0; i < count; i++) {
    const n = String(i + 1).padStart(3, '0')
    const s = emptySpace({ id: `01FOWN${n}0`, name: `${names[i % names.length]} ${n}` })
    d.spaces.push(s)
    const day = stamp(now + (i % 9 === 8 ? -2 : 30) * 86_400_000)
    d.area.own.spaces[s.info.id] = {
      bytes: (i + 1) * 65536,
      assetFiles: i % 5 === 4 ? 0 : (i + 1) * 3,
      assetBytes: i % 5 === 4 ? 0 : (i + 1) * 1048576,
      deadline: day,
      ...(i % 5 === 4 ? {} : { assetsDeadline: day }),
    }
  }
}
