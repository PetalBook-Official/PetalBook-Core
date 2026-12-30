import type { KnownPage } from '@/components/editor/PageHead'
import { t } from '@/i18n'
import { tk } from '@/i18n/kept'
import { formatBytes } from '@/lib/bytes'
import { extOf } from '@/lib/fileTypes'
import { typeWords } from '@/lib/typeWords'
import type { Copy, DeviceConflict, DeviceItem } from '@/lib/deviceCopies'

type Why = keyof typeof tk.why
// The words of the engine (docs/api.md, "Kept spaces on a device"), and which text says each of them. The list of all of
// them is i18n/deviceCodes.json; one that is on no list here fails its test.

/** Why the server does not take a page or a file. */
export const HELD: Readonly<Record<string, Why>> = {
  content_mismatch: 'contentMismatch',
  copy_setting: 'copySetting',
  name: 'name',
  not_a_page: 'notAPage',
  not_an_ordinary_file: 'notAFile',
  not_on_this_device: 'missing',
  refused: 'refused',
  too_large: 'tooLarge',
  type_not_allowed: 'typeNotAllowed',
  with_a_held_file: 'withHeld',
}
/** Why nothing of a whole space goes, until somebody does something about it. */
export const NOT_SENT: Readonly<Record<string, Why>> = {
  client_too_old: 'tooOld',
  disk_full: 'deviceFull',
  gone: 'gone',
  no_common_history: 'otherState',
  no_permission: 'readonly',
  restoring: 'restoring',
  server_full: 'serverFull',
  signed_out: 'signedOut',
  space_disabled: 'disabled',
  unshared: 'unshared',
}
/** Why nothing comes into it; what was written here is sent all the same, or there is nothing. */
export const NOT_CURRENT: Readonly<Record<string, Why>> = {
  client_too_old: 'tooOld',
  disk_full: 'deviceFull',
  names: 'names',
}
/** What passes by itself, or is said by the mark of the connection, the pages that are held, or the space going. */
export const SAID_ELSEWHERE: readonly string[] = [
  'failed',
  'feature_off',
  'held',
  'locked',
  'moving',
  'not_yet',
  'offline',
  'other_person',
  'paused',
  'removed',
  'unsent',
  'waiting',
  'waits_for_wifi', // said where the space is chosen to be kept
]
const isWord = (table: object, code: string | undefined): code is string => !!code && Object.hasOwn(table, code)

/** Only that it is there is known of it, and `whyHeld` says why: not what was done to it. */
export const isClosedKind = (kind: string | undefined) => kind === 'unreadable' || kind === 'newer'
export const isClosed = ({ kind }: DeviceItem) => isClosedKind(kind)
const isStuck = (x: DeviceItem) => !!x.held || isClosed(x)

/** Why the server does not have it, for an item that does not go by itself; '' for the others. */
export function whyHeld({ held, kind, limit, path, allowed }: DeviceItem): string {
  const { why } = tk
  if (kind === 'unreadable') return why.unreadable
  if (kind === 'newer') return why.newer
  if (!held) return ''
  if (held === 'too_large') return limit ? why.tooLarge(formatBytes(limit)) : why.tooLargeUnknown
  if (held === 'type_not_allowed') return why.typeNotAllowed(extOf(path ?? ''), typeWords(allowed ?? []))
  return isWord(HELD, held) ? (why[HELD[held]] as string) : why.refused
}

/** Why changes of a space do not go by themselves; '' when they do. `stays`: why it could not be handed back. */
export function reasonOf(copy: Copy, items: readonly DeviceItem[], stays: string | undefined): string {
  if (copy.unsent > 0 && copy.state !== 'removing') {
    if (isWord(NOT_SENT, copy.reason)) return tk.why[NOT_SENT[copy.reason]] as string
    if (copy.state === 'readonly') return tk.why.readonly
  }
  // (With nothing unsent, what is held are the files a copy could not be made with: copyTrouble.)
  const stuck = copy.unsent > 0 ? items.filter(isStuck) : []
  const n = copy.unsent > 0 ? Math.max(stuck.length, copy.held) : 0
  if (n > 1) return tk.why.several(n)
  if (n === 1) return stuck[0] ? whyHeld(stuck[0]) : tk.why.refused
  return stays === 'window' ? tk.why.window : ''
}

/** Why the copy itself could not be made, or takes nothing in; '' when neither is so. */
export function copyTrouble(copy: Copy, name: string): string {
  if (copy.state === 'removing' || !isWord(NOT_CURRENT, copy.reason)) return ''
  const why = tk.why[NOT_CURRENT[copy.reason]] as string
  return copy.synced === undefined ? tk.notice.notKept(name, why) : tk.notice.notCurrent(name, why)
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
    return kind === 'new' || kind === 'deleted' || kind === 'draft' || kind === 'unreadable' || kind === 'newer'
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
