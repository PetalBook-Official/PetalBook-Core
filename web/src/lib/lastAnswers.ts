// The last answers of the server that an app showed, kept on the device (docs/design/apps.md §9.5): the session, the
// settings, the list of spaces, the lists that were looked at, and the pages that were opened. A start draws them at
// once and asks the server at the same time; what it says takes their place. A browser keeps nothing.
//
//   - What is kept is what the query caches got (api/hooks), under the same question. Only the questions of `partOf` are,
//     and of a space only while the person may read it as a member, or as anybody of its organization.
//   - It is one person's. It is shown only where the device says that they are still signed in (`pb.signedIn`, which a
//     sign-out empties at once), and it is all taken away when the session is over or somebody else's.
//   - What the server refuses goes: a page, or a space with all that was read in it.
//   - An app starts with it however long ago the server was seen, as long as the person is signed in: the server alone
//     ends a sign-in. What every start needs (`isOfAll`) is under no limit.
//   - Of the rest at most 50 MB, and nothing that was of no use in the 30 days before the server was last seen: without a
//     connection nothing grows old. What was used last stays. Texts that were not sent are
//     kept elsewhere (editor/draftStore) and have no part in this. A page that has one stays with it, whatever the limits:
//     without the page such a text may not open where there is no connection.
//   - The files that were opened are kept beside them (lib/openedFiles) under the same beginnings of a key, and go
//     wherever these go: with the person, an organization, a space, a page.

import { hashKey, type Query, type QueryCacheNotifyEvent, type QueryClient, type QueryKey } from '@tanstack/react-query'
import { api, ApiError, adoptSession, signedInMark } from '@/api/client'
import { draftRef } from '@/editor/draftStore'
import { unsentPages } from '@/editor/unsentPages'
import type { ListParams, MySettings, Page, PageList, SessionInfo, SpaceInfo } from '@/api/types'
import { restoreStorage, whenRestored } from './lastingStorage'
import { keepLate } from './lateTexts'
import { openShelf, type Row, type Shelf } from './answerShelf'
import { theFiles } from './fileShelf'
import { afterChanges, itemsIn, knownFrom, type Known, type Said } from './answerChanges'
import { nobodyIsIn } from './leftBehind'
import { followAnswersKept, followPagesChanged, isHere, isKept } from './deviceSides'
import { withWritten } from './ownTexts'
import { allChanges, changesAfter, forgetChanges, inFolder, placeOf, type Since } from './sinceDevice'
import { inShell } from './shell'
import { viewAsId } from './viewAs'

const DAY = 86_400_000
export const MOST_BYTES = 50 * 1024 * 1024
// How many days a page that is not opened stays, unless the person chose otherwise on this device; 0: for ever.
export const MOST_DAYS = 30
const DAYS_KEY = 'pb.storage.pageDays'
export function pageDays(): number {
  const said = Number(localStorage.getItem(DAYS_KEY) ?? MOST_DAYS)
  return Number.isInteger(said) && said >= 0 ? said : MOST_DAYS
}
// One answer larger than this is not kept.
const MOST_ROW = 5 * 1024 * 1024
// Room is made at a start, and again after so much was written.
const TRIM_AFTER = 2 * 1024 * 1024

// In milliseconds. `settle`: what comes in quick succession is written once. `open`: a start does not wait longer for the
// device's own database, which on some systems now and then does not answer.
export const pacing = { settle: 500, open: 500 }

let shelf: Shelf | null | undefined
/** For tests. */
export function useShelf(s: Shelf | null): void {
  shelf = s
}
const theShelf = () => (shelf === undefined ? (shelf = 'indexedDB' in globalThis ? openShelf() : null) : shelf)
/** Whether answers are kept here. */
export const keepsAnswers = (): boolean => inShell() && viewAsId() === null && theShelf() !== null
// What fails here only means that there is less to show at the next start.
const quietly = (work: Promise<unknown> | undefined) => void work?.catch(() => undefined)

// Whose the answers are; null: nobody's yet.
let owner: string | null = null
// What a start read, and what was written since, by key.
const frames = new Map<string, Row>()
// Answers that came and are not written yet.
const waiting = new Map<string, { qc: QueryClient; query: Query; part: Part }>()
let timer: ReturnType<typeof setTimeout> | undefined
let written = 0
// What is put into a cache here is no answer of the server's.
let putting = false
function put(work: () => void) {
  putting = true
  try {
    work()
  } finally {
    putting = false
  }
}

// --- what is kept ----------------------------------------------------------------------

interface Part {
  kind: Row['kind']
  // '' for what is of no space.
  space: string
}
const SPACE_PARTS = ['tree', 'tags', 'types', 'sidebar', 'views', 'favorites', 'appearance', 'daily', 'dailyPrefs']
const LISTS = ['list', 'top', 'table', 'groups', 'board', 'range']
const isSpaces = (key: QueryKey) => key[0] === 'spaces' && key.length === 1
const isFeatures = (key: QueryKey) => key[0] === 'settings' && key[1] === 'features'
const featuresOf = (who: string) => ['settings', 'features', who]

function partOf(key: QueryKey): Part | null {
  const [what, id, part, list] = key
  if (isSpaces(key) || isFeatures(key)) return { kind: 'frame', space: '' }
  if (typeof id !== 'string') return null
  if (what === 'openedSpace') return { kind: 'frame', space: id }
  if (what !== 'space' || typeof part !== 'string') return null
  if (part === 'seen') return { kind: 'page', space: id }
  if (part === 'pages') {
    const searches = key.some((k) => typeof k === 'object' && k !== null && !!(k as { q?: string }).q)
    return LISTS.includes(list as string) && !searches ? { kind: 'frame', space: id } : null
  }
  return SPACE_PARTS.includes(part) ? { kind: 'frame', space: id } : null
}

const SESSION = ['session']
const sessionKey = (who: string) => `${who}|session`
const ofTenant = (who: string, tenant: string) => `${who}|t|${tenant}|`
const ofSpace = (who: string, tenant: string, space: string) => `${ofTenant(who, tenant)}${space}|`
const keyOf = (who: string, tenant: string, space: string, hash: string) => ofSpace(who, tenant, space) + hash

// A person who may use the app: one held at a page of its own (a password, terms) or whose sign-in is not finished is not
// taken past it by a start.
const isWhole = (s: SessionInfo): boolean =>
  s.mode === 'accounts' && !!s.user && !s.setup && !s.hold && !s.restricted && !s.viewAs && s.client !== 'signin'
// (An administrator who is no member reads a space in a view that is written down: nothing of that stays here.)
const isReadable = (s: SpaceInfo): boolean => !s.disabled && !s.view && !!s.role && s.permissions.includes('read')
// Whether the organization allows copies on a device; undefined until the server has said so in this start.
function allowsCopies(qc: QueryClient, who: string): boolean | undefined {
  const said = qc.getQueryState<MySettings>(featuresOf(who))
  return said?.data && said.dataUpdateCount > 0 ? said.data.features['features.offline'] !== false : undefined
}

function mayKeep(qc: QueryClient, { space }: Part): boolean {
  if (!space) return true
  const listed = qc.getQueryData<{ spaces: SpaceInfo[] }>(['spaces'])?.spaces.find((s) => s.id === space)
  if (listed) return isReadable(listed)
  const opened = qc.getQueryData<SpaceInfo | null>(['openedSpace', space])
  return !!opened && !opened.disabled && !opened.view && opened.permissions.includes('read')
}

// A list is kept with its first part: a start asks for no more than that.
const firstPart = (data: unknown): unknown => {
  const { pages, pageParams } = (data ?? {}) as { pages?: unknown[]; pageParams?: unknown[] }
  return Array.isArray(pages) && Array.isArray(pageParams)
    ? { pages: pages.slice(0, 1), pageParams: pageParams.slice(0, 1) }
    : data
}
// The pages that the kept answers of a space name.
const itemsOf = new WeakMap<Row, ReturnType<typeof itemsIn>>()
function saidHere(who: string, space: string): Said[] {
  const out: Said[] = []
  for (const row of frames.values()) {
    const [whose, kind, , of] = row.key.split('|', 4)
    if (whose !== who || kind !== 't' || of !== space) continue
    let items = itemsOf.get(row)
    if (!items) itemsOf.set(row, (items = itemsIn(parsed(row))))
    for (const item of items) out.push({ item, at: row.at })
  }
  return out
}
// A kept answer as it is shown: as what was deleted and moved here after it was given left it (lib/answerChanges), and a
// list with what the person wrote here since (lib/ownTexts).
function shown(who: string, space: string, key: QueryKey, was: unknown, at: number): unknown {
  if (!space) return was
  const known = knownFrom(() => saidHere(who, space), allChanges(who, space))
  const data = afterChanges(key, was, changesAfter(who, space, at), known, space)
  if (key[2] !== 'pages') return data
  const params = (key.at(-1) ?? {}) as ListParams
  const list = (l: PageList, limit?: number) => withWritten(l, { who, space, params, at, limit, seen: known.newest })
  if (key[3] === 'top') return list(data as PageList, key[4] as number)
  const { pages } = data as { pages?: PageList[] }
  return pages?.[0]?.items ? { ...(data as object), pages: [list(pages[0]), ...pages.slice(1)] } : data
}
// What a database keeps of a text: a byte for each letter, or two where one of them needs it.
const bytesOf = (json: string) => (/[\u0100-\uffff]/.test(json) ? json.length * 2 : json.length)

function parsed<T>(row: Row): T | null {
  try {
    return JSON.parse(row.json) as T
  } catch {
    return null
  }
}

// --- writing ---------------------------------------------------------------------------

/**
 * Lets go of what there is no room for, or what was of no use for long, but not of what every start needs, and of no page
 * with a text that was not sent.
 */
export function roomForAnswers(table: Shelf, who: string, most = MOST_BYTES): Promise<void> {
  // (Where the kept session was not read, it is not known when that was: nothing goes for its age.)
  const seen = frames.get(sessionKey(who))?.used ?? 0
  const days = pageDays()
  return table.trim(most, days === 0 ? 0 : seen - days * DAY, () => {
    const isUnsent = unsentPages(who)
    return isUnsent && ((key) => isOfAll(key) || isPageWith(key, who, isUnsent))
  })
}
/**
 * What the opened pages take here, and how much of it `clearPages` would free: all but the pages with a text that was not
 * sent. Reads no page.
 */
export async function sizeOfPages(): Promise<{ bytes: number; removable: number }> {
  const who = owner
  if (!who || !keepsAnswers()) return { bytes: 0, removable: 0 }
  const rows = (await theShelf()!.pages()).filter((r) => r.key.startsWith(`${who}|`))
  const isUnsent = unsentPages(who)
  const sum = (list: typeof rows) => list.reduce((n, r) => n + r.bytes, 0)
  return { bytes: sum(rows), removable: isUnsent ? sum(rows.filter((r) => !isPageWith(r.key, who, isUnsent))) : 0 }
}
/**
 * Removes the pages kept for reading without a connection, by the rule `trim` goes by: a page with a text that was not
 * sent stays. What a start needs is no page. Resolves to what is free by it; null when nothing was removed because it could
 * not be told which pages have such a text.
 */
export async function clearPages(): Promise<number | null> {
  const who = owner
  if (!who || !keepsAnswers()) return 0
  // What is on its way to the device is written first, so that it goes too.
  flush()
  return theShelf()!.dropPages(() => {
    const isUnsent = unsentPages(who)
    return isUnsent && ((key) => key.startsWith(`${who}|`) && !isPageWith(key, who, isUnsent))
  })
}
/** Sets how long a page stays, and removes those it is over for. Resolves to what is free by it. */
export async function keepPagesFor(days: number): Promise<number> {
  localStorage.setItem(DAYS_KEY, String(days))
  const who = owner
  if (!who || !keepsAnswers()) return 0
  const had = await sizeOfPages()
  await roomForAnswers(theShelf()!, who)
  return Math.max(0, had.bytes - (await sizeOfPages()).bytes)
}
// The session, the settings, the list of spaces, and what is of the person: of no space (`keyOf`).
function isOfAll(key: string): boolean {
  const [, kind, , space] = key.split('|', 4)
  return kind !== 't' || space === ''
}
// (The question of a page is the last part of its key: `partOf`.)
function isPageWith(key: string, who: string, isUnsent: (ref: string) => boolean): boolean {
  const at = key.indexOf('|["space",')
  if (at < 0) return false
  const [, space, part, id] = JSON.parse(key.slice(at + 1)) as string[]
  return part === 'seen' && isUnsent(draftRef(who, space, id))
}

function write(rows: Row[]) {
  const [who, table] = [owner, theShelf()]
  if (!who || !table || rows.length === 0) return
  written += rows.reduce((sum, r) => sum + r.bytes, 0)
  const trims = written >= TRIM_AFTER
  if (trims) written = 0
  quietly(
    table
      .put(rows, () => owner === who)
      .then(
        () => (trims ? roomForAnswers(table, who) : undefined),
        // The device is full: half of it is let go, which others may need more.
        () => roomForAnswers(table, who, MOST_BYTES / 2),
      ),
  )
}

// A row as it is to be written; null where the device has it already, and lately.
function rowOf(key: string, kind: Row['kind'], data: unknown, at: number): Row | null {
  const json = JSON.stringify(data)
  const had = frames.get(key)
  // (After a change made here it has to say that it is from after that, though it says the same.)
  const isSame = had?.json === json && at - had.used < DAY
  const [whose, , , space] = key.split('|', 4)
  if (isSame && !(space && changesAfter(whose, space, had.at).length)) {
    had.at = at
    return null
  }
  const row: Row = { key, kind, json, at, used: Date.now(), bytes: bytesOf(json) }
  if (row.bytes > MOST_ROW) return null
  if (kind === 'frame') frames.set(key, row)
  return row
}

function drop(prefix: string) {
  for (const key of [...frames.keys()]) if (key.startsWith(prefix)) frames.delete(key)
  for (const key of [...waiting.keys()]) if (key.startsWith(prefix)) waiting.delete(key)
  quietly(theShelf()?.drop(prefix))
  quietly(theFiles()?.drop(prefix))
}

// A page, with the files that were added to it.
function dropPage(who: string, tenant: string, space: string, id: string) {
  drop(keyOf(who, tenant, space, hashKey(['space', space, 'seen', id])))
  quietly(theFiles()?.drop(ofSpace(who, tenant, space) + filesOfPage(id)))
}
const filesOfPage = (id: string) => `/assets/${id}/`

function flush() {
  clearTimeout(timer)
  timer = undefined
  const come = [...waiting]
  waiting.clear()
  const who = owner
  if (!who || !keepsAnswers()) return
  const rows: Row[] = []
  const unsaid = new Set<QueryClient>()
  for (const [key, it] of come) {
    const { qc, query, part } = it
    const { data, dataUpdatedAt } = query.state
    const allowed = allowsCopies(qc, who)
    if (allowed === undefined) {
      // Kept once it is known that it may be: the answer brings all of it here again.
      waiting.set(key, it)
      unsaid.add(qc)
      continue
    }
    if (data === undefined || data === null || !allowed || !mayKeep(qc, part)) continue
    const row = rowOf(key, part.kind, firstPart(data), timeOf(query.state.data, dataUpdatedAt))
    if (row) rows.push(row)
  }
  write(rows)
  // Not every screen needs the settings, so they are asked for here where nothing has.
  for (const qc of unsaid)
    quietly(qc.fetchQuery({ queryKey: featuresOf(who), queryFn: ({ signal }) => api.settings(undefined, signal) }))
}
function writeSoon() {
  timer ??= setTimeout(flush, pacing.settle)
}
if (typeof document !== 'undefined')
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush()
  })

// --- what is of the person and of no space -------------------------------------------------

/**
 * Keeps something of the person's own under a name, as an answer that came at `at`; it goes when the answers go. Nothing
 * where the answers are somebody else's by now.
 */
export function keepOfPerson(who: string, name: string, data: unknown, at: number): void {
  if (owner !== who || !keepsAnswers()) return
  const row = rowOf(`${owner}|${name}`, 'frame', data, at)
  if (row) write([row])
}
export function ofPerson<T>(who: string, name: string): T | null {
  const row = owner === who ? frames.get(`${who}|${name}`) : undefined
  return row ? parsed<T>(row) : null
}
/** The same as another window may have written it since. */
export async function readOfPerson<T>(who: string, name: string): Promise<T | null> {
  if (owner !== who || !keepsAnswers()) return null
  const row = await theShelf()!
    .get(`${who}|${name}`)
    .catch(() => null)
  if (!row || owner !== who) return null
  frames.set(row.key, row)
  return parsed<T>(row)
}
/** The organization of each space that a list of spaces has named here. */
export function tenantsOfSpaces(): Map<string, string> {
  const of = new Map<string, string>()
  const end = `||${hashKey(['spaces'])}`
  for (const [key, row] of frames) {
    if (owner === null || !key.startsWith(`${owner}|t|`) || !key.endsWith(end)) continue
    const tenant = key.slice(`${owner}|t|`.length, -end.length)
    for (const s of parsed<{ spaces: SpaceInfo[] }>(row)?.spaces ?? []) of.set(s.id, tenant)
  }
  return of
}

// --- the files that were opened (lib/openedFiles) ----------------------------------------------

/**
 * Where the files of a space are kept beside its pages: what their keys begin with, and whether that still holds. Null
 * where none are: also of a space that is on the device, which has its files from the engine.
 */
export async function placeOfFiles(space: string): Promise<{ prefix: string; still: () => boolean } | null> {
  const who = owner
  if (!who || !keepsAnswers()) return null
  for (const [tenant, by] of keepers) {
    const still = () =>
      owner === who &&
      by.who === who &&
      !isKept(space) &&
      !isHere(space) &&
      mayKeep(by.qc, { kind: 'page', space }) &&
      allowsCopies(by.qc, who) !== false
    if (!still()) continue
    // (As for the pages, nothing is kept before the settings say that it may be.)
    if (allowsCopies(by.qc, who) === undefined)
      await by.qc.fetchQuery({ queryKey: featuresOf(who), queryFn: ({ signal }) => api.settings(undefined, signal) })
    return still() ? { prefix: ofSpace(who, tenant, space), still } : null
  }
  return null
}
/** Whose files are here, where those of a space are, and whether one went with a page that was deleted here since. */
export function filesOfPerson(): {
  who: string
  prefixes: (space: string) => string[]
  isDeleted: (space: string, path: string, since: Since[]) => boolean
} | null {
  const who = owner
  if (!who || !keepsAnswers()) return null
  return {
    who,
    prefixes: (space) => [...keepers].filter(([, by]) => by.who === who).map(([tenant]) => ofSpace(who, tenant, space)),
    isDeleted: (space, path, since) => {
      const id = /^\/assets\/([^/]+)\//.exec(path)?.[1]
      if (id === undefined || placeOf(since, id, '') !== null) return false
      const isUnsent = unsentPages(who)
      return !!isUnsent && !isUnsent(draftRef(who, space, id))
    },
  }
}
// What the person chose for the downloaded attachments and what the engine's take, as the engine said it last: the files
// have what is left of the limit. It goes with the person, as the engine's does.
const RULE_KEY = 'pb.opened.rule'
const MOST_FILES = 200 * 1024 * 1024
export interface FileRule {
  // 0: none.
  limit: number
  keepDays: number
  // What the engine's attachments take.
  bytes: number
}
function readRule(): FileRule {
  let said: Partial<Record<keyof FileRule, unknown>> = {}
  try {
    said = (JSON.parse(localStorage.getItem(RULE_KEY) ?? '{}') ?? {}) as typeof said
  } catch {
    // As if nothing was said.
  }
  const number = (v: unknown) => (typeof v === 'number' && v > 0 ? v : 0)
  return { limit: number(said.limit), keepDays: number(said.keepDays), bytes: number(said.bytes) }
}
export function setFileRule(said: Partial<FileRule>): void {
  try {
    localStorage.setItem(RULE_KEY, JSON.stringify({ ...readRule(), ...said }))
  } catch {
    // It is said again.
  }
}
/** How much the files may take together: with the engine's attachments no more than the limit, and never over 200 MB. */
export function mostOfFiles(): number {
  const { limit, bytes } = readRule()
  return limit === 0 ? MOST_FILES : Math.min(MOST_FILES, Math.max(0, limit - bytes))
}
/** Lets go of the files there is no room for (`part` of what they may take), or that were of no use for long. */
export async function roomForFiles(part = 1): Promise<void> {
  const days = readRule().keepDays
  const seen = (owner && frames.get(sessionKey(owner))?.used) || 0
  await theFiles()?.trim(mostOfFiles() * part, days === 0 ? 0 : seen - days * DAY)
}

// --- whose it is -----------------------------------------------------------------------

function forget() {
  owner = null
  frames.clear()
  waiting.clear()
  quietly(theShelf()?.clear())
  quietly(theFiles()?.clear())
}

function sessionCame(s: SessionInfo, at: number) {
  if (s.mode !== 'accounts' || s.viewAs) return
  if (!s.user) return forget()
  const who = s.user.id
  if (owner !== who) {
    if (owner !== null) forget()
    owner = who
    // What a start did not read in time may still be another person's.
    quietly(theShelf()?.keepOnly(`${who}|`))
    quietly(theFiles()?.keepOnly(`${who}|`))
  }
  const key = sessionKey(who)
  if (!isWhole(s)) return drop(key)
  const row = rowOf(key, 'frame', s, at)
  if (row) write([row])
}

// --- following the caches --------------------------------------------------------------

const updated = (ev: QueryCacheNotifyEvent) => (ev.type === 'updated' ? ev.action : null)

function followSession(main: QueryClient) {
  main.getQueryCache().subscribe((ev) => {
    if (putting || ev.query.queryKey[0] !== SESSION[0] || updated(ev)?.type !== 'success' || !keepsAnswers()) return
    sessionCame(ev.query.state.data as SessionInfo, ev.query.state.dataUpdatedAt)
  })
}

// 401 is about the session, and what gets no answer says nothing.
const isRefusal = (e: unknown) => e instanceof ApiError && [403, 404, 410].includes(e.status)

// The cache of each organization, whose settings and spaces say what is kept.
const keepers = new Map<string, { who: string; qc: QueryClient }>()
followAnswersKept((who, tenant, space) => {
  const by = keepers.get(tenant)
  return owner === who && by?.who === who && mayKeep(by.qc, { kind: 'page', space }) && allowsCopies(by.qc, who)
})

// --- deleted and moved on this device -------------------------------------------------------

// An answer in memory that was corrected is as of the last change it has.
const correctedAt = new WeakMap<object, number>()
const timeOf = (data: unknown, at: number): number => Math.max(at, correctedAt.get(data as object) ?? 0)

/**
 * Pages of a space were deleted or moved by `change`: every answer in memory says so at once. Those kept here are left as
 * they came, each with its time: what was changed since is noted (lib/sinceDevice), and applied when one is read. So nobody
 * waits for the device's database, and nothing that is saved meanwhile is written over. Texts are not touched, and a
 * deleted page with a text that was not sent stays to be opened.
 */
async function followChange(who: string, space: string, change: Since): Promise<void> {
  if (owner !== who) return
  const caches = [...keepers].filter(([, k]) => k.who === who).map(([tenant, { qc }]) => ({ tenant, qc }))
  const answers = (qc: QueryClient) =>
    qc.getQueryCache().findAll({
      predicate: ({ queryKey: key, state }) =>
        ((key[0] === 'space' && key[1] === space) || (key[0] === 'search' && key[1] === 'all')) &&
        state.data !== undefined,
    })
  // An answer on its way may be from before the change. (One that is given up puts back what was there: first that.)
  const stopped = caches.map(({ qc }) => ({
    qc,
    keys: answers(qc)
      .filter((q) => q.queryKey[2] !== 'page' && q.state.fetchStatus !== 'idle')
      .map((q) => q.queryKey),
  }))
  await Promise.all(
    stopped.flatMap(({ qc, keys }) => keys.map((queryKey) => qc.cancelQueries({ queryKey, exact: true }))),
  )
  const noted = allChanges(who, space)
  const changes = noted.some((c) => c.at === change.at) ? noted : [...noted, change]
  const inMemory = caches.flatMap(({ tenant, qc }) => answers(qc).map((query) => ({ tenant, qc, query })))
  const said = inMemory.flatMap(({ query: { state } }) =>
    itemsIn(state.data).map((item) => ({ item, at: timeOf(state.data, state.dataUpdatedAt) })),
  )
  const known: Known = knownFrom(() => [...said, ...saidHere(who, space)], changes)
  const isUnsent = unsentPages(who)
  const staysFor = (id: string) => !isUnsent || isUnsent(draftRef(who, space, id))
  for (const { tenant, qc, query } of inMemory) {
    const { data, dataUpdatedAt } = query.state
    const since = changes.filter((c) => c.at > timeOf(data, dataUpdatedAt))
    let next = data
    if (query.queryKey[2] === 'seen') {
      const page = data as Page
      const now = placeOf(since, page.id, page.folder)
      if (now !== null) next = inFolder(page, now)
      else if (!staysFor(page.id)) {
        waiting.delete(keyOf(who, tenant, space, query.queryHash))
        qc.removeQueries({ queryKey: query.queryKey, exact: true })
        continue
      }
      // (It is kept as it was, to be opened.)
      else continue
    } else next = afterChanges(query.queryKey, data, since, known, space)
    if (typeof next === 'object' && next !== null) correctedAt.set(next, change.at)
    if (next !== data) put(() => query.setState({ data: next }))
  }
  for (const { qc, keys } of stopped) for (const queryKey of keys) void qc.invalidateQueries({ queryKey, exact: true })
  // The kept pages that were deleted by name go. (Any other that is gone is not shown, and goes when it is old.)
  if ('gone' in change && keepsAnswers())
    for (const id of change.gone) if (!staysFor(id)) for (const { tenant } of caches) dropPage(who, tenant, space, id)
}
followPagesChanged(followChange)

/** The answers of an organization's cache are kept, and a question that is asked anew begins with the kept one. */
export function followAnswers(qc: QueryClient, who: string | null, tenant: string): void {
  if (who === null || !keepsAnswers()) return
  const cache = qc.getQueryCache()
  keepers.set(tenant, { who, qc })
  const spacesCame = (now: SpaceInfo[]) => {
    const before = frames.get(keyOf(who, tenant, '', hashKey(['spaces'])))
    const had = (before && parsed<{ spaces: SpaceInfo[] }>(before)?.spaces) || []
    const left = new Set(now.filter(isReadable).map((s) => s.id))
    for (const s of had) {
      if (left.has(s.id)) continue
      drop(ofSpace(who, tenant, s.id))
      if (!isKept(s.id)) forgetChanges(who, s.id)
    }
  }
  const refused = (query: Query) => {
    const [what, space, part, id] = query.queryKey
    if (what === 'space' && part === 'page' && typeof space === 'string') {
      qc.removeQueries({ queryKey: ['space', space, 'seen', id], exact: true })
      return dropPage(who, tenant, space, String(id))
    }
    const kept = partOf(query.queryKey)
    if (!kept) return
    drop(keyOf(who, tenant, kept.space, query.queryHash))
    // Never answered since the start: what is on screen is the device's.
    if (query.state.dataUpdateCount === 0 && query.state.data !== undefined)
      query.setState({ data: undefined, dataUpdatedAt: 0 })
  }
  cache.subscribe((ev) => {
    if (putting || owner !== who) return
    const { query } = ev
    if (ev.type === 'added') {
      const part = partOf(query.queryKey)
      if (part?.kind !== 'frame' || query.state.data !== undefined) return
      const row = frames.get(keyOf(who, tenant, part.space, query.queryHash))
      const was = row && parsed(row)
      const data = was && shown(who, part.space, query.queryKey, was, row.at)
      // Out of date from the first moment: whoever shows it asks the server.
      if (data) put(() => query.setState({ data, dataUpdatedAt: row.at, status: 'success', isInvalidated: true }))
      return
    }
    const action = updated(ev)
    if (action?.type === 'error' && isRefusal(action.error)) return refused(query)
    if (action?.type !== 'success') return
    const part = partOf(query.queryKey)
    if (!part) return
    const { data } = query.state
    if (isSpaces(query.queryKey)) spacesCame((data as { spaces: SpaceInfo[] }).spaces)
    // Not open to the person any more.
    if (query.queryKey[0] === 'openedSpace' && data === null) return drop(ofSpace(who, tenant, part.space))
    if (isFeatures(query.queryKey) && allowsCopies(qc, who) === false) {
      const { spaces } = qc.getQueryData<{ spaces: SpaceInfo[] }>(['spaces']) ?? { spaces: [] }
      for (const s of spaces) if (!isKept(s.id)) forgetChanges(who, s.id)
      return drop(ofTenant(who, tenant))
    }
    waiting.set(keyOf(who, tenant, part.space, query.queryHash), { qc, query, part })
    writeSoon()
  })
}

// --- reading ---------------------------------------------------------------------------

/** A page as it was last opened here, when the server gave it, and its folder by now; null: it was deleted here since. */
export async function keptPage(
  tenant: string,
  space: string,
  id: string,
): Promise<{ page: Page; at: number; folder: string | null } | null> {
  const who = owner
  if (!who || !keepsAnswers()) return null
  const row = await theShelf()!
    .get(keyOf(who, tenant, space, hashKey(['space', space, 'seen', id])))
    .catch(() => null)
  const page = row && owner === who ? parsed<Page>(row) : null
  if (!row || !page) return null
  if (Date.now() - row.used > DAY) write([{ ...row, used: Date.now() }])
  return { page, at: row.at, folder: placeOf(changesAfter(who, space, row.at), id, page.folder) }
}
/** The same to be shown: where it is by now, and not a deleted one, unless a text of it was not sent. */
export async function pageOnDevice(
  tenant: string,
  space: string,
  id: string,
): Promise<{ page: Page; at: number } | null> {
  const who = owner
  const kept = await keptPage(tenant, space, id)
  if (!kept || !who) return null
  const { page, at, folder } = kept
  if (folder !== null) return { page: inFolder(page, folder), at }
  const isUnsent = unsentPages(who)
  return !isUnsent || isUnsent(draftRef(who, space, id)) ? { page, at } : null
}

/** Before the first screen of an app is drawn: it begins as the person who was signed in last, with what they saw. */
export async function startFromDevice(main: QueryClient): Promise<void> {
  await restoreStorage(keepLate)
  if (!keepsAnswers()) return
  followSession(main)
  const table = theShelf()!
  const who = signedInMark()
  // Signed out, or nothing is known: nothing is shown, and what a sign-out could not take away goes now.
  if (!who) {
    nobodyIsIn()
    quietly(theFiles()?.clear())
    return quietly(table.clear())
  }
  let late: ReturnType<typeof setTimeout> | undefined
  const rows = await Promise.race([
    table.frames(`${who}|`).catch(() => null),
    new Promise<null>((done) => (late = setTimeout(() => done(null), pacing.open))),
  ])
  clearTimeout(late)
  // (A text the storage had lost may come back only after the first screen.)
  quietly(
    table
      .keepOnly(`${who}|`)
      .then(whenRestored)
      .then(() => roomForAnswers(table, who)),
  )
  quietly(theFiles()?.keepOnly(`${who}|`))
  const kept = rows?.find((r) => r.key === sessionKey(who))
  const session = kept ? parsed<SessionInfo>(kept) : null
  if (!kept || !session || !isWhole(session) || session.user!.id !== who) return
  owner = who
  for (const row of rows!) frames.set(row.key, row)
  quietly(roomForFiles())
  adoptSession(session)
  put(() => main.setQueryData(SESSION, session, { updatedAt: kept.at }))
  main.getQueryCache().find({ queryKey: SESSION, exact: true })?.invalidate()
}
/** Whether what is kept here is of that person. */
export const keepsFor = (who: string): boolean => owner === who
