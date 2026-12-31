// The spaces an app keeps on the device (docs/design/milestones/server-spaces-offline.md, §4.3): what the engine
// says of them, which of them are asked of it (lib/deviceSides), and what in them the server does not have.
//
//   - Without a connection every space whose copy can be opened goes to the device at once.
//   - With one again it is handed back: once nobody types on a page of it, what this window has of it is on the device,
//     and the engine says that the server has everything (`settle`). Until then it stays with the device, and says why.
//   - The windows of an app are on the same side. Any of them moves a space to the device, and one leads and hands it back
//     (lib/otherWindows): all of them have to be ready, and again once the server has everything. Alone, a window leads.
//   - An engine that does not answer changes no side. What is with the device stays there, in a window that opens then too.
//   - Without the engine, or with one that does not write yet, nothing here does anything.

import { onEngineBack, toDevice, type ToDevice } from '@/api/engine'
import type { Page, PageList, PageMeta, PageSummary } from '@/api/types'
import { connection } from '@/api/exchange'
import { storedDraftsOf } from '@/editor/draftStore'
import { editorsOf, savesOf, type SaveController } from '@/editor/saveController'
import {
  copiesOf,
  followServerWrites,
  deviceWrites,
  isHere,
  moveSpace,
  noteSidesKnown,
  sideOf,
  spacesHere,
  turned,
  turnSpace,
} from './deviceSides'
import { settleCopy } from './filesShown'
import { dropFiled } from './ownTexts'
import { joinWindows, SILENT } from './otherWindows'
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
  // new, changed, moved, deleted, draft, unreadable, newer (a newer version of the app wrote it)
  kind: string
  // Why the server does not take it.
  held?: string
  limit?: number
  // With `type_not_allowed`: what the space takes.
  allowed?: string[]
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
  // Stands for all this, for who has it deleted after they were shown it (`agree`). None where nothing would be lost with
  // the copy. It may be there without items: the copy is the last one of its space, or something is kept beside it.
  seen?: string
  // What else would be lost with the copy: all of the space, which the server does not have any more (`gone`) or the person
  // has no access to (`unshared`), and so many texts and files kept beside it, also those the person was told of.
  gone?: string
  beside?: number
}
export interface Copies {
  // The engine is there, and writes.
  on: boolean
  copies: Copy[]
  // What the server does not have, by space.
  changes: ReadonlyMap<string, Changes>
  // The spaces whose list could not be read, the last time it was asked for: nobody knows what is in them.
  unread: ReadonlySet<string>
  // The engine answered the last time it was asked for the copies.
  answers: boolean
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
  // Another window gets its pages ready, which takes the time that nobody types and a save.
  ready: 30_000,
  // It says that nothing came in between. What is written there meanwhile waits for three times as long at most, and the
  // space is not handed back after twice as long.
  word: 5_000,
  // A window that has opened asks again whom the spaces are asked of.
  learn: 250,
}

/** So many days after the person was told of them, texts kept beside a space are deleted (client/copies, goneKeep). */
export const ASIDE_DAYS = 30

const NONE: Copies = { on: false, copies: [], changes: new Map(), unread: new Set(), answers: false, stays: new Map() }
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

async function ask<T>(o: Pick<ToDevice, 'method' | 'path' | 'patient' | 'signal'> & { body?: object }): Promise<T> {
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

/** A page or file as one side has it. `why` in place of the text: `too_large`, `missing` or `not_text`. */
export interface ItemSide {
  path?: string
  size?: number
  meta?: PageMeta
  body?: string
  why?: string
}
/** A change with both versions: the one the server had last (none: it does not have it), and the one here (none: deleted). */
export interface ItemVersions {
  kind: string
  path?: string
  from?: string
  server?: ItemSide
  device?: ItemSide
}
/** What one entry of the list of changes is; null where nothing of it is unsent any more. It is only looked at. */
export async function changedItem(
  space: string,
  item: Pick<DeviceItem, 'page' | 'path'>,
  signal?: AbortSignal,
): Promise<ItemVersions | null> {
  const q = new URLSearchParams(item.page ? { page: item.page } : { path: item.path ?? '' })
  const { status, text } = await toDevice({
    method: 'GET',
    path: `${at(space, 'unsent/item')}?${q}`,
    headers: { Accept: 'application/json' },
    signal,
  })
  if (status === 404) return null
  if (status !== 200) throw new Error(`the engine answered ${status}`)
  return JSON.parse(text) as ItemVersions
}

/** The pages of a folder as the device has them, the first 200. */
export const copiedPages = (space: string, folder: string, recursive: boolean): Promise<PageSummary[]> => {
  const q = new URLSearchParams({ folder, limit: '200', ...(recursive ? { recursive: 'true' } : {}) })
  return ask<PageList>({ method: 'GET', path: `/spaces/${encodeURIComponent(space)}/pages?${q}` }).then(
    (list) => [...(list.pinned ?? []), ...list.items],
    () => [],
  )
}

// The first copy is whole, and it is not going.
export const opens = (c: Copy): boolean => c.synced !== undefined && !['making', 'removing'].includes(c.state)

// A copy of which nothing is known yet.
const NOT_YET = { state: 'making' } as Copy

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

// What the windows say to each other.
type Said =
  // A space is asked of the device from now on, or of the server again; or it stays with the device, and why.
  | { is: 'here'; space: string }
  | { is: 'moved'; space: string }
  | { is: 'stays'; space: string; why: string | null }
  // The server can be reached.
  | { is: 'back' }
  // A window has opened, and is told where the spaces are.
  | { is: 'opened' }
  | { is: 'sides'; here: string[]; stays: [string, string][] }
// `ready`: nobody types on a page of the space, and the device has all of it. `still`: that is so yet. The answer is why
// not, or null.
interface Asked {
  is: 'ready' | 'still'
  space: string
}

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
  // With the device by what an earlier time noted, or another window: until somebody who knows has said so.
  const noted = new Set(spacesHere())
  // The numbers its list of changes was read for.
  const readFor = new Map<string, string>()
  // Goes up when the lists are to be read again whatever the numbers are.
  let asked = 0
  // What that was when the list of a space was read last.
  const askedFor = new Map<string, number>()
  const syncedAt = new Map<string, number | undefined>()
  // The spaces the other windows have with the device.
  const theirs = new Set<string>()

  async function changesOf(c: Copy): Promise<void> {
    const numbers = `${asked} ${c.unsent} ${c.held} ${c.conflicts}`
    if (readFor.get(c.space) === numbers) return
    // (The number may be an old one, so who must not go by it has the list read all the same.)
    if (c.unsent + c.conflicts === 0 && (askedFor.get(c.space) ?? 0) === asked) {
      readFor.set(c.space, numbers)
      const changes = new Map(state.changes)
      if (changes.delete(c.space)) set({ changes })
      return
    }
    if (!opens(c)) return
    // (Not read now, it is at the next word of the engine's.)
    const got = await ask<Changes>({ method: 'GET', path: at(c.space, 'unsent') }).catch(() => null)
    if (over) return
    if (!got !== state.unread.has(c.space)) {
      const unread = new Set(state.unread)
      if (got) unread.delete(c.space)
      else unread.add(c.space)
      set({ unread })
    }
    if (!got) return
    readFor.set(c.space, numbers)
    askedFor.set(c.space, asked)
    set({
      changes: new Map(state.changes).set(c.space, {
        items: got.items ?? [],
        conflicts: got.conflicts ?? [],
        seen: got.seen,
        gone: got.gone,
        beside: got.beside,
      }),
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
          set({ answers: false, unread: new Set(state.copies.filter(opens).map((c) => c.space)) })
          void agreed.then(noteKnown)
          continue
        }
        const copies = got.copies ?? []
        const changes = new Map(state.changes)
        for (const space of changes.keys()) if (!copies.some((c) => c.space === space)) changes.delete(space)
        set({ on: true, answers: true, copies, changes })
        for (const c of copies) {
          // Changes of an earlier start: the space is the device's until the server has them.
          if (!syncedAt.has(c.space) && !isHere(c.space) && opens(c) && (c.unsent > 0 || pagesOf(c.space).length > 0))
            move(c.space, 'device')
          if (syncedAt.has(c.space) && syncedAt.get(c.space) !== c.synced && isHere(c.space)) on.renewed(c.space)
          if (syncedAt.get(c.space) !== c.synced && c.synced !== undefined)
            void dropFiled(person, c.space, c.synced, (page) => copiedPage(c.space, page))
          syncedAt.set(c.space, c.synced)
        }
        join()
        decide()
        void agreed.then(noteKnown)
        await Promise.all(copies.map(changesOf))
      } while (again && !over)
    })().finally(() => (reading = null))
    return reading
  }

  function decide() {
    // Nothing is known of the copies yet.
    if (!state.on) return
    const away = connection.state() === 'away'
    for (const space of spacesHere()) {
      const c = copyOf(space)
      // Its copy is gone: there is nothing to ask. (Every window sees that by itself.)
      if (!c || !opens(c)) {
        theirs.delete(space)
        place(space, 'server')
      } else if (!away && windows.leads()) void giveBack(space)
    }
    if (away) for (const c of state.copies) if (opens(c) && !isHere(c.space)) move(c.space, 'device')
  }
  function place(space: string, to: 'server' | 'device') {
    moveSpace(space, to)
    turned(space)
    stay(space, null)
    on.moved(space)
  }
  function move(space: string, to: 'server' | 'device') {
    windows.tell({ is: to === 'device' ? 'here' : 'moved', space } satisfies Said)
    place(space, to)
  }
  function stay(space: string, why: string | null) {
    if ((state.stays.get(space) ?? null) === why) return
    const stays = new Map(state.stays)
    if (why === null) stays.delete(space)
    else stays.set(space, why)
    set({ stays })
  }

  // --- the other windows ---
  const windows = joinWindows(`pb.copies/${person}`, {
    told: (message) => {
      if (!over) told(message as Said)
    },
    asked: async (question) => {
      const { is, space } = question as Asked
      if (over) return null
      if (connection.state() === 'away') {
        connection.check()
        return 'offline'
      }
      if (is === 'ready') {
        const why = await ready(space)
        if (why === null) prepare(space)
        return why
      }
      const why = still(space)
      if (why === null) turnSpace(space, 3 * handBack.word)
      return why
    },
  })
  function told(said: Said) {
    switch (said.is) {
      case 'here':
        theirs.add(said.space)
        join()
        // It may know better than a window nobody looks at, which does not ask by itself.
        if (connection.state() !== 'away') windows.tell({ is: 'back' } satisfies Said)
        return decide()
      case 'moved':
        theirs.delete(said.space)
        turned(said.space)
        if (isHere(said.space)) returned(said.space)
        return decide()
      case 'stays':
        turned(said.space)
        return stay(said.space, said.why)
      case 'back':
        if (!windows.leads()) return
        connection.check()
        return nudge()
      case 'opened':
        if (windows.leads()) windows.tell({ is: 'sides', here: spacesHere(), stays: [...state.stays] } satisfies Said)
        return
      case 'sides':
        if (!learning) return
        learning = false
        said.here.forEach((space) => theirs.add(space))
        // Handed back just as this window opened.
        for (const space of noted) if (!theirs.has(space) && isHere(space)) returned(space)
        join()
        said.stays.forEach(([space, why]) => stay(space, why))
        know()
    }
  }
  // The spaces of the others are with the device here too: those whose copy this window knows by now, and all of them while
  // the engine has not said what it has. Whoever leads says it
  // again, so that all of them end with the same whatever crossed it.
  function join() {
    for (const space of theirs) {
      if (isHere(space) || (state.on && !opens(copyOf(space) ?? NOT_YET))) continue
      if (windows.leads()) move(space, 'device')
      else place(space, 'device')
    }
  }
  // A window that opens asks the others first; the one that leads has nobody to ask.
  let learning = true
  let know = () => {}
  const agreed = Promise.race([windows.leading, new Promise<void>((r) => (know = r))])
  void windows.leading.then(() => {
    learning = false
    if (!over) decide()
  })
  void (async () => {
    // (The first turn is for the lock of a window that is alone.)
    for (await pause(0); learning && !over; await pause(handBack.learn)) windows.tell({ is: 'opened' } satisfies Said)
  })()
  const noteKnown = () => {
    if (!over) noteSidesKnown()
  }

  // --- handing back ---
  const returning = new Set<string>()
  const wanted = (space: string) => !over && windows.leads() && isHere(space) && connection.state() !== 'away'
  // The waits between two tries, which end early when something has changed.
  const waits = new Set<() => void>()
  const nudge = () => [...waits].forEach((end) => end())
  /** Whether it was ended early. */
  const rest = (ms: number) =>
    new Promise<boolean>((r) => {
      const end = (early: boolean) => {
        clearTimeout(timer)
        waits.delete(now)
        r(early)
      }
      const now = () => end(true)
      const timer = setTimeout(() => end(false), ms)
      waits.add(now)
    })
  // It is the server's again: the page that is on the screen shows what others wrote meanwhile.
  function returned(space: string) {
    place(space, 'server')
    editorsOf(space).forEach((c) => {
      c.noticeVisible()
      if (document.visibilityState === 'hidden') c.noticeHidden()
    })
  }
  async function giveBack(space: string) {
    if (returning.has(space)) return
    returning.add(space)
    let wait = handBack.first
    try {
      while (wanted(space)) {
        const why = await tryToGive(space).catch(() => 'offline')
        if (over || !isHere(space)) return
        if (why === null) {
          windows.tell({ is: 'moved', space } satisfies Said)
          theirs.delete(space)
          return returned(space)
        }
        // Typing is no reason to wait longer the next time, nor anything to say.
        if (why !== 'typing') stay(space, why)
        windows.tell({ is: 'stays', space, why: state.stays.get(space) ?? null } satisfies Said)
        const early = await rest(why === 'typing' ? handBack.still : wait)
        if (early) wait = handBack.first
        else if (why !== 'typing') wait = Math.min(wait * 2, handBack.longest)
      }
    } finally {
      returning.delete(space)
    }
  }
  const others = async (is: Asked['is'], space: string) =>
    (await windows.ask({ is, space } satisfies Asked, is === 'ready' ? handBack.ready : handBack.word)).map((why) =>
      // One that is there and says nothing may have text.
      why === SILENT ? 'typing' : (why as string | null),
    )
  const firstOf = (all: (string | null)[]) => all.find((why) => why && why !== 'typing') ?? all.find(Boolean) ?? null
  // null: the server has everything, and may be asked.
  async function tryToGive(space: string): Promise<string | null> {
    const no = firstOf(await Promise.all([ready(space), others('ready', space).then(firstOf)]))
    if (no) return no
    // (Only now: a text of another window's is on its way until that one is ready.)
    // Nobody is signed in any more by then, or somebody else: nothing is asked of the engine for the one who was.
    const left = over ? 'offline' : await handOver(space)
    if (left) return left
    if (over) return 'offline'
    prepare(space)
    const said = await settleCopy(space)
    if (said.settled !== true) return said.reason ?? 'unsent'
    // What came in between was not in what the engine looked at.
    const since = performance.now()
    const typed = firstOf(await others('still', space))
    if (typed) return typed
    // (After that time the others write again.)
    return performance.now() - since > 2 * handBack.word ? 'typing' : still(space)
  }
  const onDevice = (space: string) => editorsOf(space).filter((c) => sideOf(space, c.page.id) === 'device')
  const marksOf = (space: string) => new Map(onDevice(space).map((c) => [c, c.textMark]))
  const typedSince = (space: string, was: Map<SaveController, string>) =>
    onDevice(space).some((c) => c.hasUnsaved() || was.get(c) !== c.textMark)
  // This window's part: nobody types here, and the device has what was typed.
  async function ready(space: string): Promise<string | null> {
    if (onDevice(space).some((c) => c.state === 'conflict')) return 'conflict'
    const before = marksOf(space)
    await pause(before.size ? handBack.still : 0)
    if (typedSince(space, before)) return 'typing'
    // Their drafts go to the files first: the engine would do it, and the editors would not know.
    await Promise.all(onDevice(space).map((c) => c.commit()))
    if (onDevice(space).some((c) => c.state !== 'saved')) return 'typing'
    // A page that was just left is still being saved.
    await savesOf(space)
    return null
  }
  // How it was when this window was ready, by space.
  const prepared = new Map<string, { marks: Map<SaveController, string>; writes: number }>()
  const prepare = (space: string) => {
    const { now, all } = deviceWrites(space)
    // (One that is under way counts as one to come.)
    prepared.set(space, { marks: marksOf(space), writes: all - now })
  }
  function still(space: string): string | null {
    // (A window that opened since has nothing, unless something was written there.)
    const { marks, writes } = prepared.get(space) ?? { marks: marksOf(space), writes: 0 }
    const now = deviceWrites(space)
    if (now.now > 0 || now.all !== writes || typedSince(space, marks)) return 'typing'
    return connection.state() === 'away' ? 'offline' : null
  }
  const pagesOf = (space: string) =>
    storedDraftsOf(person)
      .filter((d) => d.device && d.confirmed === undefined && d.id.split('/')[1] === encodeURIComponent(space))
      .map((d) => d.id)
  // Texts that were typed on the device's pages and did not get there, as when the app was ended. Says why one is left.
  async function handOver(space: string): Promise<string | null> {
    const refs = pagesOf(space)
    if (refs.length === 0) return null
    const [{ sendNow }, { unsentOf }] = await Promise.all([import('@/editor/draftSender'), import('@/editor/unsentOf')])
    const texts = unsentOf(person).filter((x) => x.kind === 'page' && refs.includes(x.ref))
    const left = await sendNow(person, texts, { onSent: () => undefined, onNote: () => undefined })
    if (pagesOf(space).length === 0) return null
    // Another window has the page open, and somebody types there again.
    return left.size > 0 && [...left.values()].every((why) => why === 'elsewhere') ? 'typing' : 'window'
  }

  const off = [
    onCopiesChanged(() => void read()),
    connection.subscribe(() => {
      decide()
      if (!state.on) void read()
    }),
    // The one that leads may be a window nobody looks at, which does not ask by itself.
    connection.onBack(() => {
      windows.tell({ is: 'back' } satisfies Said)
      nudge()
    }),
    // The engine was away and answers again: what waits for it goes on, without a key being pressed.
    onEngineBack(() => {
      for (const space of spacesHere()) {
        onDevice(space).forEach((c) => c.noticeEngine())
        on.moved(space)
      }
      nudge()
    }),
  ]
  // What this window saves to the server is fetched some seconds later, not with the engine's next minute: the network may be
  // gone by then. The engine asks once for many saves (client/copies, Saved). (An older one has no such call.)
  followServerWrites({
    keeps: (space) => opens(copyOf(space) ?? NOT_YET),
    synced: (space) => copyOf(space)?.synced ?? 0,
    wrote: (space) => void ask({ method: 'POST', path: at(space, 'saved') }).catch(() => undefined),
  })
  void read()
  refresh = () => {
    asked++
    return read()
  }
  toDeviceNow = (space) => move(space, 'device')
  return () => {
    over = true
    refresh = toDeviceNow = null
    off.forEach((fn) => fn?.())
    followServerWrites(null)
    windows.leave()
    nudge()
    copiesOf(null)
    set(NONE)
  }
}

// How long something new that can be made on the device as well waits for the server to answer at all. Tests shorten it.
export const noteSide = { soon: 3_000 }
/**
 * Before a note is made in a space that has a copy here: asks whether the server is there, and has the space go to the
 * device when it does not say so soon. Nothing was sent by then, so the note is made in one place alone. The space is
 * handed back as ever, once there is an answer.
 */
export async function whereAnswered(space: string): Promise<void> {
  const here = () => isHere(space) || !opens(copyOf(space) ?? NOT_YET)
  if (!toDeviceNow || here()) return
  const reached = await Promise.race([connection.sure(), pause(noteSide.soon).then(() => false)])
  if (!reached && !here()) toDeviceNow?.(space)
}

let toDeviceNow: ((space: string) => void) | null = null
let refresh: (() => Promise<void>) | null = null
/** What the engine has now, with its lists, for what must not go by the last word of it. */
export async function readCopies(): Promise<void> {
  await refresh?.()
}

/**
 * What somebody was shown of the kept spaces before they have it deleted: of each its `seen`, null where they were told that
 * nobody knows. A space that they were shown nothing of is not in it.
 */
export interface ShownCopies {
  copies: ReadonlyMap<string, string | null>
  // What is unsent of spaces that are in no list, as when the engine lost its database. Undefined where there is nothing.
  rest?: string | null
}
/** The `seen` of a copy as its list was read last (`readCopies`): undefined where nothing would be lost, null where it could
 * not be read, or there is none yet. */
export const seenOf = (space: string): string | null | undefined => {
  const list = state.changes.get(space)
  return !list || state.unread.has(space) ? null : list.seen
}
/** That of what is unsent of spaces that are in no list. */
export async function restSeen(): Promise<string | null | undefined> {
  if (!state.on) return undefined
  try {
    const { status, text } = await toDevice({ method: 'GET', path: '/unsent', headers: { Accept: 'application/json' } })
    // (An older engine has no such list.)
    if (status === 404) return undefined
    if (status !== 200) return null
    const got = JSON.parse(text) as { files: number; seen: string }
    return got.files > 0 ? got.seen : undefined
  } catch {
    return null
  }
}
/**
 * The person was shown this, and wants it deleted. The engine looks once more before it deletes anything, and refuses
 * with `unsent` when what is there is something else. It does so too when it did not hear this.
 */
export async function agree({ copies, rest }: ShownCopies): Promise<void> {
  const say = (path: string, seen: string | null) =>
    ask({ method: 'POST', path, body: seen === null ? { unknown: true } : { seen } }).catch(() => undefined)
  await Promise.all([
    ...[...copies].map(([space, seen]) => say(at(space, 'unsent/seen'), seen)),
    ...(rest === undefined ? [] : [say('/unsent/seen', rest)]),
  ])
}

/**
 * Sends what a kept space has, for who signs out. Resolves to why something is left, null for nothing. (The space may stay
 * with the device; signing out ends it.) `signal` ends the wait, also for a network on which nothing moves.
 */
export async function sendCopy(space: string, signal?: AbortSignal): Promise<string | null> {
  try {
    const said = await settleCopy(space, signal)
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
