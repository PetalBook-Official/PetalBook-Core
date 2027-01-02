// Autosave for one open page, independent of React so it can be tested with
// fake timers.
//
// What is where. The page file is only rewritten when a draft is committed;
// typing writes drafts.
//   - the browser-local draft (draftStore.ts): everything typed that the server
//     has not confirmed. Written shortly after each change, before every store
//     leaves, and synchronously when the tab is hidden, closed or left. Once the
//     server confirms the text as its draft the copy is marked `confirmed` and
//     decides nothing any more; it is removed when the text is in the file. A
//     refused store (below) confirms nothing, so the copy stays as it is.
//   - the server draft (`PUT .../draft`): stored after a pause in typing, at the
//     latest some seconds after the first edit it lacks, and when the tab is
//     hidden. The page file stays as it is.
//   - the page file: rewritten only by `commit`, which this controller asks for
//     when the editor is left after typing and when the person chooses "save
//     version"; the server also does it by itself once the draft has been quiet.
//
// Every request names the draft it means. A store carries `prev`, the version
// of the draft it replaces; a commit carries the version it commits; a delete
// the version it removes. The server refuses (409) when its draft is another
// one, so another tab or device, or the server's own commit, cannot be
// overwritten or mistaken for ours without this controller noticing.
//
// Rules this class enforces:
//  - Edits only mark the page dirty. The expensive work (turning the editor
//    document into Markdown) happens when a request actually runs, through
//    `read()`, never per keystroke.
//  - A draft is stored 1.5 s after the last edit. Further edits restart that
//    wait, but not for ever: the text is stored 5 s after the first edit the last
//    store did not have, so somebody who types without a pause loses seconds, not
//    everything, when the browser or the machine stops. (Longer on a page so large
//    that turning it into Markdown takes long: see MAX_WAIT_WORK.) The browser's
//    copy has the same rule with 0.7 s and 2 s. The copy alone would not do: a
//    browser writes its storage to disk seconds late, and a killed one not at all.
//  - Never two requests in flight for one page. Whatever happens while one is
//    out is picked up by the loop when it returns: it stores again, then
//    commits if a commit was asked for.
//  - Nothing is sent when the content equals what the server shows (its draft
//    if it has one, else the file). Content that equals the file while the
//    server holds a draft deletes that draft, so the server cannot commit text
//    the person has since undone.
//  - Opening a page and leaving without typing sends nothing at all.
//  - What the server shows is never taken as "ours" without checking. Whenever
//    it may differ from what this controller believes (a request refused with
//    409, a store that comes back stale, a store whose answer never came) there
//    is one decision, `reconcile` (reconcile.ts): our own text that the server
//    committed is built on silently; anything else is a conflict, with the
//    person's text kept in the editor and in the local draft.
//  - The server never drops a draft on its own. A draft it confirmed is gone
//    only if it was committed, or replaced or deleted by a request naming its
//    version. So with nothing unsaved, a change seen on the server (after a
//    notice from another tab, a move, or coming back to the tab) is simply shown.
//  - Every store and every local copy says which edits its text contains
//    (editMark.ts), so that when the page is next opened a copy the browser was
//    late to write is recognized as older than what the server has.
//  - What another try can change (no answer, a fault of the server's own, too many
//    requests) is tried again by itself: after 1 s, then twice as long each time, up
//    to a minute, each wait up to half longer at random, and never before the time
//    the server names. There is one timer, the same that typing uses, so typing
//    makes no more tries. None goes out while the server cannot be reached, while the
//    tab has been hidden for long, or once the editor is left. A try is no blind
//    repeat: it asks what the server holds, then stores the text as it is by then.
//  - Only one store is ever outstanding without an answer: after one, the next
//    step is to ask the server what it holds.
//  - A notice that another tab changed the page while a request is out is kept
//    and acted on when the loop is idle.
//  - Header values are never cleaned, coerced or validated here: a field the
//    person did not change is sent back exactly as the server served it, and
//    the server alone decides key order.

import { clock as steady } from '@/lib/clock'
import { ApiError, isConflict, isUnauthenticated } from '@/api/client'
import type {
  DraftInput,
  DraftReceipt,
  MergeAttribution,
  MergedPerson,
  Page,
  PageDraft,
  PageMeta,
  SavePageInput,
} from '@/api/types'
import { isNewerFormat } from '@/lib/pageFormat'
import type { DocJSON } from '@/markdown'
import { oursOf, reconcile, sameContent, type Ours } from './reconcile'
import type { DraftContent, DraftStore, StoredDraft } from './draftStore'
import type { RestorePlan } from './draftRestore'
import { formatMark, markOfVersion, mergeMarks, newEditorId, parseMark, type Mark } from './editMark'

// saved       the file has this content, nothing is waiting
// dirty       typed, not yet on the server (only in the browser's draft)
// storing     a draft is on its way to the server
// drafted     the server holds the draft; the file changes at commit
// committing  the draft is being written to the file
// error       the last request failed (offline, signed out, server error); retry
// conflict    the file and the text disagree; waiting for the person
export type SaveState = 'saved' | 'dirty' | 'storing' | 'drafted' | 'committing' | 'error' | 'conflict'

export interface Fields {
  title: string
  subtitle: string
  tags: string[]
  // Where the text comes from (a person, a book, a film): a list like the tags.
  source: string[]
  // The rest of the header (every key but `id` and the four above), when it is
  // not the file's: rewritten in the source view, or held by a draft the text
  // was loaded from. Absent means "as the file has them", whatever the file
  // has by the time of a save: keys the person never changed are never sent
  // over what someone else wrote.
  others?: PageMeta
}
// `body` is undefined while the body has not been edited since it was loaded.
export interface Draft extends Fields {
  body?: string
  // The body is Markdown the person typed themself (the source view), to be
  // kept as typed: it counts as changed unless it is the file's text exactly.
  // A body written by the editor also counts as unchanged when it is merely
  // the editor's way of writing the file's text.
  bodyTyped?: boolean
}

export interface SaveSnapshot {
  state: SaveState
  error?: Error
  // With `error`: the controller tries again by itself. `soon`: so shortly after the first failure that it is no news
  // yet. `offline`: once the server can be reached.
  again?: 'soon' | 'later' | 'offline'
  // Without `error`: the last try failed, and this is on the way to the next one, or is it.
  failing?: true
}

// Text may not have reached the server, or a conflict is open, also while a try is out. Leaving asks only when the text
// is not on this device either (leaveRule.ts). (Signed out: the sign-in page takes over, and the browser keeps the text.)
export const notSafe = (s: SaveSnapshot): boolean =>
  s.state === 'conflict' || s.failing === true || (s.state === 'error' && !isUnauthenticated(s.error))

const toldBy = ({ mergedBy, mergedMore, mergedSelf }: MergeAttribution): MergeAttribution | undefined =>
  mergedBy || mergedSelf ? { mergedBy, mergedMore, mergedSelf } : undefined

// Whose changes came into the text, as all of the answers told it, the newest last; nothing where one of them told
// nothing, or how many people there are is not known: somebody would be left out. An answer says a person by their name
// alone, once each: as many people have a name as the most of it that one answer has.
export function toldByAll(answers: (MergeAttribution | undefined)[]): MergeAttribution | undefined {
  if (answers.length < 2) return answers[0]
  const mergedBy: MergedPerson[] = []
  for (const a of answers.toReversed()) {
    if (!a || a.mergedMore) return undefined
    const here = a.mergedBy ?? []
    mergedBy.push(
      ...here.filter((p, i) => {
        const before = here.slice(0, i).filter((q) => q.name === p.name).length
        return before >= mergedBy.filter((q) => q.name === p.name).length
      }),
    )
  }
  return { mergedBy, mergedSelf: answers.some((a) => a?.mergedSelf) || undefined }
}

// What the server holds as the caller's draft, as far as this controller knows.
export interface ServerDraft {
  // Opaque, new on every store: what the server is asked to replace, commit or delete.
  version: string
  baseRev: string
  meta: PageMeta
  body: string
  updated: string
  // As the server showed it merged with what others saved since its base: what is stored is another text. This one is
  // on `baseRev`, the file it was merged with, and `textRev` is the rev it stands for itself.
  merged?: true
  textRev?: string
}

export interface ConflictInfo {
  // file:  the file moved on since the draft's base (a stale draft, or a 409
  //        from commit). Keep mine stores the text again on the file's rev; take
  //        theirs deletes the draft.
  // draft: the server holds another draft than the one this text was typed
  //        on top of (another tab or device). Keep mine replaces it; take
  //        theirs shows it.
  kind: 'file' | 'draft'
  // The file; for kind `draft`, the file with the other draft's header and body.
  theirs: Page
  mine: Draft
  // For kind `draft`: the other draft.
  draft?: ServerDraft
  // For kind `draft`: the header of the file. Its other keys are those of `mine` too, unless it has `others`.
  fileMeta?: PageMeta
  // The text on the left is an older copy kept in this browser: it had been stored on
  // the server as a draft, which is gone since (committed and superseded, or discarded by
  // another device's save), and the page has moved on. `savedAt` is when it was written.
  older?: { savedAt: number }
  // When the text on the left was written, if it comes from a copy in this browser.
  writtenAt?: number
  // For kind `file`: the text on the left comes from a copy in this browser of which nothing says whether it is newer
  // than the file. (For kind `draft` that is always so.)
  unsure?: true
  // For kind `file`: the text on the left was let go in another window, and is only on this screen.
  gone?: true
  // For kind `draft`, when the other draft is itself stale: after this is
  // settled, the chosen text still disagrees with this file, and that is asked
  // next.
  after?: Page
}

// The requests a page needs. The real ones are `spaceApi(space)`'s.
export interface DraftApi {
  putDraft(id: string, input: DraftInput, opts: { keepalive: boolean }): Promise<DraftReceipt>
  // `rev`: the file rev this controller believes the page is at; the server refuses when it is not.
  deleteDraft(id: string, version: string, rev: string): Promise<void>
  commit(id: string, version: string): Promise<Page>
  getPage(id: string): Promise<Page>
}

// Where the text is while that is not the file's rev (see SaveController.textBase).
export interface TextBase {
  rev: string
  base: string
  meta: PageMeta
}

// A page opened on the text this device keeps of it, without an answer of the server's. Nothing is sent before the page
// has been read; then it goes on as if it had been opened with the text as it is by then.
export interface Unread {
  // Why it was not read.
  error: ApiError
  // The text as it was found.
  copy: StoredDraft
  // `copy` is the page as it was opened before, and nothing of it is stored: until somebody types there is nothing unsent,
  // and the page is shown as the server has it once it is read. `now` is then an unsent text of another window, or null.
  untouched?: true
  // Such a page was refused.
  onRefused?: () => void
  // What has become of that copy by now (draftStore.ts, copyNow): null when it was let go in another window.
  now?: () => StoredDraft | null
  // `gone`: it was let go, and is only on this screen.
  plan: (page: Page, now: StoredDraft, gone: boolean) => RestorePlan
  // It has been read, and what becomes of the text: told before anything is shown, stored or asked. `later`: the text is
  // not the one on screen, but one that goes on from it.
  onRead?: (page: Page, plan: RestorePlan, later: boolean) => void
}

export interface SaveControllerOptions {
  // The file.
  page: Page
  // The server draft the editor was opened on, if the page had one. The editor
  // shows its content, so it is what the content is compared with.
  draft?: PageDraft
  // What the controller starts out knowing, from the restore plan (draftRestore.ts).
  // `marks`: which edits the text it starts with contains.
  seed?: { lineage: string; ours: Ours[]; textBase?: TextBase; marks: Mark }
  read: () => Draft
  api: DraftApi
  // Whether the person writes the page themselves; false where only the server does, from their draft (a page edited
  // without an account).
  commits?: boolean
  // Space id, so that a page opened again right after leaving waits for the
  // commit still on its way.
  scope?: string
  // Markdown -> the Markdown the editor would write for it. Used so that
  // typing something and deleting it again does not count as a change when the
  // file was written in another style (`*` bullets, say).
  normalizeBody?: (markdown: string) => string
  debounceMs?: number
  // The longest an edit waits for its store while further edits keep coming.
  maxWaitMs?: number
  // Local draft. `readDraft` must be cheap and synchronous (no Markdown
  // conversion); it returns nothing for the body unless the body was edited.
  drafts?: DraftStore
  readDraft?: () => { fields: Fields; bodyJson?: DocJSON; bodyText?: string }
  // The local draft says what body it was written over when that was not edited (DraftContent.under).
  keepsUnder?: boolean
  draftDebounceMs?: number
  // The same for the local draft.
  draftMaxWaitMs?: number
  // The token of a draft this page was opened with (restored from an earlier
  // visit), so that storing it can remove it.
  draftToken?: string
  // Another tab or device changed the server's copy and nothing is unsaved
  // here: the page as the server has it now.
  onExternalChange?: (page: Page) => void
  // The page could not be read: `page` stands in for it, and the editor shows the unsent text this device keeps.
  unread?: Unread
  // What was just shown (onExternalChange) is the person's text merged with what others saved.
  // `by`: whose, where that is known.
  onMerge?: (by: MergeAttribution | undefined) => void
  // Whether the server can be reached, as far as is known: nothing is tried again while it cannot (see noticeAway).
  reachable?: () => boolean
  random?: () => number
  now?: () => number
  // The file was written (by us or, as far as we can tell, by the server).
  onCommitted?: (page: Page) => void
  // A draft of the page was stored on the server: the person has written something that outlives this tab. `stored`
  // is what it holds (the person's own listings name the page by it).
  onStored?: (id: string, stored: { meta: PageMeta; body: string }) => void
  // The draft was dropped from the server (its text was the file's again): the listings show the file, `file`.
  onDropped?: (file: Page) => void
  onConflict?: (info: ConflictInfo) => void
}

export const DEFAULT_DEBOUNCE_MS = 1500
// The local draft is written sooner than the server draft is stored.
export const DEFAULT_DRAFT_DEBOUNCE_MS = 700

// The pace of who was told how long to wait between two stores (`storeAfter`, in seconds: docs/api.md).
export const storePace = (storeAfter: number) => ({
  debounceMs: storeAfter * 1000,
  maxWaitMs: Math.max(5, storeAfter * 2) * 1000,
})
// The longest waits, however steadily somebody types.
export const DEFAULT_MAX_WAIT_MS = 5000
export const DEFAULT_DRAFT_MAX_WAIT_MS = 2000
// A store turns the whole document into Markdown, on the thread that also takes the keystrokes: half a second for
// 200,000 characters. The longest wait is this many times what the last store took, so that the work stays under a
// twentieth of the time, up to a limit.
const MAX_WAIT_WORK = 20
const MAX_WAIT_LIMIT_MS = 30_000

// Trying again after a failure: the first wait, doubled each time up to the longest.
const RETRY_FIRST_MS = 1000
export const RETRY_LONGEST_MS = 60_000
// The longest a server is believed that names a time (in seconds).
const RETRY_AFTER_MOST = 2 * 60
// A failure is no news while the next try comes within this time of the first one.
const SOON_MS = 10_000
// A tab hidden for longer tries nothing until it is looked at.
export const HIDDEN_LIMIT_MS = 5 * 60_000
// Of the server's faults, those that another try does not change: not made for this, or no room.
const FOR_GOOD = [501, 505, 507]

// How long the next write waits after an edit at `now`: the pause, but no longer than until `longest` after `since`,
// the first edit that is still to be written. Never outside 0 to `pause`, whatever the clock did in between.
const waitFor = (pause: number, longest: number, since: number, now: number) =>
  Math.max(0, Math.min(pause, since + longest - now))

const FIELD_KEYS = ['title', 'subtitle', 'source', 'tags'] as const
type FieldKey = (typeof FIELD_KEYS)[number]

// --- header fields ---------------------------------------------------------

// The header fields as shown for editing, derived faithfully from what the
// server served: a scalar title or subtitle (number, boolean) is shown as its
// text; `tags` written as a single string is one tag, and in a list the string
// entries are the tags. Anything else is shown as nothing, and is only ever
// replaced if the person edits that very field (see applyFields).
//
// `fileMeta` is the header of the file when `meta` is a draft's or a version's:
// other keys that differ from the file's come along (see Fields.others).
export function fieldsOf(meta: PageMeta, fileMeta?: PageMeta): Fields {
  const text = (v: unknown) =>
    typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : ''
  // A single text, written by hand, is one value.
  const list = (v: unknown): string[] =>
    typeof v === 'string'
      ? v === ''
        ? []
        : [v]
      : Array.isArray(v)
        ? v.filter((t): t is string => typeof t === 'string')
        : []
  const tags = list(meta.tags)
  const source = list(meta.source)
  const others = fileMeta && !sameData(othersOf(meta), othersOf(fileMeta)) ? { others: othersOf(meta) } : {}
  return { title: text(meta.title), subtitle: text(meta.subtitle), source, tags, ...others }
}

// What a field becomes when the person writes it: one line, trimmed, tags
// de-duplicated. Applied to what they typed, never to what the server served.
export function cleanFields(f: Fields): Fields {
  const line = (s: string) => s.replace(/[\r\n]+/g, ' ').trim()
  const tidy = (list: string[]) => {
    const out: string[] = []
    for (const raw of list) {
      const t = line(raw)
      if (t && !out.includes(t)) out.push(t)
    }
    return out
  }
  return {
    title: line(f.title),
    subtitle: line(f.subtitle),
    source: tidy(f.source),
    tags: tidy(f.tags),
    ...(f.others === undefined ? {} : { others: f.others }),
  }
}

// The keys of a header that `others` stands for.
const NAMED_KEYS = new Set<string>(['id', 'title', 'subtitle', 'source', 'tags'])
export function othersOf(meta: PageMeta): PageMeta {
  const out: PageMeta = {}
  for (const [k, v] of Object.entries(meta)) if (!NAMED_KEYS.has(k)) out[k] = v
  return out
}

// Equal as data. The order of keys does not count: where a key sits in the
// file is the server's business.
export function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) !== Array.isArray(b)) return false
  if (Array.isArray(a))
    return a.length === (b as unknown[]).length && a.every((v, i) => sameData(v, (b as unknown[])[i]))
  const ka = Object.keys(a)
  return (
    ka.length === Object.keys(b).length &&
    ka.every(
      (k) => k in (b as object) && sameData((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
    )
  )
}

// Other keys as the server will have them once written (engine/space/pages.go):
// `created` cannot be removed, and an emptied `type` is no key at all. Without
// this a header typed that way would never compare equal to the file it became.
function settleOthers(others: PageMeta, baseMeta: PageMeta): PageMeta {
  const out: PageMeta = { ...others }
  if ((!('created' in out) || out.created === null) && 'created' in baseMeta) out.created = baseMeta.created
  if (typeof out.type === 'number' || typeof out.type === 'boolean') out.type = String(out.type)
  if (typeof out.type === 'string') out.type = out.type.trim()
  if (out.type === '' || out.type === null) delete out.type
  return out
}

// The header with its other keys replaced by the ones written in the source
// view; `id` and the named fields stay as `meta` has them.
function withOthers(meta: PageMeta, others: PageMeta): PageMeta {
  const out: PageMeta = {}
  for (const [k, v] of Object.entries(meta)) if (NAMED_KEYS.has(k)) out[k] = v
  for (const [k, v] of Object.entries(others)) if (!NAMED_KEYS.has(k)) out[k] = v
  return out
}

// The other keys of the header as they go out on an older rev than the file: what the header being edited took from a
// save of the header alone (`saved`) is in the file already and no change of this text, so it goes as that rev had it.
function ownOthers(others: PageMeta | undefined, saved: PageMeta, base: PageMeta): { others?: PageMeta } {
  if (!others) return {}
  const out: PageMeta = { ...others }
  for (const [k, v] of Object.entries(saved)) {
    if (!sameData(out[k], v)) continue
    if (base[k] === undefined) delete out[k]
    else out[k] = base[k]
  }
  return { others: out }
}

const sameTags = (a: string[], b: string[]) => a.length === b.length && a.every((t, i) => t === b[i])

export type FieldChanges = Record<FieldKey, boolean>

// Which fields the person actually changed. A field is unchanged if what is in
// the box equals what the server served, or would be tidied into it (a space
// typed after the title is not a change).
export function changedFields(served: Fields, typed: Fields): FieldChanges {
  const clean = cleanFields(typed)
  return {
    title: typed.title !== served.title && clean.title !== served.title,
    subtitle: typed.subtitle !== served.subtitle && clean.subtitle !== served.subtitle,
    source: !sameTags(typed.source, served.source) && !sameTags(clean.source, served.source),
    tags: !sameTags(typed.tags, served.tags) && !sameTags(clean.tags, served.tags),
  }
}

// A copy of the header with only the changed fields written. Everything else,
// including fields this app does not know, goes back exactly as received. An
// emptied title is no `title` key at all, never `title: ""`. Where a key sits
// in the file is the server's business.
export function applyFields(meta: PageMeta, typed: Fields, changed: FieldChanges): PageMeta {
  const out: PageMeta = { ...meta }
  const clean = cleanFields(typed)
  for (const key of FIELD_KEYS) {
    if (!changed[key]) continue
    if (key === 'tags' || key === 'source') {
      // Entries of a list that are not text (a bare `~`, say) are not the
      // person's to drop: they stay, after the edited ones.
      const cur = meta[key]
      const kept = Array.isArray(cur) ? cur.filter((t) => typeof t !== 'string') : []
      const list = [...clean[key], ...kept]
      if (list.length) out[key] = list
      else delete out[key]
    } else if (clean[key]) out[key] = clean[key]
    else delete out[key]
  }
  return out
}

// What to send for `draft` on top of `base`, or null when it equals what the
// server has. The body is replaced only if the person really changed it; any
// other save sends the original body string untouched.
export function buildSave(base: Page, draft: Draft, normalizedBase: () => string): SavePageInput | null {
  const changed = changedFields(fieldsOf(base.meta), draft)
  const bodyChanged =
    draft.body !== undefined &&
    draft.body !== base.body &&
    (draft.bodyTyped === true || draft.body !== normalizedBase())
  const settled = draft.others === undefined ? undefined : settleOthers(draft.others, base.meta)
  const others = settled !== undefined && !sameData(settled, othersOf(base.meta)) ? settled : undefined
  if (!bodyChanged && !changed.title && !changed.subtitle && !changed.source && !changed.tags && !others) return null
  const meta = applyFields(base.meta, draft, changed)
  return {
    baseRev: base.rev,
    meta: others ? withOthers(meta, others) : meta,
    body: bodyChanged ? draft.body! : base.body,
  }
}

// --- comparing -----------------------------------------------------------------

// What an action of the person's own changed in the header of a file on the server: a header-only save sets or
// removes `keys` (the icon picker `icon` and `color`, the cover picker `cover`); a rename of a field of the page's type
// gives the value under `from` the key `to`.
export type HeaderChange = { kind: 'keys'; keys: readonly string[] } | { kind: 'rename'; from: string; to: string }

// Whether `after` is `before` with `change` made and nothing else.
export function headerChangedBy(before: PageMeta, after: PageMeta, change: HeaderChange): boolean {
  const rest = (m: PageMeta, drop: string[]) => {
    const out: PageMeta = { ...m }
    for (const k of drop) delete out[k]
    return out
  }
  if (change.kind === 'keys') return sameData(rest(before, [...change.keys]), rest(after, [...change.keys]))
  const { from, to } = change
  // A page without the key is not rewritten.
  if (!(from in before)) return sameData(before, after)
  if (from === to || to in before || from in after || !(to in after)) return false
  return sameData(before[from], after[to]) && sameData(rest(before, [from]), rest(after, [to]))
}

export { sameContent }
const OURS_CAP = 500
const SENT_HEADERS = 4

// The file with the header and body of a draft: what the editor was loaded with.
export const draftAsPage = (file: Page, d: { meta: PageMeta; body: string; baseRev?: string }): Page => ({
  ...file,
  meta: d.meta,
  body: d.body,
  ...(d.baseRev ? { rev: d.baseRev } : {}),
})

// --- controller --------------------------------------------------------------

// Requests still on their way, by space and page id, so a page that is opened
// again right after leaving it waits for them instead of reading old state.
const inflightByKey = new Map<string, Promise<void>>()
// What was asked of an editor while a header-only save held it (a leave, a commit), by space and page id: settled once
// the hold is let go and the requests it waited for are done.
const heldByKey = new Map<string, Promise<void>>()
const keyOf = (scope: string, id: string) => `${scope}/${id}`
export const waitForSaves = (scope: string, id: string): Promise<void> => {
  const held = heldByKey.get(keyOf(scope, id))
  const out = inflightByKey.get(keyOf(scope, id))
  return held && out ? Promise.all([held, out]).then(() => undefined) : (held ?? out ?? Promise.resolve())
}

// Every open editor, so signing out can store what is typed first.
const live = new Set<SaveController>()
// While a header-only save holds an editor this waits for it (bounded by HOLD_LIMIT_MS, and every caller races it
// against a short timeout of its own): a store sent at once would cross that save, come back stale and end in a
// conflict the person never caused. The local draft holds the text meanwhile, whatever happens to the tab.
export const anyUnsaved = (): boolean => [...live].some((c) => c.hasUnsaved())
// An open text that does not go by itself once the server can be reached: it needs the person, or is on the page alone.
export const anyStuck = (): boolean =>
  [...live].some((c) => {
    const { state, again } = c.getSnapshot()
    return state === 'conflict' || (state === 'error' && !again) || (c.hasUnsaved() && !c.keptHere)
  })
export const unsavedEditors = (): SaveController[] => [...live].filter((c) => c.hasUnsaved())
export function flushAllSaves(): Promise<void> {
  return Promise.all([...live].map((c) => (c.hasUnsaved() ? c.flush() : undefined))).then(() => undefined)
}

// The editor that is open in this window on a page, if any.
export const openEditor = (scope: string, id: string): SaveController | undefined =>
  [...live].find((c) => c.isFor(scope, id))
export const editorsOf = (scope: string): SaveController[] => [...live].filter((c) => c.isFor(scope, c.page.id))
// What editors of the space that were left are still saving.
export const savesOf = (scope: string): Promise<unknown> =>
  Promise.allSettled([...inflightByKey, ...heldByKey].filter(([k]) => k.startsWith(`${scope}/`)).map(([, p]) => p))
// The person deleted texts as they signed out: an editor that still shows one of them neither writes nor sends it again.
export function discardOpen(isDeleted: (mark: string) => boolean): void {
  for (const c of [...live]) if (isDeleted(c.textMark)) c.discard()
}

// A save of a page's header alone is about to be made in this tab, beside the editors open on it (see hold): what they
// have typed is stored now, and nothing more is sent until the returned function is called, after the save has been
// announced to them. Requests of an editor that was left and is still finishing are waited for too.
// An editor left while held (see detach) is held by the next such save too, until it has gone on.
//
// The returned function is given what the save announced when it succeeded: an editor that was left meanwhile has
// nobody listening for the announcement any more, and takes it in from there. Only the requests that are out are waited
// for here, not what waits for a hold (heldByKey): that may be this very save's own hold, by way of another one.
export async function holdSaves(scope: string, id: string): Promise<(saved?: HeaderSaved) => void> {
  const releases = await Promise.all([...live, ...leaving].filter((c) => c.isFor(scope, id)).map((c) => c.hold()))
  await (inflightByKey.get(keyOf(scope, id)) ?? Promise.resolve()).catch(() => {})
  return (saved) => releases.forEach((r) => r(saved))
}

// What a header-only save announced (see announcePageSaved).
export interface HeaderSaved {
  page: Page
  change: HeaderChange
}

// The longest a header-only save holds an editor. The requests it makes have no deadline of their own (api/client.ts
// sets none), so one that never answers would otherwise stop the person's text from being stored for as long as the
// tab lives. After this the hold is let go and the text goes out; a save that does answer later is announced as
// usual and is met as any change made elsewhere if a store crossed it (shown, or a conflict), never written over.
export const HOLD_LIMIT_MS = 10_000

// Editors left while a header-only save held them: not open any more, still to store and commit once it is done.
const leaving = new Set<SaveController>()

type Step = 'none' | 'read' | 'delete' | 'store' | 'commit'
type StepResult = 'ok' | 'stop'

export class SaveController {
  private file: Page
  private serverDraft: ServerDraft | null
  // The server draft cannot be committed as it is: the file moved on.
  private stale: boolean
  // The body that content with no body edit stands for.
  private openBody: string
  private snapshot: SaveSnapshot
  private timer: ReturnType<typeof setTimeout> | undefined
  private draftTimer: ReturnType<typeof setTimeout> | undefined
  // When the first edit was made that no store has read yet, and the first that the local draft does not have.
  private unsentSince: number | undefined
  private unkeptSince: number | undefined
  // What the last store took of the page's own time, in ms (see MAX_WAIT_WORK).
  private pageWork = 0
  private running = false
  private inflight: Promise<void> | null = null
  // Saves of the header alone being made beside this editor (see hold): nothing is sent while there are any.
  private holds = 0
  // Something was asked of this controller while it was held (a commit, a store, the leave): it is done once the
  // hold is let go, and the promise the caller has settles only then (see afterHold).
  private heldAsk: { promise: Promise<void>; resolve: (p: Promise<void>) => void } | null = null
  // This editor in the marks of its text (editMark.ts), and how often the text has changed. Unlike `editSeq` the count
  // never goes back: a lower one would claim that an older text has a newer one in it.
  private readonly editorId = newEditorId()
  private edits = 0
  // What went into the text besides this editor's own edits: the text it was opened on, and both sides of a choice.
  private marks: Mark
  private editSeq = 0
  private storedSeq = 0
  // Every full content this controller has sent as a draft since it adopted the
  // current file rev (answered or not), and the draft the page was opened on.
  // It is what makes "this is our own text" decidable (see reconcile.ts).
  private ours: Ours[] = []
  // The cap on `ours` (a session never gets near it). If it is reached the list is
  // no longer complete, so it is not used: anything unknown reads as not ours and
  // ends in a conflict dialog, never in a silent adoption.
  private oursFull = false
  // The file rev the editor's text is typed on top of: what a local draft records
  // as its base. Changes only when the text is re-based by a decision or a choice,
  // never because a conflict showed a newer file.
  private lineage: string
  // Set when a commit came back with links rewritten or merged with what others saved
  // (`textRev` differs from `rev`) while the person kept typing: the text is based on
  // `base`, not on the file's `rev`, and a store on top of that file says so. A store
  // on `rev` would take out of the file what the text lacks. Only while the file is still at
  // `rev`, the text is still on `base` (`lineage`: any decision that re-bases the
  // text moves it) and no draft is stored over it.
  //
  // `meta` is the header that rev had. What is sent on it must have the file's own changes nowhere, or they would
  // count as the person's and be written again over whoever takes them back.
  private textBase: TextBase | undefined
  // A draft was sent and its answer never came: the server may hold it. While this
  // is set nothing else is sent: the next step is to ask the server what it holds
  // (observe), so at most one store is ever outstanding and `ours` does not grow
  // while offline.
  private uncertain = false
  // The draft that was put on screen as the server showed it, merged with what others saved: the text is on that.
  private onMerged: ServerDraft | null = null
  // `page` while there is a textBase, made once for each.
  private older: { file: Page; tb: TextBase; saved: PageMeta; page: Page } | undefined
  // The keys that saves of the header alone changed while the page is open, as they saved them (undefined: removed).
  // The header being edited has them too, but they are not the text's to send on an older rev (see ownOthers).
  private headerSaved: PageMeta = {}
  // The headers of the last stores, by the mark each was sent with.
  private sentHeaders: { mark: string; meta: PageMeta }[] = []
  // Consecutive failed attempts that are tried again, and when the next one may start; and when a look at the tab
  // may start one before that.
  private failures = 0
  private backoffUntil = 0
  private lookAgain = 0
  // The last of them, and when the first was. Set until something is stored. `version`: it was "save version" that
  // failed, with nothing else owed: the next typing is stored as ever.
  private trouble: { error: ApiError; since: number; version: boolean } | null = null
  private hiddenAt: number | undefined
  // Others' changes that were merged with the text and could not be shown yet, for the typing.
  private unshown: { by?: MergeAttribution } | undefined
  // Set until the page has been read (see Unread).
  private unread: Unread | null = null
  // Bumped by anything that changes what this controller knows or is about to
  // tell the server; a slow answer to an older question is not applied.
  private activity = 0
  // Store even though nothing new was typed (the person kept their text).
  private forceStore = false
  // The version of a server draft that is to be deleted (text the person undid or
  // gave up). The version, not a flag: whatever draft the controller comes to hold
  // later is never deleted in its place.
  private pendingDelete: string | null = null
  // The version whose delete was sent and never answered.
  private lostDelete: string | null = null
  // The rev of the file the person chose their text over, until that is stored.
  private chosenOver: string | null = null
  private wantCommit = false
  // The edits "save version" was last pressed for.
  private askedAt = 0
  private retryCommit = false
  // See giveUpVersion.
  versionLost = 0
  private versionsLost = 0
  private keepaliveOnce = false
  private conflict: ConflictInfo | null = null
  // For a conflict with a newer file: the file the person's text was on (see rebaseOnto).
  private conflictBase: Page | undefined
  private frozen: Draft | undefined
  // The mark of the frozen text.
  private frozenMark: Mark = []
  private closed = false
  private detached = false
  private discarded = false
  private authLost = false
  private draftToken: string | undefined
  // The copy that is still stored from before, when the browser refused the last ones: this tab's to remove too.
  private olderToken: string | undefined
  private refused = false
  private tokenSeq = 0
  private normalized = new Map<string, string>()
  private listeners = new Set<() => void>()
  private readonly opts: SaveControllerOptions
  private readonly scope: string

  constructor(opts: SaveControllerOptions) {
    this.opts = opts
    this.scope = opts.scope ?? ''
    // Initial state: the page (and draft) the opener has just read, as the restore plan decided.
    this.file = opts.page
    this.serverDraft = opts.draft ? toServerDraft(opts.draft) : null
    this.stale = !!opts.draft?.stale
    this.lineage = opts.seed ? opts.seed.lineage : (opts.draft?.baseRev ?? opts.page.rev)
    this.ours = opts.seed ? [...opts.seed.ours] : opts.draft ? [oursOf(opts.draft.baseRev, opts.draft)] : []
    this.marks = opts.seed ? opts.seed.marks : markOfVersion(opts.draft?.version ?? opts.page.committed?.version)
    this.openBody = opts.draft ? opts.draft.body : opts.page.body
    this.draftToken = opts.draftToken
    this.textBase = opts.seed?.textBase
    // The text comes after a draft the server shows merged: it goes out on its own base, not on that draft's.
    if (this.textBase && opts.draft?.merged) this.stale = true
    else this.onMerged = mergedOnly(this.serverDraft)
    this.snapshot = { state: this.serverDraft && !this.stale ? 'drafted' : 'saved' }
    if (!opts.unread) return
    // As after a save that failed: the first try is what reads the page (attach sets its time).
    const { error } = (this.unread = opts.unread)
    const now = this.clock()
    this.editSeq = opts.unread.untouched ? 0 : 1
    this.failures = 1
    this.backoffUntil = now + RETRY_FIRST_MS
    this.trouble = { error, since: now, version: false }
    if (!opts.unread.untouched) this.snapshot = { state: 'error', error, again: this.reachable() ? 'later' : 'offline' }
  }

  // --- observation (useSyncExternalStore) ---
  subscribe = (fn: () => void) => {
    this.listeners.add(fn)
    return () => void this.listeners.delete(fn)
  }
  getSnapshot = () => this.snapshot
  get state(): SaveState {
    return this.snapshot.state
  }
  // When what the server has was last written: the draft while it holds one, else the file.
  get savedAt(): string {
    return this.serverDraft?.updated ?? this.file.updated
  }
  // The file as the server has it. While the text is on an older rev of it, with the header of that one: what is shown
  // and edited goes with the text, and what others wrote is shown when the text has it too.
  // Its page has been deleted: nothing of it is to be kept.
  get isDiscarded(): boolean {
    return this.discarded
  }
  get page(): Page {
    const tb = this.typedOn()
    if (!tb) return this.file
    if (this.older?.file !== this.file || this.older.tb !== tb || this.older.saved !== this.headerSaved) {
      const { header: _header, ...file } = this.file
      void _header
      const meta = { ...tb.meta, ...this.headerSaved }
      for (const k of Object.keys(meta)) if (meta[k] === undefined) delete meta[k]
      this.older = { file: this.file, tb, saved: this.headerSaved, page: { ...file, meta } }
    }
    return this.older.page
  }
  // The body the editor was loaded with (the file's, or a draft's): what the
  // body is while nobody has edited it.
  get shownBody(): string {
    return this.openBody
  }
  // A newer version made the page (lib/pageFormat), as it was read last or as the server says that refuses a save of it.
  get newer(): boolean {
    const { error } = this.snapshot
    return isNewerFormat(this.file) || (error instanceof ApiError && error.code === 'page_format_newer')
  }
  // Typed text the server has not confirmed.
  hasUnsaved(): boolean {
    return this.editSeq > this.storedSeq
  }
  // The server has text of theirs that is in no version yet.
  get hasDraft(): boolean {
    return this.serverDraft !== null
  }
  // Whether the browser's copy has what was typed, as of the last time it was written: not when the browser refused it.
  // (Text dropped with its page is nobody's to keep.)
  get keptHere(): boolean {
    return !this.refused || this.discarded
  }
  // The page has been read, by the opener or since.
  get isRead(): boolean {
    return this.unread === null
  }
  // The page as it was opened before, on which nobody has typed: nothing waits, whatever a try to read it says.
  private untouched(): boolean {
    return !!this.unread?.untouched && this.edits === 0
  }
  // The editor is gone.
  get left(): boolean {
    return this.detached
  }
  // The token of the copy this device has of the text.
  get keptAs(): string | undefined {
    return this.draftToken
  }
  // Which edits the text has in it now, as the copy on this device says it.
  get textMark(): string {
    return formatMark(this.mark())
  }
  private noteKept(kept: boolean) {
    if (this.refused !== kept) return
    this.refused = !kept
    this.notify()
  }
  private set(state: SaveState, error?: Error, again?: SaveSnapshot['again']): void {
    if (state !== 'saved' && this.untouched()) return this.set('saved')
    const now = this.snapshot
    const failing = this.trouble !== null && (state === 'dirty' || state === 'storing' || state === 'committing')
    if (now.state === state && now.error === error && now.again === again && !now.failing === !failing) return
    this.snapshot = { state, error, ...(again ? { again } : {}), ...(failing ? { failing } : {}) }
    this.listeners.forEach((l) => l())
  }
  private notify() {
    this.snapshot = { ...this.snapshot }
    this.listeners.forEach((l) => l())
  }

  // What the state is when no request is out.
  private settle() {
    if (this.conflict) return this.set('conflict')
    if (this.hasUnsaved() || this.forceStore) return this.set('dirty')
    const drafted = this.serverDraft && !this.stale
    if (!drafted) this.versionMade()
    // (After a refusal the draft went by another way, and nothing tries the version.)
    else if (this.retryCommit && !this.wantCommit && !this.trouble) this.giveUpVersion()
    this.set(drafted ? 'drafted' : 'saved')
  }

  private clock(): number {
    return (this.opts.now ?? steady.now)()
  }

  private fail(e: unknown, version = false) {
    const err = e instanceof Error ? e : new Error(String(e))
    if (isUnauthenticated(err)) this.authLost = true
    // A failed "save version" is repeated by retry, not by the next autosave.
    if (this.wantCommit) {
      this.retryCommit = true
      this.wantCommit = false
    }
    // Typed while "save version" was out: that is stored by another route, at the pace of the typing, and the version is
    // not of the text any more.
    const typed = version && this.owes() && !this.closed
    if (typed) this.giveUpVersion()
    if (!this.worthTrying(err)) {
      // (The same with a store before the version, which nothing tries again.)
      if (this.retryCommit && this.timer !== undefined) this.giveUpVersion()
      this.recovered()
      return this.set('error', err)
    }
    if (typed) {
      this.recovered()
      this.timer ??= setTimeout(() => this.due(), this.opts.debounceMs ?? DEFAULT_DEBOUNCE_MS)
      return this.set('error', err, 'soon')
    }
    const now = this.clock()
    const random = this.opts.random ?? Math.random
    const pause = Math.min(RETRY_FIRST_MS * 2 ** this.failures++, RETRY_LONGEST_MS) * (1 + random() / 2)
    const asked = Math.min(err.waits ?? err.retryAfter ?? 0, RETRY_AFTER_MOST) * 1000 * (1 + random() / 4)
    this.backoffUntil = now + Math.max(pause, asked)
    this.trouble = { error: err, since: this.trouble?.since ?? now, version }
    this.waitAgain()
  }

  // --- trying again ---
  // Whether another try can change it. A version refused because the remote is away is left to the server, which has the
  // draft and writes it when the remote is back.
  private worthTrying(e: Error): e is ApiError {
    if (!(e instanceof ApiError)) return false
    if (e.code === 'unavailable' && !this.owes()) return false
    if (e.code === 'newer') return false // until the app is updated
    return (
      e.code === 'network' ||
      e.code === 'timeout' ||
      e.status === 408 ||
      // The app has to be updated first: the text waits on this device.
      e.status === 426 ||
      e.status === 429 ||
      (e.status >= 500 && !FOR_GOOD.includes(e.status))
    )
  }
  // Something the server does not have yet, besides a version.
  private owes(): boolean {
    return this.hasUnsaved() || this.forceStore || this.pendingDelete !== null
  }
  private recovered() {
    this.failures = 0
    this.backoffUntil = 0
    this.lookAgain = 0
    this.trouble = null
    if (!this.snapshot.failing) return
    const { failing: _, ...rest } = this.snapshot
    void _
    this.snapshot = rest
    this.listeners.forEach((l) => l())
  }

  // --- a version that was not made ---
  // The one asked for is given up, and that has to be said: `versionLost` is its number until a version is made, the
  // person tries again, or puts the message away.
  private giveUpVersion() {
    this.retryCommit = false
    this.versionLost = ++this.versionsLost
    this.notify()
  }
  private versionMade() {
    if (!this.versionLost) return
    this.versionLost = 0
    this.notify()
  }
  // Stores what is typed, then makes the version.
  retryVersion(): Promise<void> {
    this.versionMade()
    this.backoffUntil = 0
    return this.commit()
  }
  dismissVersion(nth: number) {
    if (nth === this.versionLost) this.versionMade()
  }
  private reachable(): boolean {
    return this.opts.reachable?.() ?? true
  }
  private hiddenLong(): boolean {
    return this.hiddenAt !== undefined && this.clock() - this.hiddenAt > HIDDEN_LIMIT_MS
  }

  // After a failure: the next try is set, or waits for the server to be reached. An editor that is left, or stopped for
  // a move or a delete, tries nothing.
  private waitAgain() {
    const { trouble } = this
    if (!trouble) return
    this.clearTimer()
    if (this.closed) return this.set('error', trouble.error)
    if (!this.reachable()) return this.set('error', trouble.error, 'offline')
    this.timer = setTimeout(() => this.due(), Math.max(0, this.backoffUntil - this.clock()))
    this.set('error', trouble.error, this.backoffUntil - trouble.since <= SOON_MS ? 'soon' : 'later')
  }

  // The timer: a pause in typing, or the wait after a failure.
  private due() {
    this.timer = undefined
    const { trouble } = this
    if (trouble) {
      if (!this.reachable()) return this.set('error', trouble.error, 'offline')
      if (this.hiddenLong()) return this.set('error', trouble.error, 'later')
      if (this.retryCommit) this.wantCommit = true
    }
    void this.kick()
  }

  // What waits after a failure goes now, if its time has come.
  private goOn() {
    if (!this.trouble || this.closed || this.running || this.conflict) return
    if (this.clock() < this.backoffUntil) return this.waitAgain()
    this.clearTimer()
    this.due()
  }

  // The server cannot be reached: what waits after a failure waits for noticeOnline.
  noticeAway() {
    if (this.trouble && !this.closed && !this.running && !this.conflict) this.waitAgain()
  }

  // The tab is not looked at from here on.
  noticeHidden() {
    this.hiddenAt ??= this.clock()
  }

  // --- input ---
  // Something changed. Cheap: no serialization happens here.
  markDirty() {
    // Also while nothing is stored (suspended): the text is another one from here on.
    this.edits++
    if (this.closed) return
    this.activity++
    this.editSeq++
    this.scheduleLocal()
    // Keep the text, stop talking to the server until the person decides.
    if (this.conflict) return
    // Typing after a failed "save version" does not turn the next autosave into one, nor wait for it. (One that is
    // being tried goes on.)
    if (this.retryCommit && !this.wantCommit) this.giveUpVersion()
    if (this.trouble?.version) this.recovered()
    if (this.state !== 'storing' && this.state !== 'committing') this.set('dirty')
    this.clearTimer()
    const now = this.clock()
    // (A clock set back since: counted from now.)
    if (this.unsentSince === undefined || this.unsentSince > now) this.unsentSince = now
    const longest = Math.max(
      this.opts.maxWaitMs ?? DEFAULT_MAX_WAIT_MS,
      Math.min(MAX_WAIT_WORK * this.pageWork, MAX_WAIT_LIMIT_MS),
    )
    // After failures the next attempt keeps its time (see fail), so a long offline
    // stretch is not a request per typing pause; going online resets it.
    const wait = Math.max(
      waitFor(this.opts.debounceMs ?? DEFAULT_DEBOUNCE_MS, longest, this.unsentSince, now),
      this.backoffUntil - now,
    )
    this.timer = setTimeout(() => this.due(), wait)
  }

  private clearTimer() {
    if (this.timer !== undefined) clearTimeout(this.timer)
    this.timer = undefined
  }

  // --- local draft ---
  private scheduleLocal() {
    if (!this.opts.drafts) return
    if (this.draftTimer !== undefined) clearTimeout(this.draftTimer)
    const now = this.clock()
    if (this.unkeptSince === undefined || this.unkeptSince > now) this.unkeptSince = now
    const wait = waitFor(
      this.opts.draftDebounceMs ?? DEFAULT_DRAFT_DEBOUNCE_MS,
      this.opts.draftMaxWaitMs ?? DEFAULT_DRAFT_MAX_WAIT_MS,
      this.unkeptSince,
      now,
    )
    this.draftTimer = setTimeout(() => this.persistNow(), wait)
  }

  private clearDraftTimer() {
    if (this.draftTimer !== undefined) clearTimeout(this.draftTimer)
    this.draftTimer = undefined
    this.unkeptSince = undefined
  }

  // The mark of the text in the editor.
  private mark(): Mark {
    // Still the very text that was found: an editor that has it, and went on, has all of this one.
    if (this.unread && this.edits === 0) return this.marks
    return mergeMarks([{ id: this.editorId, n: this.edits }], this.marks)
  }

  // The rev of the file the text was typed on.
  private lineageRev(): string {
    return this.lineage
  }

  // Write the unconfirmed content to the local draft, synchronously. Called for
  // the debounce, and straight from `pagehide`, `visibilitychange`,
  // `beforeunload` and unmount, where nothing asynchronous can be relied on.
  //
  // Says whether a draft is kept for what is unsaved: false when the browser could not store it (or there is no
  // store to try), true when it is stored, null when there was nothing to keep.
  persistNow(force = false): boolean | null {
    this.clearDraftTimer()
    const { drafts, readDraft } = this.opts
    if (this.discarded || (!force && !this.hasUnsaved())) return null
    if (!drafts || !readDraft) return false
    // The text that was found is stored as it was, unless another window has sent it: writing it would bring it back.
    if (this.unread && this.edits === 0) return true
    try {
      // `sent` says what was sent on this rev, so the
      // next visit can tell "newer than the server's" from "unrelated to it".
      const confirmed =
        !this.hasUnsaved() && !this.uncertain && this.serverDraft && !this.stale
          ? { confirmed: this.serverDraft.version }
          : {}
      const next = { ...this.content(readDraft()), ...confirmed }
      const stored = drafts.write(next, this.olderToken ?? this.draftToken)
      if (stored) this.olderToken = undefined
      else this.olderToken ??= this.draftToken
      this.draftToken = next.token
      this.noteKept(stored)
      return stored
    } catch {
      // The draft is a safety net; failing to take it must not break typing.
      this.noteKept(false)
      return false
    }
  }

  // The text as it is now, with what the next visit needs to know of it.
  private content({ fields, bodyJson, bodyText }: ReturnType<NonNullable<SaveControllerOptions['readDraft']>>) {
    const at = (this.opts.now ?? Date.now)()
    // Of a page that has not been read there is nothing newer to say than the copy did.
    const found = this.unread?.copy
    return {
      baseRev: this.lineageRev(),
      fields,
      header: found ? found.header : this.baseHeader(),
      bodyJson,
      ...(bodyText === undefined ? {} : { bodyText }),
      ...(this.opts.keepsUnder && !bodyJson && bodyText === undefined ? { under: this.openBody } : {}),
      // An old copy that is only being asked about is as old as it was.
      savedAt: (this.edits === 0 && this.conflict?.writtenAt) || at,
      token: `${at}-${++this.tokenSeq}-${Math.random().toString(36).slice(2, 8)}`,
      sent: found ? found.sent : this.knownOurs(),
      ...(found?.opened === undefined ? {} : { opened: found.opened }),
      mark: formatMark(this.mark()),
      ...(found ? { held: found.held, lost: found.lost } : this.onServer()),
    } satisfies DraftContent
  }

  // The rest of the header of the file the text was typed on.
  private baseHeader(): PageMeta {
    return othersOf((this.typedOn() ?? this.file).meta)
  }

  // The draft the server has as far as is known, and the store that may have replaced it.
  private onServer(): { held?: string; lost?: string } {
    const held = this.heldVersion()
    const lost = this.lostMark()
    return { ...(held ? { held } : {}), ...(lost ? { lost } : {}) }
  }
  // (Not one whose delete was asked for and never answered.)
  private heldVersion(): string | undefined {
    const version = this.serverDraft?.version
    return version === this.lostDelete ? undefined : version
  }
  private lostMark(): string | undefined {
    return this.uncertain ? this.sentHeaders.at(-1)?.mark : undefined
  }

  // The browser's copy learns where its text is now and what was sent, without being read again.
  private rebaseLocal() {
    if (this.draftToken !== undefined)
      this.opts.drafts?.rebase(this.draftToken, this.lineageRev(), this.knownOurs(), this.baseHeader(), this.onServer())
  }

  private clearLocal() {
    this.clearDraftTimer()
    // Only a draft this tab wrote (or opened with) is this tab's to remove.
    if (this.draftToken === undefined) return
    try {
      this.opts.drafts?.clearIf(this.draftToken)
      if (this.olderToken !== undefined) this.opts.drafts?.clearIf(this.olderToken)
    } catch {
      // see persistNow
    }
  }

  // Unconditionally: the page is gone, or the person chose another version.
  private forgetLocal() {
    this.clearDraftTimer()
    // Only a draft this controller wrote or adopted: another tab on the same page
    // shares the key and may hold text of its own.
    if (this.draftToken === undefined) return
    try {
      this.opts.drafts?.clearIf(this.draftToken)
      if (this.olderToken !== undefined) this.opts.drafts?.clearIf(this.olderToken)
    } catch {
      // see persistNow
    }
  }

  // Tell the other tabs what the server has now.
  private announce(rev: string, draft: string | null) {
    try {
      this.opts.drafts?.announce(rev, draft)
    } catch {
      // Other tabs then find out at their next request.
    }
  }

  // --- the other tab or device ---
  // The latest notice that arrived while a request was out or a conflict was
  // open; it is looked at when the loop next finishes.
  private queued: { rev: string; draft: string | null } | undefined

  // Another tab committed this page (its new rev arrives via the storage event).
  // Nothing unsaved here: show what the server has. Something unsaved: leave
  // everything alone and store now, so the person meets the conflict dialog
  // straight away instead of at some later save. (A page that has not been read yet has nothing to compare: it is read
  // as it is by then.)
  noticeExternalSave(rev: string) {
    if (this.closed || this.unread || rev === this.file.rev) return
    if (this.running || this.conflict) {
      this.queued = { rev, draft: this.queued?.draft ?? this.serverDraft?.version ?? null }
      return
    }
    if (!this.hasUnsaved()) void this.refresh()
    else void this.flush()
  }

  // Another tab stored (or deleted) a draft; `version` identifies it.
  noticeExternalDraft(version: string | null) {
    if (this.closed || this.unread || version === (this.serverDraft?.version ?? null)) return
    if (this.running || this.conflict) {
      this.queued = { rev: this.file.rev, draft: version }
      return
    }
    void this.refresh()
  }

  private takeQueued() {
    const q = this.queued
    this.queued = undefined
    if (!q || this.closed || this.running || this.conflict) {
      if (q && !this.closed) this.queued = q
      return
    }
    if (q.rev !== this.file.rev) this.noticeExternalSave(q.rev)
    else this.noticeExternalDraft(q.draft)
  }

  // The tab is in view again. If nothing is waiting here, see whether the page
  // was changed elsewhere meanwhile (on another device, say), so the person
  // continues from what is there instead of typing on an old view and meeting a
  // conflict. One request per return to the tab, and none while there is text
  // still to store: that goes through the loop, which finds out by itself.
  noticeVisible() {
    this.hiddenAt = undefined
    // What waits after a failure goes now, once in the time of a wait: a try that fails too makes a new wait, and looks
    // that follow each other must not each be a request.
    if (this.trouble && !this.running && this.clock() >= this.lookAgain) {
      this.lookAgain = this.backoffUntil
      this.backoffUntil = 0
    }
    this.goOn()
    if (
      this.unread ||
      this.closed ||
      this.running ||
      this.conflict ||
      this.hasUnsaved() ||
      this.uncertain ||
      this.state === 'error'
    )
      return
    void this.refresh()
  }

  // The server can be reached again, or the browser is back online: whatever time was named, it was for before.
  noticeOnline() {
    this.failures = 0
    this.backoffUntil = 0
    this.goOn()
  }

  // The engine in the app answers again, which has nothing to do with the server: what could not be saved is saved now,
  // in a hidden window too, as one that is minimized keeps its page.
  noticeEngine() {
    this.failures = 0
    if (this.trouble && !this.closed && !this.conflict) void this.retry()
  }

  private async refresh(again = 1) {
    const asked = this.activity
    let page: Page
    try {
      page = await this.opts.api.getPage(this.file.id)
    } catch {
      return
    }
    // Typing, a request or a resolution since the question went out make the
    // answer old; it never replaces what was typed.
    if (this.closed || this.running || this.conflict) return
    if (this.activity !== asked) {
      // The answer is old; what it saw may still be news, so ask once more.
      if (again > 0) void this.refresh(again - 1)
      return
    }
    if (page.rev === this.file.rev && sameServerDraft(page.draft, this.serverDraft)) return
    // Nothing unsaved and nothing sent without an answer: the editor's text is in
    // the file this controller adopted, or in a draft the server confirmed. The
    // server never drops a draft on its own: one that is gone was committed (its
    // text is in the page's history), or replaced or deleted by a request naming
    // that very version, that is, by someone who had it in front of them. So what
    // the server shows now succeeds what is on screen, and is shown. A draft that
    // is still there while the file moved under it comes back stale, and the
    // caller raises that as the conflict it is.
    if (!this.hasUnsaved() && !this.uncertain) {
      // The editor is replaced with the server's page, so what is adopted is what is shown.
      const { unshown } = this
      // Our last draft, that the server saved by itself. (It goes on saying so of one that is known long since.)
      const saved = page.committed && page.committed.version === this.serverDraft?.version ? page.committed : undefined
      // Who saved after what is known here, no answer says. (Nor does a draft shown merged.)
      const others = page.rev !== (saved ?? this.file).rev || page.draft?.merged
      this.resetTo(page)
      this.opts.onExternalChange?.(page)
      if (unshown || saved?.merged || page.draft?.merged)
        this.opts.onMerge?.(
          toldByAll([
            ...(unshown ? [unshown.by] : []),
            ...(saved?.merged ? [toldBy(saved)] : []),
            ...(others ? [undefined] : []),
          ]),
        )
      return
    }
    // Otherwise the one decision. (A `proceed` is then carried out by the loop.)
    if (this.diverged({ file: page, draft: page.draft ?? null }, this.editSeq) === 'ok') void this.kick()
  }

  isFor(scope: string, id: string): boolean {
    return this.scope === scope && this.file.id === id
  }

  // A save of the header alone (the cover, the icon) is about to be made beside this editor. What is typed is stored
  // now, without waiting for the pause, and a request that is out is answered; then nothing more is sent until the
  // returned function is called. The save then reads the page with the person's text as the server holds it and
  // writes on it, and its announcement (see rebaseOnto) carries what is true after it: the person's own action never
  // looks like a change made elsewhere because one of their stores crossed it. What is typed meanwhile is kept, and
  // goes out once the hold is let go.
  //
  // An editor left during the hold (detach) has nobody listening for the save's announcement any more: the save hands
  // it what it announced (`saved`) when it lets go, and it is taken in here as the open editor would have (rebaseOnto),
  // before the leave-commit stores and commits the text on the new file. A save that failed hands nothing: the
  // leave-commit goes on the file as it was. A hold lasts HOLD_LIMIT_MS at most.
  async hold(): Promise<(saved?: HeaderSaved) => void> {
    if (!this.closed && !this.conflict && (this.hasUnsaved() || this.forceStore)) await this.flush().catch(() => {})
    // A store its pause started while that one was out.
    while (this.inflight) await this.inflight.catch(() => {})
    this.holds++
    if (this.detached) leaving.add(this)
    let done = false
    const letGo = () => {
      if (done) return
      done = true
      clearTimeout(limit)
      this.holds--
      if (this.holds === 0) this.unheld()
    }
    const limit = setTimeout(letGo, HOLD_LIMIT_MS)
    return (saved) => {
      // Taken in first, so what goes out once the hold is let go is on the new file. (Also when the limit let go
      // already: rebaseOnto waits for what is out, and takes the save only if nothing else changed meanwhile.)
      if (saved && this.detached && !this.discarded) void this.rebaseOnto(saved.page, saved.change)
      letGo()
    }
  }

  // The last hold was let go: what was asked meanwhile is done now, unless its pause is still running.
  private unheld() {
    leaving.delete(this)
    const asked = this.heldAsk
    this.heldAsk = null
    // Stopped for a delete or a move (suspend), or dropped: nothing is sent; whoever asked is told it is over.
    if (this.discarded || (this.closed && !this.detached)) return asked?.resolve(Promise.resolve())
    if (asked) {
      // Someone is waiting for what is typed to be saved: it goes now, pause or not.
      this.clearTimer()
      asked.resolve(this.kick())
    } else if (this.timer === undefined) void this.kick()
  }

  // Whether a header-only save holds this controller: what is asked of it now is done after that save.
  get held(): boolean {
    return this.holds > 0
  }

  // A request asked for while held: the caller's promise settles once the hold is let go and the work is done, with
  // the true outcome (the state then), never at once as if it were done. waitForSaves waits for it too.
  private afterHold(): Promise<void> {
    if (!this.heldAsk) {
      let resolve!: (p: Promise<void>) => void
      const promise = new Promise<void>((r) => (resolve = r))
      const key = keyOf(this.scope, this.file.id)
      heldByKey.set(key, promise)
      const drop = () => {
        if (heldByKey.get(key) === promise) heldByKey.delete(key)
      }
      promise.then(drop, drop)
      this.heldAsk = { promise, resolve }
    }
    return this.heldAsk.promise
  }

  // --- requests ---
  // Store now (or queue behind the request that is out). Resolves when
  // nothing is left to do.
  flush(): Promise<void> {
    this.clearTimer()
    return this.kick()
  }

  // "Save version": store what is typed, then write it to the file.
  commit(): Promise<void> {
    if (this.untouched()) return this.inflight ?? Promise.resolve()
    this.clearTimer()
    if (this.conflict) return this.inflight ?? Promise.resolve()
    this.wantCommit = this.opts.commits !== false
    this.askedAt = this.editSeq
    return this.kick()
  }

  retry(): Promise<void> {
    this.authLost = false
    this.backoffUntil = 0
    // At once, also where text typed since the failure waits for its own time.
    this.clearTimer()
    if (this.retryCommit) this.wantCommit = true
    return this.kick()
  }

  // The tab is being hidden or closed: store what is unsaved with `keepalive`
  // so the browser lets the request finish. The commit is left to the server:
  // nothing that matters can depend on a request that has to outlive the page.
  //
  // While a header-only save holds this editor nothing is sent, and an unload cannot wait: a store sent now would
  // cross that save and come back stale, a conflict the person never caused. The local draft, written first and
  // synchronously, keeps the text; a tab that is only hidden stores it (with keepalive) once the hold is let go.
  flushKeepalive() {
    // The local draft first: it is what survives if the request below does not.
    this.persistNow()
    // After a failure this device has the text, and the next try keeps its time.
    if (this.trouble && this.keptHere && (this.clock() < this.backoffUntil || !this.reachable())) return
    this.clearTimer()
    if (this.closed || this.conflict) return
    if (this.running) {
      // A request already out cannot be doubled; the next one goes with keepalive.
      this.keepaliveOnce = true
      return
    }
    if (this.hasUnsaved()) {
      this.keepaliveOnce = true
      void this.kick()
    }
  }

  // The editor is being left. Capture the content now, while the editor still
  // exists, then commit it on our own. Nothing typed, nothing sent.
  detach(): Promise<void> {
    this.clearTimer()
    live.delete(this)
    if (this.discarded) return Promise.resolve()
    // The local draft first; then (below) the exact text of the requests that follow.
    this.persistNow()
    // Never read: what is to become of the text is not known, and once the editor is gone nobody is there to be asked.
    // It waits on this device, and goes by itself like any other (draftSender.ts).
    if (this.unread) {
      this.closed = this.detached = true
      if (!this.running) this.set('error', this.unread.error)
      return this.inflight ?? Promise.resolve()
    }
    if (!this.conflict && this.hasUnsaved()) {
      try {
        this.frozen = this.opts.read()
        this.frozenMark = this.mark()
      } catch {
        // The local draft is all there is; it is offered when the page opens next.
      }
    }
    this.closed = true
    this.detached = true
    // Left while a header-only save holds this editor: the leave-commit waits for that save (see hold), and the next
    // such save on the page holds it as well.
    if (this.holds > 0) leaving.add(this)
    // A conflict waits for the person (the draft stays on the server and here);
    // with no session nothing can be sent, and the local draft keeps the text.
    if (this.conflict || this.authLost) return this.inflight ?? Promise.resolve()
    if (this.editSeq > 0) this.wantCommit = this.opts.commits !== false
    return this.kick()
  }

  // Stop autosaving for now (a delete or move is about to happen) ...
  suspend() {
    this.clearTimer()
    this.closed = true
  }
  // ... and start again, for the page that is still open. Also what a mount
  // calls, because React may mount, unmount and mount again in development.
  attach() {
    if (this.discarded) return
    this.closed = false
    this.detached = false
    live.add(this)
    if (!this.running && !this.conflict) this.waitAgain()
  }
  // Drop whatever is unsaved for good (the page has been deleted).
  discard() {
    this.suspend()
    live.delete(this)
    this.discarded = true
    this.wantCommit = false
    this.pendingDelete = null
    this.frozen = undefined
    this.forgetLocal()
  }

  // --- conflict resolution ---
  // `base`: the file the person's text was on, when the conflict is with a newer file.
  private raise(info: ConflictInfo, base?: Page) {
    // The answer to the question stores a draft, not the version that was asked for.
    if (this.retryCommit) this.giveUpVersion()
    this.conflict = info
    this.conflictBase = base
    this.clearTimer()
    this.recovered()
    // The person's text is not on the server in a form that survives the choice
    // (the other side may replace or delete the draft that holds it), so while
    // the conflict is open it counts as unsaved and the browser keeps it.
    if (this.editSeq <= this.storedSeq) this.editSeq = this.storedSeq + 1
    this.persistNow()
    this.set('conflict')
    // After the page is left nobody is listening: the draft stays, and the
    // conflict is raised again when the page is opened next.
    if (!this.detached) this.opts.onConflict?.(info)
  }

  // The page opened with a stale server draft, or with a local draft that
  // disagrees with the server's: start in the conflict state. `unsaved` says
  // whether `info.mine` exists only in this browser.
  enterConflict(info: ConflictInfo, unsaved: boolean) {
    this.editSeq = Math.max(this.editSeq, unsaved ? 1 : 0)
    // From the GET the opener read; the dialog shows it, and the person chooses.
    this.file = info.kind === 'file' ? info.theirs : (info.after ?? this.file)
    if (info.kind === 'draft' && info.draft) {
      this.serverDraft = info.draft
      this.stale = !!info.after
    }
    this.raise(info)
  }

  // The person had both sides in front of them: whichever they chose, what they go on with comes after both.
  private chosen(info: ConflictInfo | null) {
    this.marks = mergeMarks(
      this.marks,
      markOfVersion(info?.draft?.version),
      markOfVersion(info?.theirs.committed?.version),
    )
  }

  // Keep the person's text: store it again on top of the file as it is now.
  keepMine(): Promise<void> {
    this.activity++
    this.setOurs([])
    this.uncertain = false
    const info = this.conflict
    this.conflict = null
    this.chosen(info)
    if (info?.kind === 'draft') {
      if (info.draft) {
        // The draft the dialog showed; kept as the server's because the person chose to replace it.
        this.serverDraft = info.draft
        this.stale = false
        // The text now sits on the rev that draft was based on, which is the file as
        // it is. Not so when the file has still to be weighed (`after`): until the
        // person has been shown that file, their text stays on the rev it was typed on.
        if (!info.after) this.lineage = info.draft.baseRev
      }
      if (info.after) {
        // The other draft was stale as well: the text still has to be weighed
        // against the file before it can be stored.
        // The file the dialog showed.
        this.file = info.after
        this.stale = true
        this.raise({ kind: 'file', theirs: info.after, mine: info.mine, writtenAt: info.writtenAt })
        return Promise.resolve()
      }
    } else if (info?.kind === 'file') {
      // The file the dialog showed; adopted because the person chose to keep their
      // text on it. "Mine" is what the dialog showed and the editor still shows,
      // body included: `openBody` stays, so a body the person never edited is sent
      // as it is on screen, not swapped for the file's behind their back. Header
      // fields this app does not show come from the file as it is now.
      this.file = info.theirs
      this.lineage = info.theirs.rev
      this.chosenOver = info.theirs.rev
    }
    this.forceStore = true
    this.set('dirty')
    return this.flush()
  }

  // Take the other side. `show` puts it in the editor, in place of the text there. It is called before anything else
  // is asked: the next question stores the editor's text in the browser, and that must be the text just taken.
  useTheirs(show: (page: Page) => void): void {
    this.activity++
    this.setOurs([])
    this.uncertain = false
    const info = this.conflict
    this.conflict = null
    this.edits++
    this.chosen(info)
    this.clearTimer()
    this.unsentSince = undefined
    this.frozen = undefined
    this.editSeq = 0
    this.storedSeq = 0
    this.forceStore = false
    // The text it was asked for is given up.
    this.versionMade()
    this.forgetLocal()
    if (!info) {
      this.settle()
      return show(this.file)
    }
    if (info.kind === 'file') {
      // The file the dialog showed; adopted because the person took it.
      this.file = info.theirs
      this.lineage = info.theirs.rev
      this.openBody = info.theirs.body
      // The draft on the server is the person's text that they just gave up.
      if (this.serverDraft) this.pendingDelete = this.serverDraft.version
      this.set(this.pendingDelete ? 'storing' : 'saved')
      show(info.theirs)
      void this.flush()
    } else if (info.draft) {
      // The draft the dialog showed; adopted because the person took it.
      this.serverDraft = info.draft
      this.lineage = info.draft.baseRev
      // Taken: the draft is now the person's own text, so the server committing it
      // later is recognized as theirs.
      this.setOurs([oursOf(info.draft.baseRev, info.draft)])
      this.stale = false
      this.onMerged = mergedOnly(info.draft)
      this.openBody = info.draft.body
      // (A draft shown merged with that very file has nothing left to weigh.)
      if (info.after && info.draft.merged && info.draft.baseRev === info.after.rev) {
        this.file = info.after
        this.settle()
        show(info.theirs)
      } else if (info.after) {
        // Its text is now the person's; it still disagrees with the file.
        // The file the dialog showed.
        this.file = info.after
        this.stale = true
        show(info.theirs)
        this.raise({
          kind: 'file',
          theirs: info.after,
          mine: { ...fieldsOf(info.draft.meta, info.after.meta), body: info.draft.body },
        })
      } else {
        this.settle()
        show(info.theirs)
      }
    }
  }

  // The page was changed by something other than a save (a move): learn the
  // new path without touching the content the person is editing.
  adopt(moved: Page) {
    // A move does not change content, so the same rev and content is only a new
    // path. Anything else means the page was changed by someone else: that is a
    // divergence, dealt with like any other notice (shown when nothing is typed,
    // reconciled when something is), never adopted here.
    if (moved.rev === this.file.rev && sameContent(moved, this.file)) {
      this.file = { ...this.file, path: moved.path, folder: moved.folder, updated: moved.updated }
      this.notify()
      return
    }
    this.noticeExternalSave(moved.rev)
  }

  // An action of the person's own changed the header of the file on the server (the icon picker set the icon, the
  // cover picker the cover, a field of its type got another key), and the caller has made the same change to the header being edited: the new file
  // becomes the base of the text, as if it had been read with it. The body being typed stays (the action changes no
  // body); a draft the server holds is on the old file now and is replaced by the next store. Without this the next
  // save meets a newer file, and keeping one's own text there would write the old header back.
  //
  // Only when that action is all that changed since the file this text is on: the same body, the same draft on the
  // server, and a header that differs by `change` alone. Anything else is someone else's edit that this tab has not
  // seen, met like any other change made elsewhere (shown, or a conflict), never adopted here: the new rev with the old
  // text would write over it.
  //
  // A store of the person's that was out when the action landed has met the new file as a conflict already. When that
  // file differs from the one the text was on by `change` alone, the conflict is the person's own action: it is settled
  // on the new file and true is returned, for the caller to close the dialog.
  //
  // An editor that was left (detach) during a header-only save takes it in here as well (see hold): its text, captured
  // when it was left or held by the server's draft, is stored again on the new file and committed, as the leave would
  // have done after the save.
  async rebaseOnto(page: Page, change: HeaderChange): Promise<boolean> {
    if (this.inflight) await this.inflight.catch(() => {})
    if (this.discarded || this.unread || (this.closed && !this.detached)) return false
    const { draft, ...file } = page
    this.headerSaved = { ...this.headerSaved }
    for (const k of change.kind === 'keys' ? change.keys : [change.from, change.to]) this.headerSaved[k] = file.meta[k]
    // Left: the header keys the person changed in the text captured then take the save's values, as the open editor's
    // fields do (EditorSession's onPageSaved); a key changed both ways is met as a change made elsewhere.
    let frozenOthers: PageMeta | undefined
    if (this.detached && this.frozen?.others && change.kind === 'keys') {
      const others = this.frozen.others
      const before = this.file.meta
      if (change.keys.some((k) => !sameData(others[k], before[k]) && !sameData(others[k], file.meta[k]))) return false
      frozenOthers = { ...others }
      for (const k of change.keys) {
        if (file.meta[k] === undefined) delete frozenOthers[k]
        else frozenOthers[k] = file.meta[k]
      }
    }
    // The file this text goes with, as far as this controller knows.
    const before = this.conflict ? this.conflictBase : this.file
    const own = (base: Page) => base.body === file.body && headerChangedBy(base.meta, file.meta, change)
    let settled = false
    if (this.conflict) {
      const base = this.conflictBase
      // A conflict with anything else waits for the person; what it showed is looked at again once it is settled.
      if (this.conflict.kind !== 'file' || !base || this.conflict.theirs.rev !== file.rev) return false
      if (!sameServerDraft(draft, this.serverDraft) || !own(base)) return false
      this.conflict = null
      this.conflictBase = undefined
      settled = true
    } else if (file.rev === this.file.rev) {
      // The action changed nothing in this file (it did not have the key, or had that icon already).
      if (!sameServerDraft(draft, this.serverDraft)) this.noticeExternalDraft(draft?.version ?? null)
      return false
    } else if (!sameServerDraft(draft, this.serverDraft) || !own(this.file)) {
      this.noticeExternalSave(file.rev)
      return false
    }
    this.activity++
    this.file = file
    this.serverDraft = draft ? toServerDraft(draft) : null
    this.stale = !!draft?.stale
    // Text that lacks what others wrote in the file (see textBase) stays on the rev it was typed on.
    if (before && this.lineage !== before.rev) {
      this.textBase = this.basedOn(file.rev, before.meta)
      this.stale = !!draft
    } else this.lineage = file.rev
    this.setOurs(draft ? [oursOf(draft.baseRev, draft)] : [])
    this.uncertain = false
    this.announce(file.rev, this.serverDraft?.version ?? null)
    if (this.detached) {
      // Left: the editor cannot be read and markDirty sends nothing. The text captured when it was left, or else the
      // draft that holds it (with the save's keys), is stored on the new file and committed, as the leave would have.
      if (this.frozen && frozenOthers) this.frozen = { ...this.frozen, others: frozenOthers }
      if (this.hasUnsaved() || this.serverDraft) {
        if (!this.frozen && this.serverDraft) {
          this.frozen = this.draftContent(this.serverDraft, change)
          // Shown merged, it is on the file it was merged with.
          if (this.serverDraft.merged && this.serverDraft.baseRev !== file.rev) {
            this.lineage = this.serverDraft.baseRev
            this.textBase = { rev: file.rev, base: this.lineage, meta: before?.meta ?? file.meta }
          }
          // The draft's edits and no more: the editor may have had text that could not be read any more.
          this.frozenMark = markOfVersion(this.serverDraft.version)
        }
        this.forceStore = true
        this.wantCommit = true
      }
      this.settle()
      this.notify()
      if (this.holds === 0) void this.kick()
      return settled
    }
    // What is typed, and a draft on the old file, are stored again on the new one.
    if (this.hasUnsaved() || this.serverDraft) this.markDirty()
    else this.settle()
    // The page shown (its header) is the new file's, whatever the state.
    this.notify()
    if (settled) this.takeQueued()
    return settled
  }

  // The text of a server draft that was on the old file, as the editor would hold it on the current file after a
  // header-only save made `change`: the draft's header with the saved keys, and its body.
  private draftContent(d: ServerDraft, change: HeaderChange): Draft {
    const meta: PageMeta = { ...d.meta }
    if (change.kind === 'keys')
      for (const k of change.keys) {
        if (this.file.meta[k] === undefined) delete meta[k]
        else meta[k] = this.file.meta[k]
      }
    return { ...fieldsOf(meta, this.file.meta), body: d.body }
  }

  // Replace everything this controller knows with what the server has (the
  // caller shows the same in the editor).
  resetTo(page: Page) {
    this.activity++
    // The text is replaced by the server's: the browser's copy of the old one has no more to protect.
    this.clearLocal()
    this.setOurs([])
    this.uncertain = false
    this.clearTimer()
    this.recovered()
    this.unshown = undefined
    this.unsentSince = undefined
    this.frozen = undefined
    // Replaces the editor's text with this page, so what is adopted is what is shown.
    this.edits++
    this.marks = mergeMarks(this.marks, markOfVersion(page.draft?.version), markOfVersion(page.committed?.version))
    this.file = page
    this.lineage = page.draft?.baseRev ?? page.rev
    this.serverDraft = page.draft ? toServerDraft(page.draft) : null
    this.onMerged = mergedOnly(this.serverDraft)
    this.headerSaved = {}
    this.setOurs(page.draft ? [oursOf(page.draft.baseRev, page.draft)] : [])
    this.uncertain = false
    this.stale = !!page.draft?.stale
    this.openBody = (page.draft ?? page).body
    this.editSeq = 0
    this.storedSeq = 0
    this.forceStore = false
    // Nothing queued for the old state applies to this one.
    this.pendingDelete = null
    this.wantCommit = false
    this.retryCommit = false
    this.versionMade()
    this.settle()
  }

  // --- the loop ---
  private kick(): Promise<void> {
    if (this.conflict) return this.inflight ?? Promise.resolve()
    if (this.running) return this.inflight ?? Promise.resolve()
    // A save of the header alone is being made beside this editor: it lets go of the hold when it is done, and what
    // is asked is done then.
    if (this.holds > 0) return this.afterHold()
    this.running = true
    const p = this.loop()
    // A loop with nothing to do has finished by now.
    if (this.running) {
      this.inflight = p
      inflightByKey.set(keyOf(this.scope, this.file.id), p)
    }
    return p
  }

  private nextStep(): Step {
    if (this.conflict) return 'none'
    if (this.unread) return this.closed ? 'none' : 'read'
    if (this.pendingDelete) return 'delete'
    if (this.forceStore || this.hasUnsaved()) {
      // Typed while a request was out: the debounce timer stores it once the
      // person pauses. (Not in the middle of a try after a failure, whose question
      // has been answered: that goes on with the text as it is now.)
      return this.timer !== undefined && !this.trouble ? 'none' : 'store'
    }
    if (this.wantCommit && this.serverDraft && !this.stale) return 'commit'
    // Asked to commit with nothing to commit: done.
    this.wantCommit = false
    return 'none'
  }

  private async loop(): Promise<void> {
    const mine = this.file.id
    try {
      for (let guard = 0; guard < 12; guard++) {
        const step = this.nextStep()
        if (step === 'none') break
        const asks = step === 'store' && this.uncertain
        const r = await this.take(step)
        if (r === 'stop') break
        // That the server says what it holds does not mean that it stores again.
        if (!asks || !this.owes()) this.recovered()
      }
    } finally {
      this.running = false
      this.activity++
      const p = this.inflight
      this.inflight = null
      if (p && inflightByKey.get(keyOf(this.scope, mine)) === p) inflightByKey.delete(keyOf(this.scope, mine))
      this.takeQueued()
    }
  }

  private take(step: Exclude<Step, 'none'>): Promise<StepResult> {
    switch (step) {
      case 'read':
        return this.readStep()
      case 'delete':
        return this.deleteStep()
      case 'store':
        return this.storeStep()
      case 'commit':
        return this.commitStep()
    }
  }

  // The page that could not be read when it was opened. Once it is there everything follows at once, so that nothing
  // is typed in between: the text as it is now is weighed against the page as on any opening, and goes on from that.
  // Where nothing was typed that is the text this device keeps by now, which another window may have gone on with, or let
  // go: the older one on screen is not sent in its place.
  private async readStep(): Promise<StepResult> {
    const unread = this.unread!
    this.activity++
    this.set('storing')
    let page: Page
    let plan: RestorePlan
    let later = false
    try {
      const look = () => (unread.now ? unread.now() : unread.copy)
      let kept = look()
      for (let again = 2; ; again--) {
        page = await this.opts.api.getPage(this.file.id)
        if (this.closed) {
          this.settle()
          return 'stop'
        }
        const before = kept
        kept = look()
        // Changed meanwhile: the page may have been as well (that window has sent it, say).
        if (this.edits > 0 || again === 0 || kept?.token === before?.token) break
      }
      if (this.untouched() && !kept)
        plan = { kind: 'file', dropLocal: true, seed: { lineage: page.rev, ours: [], marks: [] } }
      else if (this.edits === 0) {
        later = kept !== null && kept.token !== unread.copy.token
        plan = unread.plan(page, kept ?? unread.copy, kept === null)
        // The server has it merged with what others wrote: that is shown, as what is typed next is stored on it.
        later ||= plan.kind === 'server' && !!page.draft?.merged
        if (kept) {
          // (Of a page only looked at, another window's: from here on it is this one's to send.)
          this.editSeq = Math.max(this.editSeq, 1)
          this.draftToken = kept.token
          this.marks = parseMark(kept.mark)
        }
      } else {
        const now = this.opts.readDraft?.() ?? { fields: this.opts.read() }
        plan = unread.plan(page, { ...this.content(now), v: 1, id: unread.copy.id }, false)
      }
    } catch (e) {
      const refused = this.untouched() && e instanceof Error && !this.worthTrying(e)
      this.fail(e)
      if (refused && !this.closed) unread.onRefused?.()
      return 'stop'
    }
    this.unread = null
    this.unsentSince = undefined
    if ('dropLocal' in plan && plan.dropLocal) {
      // The server has it, or a text that comes after it.
      this.resetTo(page)
      unread.onRead?.(page, plan, later)
      this.opts.onExternalChange?.(page)
      return 'ok'
    }
    const { draft, ...file } = page
    this.file = file
    this.serverDraft = draft ? toServerDraft(draft) : null
    this.stale = !!draft?.stale
    this.openBody = (draft ?? page).body
    this.lineage = plan.seed.lineage
    this.ours = [...plan.seed.ours]
    this.textBase = plan.seed.textBase
    if (this.textBase && draft?.merged) this.stale = true
    else this.onMerged = mergedOnly(this.serverDraft)
    // From here on it is a text of this editor's.
    if (this.edits === 0) this.edits++
    this.marks = mergeMarks(this.marks, plan.seed.marks)
    unread.onRead?.(page, plan, later)
    if (plan.kind === 'conflict') this.enterConflict(plan.info, plan.unsaved)
    else if (plan.kind === 'server') {
      this.markStored(this.editSeq, 'draft')
      this.settle()
    } else this.persistNow()
    this.notify()
    return 'ok'
  }

  private normalize(body: string): string {
    let v = this.normalized.get(body)
    if (v === undefined) v = this.opts.normalizeBody ? this.opts.normalizeBody(body) : body
    this.keepNormal(body, v)
    return v
  }
  // The four used last. Every store asks for the file's body, so that one stays however many drafts come and go: on a
  // large page reading it in again holds up the typing.
  private keepNormal(body: string, normal: string) {
    this.normalized.delete(body)
    this.normalized.set(body, normal)
    if (this.normalized.size > 4) this.normalized.delete(this.normalized.keys().next().value!)
  }

  // The typed content, with an unedited body filled in.
  private readContent(): Draft {
    return this.filled(this.frozen ?? this.opts.read())
  }
  private filled(d: Draft): Draft {
    return d.body === undefined ? { ...d, body: this.openBody } : d
  }

  private async deleteStep(): Promise<StepResult> {
    this.activity++
    this.set('storing')
    const version = this.pendingDelete ?? ''
    try {
      await this.opts.api.deleteDraft(this.file.id, version, this.file.rev)
    } catch (e) {
      if (isConflict(e) && e.draft !== undefined && e.current) {
        this.pendingDelete = null
        return this.diverged({ file: e.current, draft: e.draft }, this.editSeq, true)
      }
      this.lostDelete = version
      this.fail(e)
      return 'stop'
    }
    // 204 to a delete that named the version and the rev: the server checked it was
    // that draft and that the file is still the one this controller knows.
    if (this.serverDraft?.version === version) {
      this.serverDraft = null
      this.stale = false
    }
    this.pendingDelete = null
    if (!this.serverDraft) this.opts.onDropped?.(this.file)
    this.announce(this.file.rev, this.serverDraft?.version ?? null)
    this.settle()
    return 'ok'
  }

  // The server confirmed holding the content as of edit `seq` (as a draft, or
  // because it equals the file).
  // `where` is what holds the text now. In the file, the browser's copy has done
  // its job and goes. In a draft the server confirmed, the copy is no longer what
  // protects the text (the server does not drop a draft on its own, see
  // `refresh`); it is rewritten marked `confirmed` with the draft's version, which
  // makes it inert when the page is opened again (no old text coming back as a
  // question after the page was edited elsewhere) and leaves something to offer
  // back should the page itself be deleted on another device.
  private markStored(seq: number, where: 'file' | 'draft') {
    this.storedSeq = Math.max(this.storedSeq, seq)
    this.forceStore = false
    // The text is in the file and nothing of ours is outstanding: nothing is left to recognize.
    if (where === 'file' && !this.uncertain) this.setOurs([])
    if (this.editSeq === seq) {
      this.frozen = undefined
      if (where === 'file') this.clearLocal()
      else {
        // Unless another tab has written a copy of its own under the same key: then the one of this text, which that
        // tab put aside, goes.
        const stored = this.opts.drafts?.tokenOf()
        if (stored == null || stored === this.draftToken || stored === this.olderToken) this.persistNow(true)
        else this.clearLocal()
      }
    } else if (!this.detached) {
      // More was typed meanwhile: the local draft is rewritten on top of what
      // the server has now.
      this.persistNow()
    } else if (this.draftToken !== undefined) {
      // Left the page with more queued: the editor cannot be read any more, but
      // the stored draft has all of it. Point it at what the server has now, so
      // that if the next request fails it is not mistaken for a conflict with
      // our own store.
      this.rebaseLocal()
    }
  }

  private setOurs(list: Ours[]) {
    this.ours = list
    this.oursFull = false
  }
  // What counts as ours: all of it, or nothing once the cap was reached.
  private knownOurs(): Ours[] {
    return this.oursFull ? [] : this.ours
  }

  // Remember a draft we are about to send: if its answer is lost it may still
  // have landed, and a later observation of it is recognized by its content.
  private remember(c: { baseRev: string; meta: PageMeta; body: string }) {
    // Each distinct content once (the same text stored again is one entry), newest last.
    const entry = oursOf(c.baseRev, c)
    if (this.ours.some((o) => o.baseRev === entry.baseRev && o.digest === entry.digest)) return
    if (this.ours.length >= OURS_CAP) this.oursFull = true
    else this.ours.push(entry)
  }

  // The local draft learns what is about to be sent, before it goes: a tab closed
  // while the request is out leaves a record that recognizes the draft that may
  // have landed.
  private syncSent() {
    if (this.draftToken === undefined) return
    try {
      this.rebaseLocal()
    } catch {
      // see persistNow
    }
  }

  // Adopt a new file rev: our own older text was committed (or the file moved
  // and the decision said so). What we sent on the old rev is forgotten.
  private adoptFile(file: Page) {
    const { draft: _draft, ...bare } = file
    void _draft
    // Only reached through `reconcile` (the file is our own text, committed).
    this.file = bare
    this.lineage = bare.rev
    this.setOurs([])
    this.openBody = bare.body
    this.opts.onCommitted?.(bare)
    this.announce(bare.rev, null)
  }

  // THE place where a divergence is dealt with: `server` is what the server
  // showed (a 409 body, or a GET); the rules are in reconcile.ts. `emptied`: it
  // refused to delete a draft, which is asked for when the text is the file: what
  // is there now was typed on that file since.
  private diverged(server: { file: Page; draft: PageDraft | null }, seq: number, emptied = false): StepResult {
    const lost = this.lostMark()
    this.uncertain = false
    if (!this.detached) this.persistNow()
    const { draft: _d, committed: swept, ...file } = server.file
    void _d
    let mine: Draft
    try {
      mine = this.readContent()
    } catch (e) {
      this.fail(e)
      return 'stop'
    }
    const dv = server.draft
    const norm = (p: Page) => () => this.normalize(p.body)
    const equalsFile = buildSave(file, mine, norm(file)) === null
    const equalsDraft = dv ? buildSave(draftAsPage(file, dv), mine, () => this.normalize(dv.body)) === null : false
    const undone =
      file.rev !== this.file.rev &&
      this.lineage === this.file.rev &&
      (emptied || buildSave(this.file, mine, norm(this.file)) === null)
    const d = reconcile(
      {
        fileRev: this.file.rev,
        ours: this.knownOurs(),
        // (Of a draft whose text is not known nothing can go on.)
        draftVersion: this.wentOnFrom() ? this.serverDraft!.version : null,
        heldVersion: this.heldVersion(),
        lost,
        chosen: this.chosenOver === file.rev,
        mark: this.frozen ? this.frozenMark : this.mark(),
        textBase: this.typedOn()?.base,
      },
      { file, draft: dv, committed: swept },
      { equalsFile, equalsDraft, undone },
    )
    switch (d.kind) {
      case 'behind':
        // A store of ours that was never answered landed, and others saved the page meanwhile (or the text was taken
        // back to the file it was typed on, while they did). The text on screen has nothing of theirs: it is stored on
        // the rev it was typed on, and merged there.
        this.textBase = this.basedOn(file.rev, this.file.meta)
        this.file = file
        this.serverDraft = toServerDraft(dv!)
        this.stale = true
        this.forceStore = true
        return 'ok'
      case 'conflict-draft':
        // `reconcile` decided; every assignment in this method follows its answer.
        this.file = file
        this.raise(draftConflict(file, dv!, mine, d.afterFile))
        return 'stop'
      case 'conflict-file': {
        const base = this.file
        this.file = file
        this.setOurs([])
        this.serverDraft = dv ? toServerDraft(dv) : null
        this.stale = !!dv
        if (this.wantCommit) this.giveUpVersion()
        this.wantCommit = false
        this.raise({ kind: 'file', theirs: swept ? { ...file, committed: swept } : file, mine }, base)
        return 'stop'
      }
      case 'committed':
        // The server applied our last stored draft on its own. Treated as the
        // answer to a commit of ours: text typed since goes out on `textRev`.
        // (Others may have saved the page since: the file is then not what we saved.)
        this.committed(
          { ...file, textRev: d.textRev, ...(swept?.merged ? { merged: true, ...toldBy(swept) } : {}) },
          swept ? [swept.rev] : [],
        )
        return 'ok'
      case 'holds':
        if (d.adoptFile) this.adoptFile(file)
        else this.file = file
        this.serverDraft = d.where === 'draft' && dv ? toServerDraft(dv) : null
        this.stale = false
        this.wantCommit &&= d.where === 'draft' || this.askedAt > seq
        // Observed: what is still ours is the draft there, if any.
        this.setOurs(dv && d.where === 'draft' ? [oursOf(dv.baseRev, dv)] : [])
        this.markStored(seq, d.where)
        this.settle()
        return 'ok'
      case 'proceed':
        if (d.adoptFile) this.adoptFile(file)
        else this.file = file
        this.serverDraft = dv ? toServerDraft(dv) : null
        this.stale = !!dv?.stale
        // Observed: what is still ours is the draft there, if any.
        this.setOurs(dv ? [oursOf(dv.baseRev, dv)] : [])
        if (d.then === 'delete') this.pendingDelete = dv ? dv.version : null
        else this.forceStore = true
        return 'ok'
    }
  }

  private async storeStep(): Promise<StepResult> {
    this.activity++
    const seq = this.editSeq
    // What is typed from here on waits for the next store. (Whatever becomes of this one: one that fails is tried
    // again after a pause or the longest wait, not at the next keystroke.)
    this.unsentSince = undefined
    const keepalive = this.keepaliveOnce
    this.keepaliveOnce = false
    let content: Draft
    let input: SavePageInput | null
    let sameAsFile: boolean
    // A store that was sent and never answered: before anything else, find out what
    // the server holds. (Offline the question fails too, so nothing new is sent.)
    if (this.uncertain) {
      this.set('storing')
      return this.observe(seq)
    }
    const prev = this.serverDraft?.version ?? ''
    const started = this.clock()
    // The body is the editor's own writing: not one nobody edited, nor one typed as Markdown.
    let written: boolean
    let mark: Mark
    try {
      const typed = this.frozen ?? this.opts.read()
      written = !this.frozen && typed.body !== undefined && !typed.bodyTyped
      content = this.filled(typed)
      mark = this.frozen ? this.frozenMark : this.mark()
      // What the server shows: its draft when it has a usable one, else the file.
      // Typed on top of a commit that the server rewrote or merged: based on the rev the
      // sent text stood for, so the server does the same with this text (docs/api.md).
      const tb = this.typedOn()
      const base = tb ? { ...this.file, rev: tb.base, meta: tb.meta } : this.file
      const shown = this.serverDraft && !this.stale ? draftAsPage(this.file, this.serverDraft) : base
      // (Also when the file it is in is not known here yet.)
      const own = { ...content, ...ownOthers(content.others, this.headerSaved, base.meta) }
      input = buildSave(shown, own, () => this.normalize(shown.body))
      // (Nothing but what others changed in the header: still another text than the file's.)
      if (tb && shown === base) input ??= { baseRev: base.rev, meta: base.meta, body: base.body }
      sameAsFile = buildSave(this.file, content, () => this.normalize(this.file.body)) === null
    } catch (e) {
      // The editor document had no Markdown form, or the editor is gone.
      this.fail(e)
      return 'stop'
    }

    if (sameAsFile) {
      // The text is the file's own. A draft on the server would only get
      // committed over it, so it goes (by version). A store we never heard back
      // about may have landed, so with one unanswered "equal to the file" proves
      // nothing: ask the server what it has.
      if (this.serverDraft) {
        this.pendingDelete = this.serverDraft.version
        const before = this.file.rev
        const r = await this.deleteStep()
        // Saved only if the delete itself was answered: a refusal went through
        // `diverged`, which has marked what it proved.
        if (r === 'ok' && !this.serverDraft && !this.pendingDelete && this.file.rev === before && !this.forceStore) {
          this.markStored(seq, 'file')
          this.settle()
        }
        return r
      }
      this.markStored(seq, 'file')
      this.settle()
      return 'ok'
    }
    if (!input) {
      // Equal to the draft the server holds, as far as we know. A store that was
      // never answered may have replaced it since: ask before claiming anything.
      this.markStored(seq, 'draft')
      this.settle()
      return 'ok'
    }

    this.set('storing')
    let receipt: DraftReceipt
    const sent = { baseRev: input.baseRev, meta: input.meta, body: input.body }
    this.remember(sent)
    // The browser's copy is on disk, with what is about to be sent, before the
    // request leaves: if the tab dies while it is out, the next visit has the text
    // and recognizes the draft that may have landed.
    if (!this.detached) this.persistNow()
    this.syncSent()
    this.sentHeaders.push({ mark: formatMark(mark), meta: sent.meta })
    if (this.sentHeaders.length > SENT_HEADERS) this.sentHeaders.shift()
    this.uncertain = true
    this.pageWork = this.clock() - started
    try {
      receipt = await this.opts.api.putDraft(
        this.file.id,
        { ...input, prev, mark: formatMark(mark), ...(this.chosenOver === input.baseRev ? { chosen: true } : {}) },
        { keepalive },
      )
    } catch (e) {
      if (isConflict(e) && e.draft !== undefined && e.current)
        return this.diverged({ file: e.current, draft: e.draft }, seq)
      this.fail(e)
      return 'stop'
    }
    this.uncertain = false
    const answered = this.clock()
    this.opts.onStored?.(this.file.id, { meta: sent.meta, body: sent.body })
    const stored: ServerDraft = { version: receipt.version, ...sent, updated: receipt.updated }
    if (!receipt.stale) {
      // 200: the server checked `prev` was its draft and the file was still at baseRev.
      this.serverDraft = stored
      this.stale = false
      this.chosenOver = null
      // Answered, with `prev` checked: every earlier store was replaced by this one, so only
      // this one can still be committed behind our back. The list stays short.
      this.setOurs([oursOf(sent.baseRev, sent)])
      this.syncSent()
      // The next text is compared with this one: what the editor wrote is what it would write for it, so the draft is
      // not read in and written out again for that. (Were it ever not so, the cost is one store too many.)
      if (written && sent.body === content.body) this.keepNormal(sent.body, sent.body)
      this.markStored(seq, 'draft')
      this.pageWork += this.clock() - answered
      this.announce(this.file.rev, stored.version)
      this.settle()
      return 'ok'
    }
    // Stale: the file is no longer at the rev we built on. See what it is.
    // Stored but stale: the server keeps it; `observe` reconciles the file next.
    this.serverDraft = stored
    this.stale = true
    return this.observe(seq)
  }

  // The rev the text is on, while that is not the file's (see textBase).
  private typedOn() {
    const tb = this.textBase
    return tb && tb.rev === this.file.rev && tb.base === this.lineage && tb.base !== tb.rev ? tb : undefined
  }

  // The text the one on screen goes on from once the server has saved the draft this controller has as its own: its
  // header, and its rev when that is not the rev of what was stored. Null when that text is not known.
  private wentOnFrom(): { textRev?: string; meta: PageMeta } | null {
    const d = this.serverDraft
    if (!d) return null
    // On a draft that was put on screen merged, it is on that and not on what was stored.
    if (this.onMerged?.version === d.version) return this.onMerged
    // (A version ends with the mark it was stored with.)
    const sent = this.sentHeaders.findLast((s) => d.version.endsWith(`.${s.mark}`))
    if (sent) return { meta: sent.meta }
    // Stored before the page was opened again, and shown merged since: what was stored is not known.
    return d.merged ? null : { meta: d.meta }
  }

  // The text stays on the rev it was typed on, while the file is at `rev`. `meta`: the header of the file it went
  // with so far, which is the one it was typed on unless it was behind already.
  private basedOn(rev: string, meta: PageMeta): TextBase {
    return this.textBase?.base === this.lineage ? { ...this.textBase, rev } : { rev, base: this.lineage, meta }
  }

  // Ask the server what it has and let the one decision deal with it.
  private async observe(seq: number): Promise<StepResult> {
    let page: Page
    try {
      page = await this.opts.api.getPage(this.file.id)
    } catch (e) {
      this.fail(e)
      return 'stop'
    }
    return this.diverged({ file: page, draft: page.draft ?? null }, seq)
  }

  private async commitStep(): Promise<StepResult> {
    this.activity++
    this.set('committing')
    const version = this.serverDraft?.version ?? ''
    let page: Page
    try {
      page = await this.opts.api.commit(this.file.id, version)
    } catch (e) {
      if (isConflict(e) && e.current && e.draft !== undefined)
        return this.diverged({ file: e.current, draft: e.draft }, this.editSeq)
      this.fail(e, true)
      return 'stop'
    }
    this.committed(page)
    return 'ok'
  }

  // The file now has our draft's content, as `page`: the server committed the
  // version we named. `own`: the versions that are known to be this save.
  private committed(page: Page, own = [page.rev]) {
    // 200 to a commit that named the version: the server checked it was that draft.
    const { textRev: sent, merged, mergedBy, mergedMore, mergedSelf, mergedAt: _mergedAt, ...file } = page
    void _mergedAt
    const from = this.wentOnFrom()
    const textRev = from?.textRev ?? sent ?? page.rev
    // The server rewrote links in what we sent (a page they name moved), or merged it with
    // what others saved: the file is not the text in the editor plus nothing.
    const rewritten = textRev !== page.rev
    const typing = this.hasUnsaved()
    const { unshown } = this
    // Somebody saved after this save: in none of the answers. (Also when the server had nothing to merge with it.)
    const others = own.length > 0 && !own.includes(page.rev)
    const merge =
      merged || unshown || others
        ? {
            by: toldByAll([
              ...(unshown ? [unshown.by] : []),
              ...(merged ? [toldBy({ mergedBy, mergedMore, mergedSelf })] : []),
              ...(others ? [undefined] : []),
            ]),
          }
        : undefined
    this.unshown = typing ? merge : undefined
    this.file = file
    this.textBase = undefined
    this.lineage = page.rev
    this.setOurs([])
    this.serverDraft = null
    this.stale = false
    if (this.askedAt > this.storedSeq) {
      // Asked for again for what was typed since: that one is still to come, or still not made.
      if (this.retryCommit) this.wantCommit = true
    } else {
      this.wantCommit = false
      this.versionMade()
    }
    this.retryCommit = false
    if (rewritten && typing) {
      // The text typed while the commit was out is on top of what was sent, not of
      // the rewritten file: it is based on `textRev`, and the server makes the rewrite
      // again when it is stored. The editor still shows the old text, so a body
      // nobody edited still stands for that (`openBody` stays).
      this.textBase = { rev: page.rev, base: textRev, meta: from?.meta ?? page.meta }
      this.lineage = textRev
      // So that the browser's copy, if the tab closes before the next store, is
      // restored on textRev and not met as a change made elsewhere.
      this.setOurs([{ ...oursOf(textRev, file), onto: page.rev, ...(merged ? { merged } : {}) }])
    } else {
      this.openBody = page.body
      this.headerSaved = {}
    }
    // Text typed while the commit was out is not in the file. Its local draft
    // is rewritten on top of the new rev, and the loop stores it next.
    if (typing) {
      if (!this.detached) this.persistNow()
      else this.rebaseLocal()
    } else this.clearLocal()
    this.opts.onCommitted?.(file)
    this.announce(page.rev, null)
    this.settle()
    // Nothing typed: the editor takes the file as the server wrote it, so the old
    // link is not sent back by the next edit.
    if (rewritten && !typing && !this.detached) {
      this.opts.onExternalChange?.(merged ? { ...file, merged } : file)
      if (merge) this.opts.onMerge?.(merge.by)
    }
  }
}

// Two drafts of the same page: the text in hand and the one on the server. When
// the server's is itself stale, the file is weighed against the winner after.
const draftConflict = (file: Page, other: PageDraft, mine: Draft, afterFile = other.stale): ConflictInfo => ({
  kind: 'draft',
  theirs: draftAsPage(file, other),
  mine,
  draft: toServerDraft(other),
  fileMeta: file.meta,
  ...(afterFile ? { after: file } : {}),
})
const toServerDraft = (d: PageDraft): ServerDraft => ({
  version: d.version,
  baseRev: d.baseRev,
  meta: d.meta,
  body: d.body,
  updated: d.updated,
  ...(d.merged ? { merged: d.merged, textRev: d.textRev } : {}),
})
const mergedOnly = (d: ServerDraft | null) => (d?.merged ? d : null)
const sameServerDraft = (a: PageDraft | undefined, b: ServerDraft | null) =>
  (a?.version ?? null) === (b?.version ?? null)
