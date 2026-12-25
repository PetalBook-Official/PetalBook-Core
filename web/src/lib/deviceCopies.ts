// The spaces a phone's app keeps on the device (docs/design/milestones/server-spaces-offline.md, §4.3): what the engine
// says of them, which of them are asked of it (lib/deviceSides), and what in them the server does not have.
//
//   - Without a connection every space whose copy can be opened goes to the device at once.
//   - With one again it is handed back: once nobody types on a page of it, what this window has of it is on the device,
//     and the engine says that the server has everything (`settle`). Until then it stays with the device, and says why.
//   - Without the engine, or with one that does not write yet, nothing here does anything.

import { toDevice, type ToDevice } from '@/api/engine'
import type { Page } from '@/api/types'
import { connection } from '@/api/exchange'
import { storedDraftsOf } from '@/editor/draftStore'
import { editorsOf, savesOf, type SaveController } from '@/editor/saveController'
import { copiesOf, deviceWrites, isHere, moveSpace, noteSidesKnown, sideOf, spacesHere } from './deviceSides'
import { keepsSpaces, onCopiesChanged } from './shell'

export interface Copy {
  space: string
  name: string
  personal: boolean
  // making, syncing, ok, unsent, offline, readonly, removing, error; another one is as `ok`.
  state: string
  reason?: string
  files: number
  of: number
  unsent: number
  held: number
  conflicts: number
  synced?: number
  keptUntil?: number
  next?: number
  // Texts kept beside the space, on this device only, that the person was not told of yet.
  aside?: number
}
export interface DeviceItem {
  // Left out for a file that is no page.
  page?: string
  path?: string
  from?: string
  // new, changed, moved, deleted, draft, unreadable
  kind: string
  // Why the server does not take it.
  held?: string
  limit?: number
}
export interface DeviceConflict {
  kind: string
  page?: string
  path?: string
  copyPage?: string
  copyPath?: string
}
export interface Changes {
  items: DeviceItem[]
  conflicts: DeviceConflict[]
}
export interface Copies {
  // The engine is there, and writes.
  on: boolean
  copies: Copy[]
  // What the server does not have, by space.
  changes: ReadonlyMap<string, Changes>
  // The spaces that could not be handed back although there is a connection, and why.
  stays: ReadonlyMap<string, string>
}

// In milliseconds. Tests shorten them.
export const handBack = {
  // Nobody has typed for this long.
  still: 3_000,
  // After an answer that was no: this, twice as long each time, up to the longest.
  first: 5_000,
  longest: 5 * 60_000,
}

/** So many days after the person was told of them, texts kept beside a space are deleted (client/copies, goneKeep). */
export const ASIDE_DAYS = 30

const NONE: Copies = { on: false, copies: [], changes: new Map(), stays: new Map() }
let state: Copies = NONE
const listeners = new Set<() => void>()
function set(next: Partial<Copies>) {
  state = { ...state, ...next }
  listeners.forEach((fn) => fn())
}
export const deviceCopies = {
  get: () => state,
  subscribe: (fn: () => void) => {
    listeners.add(fn)
    return () => void listeners.delete(fn)
  },
}
export const copyOf = (space: string): Copy | undefined => state.copies.find((c) => c.space === space)

async function ask<T>(o: Pick<ToDevice, 'method' | 'path' | 'patient'> & { body?: object }): Promise<T> {
  const write = o.method !== 'GET'
  const { status, text } = await toDevice({
    ...o,
    headers: { Accept: 'application/json', ...(write ? { 'Content-Type': 'application/json' } : {}) },
    body: write ? JSON.stringify(o.body ?? {}) : undefined,
  })
  if (status !== 200) throw new Error(`the engine answered ${status}`)
  return JSON.parse(text) as T
}
const at = (space: string, what: string) => `/copies/${encodeURIComponent(space)}/${what}`

/** A page as the device has it; null when it does not say. */
export const copiedPage = (space: string, page: string): Promise<Page | null> =>
  ask<Page>({ method: 'GET', path: `/spaces/${encodeURIComponent(space)}/pages/${encodeURIComponent(page)}` }).catch(
    () => null,
  )

// The first copy is whole, and it is not going.
export const opens = (c: Copy): boolean => c.synced !== undefined && !['making', 'removing'].includes(c.state)

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

/**
 * Follows the copies of one person until the returned function is called. `moved`: the space is asked of the other side
 * from now on. `renewed`: something in a space that is with the device is another now.
 */
export function watchCopies(
  person: string,
  on: { moved: (space: string) => void; renewed: (space: string) => void },
): () => void {
  if (!keepsSpaces()) return () => undefined
  let over = false
  copiesOf(person)
  // The numbers its list of changes was read for.
  const readFor = new Map<string, string>()
  // Goes up when the lists are to be read again whatever the numbers are.
  let asked = 0
  const syncedAt = new Map<string, number | undefined>()

  async function changesOf(c: Copy): Promise<void> {
    const numbers = `${asked} ${c.unsent} ${c.held} ${c.conflicts}`
    if (readFor.get(c.space) === numbers) return
    if (c.unsent + c.conflicts === 0) {
      readFor.set(c.space, numbers)
      const changes = new Map(state.changes)
      if (changes.delete(c.space)) set({ changes })
      return
    }
    if (!opens(c)) return
    // (Not read now, it is at the next word of the engine's.)
    const got = await ask<Changes>({ method: 'GET', path: at(c.space, 'unsent') }).catch(() => null)
    if (over || !got) return
    readFor.set(c.space, numbers)
    set({
      changes: new Map(state.changes).set(c.space, { items: got.items ?? [], conflicts: got.conflicts ?? [] }),
    })
  }

  // One question at a time: what is said meanwhile asks once more.
  let reading: Promise<void> | null = null
  let again = false
  function read(): Promise<void> {
    if (reading) {
      again = true
      return reading
    }
    reading = (async () => {
      do {
        again = false
        const got = await ask<{ copies?: Copy[] }>({ method: 'GET', path: '/copies' }).catch(() => null)
        if (over) return
        // An engine that does not write yet is as none. One that did not answer this once is still there.
        if (!got) {
          noteSidesKnown()
          continue
        }
        const copies = got.copies ?? []
        const changes = new Map(state.changes)
        for (const space of changes.keys()) if (!copies.some((c) => c.space === space)) changes.delete(space)
        set({ on: true, copies, changes })
        for (const c of copies) {
          // Changes of an earlier start: the space is the device's until the server has them.
          if (!syncedAt.has(c.space) && opens(c) && (c.unsent > 0 || pagesOf(c.space).length > 0))
            move(c.space, 'device')
          if (syncedAt.has(c.space) && syncedAt.get(c.space) !== c.synced && isHere(c.space)) on.renewed(c.space)
          syncedAt.set(c.space, c.synced)
        }
        decide()
        noteSidesKnown()
        await Promise.all(copies.map(changesOf))
      } while (again && !over)
    })().finally(() => (reading = null))
    return reading
  }

  function decide() {
    const away = connection.state() === 'away'
    for (const space of spacesHere()) {
      const c = copyOf(space)
      // Its copy is gone: there is nothing to ask.
      if (!c || !opens(c)) move(space, 'server')
      else if (!away) void giveBack(space)
    }
    if (away) for (const c of state.copies) if (opens(c) && !isHere(c.space)) move(c.space, 'device')
  }
  function move(space: string, to: 'server' | 'device') {
    moveSpace(space, to)
    stay(space, null)
    on.moved(space)
  }
  function stay(space: string, why: string | null) {
    if ((state.stays.get(space) ?? null) === why) return
    const stays = new Map(state.stays)
    if (why === null) stays.delete(space)
    else stays.set(space, why)
    set({ stays })
  }

  const returning = new Set<string>()
  const wanted = (space: string) => !over && isHere(space) && connection.state() !== 'away'
  async function giveBack(space: string) {
    if (returning.has(space)) return
    returning.add(space)
    let wait = handBack.first
    try {
      while (wanted(space)) {
        const why = await tryToGive(space).catch(() => 'offline')
        if (over || !isHere(space)) return
        if (why === null) {
          move(space, 'server')
          // The page that is on the screen: what others wrote meanwhile is shown.
          return editorsOf(space).forEach((c) => c.noticeVisible())
        }
        // Typing is no reason to wait longer the next time, nor anything to say.
        if (why !== 'typing') stay(space, why)
        await pause(why === 'typing' ? handBack.still : wait)
        if (why !== 'typing') wait = Math.min(wait * 2, handBack.longest)
      }
    } finally {
      returning.delete(space)
    }
  }
  // null: the server has everything, and may be asked.
  async function tryToGive(space: string): Promise<string | null> {
    const here = () => editorsOf(space).filter((c) => sideOf(space, c.page.id) === 'device')
    const marks = () => new Map(here().map((c) => [c, c.textMark]))
    if (here().some((c) => c.state === 'conflict')) return 'conflict'
    const before = marks()
    await pause(before.size ? handBack.still : 0)
    const typed = (was: Map<SaveController, string>) => here().some((c) => c.hasUnsaved() || was.get(c) !== c.textMark)
    if (typed(before)) return 'typing'
    // Their drafts go to the files first: the engine would do it, and the editors would not know.
    await Promise.all(here().map((c) => c.commit()))
    if (here().some((c) => c.state !== 'saved')) return 'typing'
    // A page that was just left is still being saved.
    await savesOf(space)
    if (!(await handOver(space))) return 'window'
    const was = marks()
    const written = deviceWrites(space)
    const said = await ask<{ settled?: boolean; reason?: string }>({
      method: 'POST',
      path: at(space, 'settle'),
      patient: true,
    })
    if (said.settled !== true) return said.reason ?? 'unsent'
    // What came in between was not in what the engine looked at.
    const now = deviceWrites(space)
    if (written.now > 0 || now.now > 0 || now.all !== written.all || typed(was)) return 'typing'
    return connection.state() === 'away' ? 'offline' : null
  }
  const pagesOf = (space: string) =>
    storedDraftsOf(person)
      .filter((d) => d.device && d.confirmed === undefined && d.id.split('/')[1] === encodeURIComponent(space))
      .map((d) => d.id)
  // Texts of this window that were typed on the device's pages and did not get there, as when the app was ended.
  async function handOver(space: string): Promise<boolean> {
    const refs = pagesOf(space)
    if (refs.length === 0) return true
    const [{ sendNow }, { unsentOf }] = await Promise.all([import('@/editor/draftSender'), import('@/editor/unsentOf')])
    const texts = unsentOf(person).filter((x) => x.kind === 'page' && refs.includes(x.ref))
    await sendNow(person, texts, { onSent: () => undefined, onNote: () => undefined })
    return pagesOf(space).length === 0
  }

  const off = [
    onCopiesChanged(() => void read()),
    connection.subscribe(() => {
      decide()
      if (!state.on) void read()
    }),
  ]
  void read()
  refresh = () => {
    asked++
    return read()
  }
  return () => {
    over = true
    refresh = null
    off.forEach((fn) => fn?.())
    copiesOf(null)
    set(NONE)
  }
}

let refresh: (() => Promise<void>) | null = null
/** What the engine has now, with its lists, for what must not go by the last word of it. */
export async function readCopies(): Promise<void> {
  await refresh?.()
}

/**
 * Sends what a kept space has, for who signs out. Resolves to why something is left, null for nothing. (The space may stay
 * with the device; signing out ends it.)
 */
export async function sendCopy(space: string): Promise<string | null> {
  try {
    const said = await ask<{ settled?: boolean; reason?: string }>({
      method: 'POST',
      path: at(space, 'settle'),
      patient: true,
    })
    return said.settled === true ? null : (said.reason ?? 'unsent')
  } catch {
    return 'offline'
  }
}

/**
 * The person was told of `n` texts kept beside a space, which starts the time until they are deleted. With another number
 * by now the engine notes nothing, and the copies say the new one.
 */
export async function toldOfAside(space: string, n: number): Promise<void> {
  await ask({ method: 'POST', path: at(space, 'aside'), body: { shown: n } })
  await readCopies()
}
