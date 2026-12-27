// A list of the pages of a kept space, as the device gives it, with what the person wrote on this device since
// (docs/design/milestones/server-spaces-offline.md §4.3). The device has the files; a text that was written online is a
// draft on the server for a while, and a page made just before the connection went may not be on the device yet. The texts
// kept here (editor/draftStore) say what such a page is called now, and that it is there. The server does the same for the
// lists it gives.

import type { ListParams, Page, PageList, PageSummary } from '@/api/types'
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
import { fieldsOf } from '@/editor/saveController'
import { wordsIn } from '@/editor/unsentOf'
import type { DocJSON } from '@/markdown'
import { noteServerDraft } from './deviceSides'
import { COMMITTED, inFolder, into, isUnder, placeOf, sinceOf } from './sinceDevice'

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

const isPlain = (p: ListParams) =>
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
const isIn = (p: ListParams, folder: string) => {
  const of = p.folder ?? ''
  return folder === of || (!!p.recursive && (of === '' || folder.startsWith(`${of}/`)))
}

export async function withOwnTexts(list: PageList, of: Of): Promise<PageList> {
  const { space, params, tenant } = of
  const texts = textsOf(of)
  const [{ copiedPage, copiedPages, copyOf }, { pageOnDevice }] = await Promise.all([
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
    for (const c of params.folder ? since : []) {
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
      const seen = (await pageOnDevice(tenant ?? '', space, id))?.page
      const folder = placeOf(since, id, seen?.folder ?? d.made?.folder ?? '', d.made?.at)
      if (folder !== null && isIn(params, folder))
        items.push(named(inFolder(summaryOf(seen ?? unknown(id)), folder), d))
    }
  }
  if (byTime) items.sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated))
  // (The same object: api/client knows whose answer it is.)
  list.items = items
  return list
}
const unknown = (id: string): Page => ({ id, path: '', folder: '', rev: '', updated: '', meta: {}, body: '' }) as Page

// --- pages the server has, and the device not yet -----------------------------------------------

/**
 * The server answered a write of this window with the page as it is now. The device fetches it some seconds later: until
 * then the page is kept here, as a text that the server has. (Not where a text of the page is kept already.) `base`: the file it was
 * made of, none for a new page.
 */
export function noteFiled(who: string, space: string, page: Page, base?: string | null): void {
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

/** Pages were deleted: `ids`, or all in the folder `under`. What is kept here of what the server had of them goes. */
export async function dropDeleted(
  who: string,
  space: string,
  gone: { ids: string[] } | { under: string; tenant: string },
) {
  for (const [id, d] of textsOf({ space, who })) {
    if (d.confirmed === undefined) continue
    if ('ids' in gone) {
      if (!gone.ids.includes(id)) continue
    } else {
      const [{ pageOnDevice }, { copiedPage }] = await Promise.all([import('./lastAnswers'), import('./deviceCopies')])
      const page = (await pageOnDevice(gone.tenant, space, id))?.page ?? (await copiedPage(space, id))
      const folder = page?.folder ?? d.made?.folder
      if (folder === undefined || !isUnder(folder, gone.under)) continue
    }
    clearDraftIf(d.id, d.token)
    noteServerDraft(space, id, false)
  }
}
