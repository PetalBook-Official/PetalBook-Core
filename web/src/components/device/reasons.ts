import type { KnownPage } from '@/components/editor/PageHead'
import { t } from '@/i18n'
import { tk } from '@/i18n/kept'
import { formatBytes } from '@/lib/bytes'
import type { Copy, DeviceConflict, DeviceItem } from '@/lib/deviceCopies'

const isStuck = (x: DeviceItem) => !!x.held || x.kind === 'unreadable'

/** Why the server does not have it, for an item that does not go by itself; '' for the others. */
export function whyHeld({ held, kind, limit }: DeviceItem): string {
  const { why } = tk
  if (kind === 'unreadable') return why.unreadable
  switch (held) {
    case undefined:
    case '':
      return ''
    case 'too_large':
      return limit ? why.tooLarge(formatBytes(limit)) : why.tooLargeUnknown
    case 'name':
      return why.name
    case 'not_a_page':
      return why.notAPage
    case 'not_an_ordinary_file':
      return why.notAFile
    case 'with_a_held_file':
      return why.withHeld
    default:
      return why.refused
  }
}

/** Why changes of a space do not go by themselves; '' when they do. `stays`: why it could not be handed back. */
export function reasonOf(copy: Copy, items: readonly DeviceItem[], stays: string | undefined): string {
  const stuck = items.filter(isStuck)
  const n = Math.max(stuck.length, copy.held)
  if (n > 1) return tk.why.several(n)
  if (n === 1) return stuck[0] ? whyHeld(stuck[0]) : tk.why.refused
  if (copy.state === 'readonly' && copy.unsent > 0) return tk.why.readonly
  return stays === 'window' ? tk.why.window : ''
}

const stemOf = (path: string) => path.slice(path.lastIndexOf('/') + 1).replace(/\.md$/i, '')
const folderOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))
/** The file of a page without a title is named by the day and the end of the page's id (engine/page UntitledStem). */
const isUntitledStem = (stem: string, page: string | undefined): boolean =>
  !!page && /^\d{4}-\d\d-\d\d-/.test(stem) && stem.slice(11).replace(/ \d+$/, '') === page.slice(-4).toLowerCase()

export interface ShownName {
  text: string
  // The page has no title: these are the first words of its text, or say so.
  untitled: boolean
}
/** What the lists call a page or file. `known`: what has been read of it (editor/PageHead); else its file says it. */
export function shownName(page: string | undefined, path: string | undefined, known: KnownPage | undefined): ShownName {
  if (known?.title) return { text: known.title, untitled: false }
  if (known?.title === '') return { text: known.label || t.list.blankPage, untitled: true }
  const stem = stemOf(path ?? '')
  return stem === '' || isUntitledStem(stem, page)
    ? { text: t.editor.untitled, untitled: true }
    : { text: stem, untitled: false }
}

/** What was done to it, in words. */
export function kindOf({ kind, from, page, path }: DeviceItem): string {
  const { kinds } = tk.list
  if (kind !== 'moved')
    return kind === 'new' || kind === 'deleted' || kind === 'draft' || kind === 'unreadable'
      ? kinds[kind]
      : kinds.changed
  if (!from || path === undefined) return kinds.movedOnly
  if (folderOf(from) !== folderOf(path)) return folderOf(from) ? kinds.moved(folderOf(from)) : kinds.movedOnly
  // In its place under another name; one that got its title had none to tell of.
  return isUntitledStem(stemOf(from), page) ? kinds.changed : kinds.renamed(stemOf(from))
}

/** The conflicts of which there are two pages or files now. (Of two places or names the server's was taken.) */
export const keptTwice = (conflicts: readonly DeviceConflict[] | undefined): DeviceConflict[] =>
  (conflicts ?? []).filter((c) => c.copyPage || c.copyPath)
