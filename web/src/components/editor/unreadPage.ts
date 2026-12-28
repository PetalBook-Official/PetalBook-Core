// A page that cannot be read now, and that has text on this device the server does not have: it is opened on that text
// (docs/design/connection.md, "A page with unsent text"). What stands in for the page is put together from what is known:
// what was read before it was left, what a list says of it, and what the text says itself. In an app a page that was opened
// before is opened as well, to begin such a text (openedPage; docs/design/apps.md §9.5).

import type { QueryClient } from '@tanstack/react-query'
import type { ApiError } from '@/api/client'
import type { Page, PageMeta } from '@/api/types'
import { docToMarkdown, markdownToDoc } from '@/markdown'
import type { UnreadPlan } from '@/editor/draftRestore'
import { bodyUnder, draftRefFor, draftsToOpen, loadDraft, type StoredDraft } from '@/editor/draftStore'
import { parseMark } from '@/editor/editMark'
import { lastRead, type LastRead } from '@/editor/lastRead'
import { openedCopy } from '@/editor/openedCopy'
import { unsentPages } from '@/editor/unsentPages'
import { goesOn } from '@/lib/ownTexts'
import { knownPage } from './PageHead'

export interface UnreadPage {
  page: Page
  copy: StoredDraft
  error: ApiError
  // `copy` is the page as it was opened before (openedPage), and nothing of it is stored yet.
  untouched?: true
}

// What was read of the page before the app was ended, where the text was typed on that file: its header and its place.
const readBefore = (copy: StoredDraft, seen: Page | null | undefined): Pick<LastRead, 'page'> | undefined =>
  seen && (seen.draft?.baseRev ?? seen.rev) === copy.baseRev ? { page: seen } : undefined

/** `mayWrite`: as far as the space says it; a page can let somebody edit it who only reads the space. */
export function unreadPage(
  qc: QueryClient,
  { space, id, userId, mayWrite }: { space: string; id: string; userId: string; mayWrite: boolean },
  error: ApiError,
  // In an app, of a space that is with the device: the page as it was last read here, in this start or one before, and as
  // the device has it. A text the server has as its draft opens then too.
  here?: { seen: Page | null; device: Page | null; synced: number },
  // Of any other space: the page as it was last read here.
  seen?: Page | null,
): UnreadPage | null {
  const ref = draftRefFor(userId, space, id)
  const copy = draftsToOpen(ref).local
  if (!copy || (copy.confirmed !== undefined && !here)) return null
  // Others wrote after it, and the device has that.
  if (here?.device && !goesOn(copy, here.device, here.synced)) return null
  const left = lastRead(ref)
  const was = left ?? readBefore(copy, here?.seen ?? seen)
  if (!mayWrite && !was?.page.pageAccess) return null
  // Only the title was written, say: without the text it stands over there is nothing to show, and an empty page would
  // be a lie that could be written on.
  const under = left?.token === copy.token ? left.body : bodyUnder(copy, here?.seen ?? seen)
  if (copy.bodyText === undefined && !copy.bodyJson && under === undefined) return null
  try {
    // One this version cannot read is offered by its words, once the page is there.
    if (copy.bodyText !== undefined) markdownToDoc(copy.bodyText)
    else if (copy.bodyJson) docToMarkdown(copy.bodyJson)
  } catch {
    return null
  }
  const listed = knownPage(qc, space, id)
  const { icon, color } = listed ?? {}
  const meta: PageMeta = {
    ...(was?.page.meta ?? { ...(icon ? { icon } : {}), ...(color ? { color } : {}) }),
    ...copy.header,
    id,
  }
  // What the header does not have any more in the text's own is not in it.
  if (copy.header)
    for (const k of Object.keys(meta))
      if (!(k in copy.header) && !['id', 'title', 'subtitle', 'source', 'tags'].includes(k)) delete meta[k]
  const page: Page = {
    id,
    folder: was?.page.folder ?? listed?.folder ?? '',
    path: was?.page.path ?? listed?.path ?? '',
    rev: copy.baseRev,
    updated: was?.page.updated ?? '',
    meta,
    body: under ?? '',
    effectiveType:
      was?.page.effectiveType ?? listed?.effectiveType ?? (typeof meta.type === 'string' ? meta.type : undefined),
    ...(was?.page.pageAccess ? { pageAccess: was.page.pageAccess } : {}),
  }
  return { page, copy, error }
}

/**
 * A page of which this device has no unsent text, as the server gave it at `at`, or as the person wrote it here since where the
 * server took that (lib/ownTexts, asWritten): what is typed on it is an unsent text like any other, on that file and that
 * draft. Null where it is not known what it would be typed on.
 */
export function openedPage(
  { space, id, userId, mayWrite }: { space: string; id: string; userId: string; mayWrite: boolean },
  error: ApiError,
  seen: { page: Page; at: number },
): UnreadPage | null {
  if (!mayWrite && seen.page.pageAccess?.access !== 'edit') return null
  const ref = draftRefFor(userId, space, id)
  // One that could not be opened stays the text of the page.
  const isUnsent = unsentPages(userId)
  if (!isUnsent || isUnsent(ref)) return null
  try {
    const opened = openedCopy(ref, seen, loadDraft(ref))
    if (!opened) return null
    // (One this version cannot read is read as before.)
    markdownToDoc(opened.page.body)
    return { ...opened, error, untouched: true }
  } catch {
    return null
  }
}

/** What the editor of such a page starts with: the text as it is kept, of which nothing is decided yet. */
export function planUnread({ page, copy, untouched }: UnreadPage): UnreadPlan {
  return {
    kind: 'unread',
    content: {
      fields: copy.fields,
      ...(copy.bodyText !== undefined
        ? { markdown: copy.bodyText, typed: true as const }
        : copy.bodyJson
          ? { doc: copy.bodyJson }
          : { markdown: page.body }),
    },
    ...(untouched ? {} : { token: copy.token }),
    seed: { lineage: copy.baseRev, ours: copy.sent ?? [], marks: parseMark(copy.mark) },
  }
}
