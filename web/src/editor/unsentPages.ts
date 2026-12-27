// The pages with a text on this device that the server does not have, whatever kind of text: what is kept of such a page to
// open it without a connection is not let go for want of room (lib/answerShelf, editor/lastRead).

import { isRestored } from '@/lib/lastingStorage'
import { OLD_PREFIX, RAW_PREFIX } from '@/source/rawSources'
import { browserStorage, DRAFT_KEYS, readDraft } from './draftStore'

const KINDS = [DRAFT_KEYS, OLD_PREFIX, RAW_PREFIX]
// (A second text of a page, and one of a page that is shared on its own, are the page's.)
const pageOf = (ref: string) =>
  ref
    .split('/')
    .slice(0, 3)
    .join('/')
    .replace(/%40shared$/, '')

/**
 * Says of a page, by its reference (draftRef), whether a text of it is here that no server confirmed; null when that cannot be found out. A text that
 * cannot be read counts. It reads what is stored here once, and no page.
 */
export function unsentPages(person: string): ((ref: string) => boolean) | null {
  const pages = new Set<string>()
  try {
    const storage = browserStorage()
    if (!storage || !isRestored()) return null
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      const kind = KINDS.find((k) => key?.startsWith(`${k}${encodeURIComponent(person)}/`))
      if (!key || !kind) continue
      const ref = key.slice(kind.length)
      if (kind === DRAFT_KEYS && readDraft(ref, storage.getItem(key) ?? '')?.confirmed !== undefined) continue
      pages.add(pageOf(ref))
    }
  } catch {
    return null
  }
  return (ref) => pages.has(ref)
}
