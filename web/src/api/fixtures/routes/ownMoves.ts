// The routes of moving several spaces to one's own repositories, of prolonging a last day and of who is not done, and
// the preview of a change of the policy (data/ownMoves.ts).

import type {
  MissingPart,
  OwnLevel,
  OwnMoveState,
  SkippedMove,
  StartOwnMoves,
  StorageDue,
  StorageExtension,
  StorageOrganization,
  StoragePreview,
  StoragePreviewCounts,
} from '../../types.ts'
import { DEFAULT_TENANT } from '../data/admin.ts'
import {
  activeMove,
  missingOf,
  moveOf,
  namesOf,
  nextTurn,
  noticesOf,
  ownedSpaces,
  ownSpaceOf,
  sizesOf,
  summaryOf,
  TOO_LARGE_LIMIT,
} from '../data/ownMoves.ts'
import { connectActive } from '../data/connect.ts'
import { isMoving } from '../data/moves.ts'
import { paged, Refusal, reply, rfc3339, type Ctx, type Route } from '../kit.ts'

const has = (text: string, q: string | null | undefined) => !q || text.toLowerCase().includes(q.toLowerCase())
const invalid = (message: string) => new Refusal(400, 'invalid', message)
const sized = (c: Ctx) => {
  const limit = Number(c.query.get('limit')) || 50
  return new URLSearchParams({ cursor: c.query.get('cursor') ?? '', limit: String(Math.min(limit, 200)) })
}
const nearest = (days: (string | null)[]) => (days.filter(Boolean) as string[]).sort()[0] ?? null

// Not there in single-user mode.
function inAccounts(c: Ctx) {
  if (c.data.auth.mode === 'single') throw new Refusal(404, 'not_found', 'there is no such route here')
}
export function siteAdministrator(c: Ctx) {
  const me = c.data.auth.users.find((u) => u.id === c.data.auth.signedIn)
  if (!me?.siteAdmin) throw new Refusal(403, 'forbidden', 'site administrators only')
}

const LEVELS: readonly OwnLevel[] = ['off', 'suggest', 'new', 'all']
const asks = (level: OwnLevel) => level === 'new' || level === 'all'

// The value a query gives, else the site's.
function valueOf<T>(c: Ctx, param: string, key: string, parse: (v: string) => T): T {
  const given = c.query.get(param)
  if (given !== null) return parse(given)
  return c.data.admin.settings.find((s) => s.key === key)?.site.value as T
}
function level(v: string): OwnLevel {
  if (!LEVELS.includes(v as OwnLevel)) throw invalid('there is no such level')
  return v as OwnLevel
}

// The levels and days that are in force, or would be with what the query gives.
export function levelsOf(c: Ctx) {
  const notes = valueOf(c, 'level', 'storage.remotes.scope', level)
  const graceDays = valueOf(c, 'graceDays', 'storage.remotes.graceDays', Number)
  const separate = valueOf(c, 'assetsSeparate', 'storage.assets.separate', (v) => v === 'true')
  // Turned on, a level of their own begins as the notes'.
  const starts = separate && c.data.admin.settings.find((s) => s.key === 'storage.assets.separate')?.site.value !== true
  const own = <T>(param: string, key: string, parse: (v: string) => T, notesValue: T) =>
    starts && c.query.get(param) === null ? notesValue : valueOf(c, param, key, parse)
  return {
    notes,
    graceDays,
    separate,
    assets: separate ? own('assetsLevel', 'storage.assets.scope', level, notes) : notes,
    assetsGraceDays: separate ? own('assetsGraceDays', 'storage.assets.graceDays', Number, graceDays) : graceDays,
  }
}

// What a write that ends in these levels would be refused with, '' for nothing.
export function refusalOf(c: Ctx, to: { notes: OwnLevel; assets: OwnLevel; separate: boolean }): '' | 'conflict' {
  const places = c.data.admin.settings.find((s) => s.key === 'storage.assets')?.site
  const locked = places?.lower.mode === 'lock' ? places.value : undefined
  if (asks(to.assets) && (locked === 'bucket' || (locked === 'space' && !asks(to.notes)))) return 'conflict'
  // Attachments at `off` beside notes that ask have only the bucket to be in.
  return to.separate && to.assets === 'off' && asks(to.notes) && !c.data.admin.siteBucket.bucket ? 'conflict' : ''
}

// What a change would do. Under `all` the existing spaces get a last day; under the other levels none do.
export function previewOf(c: Ctx): StoragePreview {
  siteAdministrator(c)
  const to = levelsOf(c)
  const at = c.now()
  const spaces = [...c.data.spaces, ...c.data.admin.otherSpaces]
  const count = (part: MissingPart, lv: OwnLevel, days: number) => {
    const out: StoragePreviewCounts = {
      stay: 0,
      own: 0,
      due: 0,
      released: 0,
      exempt: 0,
      people: 0,
      organizations: 0,
    }
    const tenants = new Set<string>()
    let inHistory = 0
    for (const s of spaces) {
      if (part === 'assets' && sizesOf(c.data, s).assetFiles === 0) continue
      const remote = c.data.area.remotes[s.info.id]
      if (!missingOf(c.data, s).includes(part)) out.own++
      else if (asks(lv) && c.data.admin.spaceExtra[s.info.id]?.storage?.exempt) out.exempt++
      else if (lv === 'all') {
        out.due++
        const tenant = s.tenant ?? DEFAULT_TENANT
        if (tenant === DEFAULT_TENANT) out.people = 1
        else tenants.add(tenant)
        if (!remote?.remote && !s.apart) inHistory++
      } else {
        out.stay++
        const now = noticesOf(c.data, s.info.id, at)
        if (part === 'notes' ? now.remote : now.assetsRemote) out.released++
      }
    }
    out.organizations = tenants.size
    if (out.due) out.deadline = rfc3339(at + days * 86_400_000)
    return { out, inHistory }
  }
  const notes = count('notes', to.notes, to.graceDays).out
  const assets = count('assets', to.assets, to.assetsGraceDays)
  return {
    scope: to.notes,
    require: valueOf(c, 'require', 'storage.remotes.require', String),
    graceDays: to.graceDays,
    refused: refusalOf(c, to),
    ...notes,
    ...(asks(to.assets) ? { assets: { ...assets.out, inHistory: assets.inHistory } } : {}),
  }
}

// The failed ones first, then those that run, wait, are done and were canceled.
const ORDER: readonly OwnMoveState[] = ['failed', 'running', 'waiting', 'done', 'cancelled']

function start(c: Ctx) {
  const body = c.body as Partial<StartOwnMoves> & { q?: string; due?: boolean }
  const what = body.what ?? []
  if (!what.length || what.some((w) => w !== 'notes' && w !== 'assets')) throw invalid('what is notes, assets or both')
  if (!body.target?.provider || !body.target.owner) throw invalid('target needs a provider and an owner')
  const at = c.now()
  const own = c.data.area.own
  const mine = ownedSpaces(c.data)
  const names = namesOf(c.data)
  const asked: { id: string; name?: string; assetsName?: string }[] = body.all
    ? mine
        .map((s) => ownSpaceOf(c.data, s, at, names))
        .filter((s) => has(s.space.name, body.q) && (!body.due || s.deadline || s.assetsDeadline))
        .filter((s) => s.missing.some((m) => what.includes(m)))
        .map((s) => ({ id: s.space.id }))
    : (body.spaces ?? [])
  if (!asked.length || (!body.all && asked.length > 1000)) throw invalid('1 to 1000 spaces')
  const skipped: SkippedMove[] = []
  let started = 0
  for (const one of asked) {
    const s = mine.find((x) => x.info.id === one.id)
    // One that is not theirs is told like one that does not exist.
    if (!s) {
      skipped.push({ space: { id: one.id }, code: 'forbidden' })
      continue
    }
    const space = { id: one.id, name: s.info.name }
    const parts = missingOf(c.data, s).filter((p) => what.includes(p))
    // With both, a space without attachments gets their repository too, for later ones.
    const none = sizesOf(c.data, s).assetFiles === 0 && !c.data.area.remotes[one.id]?.assets
    if (what.includes('assets') && parts.includes('notes') && none && !parts.includes('assets')) parts.push('assets')
    const large = own.spaces[one.id]?.tooLarge
    if (activeMove(c.data, one.id, at) || connectActive(c.data, one.id) || isMoving(c.data, one.id))
      skipped.push({ space, code: 'busy' })
    else if (!parts.length) skipped.push({ space, code: 'nothing_to_move' })
    else if (large?.length && parts.includes('assets'))
      skipped.push({
        space,
        code: 'attachments_too_large',
        limit: TOO_LARGE_LIMIT,
        count: large.length,
        files: large.slice(0, 50),
      })
    else {
      const name = one.name || names.get(one.id)!
      const assetsName = one.assetsName || `${name}-assets`
      own.moves = own.moves.filter((m) => m.space.id !== one.id)
      own.moves.push({
        space,
        what: parts,
        name,
        assetsName,
        owner: body.target.owner,
        since: nextTurn(c.data, at),
        play: /large/.test(name) ? 'large' : /taken/.test(name) ? 'taken' : /history/.test(name) ? 'history' : 'ok',
      })
      started++
    }
  }
  if (started) Object.assign(own, { began: at, told: false })
  return reply(202, {
    started,
    skipped: skipped.slice(0, 200),
    ...(skipped.length > 200 ? { skippedMore: skipped.length - 200 } : {}),
  })
}

function extend(c: Ctx): StorageExtension {
  siteAdministrator(c)
  const { kind, id, until } = c.body as { kind?: string; id?: string; until?: string }
  if (kind !== 'user' && kind !== 'tenant') throw invalid('kind is user or tenant')
  if (kind === 'tenant' && id === DEFAULT_TENANT) throw invalid("the default organization's spaces are its people's")
  const known = (kind === 'user' ? c.data.auth.users : c.data.admin.tenants).some((x) => x.id === id)
  if (!known) throw new Refusal(404, 'not_found', 'there is no such person or organization')
  const day = Date.parse(until ?? '')
  const own = c.data.area.own
  const before = own.extensions[`${kind}:${id}`]
  if (!(day > c.now())) throw invalid('until must be a day in the future')
  if (before && day < Date.parse(before)) throw invalid('until must not be before the day given already')
  const to = rfc3339(day)
  own.extensions[`${kind}:${id}`] = to
  // It never makes a last day earlier.
  const later = (d: string) => (Date.parse(d) < day ? to : d)
  let spaces = 0
  let writable = 0
  const mine =
    kind === 'user'
      ? id === c.data.auth.signedIn
        ? ownedSpaces(c.data)
        : []
      : [...c.data.spaces, ...c.data.admin.otherSpaces].filter((s) => s.tenant === id)
  for (const s of mine) {
    const now = noticesOf(c.data, s.info.id, c.now())
    const rec = own.spaces[s.info.id]
    if (!rec || (!now.remote && !now.assetsRemote)) continue
    // Only those whose last day it moves are counted.
    const was = [rec.deadline, rec.assetsDeadline].join()
    if (rec.deadline) rec.deadline = later(rec.deadline)
    if (rec.assetsDeadline) rec.assetsDeadline = later(rec.assetsDeadline)
    if (was === [rec.deadline, rec.assetsDeadline].join()) continue
    spaces++
    if (now.remote?.overdue || now.assetsRemote?.overdue) writable++
  }
  const due = (kind === 'user' ? own.people : own.organizations)[id!]
  if (due) {
    if (!mine.length) spaces = Math.max(due.dueSpaces, due.dueAssets)
    due.until = to
    if (due.deadline) due.deadline = later(due.deadline)
    if (due.assetsDeadline) due.assetsDeadline = later(due.assetsDeadline)
    if (due.reason === '' || due.reason === 'no_administrator') due.reason = 'extended'
  }
  return { until: to, spaces, writable }
}

// The organizations in the list of who is not done, by name or by the nearest last day.
function organizations(c: Ctx) {
  siteAdministrator(c)
  const missing = c.query.get('missing')
  if (missing && !['notes', 'assets', 'any'].includes(missing)) throw invalid('missing is notes, assets or any')
  const rows = c.data.admin.tenants
    .filter((t) => !t.default && (has(t.name, c.query.get('q')) || has(t.slug, c.query.get('q'))))
    .map((t): StorageOrganization => {
      const administrators = (c.data.admin.members[t.id] ?? []).filter(
        (m) => m.role === 'admin' && m.state === 'active',
      ).length
      const due = c.data.area.own.organizations[t.id] as StorageDue | undefined
      return {
        tenant: { id: t.id, slug: t.slug, name: t.name },
        administrators,
        missing: [],
        dueSpaces: 0,
        dueAssets: 0,
        deadline: null,
        assetsDeadline: null,
        until: null,
        ...due,
        reason: due?.reason || (due && !administrators ? 'no_administrator' : ''),
      }
    })
    .filter((o) => !missing || (missing === 'any' ? o.missing.length : o.missing.includes(missing as MissingPart)))
  const day = (o: StorageOrganization) => nearest([o.deadline, o.assetsDeadline]) ?? '9'
  const sign = c.query.get('order') === 'desc' ? -1 : 1
  rows.sort(
    (a, b) =>
      sign *
      (c.query.get('sort') === 'deadline' ? day(a).localeCompare(day(b)) : a.tenant.name.localeCompare(b.tenant.name)),
  )
  return paged(rows, sized(c))
}

export const ownMoveRoutes: Route[] = [
  [
    'GET',
    '/api/account/storage/spaces',
    (c) => {
      inAccounts(c)
      const at = c.now()
      const names = namesOf(c.data)
      const all = ownedSpaces(c.data)
        .map((s) => ownSpaceOf(c.data, s, at, names))
        .filter((s) => s.missing.length)
        .sort((a, b) => a.space.name.localeCompare(b.space.name))
      const what = c.query.get('what') as MissingPart | null
      const rows = all.filter(
        (s) =>
          has(s.space.name, c.query.get('q')) &&
          (!what || s.missing.includes(what)) &&
          (!c.query.get('due') || s.deadline || s.assetsDeadline),
      )
      return {
        summary: {
          spaces: all.length,
          notes: all.filter((s) => s.missing.includes('notes')).length,
          assets: all.filter((s) => s.missing.includes('assets')).length,
          due: all.filter((s) => s.deadline || s.assetsDeadline).length,
          overdue: all.filter((s) => s.overdue).length,
          deadline: nearest(all.map((s) => s.deadline)),
          assetsDeadline: nearest(all.map((s) => s.assetsDeadline)),
        },
        ...paged(rows, sized(c)),
        total: rows.length,
      }
    },
  ],
  ['POST', '/api/account/storage/moves', (c) => (inAccounts(c), start(c))],
  [
    'GET',
    '/api/account/storage/moves',
    (c) => {
      inAccounts(c)
      const at = c.now()
      const state = c.query.get('state')
      const rows = c.data.area.own.moves
        .map((m) => moveOf(c.data, m, at))
        .filter((m) => (!state || m.state === state) && has(m.space.name, c.query.get('q')))
        .sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state))
      return { summary: summaryOf(c.data, at), ...paged(rows, sized(c)) }
    },
  ],
  [
    'DELETE',
    '/api/account/storage/moves/:space',
    (c) => {
      inAccounts(c)
      const m = c.data.area.own.moves.find((x) => x.space.id === c.params.space)
      if (!m) throw new Refusal(404, 'not_found', 'no move of that space')
      if (moveOf(c.data, m, c.now()).state !== 'waiting')
        throw new Refusal(409, 'conflict', 'The move runs or has ended.')
      m.canceled = true
    },
  ],
  ['PUT', '/api/admin/storage/extension', extend],
  ['GET', '/api/admin/storage/organizations', organizations],
]
