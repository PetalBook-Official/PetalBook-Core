// A local copy of what has been typed but not yet confirmed by the server, per page.
//
// Autosave goes to the server; this goes to the browser's own storage, because
// that is the only thing that is still there when a tab is closed while a
// request is in flight, when the body is too large for a `keepalive` request,
// or when the session ended. It is written synchronously (storage has no async
// step to lose) and removed once the server has confirmed storing that exact
// state, as a draft or as the page. Every storage access can fail (blocked,
// private window, full), and none of those failures may reach the editor.
//
// Only a copy the server confirmed (`confirmed`) goes by age or to make room.
// A text that was never sent is nowhere else: it stays until the server has it
// or the person lets it go, and when nothing but such texts fill the storage, a
// new one is refused (saveDraft) and the person is told. One whose page or space
// is gone is shown to its owner (keptDrafts.ts).
//
// A page has one copy of its own, which the tab that wrote last holds. When two tabs type on the same page, the one that
// writes puts the unsent text it finds there beside it first (putAside): that may be all there is of a text whose tab
// was left. Each tab has one text stored at most, wherever it is.

import type { DocJSON } from '@/markdown'
import type { Page, PageMeta } from '@/api/types'
import { lastingStorage } from '@/lib/lastingStorage'
import { contains, parseMark } from './editMark'
import { markLetGo, pruneLetGo } from './letGo'
import type { Fields } from './saveController'

// What is kept. The body is the editor document, not Markdown: reading it is
// cheap, so it can be taken synchronously on `pagehide`.
export interface DraftContent {
  // The server revision this was typed on top of.
  baseRev: string
  fields: Fields
  // The rest of the file's header as it was when this was written (every key
  // but `id` and the four in `fields`), so a page recovered from this draft after
  // it was deleted has the whole header. `fields.others`, when present, wins.
  header?: PageMeta
  // Absent when the body was never edited.
  bodyJson?: DocJSON
  // The body as Markdown, when it was last written in the source view: that
  // text is kept as typed, so it is stored as text and not as a document.
  // When present it is the body and `bodyJson` is not.
  bodyText?: string
  // In an app, when the body was never edited: the one the rest was written over, as it was on screen. It is no edit, and
  // counts only where the page is opened without having been read (bodyUnder).
  under?: string
  savedAt: number
  // Identifies this write. A tab removes a draft only if the stored one still
  // carries the token it wrote itself, so it cannot remove another tab's.
  token: string
  // Digests of the drafts (header, body and base rev) the editor had sent to the
  // server since that revision was adopted, and of the one it was opened on. When this text
  // comes back after the page was closed, a file or draft that is exactly one of
  // them is the person's own text (the server committed it), not someone else's:
  // see reconcile.ts. An entry with `onto` is the file a commit wrote with link
  // rewrites (its rev `onto`): the text in hand is on `baseRev`, its `textRev`.
  sent?: { baseRev: string; digest: string; onto?: string; merged?: true }[]
  // The draft the server had when this was written, by its version, and the mark of a store sent since and never answered:
  // an earlier part of this text. When it is gone and is not what the file says, somebody may have taken it out, and
  // this text does not go up by itself (draftSender.ts).
  held?: string
  lost?: string
  // Set when the server confirmed holding exactly this text as its draft of this
  // version. Such a copy is no longer what protects the text (the server does not
  // drop a draft on its own); it is kept only so the text can be offered back if
  // the page itself is deleted elsewhere. When the page is opened again it decides
  // nothing: see draftRestore.ts.
  confirmed?: string
  // Which edits this text contains (editMark.ts), its own editor first: what tells whether the server's text came
  // after it.
  mark?: string
  // Revisions of the page's file that this one's came after, as far as this device saw them: a copy of the space that has
  // one of them is behind (lib/ownTexts).
  before?: string[]
  // Where and when the page was made, if that was on this device: a copy of the space may be without it for a while.
  made?: { at: number; folder: string }
  // It was typed on the page as the device has it, in a space kept there (lib/deviceSides), and goes there.
  device?: true
  // It was typed without a connection, on the page as this device had it from an earlier opening: when the server gave that.
  // No earlier part of it was sent but what `sent` and `held` say.
  opened?: number
}

// What `confirmed` says of a page the server has in its file already, at this rev, and the device not yet
// (lib/ownTexts); no draft has such a version.
const FILED = 'file:'
export const filedAs = (rev: string) => FILED + rev
export const isFiled = (d: Pick<DraftContent, 'confirmed'>) => d.confirmed?.startsWith(FILED) ?? false

export interface StoredDraft extends DraftContent {
  v: 1
  // The draft's reference (see draftRef): whose, in which space, of which page.
  id: string
}

// The part of the Storage interface used here, so tests can fake it.
export interface KeyValueStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
  readonly length: number
  key(index: number): string | null
}

// The rule for the future: a new format gets a new prefix (`pb.draft2.`), so that an older interface, which an app can
// go back to, neither sees nor touches its drafts, and both texts are kept. What this one does not read under its own
// prefix is left alone and not written over, as a safety net for a change that forgot the rule.
const PREFIX = 'pb.draft.'
const SAVED_PREFIX = 'pb.saved.'
const keyOf = (ref: string) => PREFIX + ref
export { PREFIX as DRAFT_KEYS, SAVED_PREFIX as SAVED_KEYS }

// Told of every draft this window stores (what it is now) or removes (null), and when the server took something of its
// page ('reached'). The storage tells the other windows.
type DraftListener = (ref: string, what: Pick<StoredDraft, 'token' | 'confirmed' | 'device'> | null | 'reached') => void
const draftListeners = new Set<DraftListener>()
export function onDraftChange(fn: DraftListener): () => void {
  draftListeners.add(fn)
  return () => void draftListeners.delete(fn)
}
const tell: DraftListener = (ref, what) => draftListeners.forEach((fn) => fn(ref, what))

// A local draft belongs to a person, a space and a page: a second user of the
// same browser is never offered someone else's text. In single-user mode that
// is `local`, `default`.
export const draftRef = (userId: string, spaceId: string, pageId: string) =>
  [userId, spaceId, pageId].map(encodeURIComponent).join('/')

// The page's part of a local draft's reference here: a text without the names of its space is kept apart from one of the
// page in its space.
const MARK = '@shared'
export const sharedDraftId = (page: string) => page + MARK
export const sharedPageOf = (id: string) => (id.endsWith(MARK) ? id.slice(0, -MARK.length) : null)

// Milestone 1.1 kept drafts under the page id alone. In single-user mode (the
// only person there can have been) such a draft moves to the new key, so it is
// not orphaned. In accounts mode there is no telling whose it was, so it is
// left alone.
export function draftRefFor(
  userId: string,
  spaceId: string,
  pageId: string,
  storage: KeyValueStorage | null = browserStorage(),
): string {
  const ref = draftRef(userId, spaceId, pageId)
  if (!storage || userId !== 'local' || spaceId !== 'default') return ref
  try {
    const old = storage.getItem(PREFIX + pageId)
    if (old === null || storage.getItem(keyOf(ref)) !== null) return ref
    const d = JSON.parse(old) as StoredDraft
    if (d && d.id === pageId) {
      storage.setItem(keyOf(ref), JSON.stringify({ ...d, id: ref }))
      storage.removeItem(PREFIX + pageId)
    }
  } catch {
    // A draft that cannot be moved stays where it was.
  }
  return ref
}
export const savedMarkerKey = (ref: string) => SAVED_PREFIX + ref
export const DRAFT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000
// Whether a time is that far from now, before or after it: a clock can have been wrong either way.
const isOld = (at: number, now: number) => Math.abs(now - at) > DRAFT_MAX_AGE_MS

// In an app what is written here is not lost when it is killed (lib/lastingStorage).
export const browserStorage = (): KeyValueStorage | null => lastingStorage()

const isFields = (f: unknown): f is Fields => {
  const x = f as Fields | null
  return (
    !!x &&
    typeof x.title === 'string' &&
    typeof x.subtitle === 'string' &&
    Array.isArray(x.source) &&
    x.source.every((t) => typeof t === 'string') &&
    Array.isArray(x.tags) &&
    x.tags.every((t) => typeof t === 'string') &&
    (x.others === undefined || (typeof x.others === 'object' && x.others !== null && !Array.isArray(x.others)))
  )
}

export function loadDraft(
  id: string,
  storage: KeyValueStorage | null = browserStorage(),
  now: number = Date.now(),
): StoredDraft | null {
  if (!storage) return null
  let raw: string | null
  try {
    raw = storage.getItem(keyOf(id))
  } catch {
    return null
  }
  if (raw === null) return null
  const d = parseDraft(id, raw)
  if (!d) return null
  if (d.confirmed === undefined || !isOld(d.savedAt, now)) return d
  clearDraft(id, storage)
  return null
}

// The draft as this interface reads it, or null when it cannot.
export { parseDraft as readDraft }
function parseDraft(id: string, raw: string): StoredDraft | null {
  const v = parseObject(raw)
  if (!isDraft(id, v)) return null
  // A copy that the server confirmed is the draft it has there: whatever goes on from it goes on from that one. Said here, for
  // everyone who reads one, as not every way of confirming a copy says it. (A file is no draft.)
  return v.confirmed === undefined || isFiled(v) ? v : { ...v, held: v.confirmed }
}

function isDraft(id: string, v: object | null): v is StoredDraft {
  const d = v as StoredDraft | null
  return (
    d !== null &&
    d.v === 1 &&
    d.id === id &&
    typeof d.baseRev === 'string' &&
    typeof d.token === 'string' &&
    isFields(d.fields) &&
    (d.header === undefined || (typeof d.header === 'object' && d.header !== null && !Array.isArray(d.header))) &&
    (d.bodyText === undefined || typeof d.bodyText === 'string') &&
    (d.under === undefined || typeof d.under === 'string') &&
    typeof d.savedAt === 'number' &&
    (d.confirmed === undefined || typeof d.confirmed === 'string') &&
    (d.mark === undefined || typeof d.mark === 'string') &&
    (d.held === undefined || typeof d.held === 'string') &&
    (d.lost === undefined || typeof d.lost === 'string') &&
    (d.opened === undefined || typeof d.opened === 'number') &&
    (d.made === undefined || (typeof d.made?.at === 'number' && typeof d.made.folder === 'string')) &&
    (d.before === undefined || (Array.isArray(d.before) && d.before.every((x) => typeof x === 'string'))) &&
    (d.sent === undefined ||
      (Array.isArray(d.sent) &&
        d.sent.every(
          (x) =>
            x &&
            typeof x.baseRev === 'string' &&
            typeof x.digest === 'string' &&
            (x.onto === undefined || typeof x.onto === 'string'),
        )))
  )
}

// What a stored text holds: null when it is not a JSON object, which holds nothing that could be saved.
function parseObject(raw: string | null): object | null {
  try {
    const v: unknown = JSON.parse(raw ?? '')
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? v : null
  } catch {
    return null
  }
}

/**
 * The body that a text without one was written over: as it says itself, else that of the page as it was `seen` last, where that
 * is proven to be the same one, the same file and the same draft or none. A draft comes and goes without a new file, so the
 * file alone proves nothing: with the body of another state the text would pass for one that goes on from what the server
 * has, and replace it.
 */
export function bodyUnder(d: StoredDraft, seen: Page | null | undefined): string | undefined {
  if (d.under !== undefined) return d.under
  if (!seen || (seen.draft?.baseRev ?? seen.rev) !== d.baseRev) return undefined
  if (seen.draft?.version !== d.held) return undefined
  return (seen.draft ?? seen).body
}

// What this tab wrote last for each page. A save comes at every pause in typing, and reading a long page's draft again
// each time, only to see whose it is, takes longer than the save.
const written = new Map<string, string>()

// A draft of some other format than this one: not to be written over or removed (see PREFIX).
function isForeign(id: string, raw: string): boolean {
  if (written.get(id) === raw) return false
  const v = parseObject(raw)
  return v !== null && !isDraft(id, v)
}

// The drafts stored under keys that begin with `prefix`, as this interface reads them. `having` is a text to look for
// before one is parsed: a save that finds the storage full comes at every pause in typing.
function* storedDrafts(storage: KeyValueStorage, prefix: string, having = ''): Generator<StoredDraft> {
  const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i))
  for (const key of keys) {
    if (!key?.startsWith(prefix)) continue
    const raw = storage.getItem(key)
    const d = raw?.includes(having) ? parseDraft(key.slice(PREFIX.length), raw) : null
    if (d) yield d
  }
}

// The copies of other pages that may go to make room, oldest first: those of a text the server confirmed.
function spareCopies(id: string, storage: KeyValueStorage): StoredDraft[] {
  try {
    return [...storedDrafts(storage, PREFIX, '"confirmed":')]
      .filter((d) => d.confirmed !== undefined && d.id !== id)
      .sort((a, b) => a.savedAt - b.savedAt)
  } catch {
    return []
  }
}

// A draft that a write must not lose is put beside the page's own, under a key of its own: the unsent text of another
// tab, or one whose body this version cannot read. The page offers it when it is opened (draftsToOpen). Returns whether
// it is no longer in the way; when there is no room for it, it stays where it is.
const asideRef = (id: string, token: string) => `${id}/${encodeURIComponent(token)}`
const isAside = (id: string) => id.split('/').length > 3
// `was` is the token of the copy that the one who writes `next` had stored, and `held` that of one to put aside in any
// case. Of the others a copy the server confirmed may go, and one whose edits are all in `next`.
function putAside(
  id: string,
  next: DraftContent,
  was: string | undefined,
  held: string | undefined,
  storage: KeyValueStorage | null,
): boolean {
  try {
    const raw = storage?.getItem(keyOf(id))
    const d = raw == null ? null : parseDraft(id, raw)
    if (!d) return true
    const mine = d.token === was || contains(parseMark(next.mark), parseMark(d.mark))
    if (d.token !== held && (mine || d.confirmed !== undefined)) return true
    return saveDraft(asideRef(id, d.token), d, storage)
  } catch {
    return false
  }
}
/** Puts an unsent text that is in no page's place beside the page's own, unless that has all of it. */
export function keepBeside(id: string, d: StoredDraft, storage: KeyValueStorage | null = browserStorage()): boolean {
  const own = loadDraft(id, storage)
  if (own && (own.token === d.token || (d.mark && contains(parseMark(own.mark), parseMark(d.mark))))) return true
  return saveDraft(isAside(id) ? id : asideRef(id, d.token), d, storage)
}

// The revisions a page's file had before, and its making, by its reference: kept with its texts, and in this window between
// them.
const earlier = new Map<string, Pick<DraftContent, 'before' | 'made'>>()
export function earlierOf(
  id: string,
  there: StoredDraft | null,
  rev: string,
  made?: DraftContent['made'],
): Pick<DraftContent, 'before' | 'made'> {
  const was = earlier.get(id)
  const revs = [...(was?.before ?? []), ...(there?.before ?? []), ...(there ? [there.baseRev] : []), rev]
  const by = made ?? was?.made ?? there?.made
  const now = { before: [...new Set(revs)].slice(-20), ...(by ? { made: by } : {}) }
  earlier.set(id, now)
  return now
}

// Lets the draft with `token` go, wherever it is by now.
export function clearHeld(id: string, token: string, storage: KeyValueStorage | null = browserStorage()): void {
  clearDraftIf(id, token, storage)
  clearDraftIf(asideRef(id, token), token, storage)
}

// What a page is opened with: its own copy when that was never sent, else the latest text put aside. `others` are the
// unsent ones that are left, to be shown beside it.
export function draftsToOpen(
  id: string,
  storage: KeyValueStorage | null = browserStorage(),
): { local: StoredDraft | null; others: StoredDraft[] } {
  const own = loadDraft(id, storage)
  let aside: StoredDraft[] = []
  try {
    aside = [...(storage ? storedDrafts(storage, `${keyOf(id)}/`) : [])]
      .filter((d) => d.confirmed === undefined && d.token !== own?.token)
      .sort((a, b) => b.savedAt - a.savedAt)
  } catch {
    // What cannot be read is not offered now.
  }
  if (aside.length === 0 || (own && own.confirmed === undefined)) return { local: own, others: aside }
  return { local: aside[0], others: aside.slice(1) }
}

// What has become of a copy since it was found: the copy itself (it can have learned what was sent of it), or the text that
// goes on from it, which another window has written. Null when there is neither: the text was let go.
export function copyNow(found: StoredDraft, storage: KeyValueStorage | null = browserStorage()): StoredDraft | null {
  const { local, others } = draftsToOpen(found.id.split('/').slice(0, 3).join('/'), storage)
  const there = [...(local ? [local] : []), ...others]
  const mark = parseMark(found.mark)
  return (
    there.find((d) => d.token !== found.token && contains(parseMark(d.mark), mark)) ??
    there.find((d) => d.token === found.token) ??
    null
  )
}

// Everything of this person's that is stored here.
export function storedDraftsOf(userId: string, storage: KeyValueStorage | null = browserStorage()): StoredDraft[] {
  try {
    return [...(storage ? storedDrafts(storage, `${PREFIX}${encodeURIComponent(userId)}/`) : [])]
  } catch {
    return []
  }
}

// What this person typed a day ago or earlier that no server confirmed, oldest first. (Younger ones may be of a page
// that is open, or on their way. Those put aside are looked at whatever their age: this version may not read them.)
export function unsentDrafts(
  userId: string,
  storage: KeyValueStorage | null = browserStorage(),
  now: number = Date.now(),
): StoredDraft[] {
  return storedDraftsOf(userId, storage)
    .filter((d) => d.confirmed === undefined && (isAside(d.id) || Math.abs(now - d.savedAt) >= 24 * 60 * 60 * 1000))
    .sort((a, b) => a.savedAt - b.savedAt)
}

// Returns whether the draft is now stored. When storage is full, the oldest
// confirmed copies of other pages are dropped one at a time to make room.
export function saveDraft(
  id: string,
  content: DraftContent,
  storage: KeyValueStorage | null = browserStorage(),
): boolean {
  if (!storage) return false
  let payload: string
  try {
    payload = JSON.stringify({ ...content, v: 1, id } satisfies StoredDraft)
  } catch {
    return false
  }
  try {
    const there = storage.getItem(keyOf(id))
    if (there !== null && isForeign(id, there)) return false
  } catch {
    // Storage that cannot be read: the write says whether it works.
  }
  const attempt = () => {
    try {
      storage.setItem(keyOf(id), payload)
      written.set(id, payload)
      tell(id, content)
      return true
    } catch {
      return false
    }
  }
  if (attempt()) return true
  for (const spare of spareCopies(id, storage)) {
    try {
      storage.removeItem(keyOf(spare.id))
    } catch {
      break
    }
    if (attempt()) return true
  }
  // What the person wrote comes before what it was written over.
  return content.under !== undefined && saveDraft(id, { ...content, under: undefined }, storage)
}

export function clearDraft(id: string, storage: KeyValueStorage | null = browserStorage()): void {
  try {
    const raw = storage?.getItem(keyOf(id))
    if (raw != null && !isForeign(id, raw)) {
      storage!.removeItem(keyOf(id))
      tell(id, null)
    }
    written.delete(id)
  } catch {
    // Nothing to do: a draft that cannot be removed is compared with the
    // server version when the page opens, and discarded if it is the same.
  }
}

// Drop confirmed copies and saved markers older than 30 days, and what is no
// draft at all. Run when the store is opened; cheap, since there are few keys.
export function pruneExpired(storage: KeyValueStorage | null = browserStorage(), now: number = Date.now()): void {
  if (!storage) return
  pruneLetGo(storage, now, DRAFT_MAX_AGE_MS)
  try {
    const doomed: string[] = []
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      if (!key) continue
      if (key.startsWith(PREFIX)) {
        const v = parseObject(storage.getItem(key))
        // Of one of another format nothing says whether it was sent: it stays.
        if (!v || (isDraft(key.slice(PREFIX.length), v) && v.confirmed !== undefined && isOld(v.savedAt, now)))
          doomed.push(key)
      } else if (key.startsWith(SAVED_PREFIX)) {
        const m = parseSavedMarker(storage.getItem(key))
        if (!m || isOld(m.at, now)) doomed.push(key)
      }
    }
    for (const key of doomed) storage.removeItem(key)
  } catch {
    // Best effort.
  }
}

// The token of the stored draft, if there is one.
export function draftTokenOf(id: string, storage: KeyValueStorage | null = browserStorage()): string | null {
  try {
    const raw = storage?.getItem(keyOf(id))
    return raw == null ? null : ((JSON.parse(raw) as { token?: string }).token ?? null)
  } catch {
    return null
  }
}

// Remove the draft only if it is still the one with `token`.
export function clearDraftIf(id: string, token: string, storage: KeyValueStorage | null = browserStorage()): void {
  if (!storage) return
  try {
    const raw = storage.getItem(keyOf(id))
    if (raw === null || parseDraft(id, raw)?.token !== token) return
    storage.removeItem(keyOf(id))
    written.delete(id)
    tell(id, null)
  } catch {
    // Unreadable or storage failing: leave it.
  }
}

// The server has the text of the draft with `token` as its draft `version` now, by a request that no editor made. In place of
// clearing it, where the text is wanted for a start without a connection (lib/ownTexts).
export function confirmDraft(
  id: string,
  token: string,
  version: string,
  storage: KeyValueStorage | null = browserStorage(),
): void {
  const d = loadDraft(id, storage)
  if (d?.token !== token) return clearDraftIf(id, token, storage)
  const { held: _held, lost: _lost, opened: _opened, ...text } = d
  void [_held, _lost, _opened]
  if (!saveDraft(id, { ...text, confirmed: version, savedAt: Date.now() }, storage)) clearDraftIf(id, token, storage)
}

// Point the draft with `token` at newer server state (same content), wherever it is: the file
// revision it sits on, what had been sent on it, and the draft the server has or may have.
export function rebaseDraft(
  id: string,
  token: string,
  baseRev: string,
  sent: DraftContent['sent'],
  header: PageMeta,
  { held, lost }: Pick<DraftContent, 'held' | 'lost'>,
  storage: KeyValueStorage | null = browserStorage(),
): void {
  if (!storage) return
  for (const at of [id, asideRef(id, token)])
    try {
      const raw = storage.getItem(keyOf(at))
      const d = raw === null ? null : parseDraft(at, raw)
      if (d?.token !== token) continue
      // (Another file can have another body.)
      const under = d.baseRev === baseRev ? d.under : undefined
      storage.setItem(keyOf(at), JSON.stringify({ ...d, baseRev, sent, header, held, lost, under }))
    } catch {
      // Best effort; a failure leaves the draft on its old rev.
    }
}

// Written after every request that changed what the server has. A `storage`
// event is delivered to the *other* tabs, which is how they learn that this
// page moved on: `rev` is the file, `draft` the `version` of the server draft
// (null when there is none). A new value is written every time, so the event
// fires even when nothing in them changed.
export interface SavedMarker {
  rev: string
  draft: string | null
  at: number
}
export function announce(
  id: string,
  rev: string,
  draft: string | null,
  storage: KeyValueStorage | null = browserStorage(),
  now: number = Date.now(),
): void {
  tell(id, 'reached')
  try {
    storage?.setItem(savedMarkerKey(id), JSON.stringify({ rev, draft, at: now } satisfies SavedMarker))
  } catch {
    // Other tabs then find out at their next request (a normal conflict).
  }
}
export function parseSavedMarker(value: string | null): SavedMarker | null {
  if (!value) return null
  try {
    const m = JSON.parse(value) as Partial<SavedMarker>
    return typeof m.rev === 'string'
      ? { rev: m.rev, draft: typeof m.draft === 'string' ? m.draft : null, at: typeof m.at === 'number' ? m.at : 0 }
      : null
  } catch {
    return null
  }
}

// What the save controller talks to.
export interface DraftStore {
  // Whether the draft is now stored (it is not when the browser's storage is blocked or full). `was`: the token of the
  // copy it replaces. The unsent text of another tab is put aside first.
  write(content: DraftContent, was?: string): boolean
  // Unconditional (the page was deleted, or the draft is known stale).
  clear(): void
  // Only the draft written with `token`, also when it was put aside.
  clearIf(token: string): void
  // The token of the stored draft (null when there is none).
  tokenOf(): string | null
  rebase(
    token: string,
    baseRev: string,
    sent: DraftContent['sent'],
    header: PageMeta,
    there: Pick<DraftContent, 'held' | 'lost'>,
  ): void
  announce(rev: string, draft: string | null): void
}

// `hold`: the stored draft with this token is not to be written over; a write puts it aside first, or is refused.
// `onDevice`: whether what is written now is of the page as the device has it.
export function draftStoreFor(
  id: string,
  storage: KeyValueStorage | null = browserStorage(),
  onDevice: () => boolean = () => false,
): DraftStore & { hold(token: string): void } {
  pruneExpired(storage)
  let held: string | undefined
  // What this one stored last, so that the page's copy is not read again at every save.
  let last: string | undefined
  const unchanged = () => {
    try {
      return last !== undefined && storage?.getItem(keyOf(id)) === last
    } catch {
      return false
    }
  }
  return {
    hold: (token) => void (held = token),
    write: (content, was) => {
      // The person deleted this very text as they signed out, in this window or another: there is nothing to keep.
      if (markLetGo(id, content.mark, storage)) return true
      if (!unchanged() && !putAside(id, content, was, held, storage)) return false
      const known = earlierOf(id, unchanged() ? null : loadDraft(id, storage), content.baseRev)
      if (!saveDraft(id, { ...content, ...known, ...(onDevice() ? { device: true } : {}) }, storage)) return false
      last = written.get(id)
      held = undefined
      // The text before this one, when another tab had put it aside.
      if (was !== undefined) clearDraftIf(asideRef(id, was), was, storage)
      return true
    },
    clear: () => clearDraft(id, storage),
    clearIf: (token) => clearHeld(id, token, storage),
    tokenOf: () => draftTokenOf(id, storage),
    rebase: (token, rev, sent, header, there) => rebaseDraft(id, token, rev, sent, header, there, storage),
    announce: (rev, draft) => announce(id, rev, draft, storage),
  }
}
