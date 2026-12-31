// What waits in the shell's outbox, as this person may see it (docs/design/apps.md §7.11): listed again when the shell
// says so, and counted before somebody signs out. No React.

import { actingPersonId } from './currentPerson'
import { nameOf } from './sharedIn'
import { readJournal, removeJournal, SHARED_KEY, writeJournal, type Journal } from './sharedSaver'
import { doneShared, listShared, type SharedItem } from './shell'

export interface Box {
  // Whose list it is; null: nobody's (signed out, or a place without accounts).
  person: string | null
  items: SharedItem[]
  // Goes up with every change, of a journal as well.
  version: number
}
let box: Box = { person: null, items: [], version: 0 }
const listeners = new Set<() => void>()
function set(next: Partial<Box>) {
  box = { ...box, ...next, version: box.version + 1 }
  listeners.forEach((fn) => fn())
}
export const sharedBox = {
  get: () => box,
  subscribe: (fn: () => void) => {
    listeners.add(fn)
    return () => void listeners.delete(fn)
  },
  // A journal was written.
  changed: () => set({}),
}

export function setJournal(id: string, change: (j: Journal) => Journal): Journal {
  const next = change(readJournal(id))
  writeJournal(id, next)
  sharedBox.changed()
  return next
}

// Whether the item is another person's: it came while nobody was signed in, and somebody saw it since.
const anothers = (j: Journal, person: string | null) => j.who !== undefined && j.who !== person

// Journals that say `done` and whose item has gone: the app was ended right after `share.done`.
function clearDone(listed: Set<string>, person: string | null) {
  try {
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? '')
    for (const key of keys) {
      const id = key.slice(SHARED_KEY.length)
      if (!key.startsWith(SHARED_KEY) || id.startsWith('#') || listed.has(id)) continue
      const j = readJournal(id)
      if (j.done && (j.who ?? null) === person) removeJournal(id)
    }
  } catch {
    // They stay.
  }
}

// The last request wins: an answer that was on its way meanwhile says less.
let asked = 0
/**
 * Asks the shell, and keeps what `person` may see. Null where it does not say, or where another person is here by then:
 * the list stays as it was, and nothing is claimed.
 */
export async function listFor(person: string | null): Promise<SharedItem[] | null> {
  if (actingPersonId() !== person) return null
  const mine = ++asked
  const all = await listShared()
  if (mine !== asked || all === null || actingPersonId() !== person) return null
  clearDone(new Set(all.map((x) => x.id)), person)
  const items = all.filter((item) => !anothers(readJournal(item.id), person))
  // An item that came while nobody was signed in belongs to whoever signs in next.
  if (person !== null)
    for (const { id } of items) {
      const j = readJournal(id)
      if (j.who !== undefined) continue
      try {
        writeJournal(id, { ...j, who: person })
      } catch {
        // It is claimed once there is room.
      }
    }
  set({ person, items })
  return items
}

/** Another person, or nobody: nothing of the list before stays. */
export function forgetShared(): void {
  asked++
  set({ person: null, items: [] })
}

/**
 * The item is saved and the shell has taken the word. It leaves the list in the same step as its journal goes: listed
 * without one it would pass for new. An answer that is on its way may still name it, so it counts no more.
 */
export function leftBox(id: string): void {
  asked++
  set({ items: box.items.filter((x) => x.id !== id) })
}

/** The person deleted the item, or all they wanted of it has arrived. */
export async function dropShared(id: string): Promise<void> {
  try {
    writeJournal(id, { ...readJournal(id), done: true })
  } catch {
    // The shell is told all the same.
  }
  if (await doneShared(id)) {
    removeJournal(id)
    set({ items: box.items.filter((x) => x.id !== id) })
  } else sharedBox.changed()
}

/** The items that are not saved, of `person` (null: of anybody), as they are counted before a sign-out. */
export function sharedWaiting(person: string | null): { id: string; name: string; raw: string }[] {
  if (person !== null && box.person !== person) return []
  return box.items.flatMap((item) => {
    const j = readJournal(item.id)
    return j.done ? [] : [{ id: item.id, name: nameOf(item, j.text), raw: JSON.stringify([item.at, j]) }]
  })
}

// While somebody signs out nothing is saved.
let held = 0
const stops = new Set<() => void>()
export const sharingHeld = () => held > 0
export function onSharingHeld(stop: () => void): () => void {
  stops.add(stop)
  return () => void stops.delete(stop)
}
export function holdSharing(): () => void {
  held++
  stops.forEach((stop) => stop())
  return () => {
    held--
    if (held === 0) sharedBox.changed()
  }
}
