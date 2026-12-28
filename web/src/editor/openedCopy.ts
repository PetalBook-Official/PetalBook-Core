// A page as this device has it from an earlier opening, as the copy that a text typed on it now goes on from: with the file
// and the draft it is typed on, as an editor that was open when the connection went away has them (docs/design/apps.md
// §9.5). Nothing of it is stored before somebody types; then it is an unsent text like any other.

import type { Page } from '@/api/types'
import { docToMarkdown } from '@/markdown'
import { bodyUnder, isFiled, type StoredDraft } from './draftStore'
import { formatMark, markOfVersion } from './editMark'
import { oursOf } from './reconcile'
import { fieldsOf, othersOf } from './saveController'

export interface OpenedCopy {
  copy: StoredDraft
  // What stands in for the page: the file, with the text that is shown.
  page: Page
}

/**
 * The copy always has the text it was typed on, also where only the title is written: with the text of a file that others have
 * changed since, a part of what they wrote would count as this person's.
 *
 * `seen`: the page as the server gave it at `at`. `own`: the text this device keeps of it, which counts where the server had
 * it later than that. Null where it is not known what a text would be typed on.
 */
export function openedCopy(
  ref: string,
  { page: seen, at }: { page: Page; at: number },
  own: StoredDraft | null,
  toMarkdown = docToMarkdown,
): OpenedCopy | null {
  const wrote = own && !own.device && own.confirmed !== undefined && own.savedAt > at ? own : null
  const { draft, ...file } = seen
  const read = draft ?? file
  const baseRev = draft?.baseRev ?? file.rev
  if (!file.rev || !baseRev || !file.meta || !read.meta || typeof read.body !== 'string') return null
  if (draft && !draft.version) return null
  if (!wrote) {
    const copy: StoredDraft = {
      v: 1,
      id: ref,
      baseRev,
      fields: fieldsOf(read.meta, file.meta),
      header: othersOf(file.meta),
      bodyText: read.body,
      savedAt: at,
      token: '',
      sent: draft ? [oursOf(baseRev, draft)] : [],
      mark: formatMark(markOfVersion(draft?.version ?? file.committed?.version)),
      ...(draft ? { held: draft.version } : {}),
      opened: at,
    }
    return { copy, page: { ...file, rev: baseRev, body: read.body } }
  }
  // (Null where its title alone was written, over a text that is not known.)
  const hasBody = wrote.bodyText !== undefined || !!wrote.bodyJson
  const body = wrote.bodyText ?? (wrote.bodyJson ? toMarkdown(wrote.bodyJson) : bodyUnder(wrote, seen))
  if (body === undefined) return null
  const { confirmed, lost: _lost, under: _under, ...text } = wrote
  void [_lost, _under]
  const { title, subtitle, source, tags } = file.meta
  const named = Object.entries({ id: file.id, title, subtitle, source, tags }).filter(([, v]) => v !== undefined)
  return {
    copy: {
      ...text,
      ...(hasBody ? {} : { bodyText: body }),
      held: isFiled(wrote) ? undefined : confirmed,
      token: '',
      opened: wrote.savedAt,
    },
    page: {
      ...file,
      rev: wrote.baseRev,
      meta: wrote.header ? { ...Object.fromEntries(named), ...wrote.header } : file.meta,
      body,
    },
  }
}
