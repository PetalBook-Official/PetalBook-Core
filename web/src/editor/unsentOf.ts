// Every text a person typed that is on this device and not on the server, as the storage has it now: what is asked about
// before they sign out (components/layout/useSignOut), and the deleting of exactly those. (unsentTexts.ts is another
// question: which pages have a mark in the lists, and what is sent by itself.)
//
// A draft in a format this version does not read is among them only where it is asked for: nothing says whether it was
// sent. An app that takes the storage away as somebody signs out would take it too.

import type { DocJSON } from '@/markdown'
import { captureSpace, noteBody, noteOwner, takeCapture } from '@/lib/capture'
import { editOps, peopleWithOps, textOfOp, unsentOps } from '@/lib/todoOutbox'
import { dismissRescued, rescuedTexts } from '@/lib/rescuedText'
import { dropShared, sharedWaiting } from '@/lib/sharedBox'
import { SHARED_KEY } from '@/lib/sharedSaver'
import { TEMPLATE_KEYS } from '@/lib/templateDrafts'
import { dropOldSource, loadRawSource, OLD_PREFIX, RAW_PREFIX, readOldSource } from '@/source/rawSources'
import { browserStorage, clearHeld, DRAFT_KEYS, readDraft, sharedPageOf, type StoredDraft } from './draftStore'
import { letGo } from './letGo'

// page: a page's own draft. aside: a second text of a page, from another window. shared: of a page that is shared on its
// own. source: source text whose header does not read. note: a quick note. template: one that met a newer version.
// todo: something done to a to-do in an app (lib/todoOutbox), by the key of it.
// share: something another app shared, not saved yet (lib/sharedBox).
// unread: a draft in a format this version does not read. device: a change in a space an app keeps on the device, which
// is no text of this window (lib/deviceCopies has them; components/layout/useSignOut adds them).
export type UnsentKind =
  'page' | 'aside' | 'shared' | 'source' | 'note' | 'template' | 'todo' | 'share' | 'unread' | 'device'

export interface UnsentText {
  kind: UnsentKind
  // Where it is stored; with source text also which of the texts there.
  id: string
  // Of a page: whose, in which space, which page (draftRef).
  ref: string
  space: string
  // Of a draft: this very copy, and which edits it has in it.
  token?: string
  mark?: string
  savedAt?: number
  // Of the others: what is stored.
  raw?: string
  // The title, or the first words; '' when there are neither.
  name: string
  // Whether it can be sent without the person looking at it.
  goes: 'send' | 'stays'
  // Of a change in a kept space: which one, for who looks at it.
  item?: { page?: string; path?: string; kind?: string }
}

const NAME_MOST = 80

const decode = (part: string | undefined): string => {
  try {
    return decodeURIComponent(part ?? '')
  } catch {
    return part ?? ''
  }
}
const cut = (text: string): string => {
  const line = text.replace(/\s+/g, ' ').trim()
  const letters = [...line.slice(0, NAME_MOST * 2)]
  return letters.length > NAME_MOST ? `${letters.slice(0, NAME_MOST).join('').trimEnd()}…` : letters.join('')
}
// The first line that says something, without the signs of Markdown before it.
const firstWords = (markdown: string): string => {
  for (const line of markdown.split('\n')) {
    const words = line.replace(/^[\s>#*+-]*(\d+[.)]\s+)?(\[[ xX]\]\s+)?/, '').trim()
    if (words !== '') return cut(words)
  }
  return ''
}
export function wordsIn(node: DocJSON | undefined): string {
  if (typeof node?.text === 'string') return node.text
  let words = ''
  for (const child of Array.isArray(node?.content) ? node.content : []) {
    const more = wordsIn(child)
    // The next paragraph is another line.
    words += typeof child?.text === 'string' ? more : ` ${more}`
    if (words.trim().length > NAME_MOST) break
  }
  return words
}
/** What a page is called that is told by its title and its text alone; '' when there are neither. */
export const nameOfText = (title: unknown, body: string): string =>
  (typeof title === 'string' && cut(title)) || firstWords(body)
const nameOfDraft = (d: StoredDraft): string =>
  cut(d.fields.title) || (d.bodyText !== undefined ? firstWords(d.bodyText) : cut(wordsIn(d.bodyJson)))
function nameOfSource(text: string): string {
  const title = /^title:[ \t]*(.+)$/m.exec(text)?.[1].replace(/^(["'])(.*)\1\s*$/, '$2')
  return title ? cut(title) : firstWords(text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, ''))
}

// (What is no JSON object holds nothing: draftStore removes it.)
function unreadAt(key: string, raw: string): UnsentText | null {
  try {
    const d = JSON.parse(raw) as { fields?: { title?: unknown } } | null
    if (typeof d !== 'object' || d === null || Array.isArray(d)) return null
    const title = d.fields?.title
    const space = decode(key.slice(DRAFT_KEYS.length).split('/')[1])
    return {
      kind: 'unread',
      id: key,
      ref: '',
      space,
      raw,
      name: typeof title === 'string' ? cut(title) : '',
      goes: 'stays',
    }
  } catch {
    return null
  }
}

function draftAt(key: string, raw: string, unread: boolean): UnsentText | null {
  const id = key.slice(DRAFT_KEYS.length)
  const d = readDraft(id, raw)
  if (!d) return unread ? unreadAt(key, raw) : null
  if (d.confirmed !== undefined) return null
  const parts = id.split('/')
  if (parts.length < 3) return null
  const kind = parts.length > 3 ? 'aside' : sharedPageOf(decode(parts[2])) !== null ? 'shared' : 'page'
  return {
    kind,
    id: key,
    ref: parts.slice(0, 3).join('/'),
    space: decode(parts[1]),
    token: d.token,
    mark: d.mark,
    savedAt: d.savedAt,
    name: nameOfDraft(d),
    goes: kind === 'page' ? 'send' : 'stays',
  }
}

// The latest first. `person` null: everybody's. `unread`: also the drafts this version does not read.
export function unsentOf(person: string | null, unread = false): UnsentText[] {
  const storage = browserStorage()
  const found: UnsentText[] = []
  if (!storage) return found
  const mine = person === null ? '' : `${encodeURIComponent(person)}/`
  const sources = new Set<string>()
  const at = (key: string) => {
    const raw = storage.getItem(key)
    if (raw === null) return
    if (key.startsWith(DRAFT_KEYS + mine)) {
      const draft = draftAt(key, raw, unread)
      if (draft) found.push(draft)
      return
    }
    if (key.startsWith(TEMPLATE_KEYS + mine)) {
      const [, space, name] = key.slice(TEMPLATE_KEYS.length).split('/').map(decode)
      found.push({ kind: 'template', id: key, ref: '', space, raw, name: cut(name ?? ''), goes: 'stays' })
      return
    }
    const space = captureSpace(person, key)
    if (space !== null) {
      if (noteBody(raw) !== null)
        found.push({ kind: 'note', id: key, ref: '', space, raw, name: firstWords(raw), goes: 'send' })
      return
    }
    for (const prefix of [OLD_PREFIX, RAW_PREFIX])
      if (key.startsWith(prefix + mine)) return void sources.add(key.slice(prefix.length))
  }
  try {
    for (const key of Array.from({ length: storage.length }, (_, i) => storage.key(i))) if (key) at(key)
  } catch {
    // What was read is what is known.
  }
  for (const ref of sources) {
    const there = loadRawSource(ref)
    const texts = new Set([...(there ? [there] : []), ...readOldSource(ref)].map((x) => x.text))
    for (const raw of texts)
      if (raw.trim() !== '')
        found.push({
          kind: 'source',
          id: `${RAW_PREFIX}${ref}\n${raw}`,
          ref,
          space: decode(ref.split('/')[1]),
          raw,
          name: nameOfSource(raw),
          goes: 'stays',
        })
  }
  for (const who of person === null ? peopleWithOps() : [person])
    for (const o of unsentOps(who))
      found.push({
        kind: 'todo',
        id: `${who}\n${o.key}`,
        ref: '',
        space: '',
        raw: textOfOp(o),
        savedAt: o.at,
        name: cut(o.name),
        goes: 'send',
      })
  // (Never sent from here: only the person saves what was shared.)
  for (const x of sharedWaiting(person))
    found.push({ kind: 'share', id: SHARED_KEY + x.id, ref: '', space: '', raw: x.raw, name: x.name, goes: 'stays' })
  // One that was put aside and is the page's own as well is one text.
  const own = new Set(found.filter((x) => x.kind !== 'aside').map((x) => x.token))
  // (The storage has no order. Those that have no time come before.)
  const time = (x: UnsentText) => x.savedAt ?? Number.MAX_SAFE_INTEGER
  return found.filter((x) => x.kind !== 'aside' || !own.has(x.token)).sort((a, b) => time(b) - time(a))
}

// Whether `b` is the text `a` was: a copy that is only written again has another token, and the mark it had.
export const sameText = (a: UnsentText, b: UnsentText): boolean =>
  a.token === undefined
    ? a.id === b.id && a.raw === b.raw
    : a.ref === b.ref && (a.token === b.token || (!!a.mark && a.mark === b.mark))

// Whether anything is on this device that is on no server, whoever typed it, besides these texts. What signs somebody out
// says so (api.logout): an app may otherwise take the storage of the window away, and with it what another person, or this
// one the last time, was told is kept.
export const textsStay = (besides: UnsentText[] = []): boolean =>
  unsentOf(null, true).some((x) => !besides.some((y) => sameText(y, x)))

// Deletes these texts, each only if it is still the one that is given: what was typed since stays. An editor that shows
// one does not bring it back (letGo.ts).
export function deleteTexts(list: UnsentText[]): void {
  const storage = browserStorage()
  if (!storage || list.length === 0) return
  const pages = new Map<string, { marks: string[]; sources: string[] }>()
  for (const x of list) {
    if (x.ref === '') continue
    const page = pages.get(x.ref) ?? { marks: [], sources: [] }
    if (x.mark) page.marks.push(x.mark)
    if (x.kind === 'source') page.sources.push(x.raw!)
    pages.set(x.ref, page)
  }
  const unnoted = [...pages].filter(([ref, { marks, sources }]) => !letGo(ref, marks, sources, storage))
  const drafts = list.filter((x) => x.token !== undefined)
  for (const x of drafts.length ? storedNow(drafts) : []) {
    clearHeld(x.ref, x.token!)
    // (It may be on the screen to be copied: its page is gone.)
    const id = x.id.slice(DRAFT_KEYS.length)
    for (const item of rescuedTexts()) if (item.discard && item.ref === id) dismissRescued(item)
  }
  for (const x of list) {
    if (x.kind === 'source') dropOldSource(x.ref, { rev: '', text: x.raw! })
    else if (x.kind === 'note') takeCapture(x.id, x.raw!)
    else if (x.kind === 'share') void dropShared(x.id.slice(SHARED_KEY.length))
    else if (x.kind === 'todo') {
      const [who, key] = x.id.split('\n')
      // (What was done since they were asked is not what they answered about.)
      editOps(who, (ops) => ops.filter((o) => o.key !== key || textOfOp(o) !== x.raw))
    } else if (x.kind === 'template' || x.kind === 'unread')
      try {
        if (storage.getItem(x.id) === x.raw) storage.removeItem(x.id)
      } catch {
        // It stays.
      }
  }
  // There was no room for the note before: there is now.
  for (const [ref, { marks, sources }] of unnoted) letGo(ref, marks, sources, storage)
}

// The copies there now of these drafts.
function storedNow(list: UnsentText[]): UnsentText[] {
  const people = new Set(list.map((x) => decode(x.ref.split('/')[0])))
  const now = [...people].flatMap((p) => unsentOf(p))
  return now.filter((x) => x.token !== undefined && list.some((y) => sameText(y, x)))
}

// The user id that names nobody: what a place without accounts keeps (draftRef).
const NOBODY = 'local'

// Whose a text is, as its key says; null where that names nobody for certain. A shared item's journal is not asked: it
// stays while the item is there, or the item could be saved twice.
function ownerOf(x: UnsentText): string | null {
  switch (x.kind) {
    case 'page':
    case 'aside':
    case 'shared':
    case 'unread': {
      // (A draft of the first release has the page alone, and no person.)
      const parts = x.id.slice(DRAFT_KEYS.length).split('/')
      return parts.length < 3 ? null : decode(parts[0])
    }
    case 'template':
      return decode(x.id.slice(TEMPLATE_KEYS.length).split('/')[0])
    case 'source':
      return decode(x.ref.split('/')[0])
    case 'note':
      return noteOwner(x.id)
    case 'todo':
      return x.id.split('\n')[0]
    default:
      return null
  }
}

/**
 * What accounts other than `me` typed on this device and did not send, as the Storage page deletes it. None where `me`
 * names nobody: whose a text is could not be told from theirs then.
 */
export function unsentOfOthers(me: string): UnsentText[] {
  if (me === '' || me === NOBODY) return []
  return unsentOf(null, true).filter((x) => {
    const who = ownerOf(x)
    return !!who && who !== me && who !== NOBODY
  })
}

/** What they take on the device: key and value, two bytes a character. */
export function sizeOfTexts(list: UnsentText[]): number {
  const storage = browserStorage()
  return list.reduce((n, x) => {
    // (The id of source text holds its key and the text, that of a to-do the person and its key.)
    const value = x.kind === 'source' ? '' : (x.raw ?? storage?.getItem(x.id) ?? '')
    return n + 2 * (x.id.length + value.length)
  }, 0)
}
