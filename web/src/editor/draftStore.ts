// A local copy of what has been typed but not yet confirmed by the server, per page.
//
// Autosave goes to the server; this goes to the browser's own storage, because
// that is the only thing that is still there when a tab is closed while a
// request is in flight, when the body is too large for a `keepalive` request,
// or when the session ended. It is written synchronously (storage has no async
// step to lose) and removed once the server has confirmed storing that exact
// state, as a draft or as the page. Every storage access can fail (blocked,
// private window, full), and none of those failures may reach the editor.

import type { DocJSON } from '@/markdown'
import type { PageMeta } from '@/api/types'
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
  sent?: { baseRev: string; digest: string; onto?: string }[]
  // Set when the server confirmed holding exactly this text as its draft of this
  // version. Such a copy is no longer what protects the text (the server does not
  // drop a draft on its own); it is kept only so the text can be offered back if
  // the page itself is deleted elsewhere. When the page is opened again it decides
  // nothing: see draftRestore.ts.
  confirmed?: string
  // Which edits this text contains (editMark.ts), its own editor first: what tells whether the server's text came
  // after it.
  mark?: string
}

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

// A local draft belongs to a person, a space and a page: a second user of the
// same browser is never offered someone else's text. In single-user mode that
// is `local`, `default`.
export const draftRef = (userId: string, spaceId: string, pageId: string) =>
  [userId, spaceId, pageId].map(encodeURIComponent).join('/')

// Milestone 1.1 kept drafts under the page id alone. In single-user mode (the
// only person there can have been) such a draft moves to the new key, so it is
// not orphaned. In accounts mode there is no telling whose it was, so it is
// left alone (and expires like any other).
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

export function browserStorage(): KeyValueStorage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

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
  if (now - d.savedAt <= DRAFT_MAX_AGE_MS) return d
  // Too old to be what anyone still means to recover.
  clearDraft(id, storage)
  return null
}

// The draft as this interface reads it, or null when it cannot.
function parseDraft(id: string, raw: string): StoredDraft | null {
  const v = parseObject(raw)
  return isDraft(id, v) ? v : null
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
    typeof d.savedAt === 'number' &&
    (d.confirmed === undefined || typeof d.confirmed === 'string') &&
    (d.mark === undefined || typeof d.mark === 'string') &&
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
function parseObject(raw: string | null): { savedAt?: unknown; keptAt?: unknown } | null {
  try {
    const v: unknown = JSON.parse(raw ?? '')
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? v : null
  } catch {
    return null
  }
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

// When a draft was written; without a time that can be (none, or one still to come), when the cleaning first met it.
function timeOf(v: { savedAt?: unknown; keptAt?: unknown }, now: number): number | undefined {
  return [v.savedAt, v.keptAt].find((t): t is number => typeof t === 'number' && t <= now + 24 * 60 * 60 * 1000)
}

// Other pages' drafts, oldest first, for making room.
function otherDrafts(id: string, storage: KeyValueStorage): { key: string; savedAt: number }[] {
  const out: { key: string; savedAt: number; foreign: number }[] = []
  const now = Date.now()
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      if (!key || !key.startsWith(PREFIX) || key === keyOf(id)) continue
      const raw = storage.getItem(key) ?? ''
      const v = parseObject(raw)
      // unreadable entries go first; of two of the same age, the one this interface reads
      const savedAt = v ? (timeOf(v, now) ?? now) : 0
      out.push({ key, savedAt, foreign: Number(v !== null && !isDraft(key.slice(PREFIX.length), v)) })
    }
  } catch {
    return []
  }
  return out.sort((a, b) => a.savedAt - b.savedAt || a.foreign - b.foreign)
}

// Returns whether the draft is now stored. When storage is full, the oldest
// drafts of other pages are dropped one at a time to make room.
export function saveDraft(
  id: string,
  content: DraftContent,
  storage: KeyValueStorage | null = browserStorage(),
): boolean {
  if (!storage) return false
  let payload: string
  try {
    payload = JSON.stringify({ v: 1, id, ...content } satisfies StoredDraft)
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
      return true
    } catch {
      return false
    }
  }
  if (attempt()) return true
  for (const victim of otherDrafts(id, storage)) {
    try {
      storage.removeItem(victim.key)
    } catch {
      return false
    }
    if (attempt()) return true
  }
  return false
}

export function clearDraft(id: string, storage: KeyValueStorage | null = browserStorage()): void {
  try {
    const raw = storage?.getItem(keyOf(id))
    if (raw != null && !isForeign(id, raw)) storage!.removeItem(keyOf(id))
    written.delete(id)
  } catch {
    // Nothing to do: a draft that cannot be removed is compared with the
    // server version when the page opens, and discarded if it is the same.
  }
}

// Drop drafts (and saved markers) older than 30 days. Run when the store is
// opened; cheap, since there are few keys.
export function pruneExpired(storage: KeyValueStorage | null = browserStorage(), now: number = Date.now()): void {
  if (!storage) return
  try {
    const doomed: string[] = []
    const stamp: [string, string][] = []
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      if (!key || !(key.startsWith(PREFIX) || key.startsWith(SAVED_PREFIX))) continue
      // unreadable: goes
      const v = parseObject(storage.getItem(key)) as { savedAt?: unknown; keptAt?: unknown; at?: unknown } | null
      const draft = key.startsWith(PREFIX)
      const at = v && (draft ? timeOf(v, now) : (v.savedAt ?? v.at))
      // A draft that says no usable time starts its 30 days now, in a field of its own beside what it holds.
      if (v && draft && at === undefined) stamp.push([key, JSON.stringify({ ...v, keptAt: now })])
      else if (typeof at !== 'number' || now - at > DRAFT_MAX_AGE_MS) doomed.push(key)
    }
    for (const key of doomed) storage.removeItem(key)
    // Last: with no room for it the draft stays as it is, and is met again.
    for (const [key, value] of stamp) storage.setItem(key, value)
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
  } catch {
    // Unreadable or storage failing: leave it.
  }
}

// Point the draft with `token` at newer server state (same content): the file
// revision it sits on and what had been sent on it.
export function rebaseDraft(
  id: string,
  token: string,
  baseRev: string,
  sent: DraftContent['sent'],
  storage: KeyValueStorage | null = browserStorage(),
): void {
  if (!storage) return
  try {
    const raw = storage.getItem(keyOf(id))
    const d = raw === null ? null : parseDraft(id, raw)
    if (d?.token === token) storage.setItem(keyOf(id), JSON.stringify({ ...d, baseRev, sent }))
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
  // Whether the draft is now stored (it is not when the browser's storage is blocked or full).
  write(content: DraftContent): boolean
  // Unconditional (the page was deleted, or the draft is known stale).
  clear(): void
  // Only if the stored draft is still the one written with `token`.
  clearIf(token: string): void
  // The token of the stored draft (null when there is none).
  tokenOf(): string | null
  rebase(token: string, baseRev: string, sent: DraftContent['sent']): void
  announce(rev: string, draft: string | null): void
}

export function draftStoreFor(id: string, storage: KeyValueStorage | null = browserStorage()): DraftStore {
  pruneExpired(storage)
  return {
    write: (content) => saveDraft(id, content, storage),
    clear: () => clearDraft(id, storage),
    clearIf: (token) => clearDraftIf(id, token, storage),
    tokenOf: () => draftTokenOf(id, storage),
    rebase: (token, rev, sent) => rebaseDraft(id, token, rev, sent, storage),
    announce: (rev, draft) => announce(id, rev, draft, storage),
  }
}
