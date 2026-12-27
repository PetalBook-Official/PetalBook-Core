// Whom a space is asked of in an app that keeps spaces on the device: the server (`/api`), or the engine in the app
// (`/device/api`, docs/api.md, "Kept spaces on a device"). This is the state of this window alone; lib/deviceCopies moves
// the spaces, in all windows, and api/client asks here for every request. Without the engine every answer is "server".
//
//   - A page that is open stays on the side it was read from until its last save is through (`holdPage`), but for a space
//     that has been handed back: then it is the server's with the others.
//   - A page with a draft on the server, or with text in this window that was typed on the server's page, is asked of the
//     server also while its space is with the device. Written on both, the person would meet their own text as a conflict.

import type { Page } from '@/api/types'
import { browserStorage, draftRef, isFiled, loadDraft } from '@/editor/draftStore'
import type { Since } from './sinceDevice'

export type Side = 'server' | 'device'

// Whose the copies are; null: there is no engine, or nobody is signed in.
let person: string | null = null
// The spaces that are asked of the device now. This is noted in the storage too, until they are handed back: the engine may
// be away as a window opens, and a page read from the server then would be without what was written here.
const here = new Set<string>()
const HERE = 'pb.device-side.'
// The spaces this window has said may be handed back, until it is told what became of that (`turnSpace`).
const turning = new Map<string, { done: Promise<void>; end: () => void }>()
// The side of each open page. A page can be open twice for a moment: what is left still saves.
const open = new Map<string, { side: Side }[]>()
const listeners = new Set<() => void>()
// Changes made on the device, by space: how many are under way, and how many there have been.
const writes = new Map<string, { now: number; all: number }>()

const pageKey = (space: string, page: string) => `${space}/${page}`

export const onSides = (fn: () => void): (() => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

export function copiesOf(who: string | null): void {
  if (person === who) return
  person = who
  here.clear()
  if (who !== null) notedHere(who).forEach((space) => here.add(space))
  for (const space of [...turning.keys()]) turned(space)
  open.clear()
  writes.clear()
  if (looked) {
    looked = false
    look = new Promise((r) => (tell = r))
  }
  listeners.forEach((fn) => fn())
}

// Whether it was looked which spaces are the device's in this start: a space with changes the server does not have is, with
// a connection as well, and its pages would be read without them. Nothing is read of a space before that (api/client).
let looked = false
let tell = () => {}
let look = new Promise<void>((r) => (tell = r))
export const sidesKnown = (): boolean => looked
export const whenSidesKnown = (): Promise<void> => look
export function noteSidesKnown(): void {
  looked = true
  tell()
}

export const isHere = (space: string): boolean => here.has(space)
export const spacesHere = (): string[] => [...here]
function notedHere(who: string): string[] {
  const mine = `${HERE}${encodeURIComponent(who)}/`
  try {
    const storage = browserStorage()
    const keys = Array.from({ length: storage?.length ?? 0 }, (_, i) => storage!.key(i) ?? '')
    return keys.filter((k) => k.startsWith(mine)).map((k) => decodeURIComponent(k.slice(mine.length)))
  } catch {
    return []
  }
}
function noteHere(space: string, there: boolean): void {
  const key = `${HERE}${encodeURIComponent(person!)}/${encodeURIComponent(space)}`
  try {
    if (there) browserStorage()?.setItem(key, '1')
    else browserStorage()?.removeItem(key)
  } catch {
    // The engine and the other windows say it as well.
  }
}
export function moveSpace(space: string, to: Side): void {
  if (person === null || here.has(space) === (to === 'device')) return
  noteHere(space, to === 'device')
  if (to === 'device') here.add(space)
  else {
    here.delete(space)
    for (const [key, holds] of open) if (key.startsWith(`${space}/`)) holds.forEach((h) => (h.side = 'server'))
  }
  listeners.forEach((fn) => fn())
}

// What is written in a space waits from here on, `ms` at most: it may be the server's by then, and what the device got
// after it was asked for its changes would go to the server beside what is written there.
export function turnSpace(space: string, ms: number): void {
  turned(space)
  let tell = () => {}
  const done = new Promise<void>((r) => (tell = r))
  const timer = setTimeout(() => turned(space), ms)
  turning.set(space, {
    done,
    end: () => {
      clearTimeout(timer)
      tell()
    },
  })
}
export function turned(space: string): void {
  const t = turning.get(space)
  turning.delete(space)
  t?.end()
}
/** What a write in this space has to wait for; nothing, nearly always. */
export function whenTurned(path: string): Promise<void> | undefined {
  if (turning.size === 0) return undefined
  const part = /^\/spaces\/([^/]+)/.exec(path)?.[1]
  return part === undefined ? undefined : turning.get(decodeURIComponent(part))?.done
}

// --- the pages that stay with the server --------------------------------------------------------

const DRAFTED = 'pb.server-draft.'

/** The server has a draft of the page, or may have (`there`), or none any more. */
export function noteServerDraft(space: string, page: string, there: boolean): void {
  if (person === null) return
  const key = DRAFTED + draftRef(person, space, page)
  try {
    if (there) browserStorage()?.setItem(key, '1')
    else browserStorage()?.removeItem(key)
  } catch {
    // The text itself has the same storage, and is on the page then.
  }
}

function staysWithServer(space: string, page: string): boolean {
  const ref = draftRef(person!, space, page)
  const text = loadDraft(ref)
  if (text && text.confirmed === undefined) return !text.device
  // The server has the page in its file, and the device not yet (lib/ownTexts).
  if (text && isFiled(text)) return true
  try {
    return browserStorage()?.getItem(DRAFTED + ref) != null
  } catch {
    return false
  }
}

/** Whom a page is asked of now. */
export function sideOf(space: string, page?: string): Side {
  if (person === null) return 'server'
  const held = page === undefined ? undefined : open.get(pageKey(space, page))?.at(-1)
  if (held) return held.side
  return here.has(space) && !(page !== undefined && staysWithServer(space, page)) ? 'device' : 'server'
}

// An answer of the device's.
const fromDevice = new WeakSet<object>()
export const noteOfDevice = (answer: unknown): void => {
  if (typeof answer === 'object' && answer !== null) fromDevice.add(answer)
}
export const isOfDevice = (answer: object): boolean => fromDevice.has(answer)

/**
 * An editor opens `read`: its page keeps the side that was read from, until the returned function is called. `unread`: it
 * could not be read, and opens on the text this device keeps, which goes where it was typed.
 */
export function holdPage(space: string, page: string, read: Page, unread = false): () => void {
  if (person === null) return () => undefined
  const hold = {
    side: unread ? sideOf(space, page) : isOfDevice(read) && here.has(space) ? 'device' : 'server',
  } as const
  const key = pageKey(space, page)
  open.set(key, [...(open.get(key) ?? []), hold])
  return () => {
    const left = (open.get(key) ?? []).filter((h) => h !== hold)
    if (left.length) open.set(key, left)
    else open.delete(key)
  }
}
export const isOpen = (space: string, page: string): boolean => open.has(pageKey(space, page))

// Told of what was saved to the server in a space, but for drafts: the files are what a copy has.
let onServerWrite: {
  keeps: (space: string) => boolean
  wrote: (space: string) => void
  synced?: (space: string) => number
} | null = null
export const followServerWrites = (by: typeof onServerWrite): void => void (onServerWrite = by)
/** Whether the device keeps the space, and this window follows that. */
export const isKept = (space: string): boolean => onServerWrite?.keeps(space) ?? false
let onAnswers: ((who: string, tenant: string, space: string) => boolean | undefined) | null = null
export const followAnswersKept = (by: typeof onAnswers): void => void (onAnswers = by)
/** Whether the last answers of the space are kept here for a start without a connection (lib/lastAnswers). */
export const keepsAnswersOf = (who: string, tenant: string, space: string): boolean =>
  onAnswers?.(who, tenant, space) === true
/** The same, or there may be some of an earlier start: this one does not know yet whether they may stay. */
export const mayHaveAnswersOf = (who: string, tenant: string, space: string): boolean =>
  onAnswers !== null && onAnswers(who, tenant, space) !== false
let onChanged: ((who: string, space: string, change: Since) => Promise<void>) | null = null
export const followPagesChanged = (by: typeof onChanged): void => void (onChanged = by)
/** Pages were deleted or moved from this device: the answers in memory say so from now on (lib/lastAnswers). */
export const pagesChanged = (who: string, space: string, change: Since): Promise<void> =>
  onChanged?.(who, space, change) ?? Promise.resolve()
/** When the device was last with the server for the space, 0 where that is not known. */
export const syncedAt = (space: string): number => onServerWrite?.synced?.(space) ?? 0
export function noteServerWrite(path: string, who: string | null): void {
  if (onServerWrite === null || who !== person || /\/(draft|assets)$/.test(path) || NOT_OF_COPY.test(path)) return
  const part = HAS.exec(path)?.[1]
  const space = part === undefined ? '' : decodeURIComponent(part)
  if (space && onServerWrite.keeps(space)) onServerWrite.wrote(space)
}

// --- requests --------------------------------------------------------------------------------

// What a copy has of its space. The rest (its organization, people, to-dos, sharing, publishing, storage, exports) is the server's alone.
const HAS =
  /^\/spaces\/([^/]+)\/(pages|folders|tree|tags|types|appearance|sources|templates|checks|views|files|daily|favorites|import|attachments|export)(\/|$)/
const NOT_OF_COPY = /^\/spaces\/[^/]+\/(pages\/[^/]+\/(sharing|publish|todo)|daily\/prefs)(\/|$)/
const PAGE = /^\/spaces\/[^/]+\/pages\/([^/]+)/
const NO_PAGES = ['batch', 'groups']

/** The space for whose copy a request is; null: it is the server's. */
export function askedOfDevice(path: string, who: string | null): string | null {
  if (here.size === 0 || who !== person) return null
  const [, part] = HAS.exec(path) ?? []
  if (part === undefined || NOT_OF_COPY.test(path)) return null
  const space = decodeURIComponent(part)
  const id = PAGE.exec(path)?.[1]
  const page = id === undefined || NO_PAGES.includes(id) ? undefined : decodeURIComponent(id)
  return sideOf(space, page) === 'device' ? space : null
}

export function noteDeviceWrite(space: string): () => void {
  const w = writes.get(space) ?? { now: 0, all: 0 }
  writes.set(space, w)
  w.now++
  w.all++
  return () => void w.now--
}
export const deviceWrites = (space: string): { now: number; all: number } => ({
  ...(writes.get(space) ?? { now: 0, all: 0 }),
})
