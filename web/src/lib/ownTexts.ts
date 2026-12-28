// A list of the pages of a kept space, as the device gives it, with what the person wrote on this device since
// (docs/design/milestones/server-spaces-offline.md §4.3). The device has the files; a text that was written online is a
// draft on the server for a while, and a page made just before the connection went may not be on the device yet. The texts
// kept here (editor/draftStore) say what such a page is called now, and that it is there. The server does the same for the
// lists it gives.

import type { ListParams, Page, PageList, PageMeta, PageSummary } from '@/api/types'
import { cutLabel } from '@/api/pageLabel'
import {
  clearDraftIf,
  draftRef,
  earlierOf,
  filedAs,
  isFiled,
  loadDraft,
  saveDraft,
  sharedPageOf,
  storedDraftsOf,
  type StoredDraft,
} from '@/editor/draftStore'
import { contentDigest } from '@/editor/reconcile'
import { fieldsOf, othersOf } from '@/editor/saveController'
import { wordsIn } from '@/editor/unsentOf'
import type { DocJSON } from '@/markdown'
import { noteServerDraft, syncedAt } from './deviceSides'
import type { Said } from './answerChanges'
import {
  allChanges,
  changesAfter,
  COMMITTED,
  inFolder,
  into,
  isUnder,
  placeOf,
  sinceOf,
  type Change,
} from './sinceDevice'

// At most so many pages are looked for that the list does not have.
const MOST = 20

interface Of {
  space: string
  params: ListParams
  who: string
  tenant: string | null
}

const pageOf = (d: StoredDraft) => decodeURIComponent(d.id.split('/')[2])
function textsOf({ space, who }: Pick<Of, 'space' | 'who'>): Map<string, StoredDraft> {
  const out = new Map<string, StoredDraft>()
  for (const d of storedDraftsOf(who)) {
    const parts = d.id.split('/')
    // (One typed on the device's page is the device's.)
    if (d.device || parts.length !== 3 || parts[1] !== encodeURIComponent(space) || sharedPageOf(pageOf(d))) continue
    out.set(pageOf(d), d)
  }
  return out
}

/**
 * Whether a text kept here is still what the page says, of which the device has `page`: that is the file the text was
 * written on, or one made of it, or one before (a copy fetched just after a save has the file as it was, until the server
 * commits), or the device was not with the server since (`synced`: when it last was). Otherwise it has a newer file.
 */
export const goesOn = (d: StoredDraft, page: Page, synced: number): boolean =>
  d.confirmed === undefined ||
  d.savedAt >= synced ||
  page.rev === d.baseRev ||
  (d.before?.includes(page.rev) ?? false) ||
  (d.sent ?? []).some((s) => s.onto === page.rev || s.digest === contentDigest(page))

// Whether a page the device does not have was deleted: it was with the server since, and the page is not a new one the
// server had not committed by then.
const isGone = (d: StoredDraft, synced: number) => synced > Math.max(d.savedAt, d.made ? d.made.at + COMMITTED : 0)

// The first words of the text; undefined where it has none of its own.
function wordsOf(d: StoredDraft): string | undefined {
  if (d.bodyText !== undefined) return cutLabel(d.bodyText.split('\n').find((line) => line.trim()) ?? '')
  if (!d.bodyJson) return undefined
  for (const block of (d.bodyJson.content ?? []) as DocJSON[]) {
    const words = wordsIn(block).trim()
    if (words) return cutLabel(words)
  }
  return ''
}

const later = (a: string, ms: number) => (Date.parse(a) >= ms ? a : new Date(ms).toISOString())
function named(item: PageSummary, d: StoredDraft): PageSummary {
  const { title: _title, subtitle: _subtitle, ...rest } = item
  void [_title, _subtitle]
  const title = d.fields.title.trim()
  const subtitle = d.fields.subtitle.trim()
  // Without a title, and with a text that was not touched, it is called by that text.
  const label = title || (wordsOf(d) ?? (item.untitled ? item.label : ''))
  return {
    ...rest,
    ...(title ? { title } : {}),
    ...(subtitle ? { subtitle } : {}),
    label,
    untitled: !title,
    source: d.fields.source,
    tags: d.fields.tags,
    updated: later(item.updated, d.savedAt),
  }
}
const summaryOf = (page: Page): PageSummary => ({
  id: page.id,
  path: page.path,
  folder: page.folder,
  label: '',
  untitled: true,
  source: [],
  updated: page.updated,
  ...(page.effectiveType ? { effectiveType: page.effectiveType } : {}),
})

// What a page is called that no text here names.
const labelOf = (page: Page): Partial<PageSummary> => {
  const f = fieldsOf(page.meta)
  const title = f.title.trim()
  const words = cutLabel(page.body.split('\n').find((line) => line.trim()) ?? '')
  return { ...(title ? { title } : {}), label: title || words, untitled: !title, source: f.source, tags: f.tags }
}

export const isPlain = (p: ListParams) =>
  !p.q &&
  !p.tag?.length &&
  !p.filter?.length &&
  !p.props &&
  !p.body &&
  !p.cursor &&
  !p.view &&
  !p.updatedFrom &&
  !p.updatedTo &&
  !p.createdFrom &&
  !p.createdTo
export const isIn = (p: ListParams, folder: string) => {
  const of = p.folder ?? ''
  return folder === of || (!!p.recursive && (of === '' || folder.startsWith(`${of}/`)))
}

export async function withOwnTexts(list: PageList, of: Of): Promise<PageList> {
  const { space, params, tenant } = of
  const texts = textsOf(of)
  const [{ copiedPage, copiedPages, copyOf }, { keptPage }] = await Promise.all([
    import('./deviceCopies'),
    import('./lastAnswers'),
  ])
  const synced = copyOf(space)?.synced ?? 0
  const since = sinceOf(of.who, space, synced)
  if (texts.size === 0 && since.length === 0) return list
  const byTime = !params.sort || params.sort === '-updated'
  const rename = async (items: PageSummary[] = []) =>
    Promise.all(
      items.map(async (item) => {
        const d = texts.get(item.id)
        if (!d) return item
        const page = d.confirmed === undefined ? null : await copiedPage(space, item.id)
        return page && !goesOn(d, page, synced) ? item : named(item, d)
      }),
    )
  // Where they are by now: not the deleted ones, and none that left the folder.
  const placed = (items: PageSummary[]) =>
    items.flatMap((item) => {
      const folder = placeOf(since, item.id, item.folder)
      if (folder === null) return []
      if (folder !== item.folder && params.folder !== undefined && !isIn(params, folder)) return []
      return [inFolder(item, folder)]
    })
  const items = placed(await rename(list.items))
  if (list.pinned) list.pinned = placed(await rename(list.pinned))
  if (isPlain(params)) {
    const there = new Set([...items, ...(list.pinned ?? [])].map((x) => x.id))
    const come: PageSummary[] = []
    for (const c of params.folder ? since.filter((x) => !x.here) : []) {
      if ('moved' in c && isIn(params, c.to))
        for (const id of c.moved.slice(0, MOST)) {
          const page = there.has(id) ? null : await copiedPage(space, id)
          if (page) come.push({ ...summaryOf(page), ...labelOf(page) })
        }
      else if ('from' in c) {
        const at = params.folder!
        if (isUnder(at, c.to)) come.push(...(await copiedPages(space, into(at, c.to, c.from), !!params.recursive)))
        else if (params.recursive && isUnder(c.to, at)) come.push(...(await copiedPages(space, c.from, true)))
      }
    }
    for (const item of placed(await rename(come)))
      if (!there.has(item.id) && isIn(params, item.folder)) {
        there.add(item.id)
        items.push(item)
      }
    const oldest = list.next ? Date.parse(items.at(-1)?.updated ?? '') || 0 : 0
    const missing = [...texts]
      .filter(([id, d]) => !there.has(id) && (!byTime || d.savedAt >= oldest))
      .sort(([, a], [, b]) => b.savedAt - a.savedAt)
      .slice(0, MOST)
    for (const [id, d] of missing) {
      const page = await copiedPage(space, id)
      // One the device has is on another part of the list, unless it is newer by its text.
      if (page) {
        const folder = placeOf(since, id, page.folder)
        if (byTime && list.next && folder !== null && isIn(params, folder) && goesOn(d, page, synced))
          items.push(named(inFolder(summaryOf(page), folder), d))
        continue
      }
      if (isGone(d, synced)) continue
      const seen = await keptPage(tenant ?? '', space, id)
      const folder = seen
        ? seen.folder
        : d.made
          ? placeOf(changesAfter(of.who, space, d.made.at), id, d.made.folder)
          : placeOf(since, id, '')
      if (folder !== null && isIn(params, folder))
        items.push(named(inFolder(summaryOf(seen?.page ?? unknown(id)), folder), d))
    }
  }
  if (byTime) items.sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated))
  // (The same object: api/client knows whose answer it is.)
  list.items = items
  return list
}
const unknown = (id: string): Page => ({ id, path: '', folder: '', rev: '', updated: '', meta: {}, body: '' }) as Page

// --- the last answers of the server (lib/lastAnswers) ---------------------------------------------

// Whether a text says more than an answer that came at `at`: the server has not had it, or had it later.
const isNewer = (d: StoredDraft, at: number) => d.confirmed === undefined || d.savedAt > at

/**
 * The first part of a list as the server gave it at `at`, with what the person wrote on this device since. `seen`: what the
 * newest list here that has a page says of it.
 */
export function withWritten(
  list: PageList,
  of: Omit<Of, 'tenant'> & {
    at: number
    limit?: number
    seen: (id: string) => Said | undefined
  },
): PageList {
  const { params, at, limit, who, space } = of
  const texts = textsOf(of)
  for (const [id, d] of texts) if (!isNewer(d, at)) texts.delete(id)
  if (texts.size === 0) return list
  const rename = (items: PageSummary[]) =>
    items.map((item) => {
      const d = texts.get(item.id)
      return d ? named(item, d) : item
    })
  const items = rename(list.items)
  const pinned = list.pinned && rename(list.pinned)
  if (!params.sort || params.sort === '-updated') {
    if (isPlain(params)) {
      const changes = allChanges(who, space)
      const there = new Set([...items, ...(pinned ?? [])].map((x) => x.id))
      // One made here that no list has yet, or that is further down. (Where another is, only a list of all does not ask.)
      for (const [id, d] of texts) {
        const { made } = d
        const known = of.seen(id)
        const first = made ?? (params.recursive && !params.folder ? { folder: '', at: 0 } : null)
        const from = first && known && known.at >= (made?.at ?? 0) ? { folder: known.item.folder, at: known.at } : first
        const placeAt = (until: number) =>
          from &&
          placeOf(
            changes.filter((c) => c.at > from.at && c.at <= until),
            id,
            from.folder,
          )
        let folder = placeAt(Infinity)
        // Of a deleted page a text the server does not have is shown all the same. One it took after that says that the
        // page is back.
        if (from && folder === null && (d.confirmed === undefined || placeAt(d.savedAt) === null)) folder = from.folder
        if (!there.has(id) && d.savedAt > at && folder !== null && isIn(params, folder))
          items.push(named(inFolder(summaryOf(unknown(id)), folder), d))
      }
    }
    items.sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated))
  }
  return { ...list, items: limit ? items.slice(0, limit) : items, ...(pinned ? { pinned } : {}) }
}

/**
 * A page as the server gave it at `at`, or as the person wrote it on this device since, where the server has that. (What it
 * does not have opens to be written on: components/editor/unreadPage.)
 */
export async function asWritten(
  who: string,
  space: string,
  seen: { page: Page; at: number },
): Promise<{ page: Page; at: number }> {
  const d = loadDraft(draftRef(who, space, seen.page.id))
  if (!d || d.device || d.confirmed === undefined || d.savedAt <= seen.at) return seen
  const was = seen.page.draft ?? seen.page
  let body = d.bodyText ?? (d.bodyJson ? undefined : d.under)
  try {
    if (body === undefined && d.bodyJson) body = (await import('@/markdown')).docToMarkdown(d.bodyJson)
  } catch {
    // One this version cannot read.
    return seen
  }
  // Its title alone was written: the text is the one it stood over.
  if (body === undefined && (seen.page.draft?.baseRev ?? seen.page.rev) !== d.baseRev) return seen
  const { draft: _draft, ...page } = seen.page
  void _draft
  const { title, subtitle, source, tags, others } = d.fields
  const meta: PageMeta = {
    ...(others ?? d.header ?? othersOf(was.meta)),
    id: page.id,
    ...(title ? { title } : {}),
    ...(subtitle ? { subtitle } : {}),
    ...(source.length ? { source } : {}),
    ...(tags.length ? { tags } : {}),
  }
  const written = { ...page, rev: d.baseRev, updated: later(page.updated, d.savedAt), meta, body: body ?? was.body }
  return { page: written, at: d.savedAt }
}

// --- pages the server has, and the device not yet -----------------------------------------------

/**
 * The server answered a write of this window with the page as it is now. The device fetches it some seconds later: until
 * then the page is kept here, as a text that the server has. (Not where a text of the page is kept already.) `base`: the file it was
 * made of, none for a new page. `synced`: the device keeps the space, and what it has fetched goes here (dropFiled); of another
 * space the last few stay, for the lists that were read before them.
 */
export function noteFiled(who: string, space: string, page: Page, base?: string | null, synced = true): void {
  const ref = draftRef(who, space, page.id)
  const there = loadDraft(ref)
  if (there && !isFiled(there)) return
  const { id: _id, title: _title, subtitle: _subtitle, source: _source, tags: _tags, ...header } = page.meta
  void [_id, _title, _subtitle, _source, _tags]
  saveDraft(ref, {
    baseRev: page.rev,
    fields: fieldsOf(page.meta),
    header,
    ...earlierOf(ref, there, base ?? page.rev, base === null ? { at: Date.now(), folder: page.folder } : undefined),
    bodyText: page.body,
    savedAt: Date.now(),
    token: filedAs(page.rev),
    confirmed: filedAs(page.rev),
  })
  if (synced) return
  const filed = [...textsOf({ space, who }).values()].filter(isFiled).sort((a, b) => b.savedAt - a.savedAt)
  for (const d of filed.slice(MOST)) clearDraftIf(d.id, d.token)
}
/** The device was with the server: what it has by now is not kept here any more. */
export async function dropFiled(
  who: string,
  space: string,
  synced: number,
  copied: (page: string) => Promise<Page | null>,
) {
  for (const d of textsOf({ space, who }).values()) {
    if (!isFiled(d)) continue
    const page = await copied(pageOf(d))
    if (page ? page.rev === d.baseRev || !goesOn(d, page, synced) || synced > d.savedAt + COMMITTED : isGone(d, synced))
      clearDraftIf(d.id, d.token)
  }
}
/**
 * The device was with the server since, and has a newer file than the text kept here, or no such page any more (`page` null).
 * The server had the text, and what it had in its file goes. Says whether the page is to be read from the device.
 */
export function dropOlder(who: string, space: string, id: string, page: Page | null, synced: number): boolean {
  const d = loadDraft(draftRef(who, space, id))
  if (!d || d.confirmed === undefined) return false
  if (page ? !isFiled(d) || goesOn(d, page, synced) : !isGone(d, synced)) return false
  if (isFiled(d)) clearDraftIf(d.id, d.token)
  else noteServerDraft(space, id, false)
  return true
}

/**
 * Pages are deleted by `change`, which is not noted yet: what is kept here of what the server had of them goes. The named
 * ones go at once; for a folder the device is asked where the pages are.
 */
export async function dropDeleted(who: string, space: string, change: Change, tenant: string): Promise<void> {
  if (!('gone' in change || 'goneUnder' in change)) return
  const texts = [...textsOf({ space, who })].filter(([, d]) => d.confirmed !== undefined)
  const drop = (id: string, d: StoredDraft) => {
    clearDraftIf(d.id, d.token)
    noteServerDraft(space, id, false)
  }
  if ('gone' in change) {
    for (const [id, d] of texts) if (change.gone.includes(id)) drop(id, d)
    return
  }
  if (texts.length === 0) return
  const [before, since] = [allChanges(who, space), sinceOf(who, space, syncedAt(space))]
  const [{ keptPage }, { copiedPage }] = await Promise.all([import('./lastAnswers'), import('./deviceCopies')])
  for (const [id, d] of texts) {
    const seen = await keptPage(tenant, space, id)
    const copied = seen ? null : await copiedPage(space, id)
    const folder = seen
      ? placeOf(
          before.filter((c) => c.at > seen.at),
          id,
          seen.page.folder,
        )
      : copied
        ? placeOf(since, id, copied.folder)
        : d.made
          ? placeOf(before, id, d.made.folder, d.made.at)
          : null
    if (folder !== null && isUnder(folder, change.goneUnder)) drop(id, d)
  }
}
