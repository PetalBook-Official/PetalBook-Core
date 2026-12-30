// Which pages have text on this device that the server does not have, for the person signed in: what the marks in the
// lists show (components/files/UnsentMark), and what is sent by itself (draftSender.ts).
//
// In an app that keeps spaces on the device, what the engine has and the server does not is among them (`setDevice`): a page
// that both have something of has one mark, and counts once.
//
// A text on its way is no news: every editor has one at each pause in typing. It counts once nothing of its page
// reached the server for ten seconds, or at once while the server cannot be reached.

import { connection } from '@/api/exchange'
import { isHere } from '@/lib/deviceSides'
import {
  DRAFT_KEYS,
  draftRef,
  onDraftChange,
  readDraft,
  SAVED_KEYS,
  sharedPageOf,
  storedDraftsOf,
  type StoredDraft,
} from './draftStore'

// waiting: it goes by itself. attention: it does not, somebody has to open the page. Of a kept space, going by itself as
// well: new, moved, deleted; and held: the server does not take it.
export type Unsent = 'waiting' | 'attention' | 'new' | 'moved' | 'deleted' | 'held'

export const unsentAfter = { ms: 10_000 }
// What was found out about a text is looked at again after this long: one that has to wait by itself, one that needs
// the person at the next occasion (a right may have been given back, or room made).
const AGAIN_MS = { later: 10 * 60_000, attention: 30 * 60_000 }

interface Text {
  token: string
  // Typed on the page as the device has it.
  device: boolean
  // When the first of it was written that the server does not have.
  since: number
}
interface Verdict {
  token: string
  at: number
  // later: not now, for a reason that passes.
  kind: 'attention' | 'later'
}

let owner: string | null = null
const texts = new Map<string, Text>()
const verdicts = new Map<string, Verdict>()
let marks: ReadonlyMap<string, Unsent> = new Map()
// What the engine has, by space, and how much more it says there is than it has named.
interface OfDevice {
  items: readonly { page?: string; path?: string; kind: string; held?: string }[]
  unnamed: number
}
let ofDevice: ReadonlyMap<string, OfDevice> = new Map()
let unnamed = 0
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setTimeout> | undefined

const partsOf = (ref: string) => ref.split('/')
const pagePart = (ref: string) => partsOf(ref).slice(0, 3).join('/')
const isAside = (ref: string) => partsOf(ref).length > 3
const isShared = (ref: string) => sharedPageOf(decodeURIComponent(partsOf(ref)[2] ?? '')) !== null

const verdictOf = (ref: string): Verdict | undefined => {
  const v = verdicts.get(ref)
  return v && v.token === texts.get(ref)?.token ? v : undefined
}

function look() {
  clearTimeout(timer)
  const now = Date.now()
  const away = connection.state() === 'away'
  const next = new Map<string, Unsent>()
  let wait = Infinity
  for (const [ref, { since }] of texts) {
    const age = now - since
    // (A clock set back since: it counts.)
    if (!away && age >= 0 && age < unsentAfter.ms) {
      wait = Math.min(wait, unsentAfter.ms - age)
      continue
    }
    const page = pagePart(ref)
    // One put aside is a second text of the page: it is never sent.
    if (isAside(ref) || verdictOf(ref)?.kind === 'attention') next.set(page, 'attention')
    else if (!next.has(page)) next.set(page, 'waiting')
  }
  if (wait !== Infinity) timer = setTimeout(look, wait)
  let more = 0
  for (const [space, { items, unnamed: n }] of owner ? ofDevice : []) {
    more += n
    for (const item of items) {
      // (No id of a page begins with a slash.)
      const key = draftRef(owner!, space, item.page ?? `/${item.path ?? ''}`)
      if (next.get(key) !== 'attention') next.set(key, deviceMark(item))
    }
  }
  if (more === unnamed && next.size === marks.size && [...next].every(([k, v]) => marks.get(k) === v)) return
  marks = next
  unnamed = more
  listeners.forEach((fn) => fn())
}

function deviceMark({ kind, held }: { kind: string; held?: string }): Unsent {
  if (held || kind === 'unreadable' || kind === 'newer') return 'held'
  return kind === 'new' || kind === 'moved' || kind === 'deleted' ? kind : 'waiting'
}
/** What the engine has that the server does not, by space (lib/deviceCopies). */
export function setDevice(now: ReadonlyMap<string, OfDevice>): void {
  ofDevice = now
  look()
}

function take(ref: string, d: Pick<StoredDraft, 'token' | 'confirmed' | 'device'> | null, since: number) {
  if (!owner || partsOf(ref)[0] !== encodeURIComponent(owner)) return
  const before = texts.get(ref)
  if (!d || d.confirmed !== undefined) {
    if (!before) return
    texts.delete(ref)
    verdicts.delete(ref)
  } else texts.set(ref, { token: d.token, device: !!d.device, since: before?.since ?? since })
  look()
}
// The server took something of the page: what is still here was typed since.
function reached(ref: string) {
  const before = texts.get(ref)
  if (!before) return
  texts.set(ref, { ...before, since: Date.now() })
  look()
}
function readAll() {
  const before = new Map(texts)
  texts.clear()
  if (owner)
    for (const d of storedDraftsOf(owner))
      if (d.confirmed === undefined)
        texts.set(d.id, { token: d.token, device: !!d.device, since: before.get(d.id)?.since ?? d.savedAt })
  look()
}

// Another window wrote.
function onStorage(e: StorageEvent) {
  if (e.storageArea !== null && e.storageArea !== window.localStorage) return
  if (e.key === null) return readAll()
  if (e.key.startsWith(SAVED_KEYS)) return e.newValue === null ? undefined : reached(e.key.slice(SAVED_KEYS.length))
  if (!e.key.startsWith(DRAFT_KEYS)) return
  const ref = e.key.slice(DRAFT_KEYS.length)
  take(ref, e.newValue === null ? null : readDraft(ref, e.newValue), Date.now())
}

// Watches the texts of one person, until the returned function is called; then nothing is known of anybody's.
export function watchUnsent(person: string): () => void {
  owner = person
  const off = [
    onDraftChange((ref, what) => (what === 'reached' ? reached(ref) : take(ref, what, Date.now()))),
    connection.subscribe(look),
  ]
  window.addEventListener('storage', onStorage)
  readAll()
  return () => {
    off.forEach((fn) => fn())
    window.removeEventListener('storage', onStorage)
    owner = null
    ofDevice = new Map()
    texts.clear()
    verdicts.clear()
    look()
  }
}

export const onUnsent = (fn: () => void): (() => void) => {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}
export const unsentMark = (space: string, page: string): Unsent | undefined =>
  owner === null || marks.size === 0 ? undefined : marks.get(draftRef(owner, space, page))

// How many pages (and files) of the person have something on this device alone.
export const unsentCount = (): number => marks.size + unnamed

// The texts to send. Not one put aside, nor one of a page that is shared on its own: its editor alone saves that. Nor one of
// a page the device has, while its space is there: it goes to the device, before the space is handed back.
export const unsentToSend = (): string[] =>
  [...texts.keys()].filter((ref) => {
    if (isAside(ref) || isShared(ref) || !marks.has(ref)) return false
    if (texts.get(ref)!.device && isHere(decodeURIComponent(partsOf(ref)[1]))) return false
    const v = verdictOf(ref)
    return !v || Math.abs(Date.now() - v.at) >= AGAIN_MS[v.kind]
  })
// In how many milliseconds the first of those that have to wait is tried again; none: undefined.
export function laterIn(): number | undefined {
  const at = [...texts.keys()].map(verdictOf).filter((v) => v?.kind === 'later')
  return at.length ? Math.max(0, Math.min(...at.map((v) => v!.at + AGAIN_MS.later - Date.now()))) : undefined
}
// Whether a window nobody looks at goes on asking for the server, to send what waits.
export const textWaits = (): boolean =>
  [...marks].some(([ref, kind]) => kind === 'waiting' && texts.has(ref) && !isShared(ref) && !verdictOf(ref))

// Whether there are such texts, and every one of them is sent by itself: what may be promised of all of them. (Not of one
// that is shared on its own, or that somebody has to look at.)
export const allGoByThemselves = (): boolean =>
  marks.size > 0 &&
  [...marks].every(([ref, kind]) => kind !== 'attention' && kind !== 'held' && !isShared(ref)) &&
  [...texts.keys()].every((ref) => !verdictOf(ref))

// The text with `token` was not sent, and why.
export function judge(ref: string, token: string, kind: Verdict['kind']): void {
  if (texts.get(ref)?.token !== token) return
  verdicts.set(ref, { token, at: Date.now(), kind })
  look()
}
