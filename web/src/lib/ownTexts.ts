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
 * Whether a text kept here is still what the page says: the page, as the device has it, is the file the text was written
 * on, or one made of it, or was fetched before the text was written (`synced`: when the device was last with the server).
 */
export const goesOn = (d: StoredDraft, page: Page, synced: number): boolean =>
  d.confirmed === undefined ||
  d.savedAt > synced ||
  page.rev === d.baseRev ||
  (d.sent ?? []).some((s) => s.onto === page.rev || s.digest === contentDigest(page))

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
  if (texts.size === 0) return list
  const [{ copiedPage, copyOf }, { pageOnDevice }] = await Promise.all([
    import('./deviceCopies'),
    import('./lastAnswers'),
  ])
  const synced = copyOf(space)?.synced ?? 0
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
  const items = await rename(list.items)
  if (list.pinned) list.pinned = await rename(list.pinned)
  if (isPlain(params)) {
    const there = new Set([...items, ...(list.pinned ?? [])].map((x) => x.id))
    const oldest = list.next ? Date.parse(items.at(-1)?.updated ?? '') || 0 : 0
    const missing = [...texts]
      .filter(([id, d]) => !there.has(id) && (!byTime || d.savedAt >= oldest))
      .sort(([, a], [, b]) => b.savedAt - a.savedAt)
      .slice(0, MOST)
    for (const [id, d] of missing) {
      const page = await copiedPage(space, id)
      // One the device has is on another part of the list, unless it is newer by its text.
      if (page) {
        if (byTime && list.next && isIn(params, page.folder) && goesOn(d, page, synced))
          items.push(named(summaryOf(page), d))
        continue
      }
      // Not there though the device was with the server since: it was deleted.
      if (d.savedAt <= synced) continue
      const seen = (await pageOnDevice(tenant ?? '', space, id))?.page
      if (isIn(params, seen?.folder ?? '')) items.push(named(summaryOf(seen ?? unknown(id)), d))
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
 * then the page is kept here, as a text that the server has. (Not where a text of the page is kept already.)
 */
export function noteFiled(who: string, space: string, page: Page): void {
  const ref = draftRef(who, space, page.id)
  const there = loadDraft(ref)
  if (there && !isFiled(there)) return
  const { id: _id, title: _title, subtitle: _subtitle, source: _source, tags: _tags, ...header } = page.meta
  void [_id, _title, _subtitle, _source, _tags]
  saveDraft(ref, {
    baseRev: page.rev,
    fields: fieldsOf(page.meta),
    header,
    bodyText: page.body,
    savedAt: Date.now(),
    token: filedAs(page.rev),
    confirmed: filedAs(page.rev),
  })
}
// The server commits a page some seconds after it was written, so an answer in that time may be without it.
const COMMITTED = 30_000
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
    if (page?.rev === d.baseRev || synced > d.savedAt + COMMITTED) clearDraftIf(d.id, d.token)
  }
}
