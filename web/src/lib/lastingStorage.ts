// What a person did on this device must be known to it at the next start (docs/design/apps.md §9.5). A web view writes its
// storage to the disk late: seconds after a change, up to minutes when there were many. An app that the system ends, or
// that is swiped away, loses what was written last: a text, that the introduction was skipped. Its database is written at
// once. So in an app every change made through `lastingStorage` goes to a table of the database too, and a start puts
// back what the storage has lost. A browser has its storage alone, as before.
//
//   - Each change has a number, larger than all before it, which the storage keeps as well: it is written to the disk in
//     order, so a start finds there which changes it has. Only later ones are put back. A second window of a running app
//     finds nothing to put back.
//   - A removal is a change like any other: what was let go does not come back.
//   - What the storage has for a day is not needed in the table.
//   - The table belongs to the storage that has its id. The shell empties the storage at a sign-out, before any script of
//     the page, and cannot be relied on to empty the database too: a table of another id, or of none, is never read and is
//     emptied. (So the changes of an app's first seconds, before the id is on the disk, are lost with a kill.)
//   - A shell that was ended within half a minute of a sign-out empties the storage once more at the next start, as the
//     first time may not be on the disk. It leaves the word of who has signed in since, and that alone. What that person did
//     here meanwhile is theirs and is put back: a storage without an id that says who is signed in takes the table's.

import type { KeyValueStorage } from '@/editor/draftStore'
import { inShell } from './shell'
import { viewAsId } from './viewAs'

export interface Change {
  key: string
  // null: removed.
  value: string | null
  n: number
  // The id of the storage it was made in.
  of: string
  // Who was signed in then, '' for nobody.
  who?: string
}
export interface ChangeTable {
  all(): Promise<Change[]>
  put(change: Change): Promise<void>
  // Those numbered `n` or lower go.
  dropUpTo(n: number): Promise<void>
  // Those of another storage go.
  keepOnly(of: string): Promise<void>
}

const STATE = 'pb.changes'
// Word to the other windows, of no use to a start.
const PASSING = 'pb.saved.'
// Who is signed in. The shell can take this away alone, and leave the rest with its id: where the storage does not say it,
// nobody is.
const SIGNED_IN = 'pb.signedIn'
const DAY = 86_400_000
// A start does not wait longer for the table, in ms. What comes later is put back all the same.
export const patience = { open: 500 }

let table: ChangeTable | null | undefined
/** For tests: as in an app that starts with this table. */
export function setChangeTable(t: ChangeTable | null): void {
  table = t
  restored = false
  last = 0
  changed.clear()
}
const theTable = () => (table === undefined ? (table = 'indexedDB' in globalThis ? openTable() : null) : table)

let restored = false
let last = 0
// What is on its way into the table, as long as it is.
let noting: Promise<void> | null = null
/** Before the page is loaded anew: null when all that was written is in the table. */
export const whenNoted = (): Promise<void> | null => noting
// Written in this window before the table was read, so later than all that is in it: what was there before, and the number
// of the first of these changes.
const changed = new Map<string, { before: string | null; n: number }>()

const bare = (): Storage | null => {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

// What the storage says of itself: its id, the number up to which it has every change, and the later ones it has as well,
// by key, which were made in a window that had not read the table.
interface State {
  id: string
  n: number
  later?: Record<string, number>
}
function stateOf(storage: Storage): State | null {
  try {
    const s = JSON.parse(storage.getItem(STATE) ?? 'null') as State | null
    return s && typeof s.id === 'string' && typeof s.n === 'number' ? s : null
  } catch {
    return null
  }
}
function keepState(storage: Storage, s: State): boolean {
  try {
    storage.setItem(STATE, JSON.stringify(s))
    return true
  } catch {
    return false
  }
}
// The storage is new, or was emptied: what the table has is of no use to it.
const newState = (): State => ({
  id: Array.from(crypto.getRandomValues(new Uint32Array(4)), (x) => x.toString(36)).join(''),
  n: 0,
})
function begin(storage: Storage, to: ChangeTable): State | null {
  const s = newState()
  if (!keepState(storage, s)) return null
  restored = true
  changed.clear()
  void to.keepOnly(s.id).catch(() => undefined)
  return s
}

function note(storage: Storage, key: string, value: string | null, before: string | null): void {
  const to = theTable()
  if (!to || key.startsWith(PASSING)) return
  const s = stateOf(storage) ?? begin(storage, to)
  if (!s) return
  last = Math.max(Date.now(), last + 1, s.n + 1, ...Object.values(s.later ?? {}).map((n) => n + 1))
  // (Before the table was read the storage may lack changes with a lower number.)
  if (!restored && !changed.has(key)) changed.set(key, { before, n: last })
  // Where it is full, the change is put back once more, which changes nothing.
  keepState(storage, restored ? { id: s.id, n: last } : { ...s, later: { ...s.later, [key]: last } })
  const who = (key === SIGNED_IN ? value : storage.getItem(SIGNED_IN)) ?? ''
  const put: Promise<void> = to
    .put({ key, value, n: last, of: s.id, who })
    .catch(() => undefined)
    .then(() => void (noting === put && (noting = null)))
  noting = put
}

const lasting: KeyValueStorage = {
  get length() {
    return window.localStorage.length
  },
  key: (i) => window.localStorage.key(i),
  getItem: (key) => window.localStorage.getItem(key),
  setItem(key, value) {
    const before = restored ? null : window.localStorage.getItem(key)
    window.localStorage.setItem(key, value)
    note(window.localStorage, key, value, before)
  },
  removeItem(key) {
    const before = window.localStorage.getItem(key)
    // (One the storage has lost may be in the table still.)
    if (restored && before === null) return
    window.localStorage.removeItem(key)
    note(window.localStorage, key, null, before)
  },
}

/** The storage of the web view, for what must not be lost; null where there is none. */
export function lastingStorage(): KeyValueStorage | null {
  const storage = bare()
  // (A tab that views the app as a person writes nothing here: lib/viewAs.)
  return storage && inShell() && viewAsId() === null && theTable() ? lasting : storage
}

// What the person did here since they signed in, and what was chosen in the same storage before anybody had (the language).
function ofPerson(all: Change[], person: string): Change[] {
  const newest = all.filter((c) => c.who === person).sort((a, b) => b.n - a.n)[0]
  return newest ? all.filter((c) => c.of === newest.of && (c.who === person || c.who === '')) : []
}

let restoring: Promise<void> = Promise.resolve()
/** Once the table was read, which can be after the first screen, or cannot be. */
export const whenRestored = (): Promise<void> => restoring

/** Whether the storage has all that was written here, as far as is known: false until what it lost is put back. */
export const isRestored = (): boolean => restored || lastingStorage() !== lasting

/**
 * Before the first screen of an app: what its storage lost with the last end is put back. `late` is given what the table
 * had of a key that was written meanwhile, with what was there before that, and says whether that is safe now.
 */
export async function restoreStorage(
  late: (key: string, value: string, before: string | null) => boolean = () => true,
): Promise<void> {
  const storage = bare()
  const from = inShell() && viewAsId() === null && storage ? theTable() : null
  if (!storage || !from) return
  const person = storage.getItem(SIGNED_IN)
  const isSwept = !stateOf(storage)
  if (isSwept && (!person || !keepState(storage, newState()))) return void begin(storage, from)
  const work = from.all().then((all) => {
    // As it is now: other windows have written since, or the storage was emptied.
    const s = stateOf(storage)
    if (!s || restored) return
    let whole = true
    const lost = isSwept ? ofPerson(all, person!) : all.filter((c) => c.of === s.id && c.n > s.n)
    // They are this storage's from now on.
    if (isSwept) {
      for (const c of lost) if (!changed.has(c.key)) void from.put({ ...c, of: s.id }).catch(() => undefined)
      void from.keepOnly(s.id).catch(() => undefined)
    }
    for (const { key, value, n } of lost.sort((a, b) => a.n - b.n)) {
      last = Math.max(last, n)
      const now = storage.getItem(key)
      if (value === now || (key === SIGNED_IN && now === null)) continue
      const mine = changed.get(key)
      if (mine) {
        // Typed on without it: it was not on the screen.
        if (value !== null && n < mine.n && value !== mine.before && !late(key, value, mine.before)) whole = false
        continue
      }
      if ((s.later?.[key] ?? 0) >= n) continue
      try {
        if (value === null) storage.removeItem(key)
        else storage.setItem(key, value)
      } catch {
        // No room: it stays in the table, for another start.
        whole = false
      }
    }
    if (!whole) return
    restored = true
    changed.clear()
    // (`late` has written, and been noted.)
    const then = stateOf(storage) ?? s
    keepState(storage, { id: s.id, n: Math.max(last, then.n, ...Object.values(then.later ?? {})) })
    void from.dropUpTo(Math.min(s.n, Date.now() - DAY)).catch(() => undefined)
    if (all.some((c) => c.of !== s.id)) void from.keepOnly(s.id).catch(() => undefined)
  })
  restoring = work.catch(() => undefined)
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([restoring, new Promise<void>((r) => (timer = setTimeout(r, patience.open)))])
  clearTimeout(timer)
}

const TABLE = 'changes'
function openTable(name = 'pb.changes'): ChangeTable {
  let db: Promise<IDBDatabase> | null = null
  const open = () =>
    (db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const asked = indexedDB.open(name, 1)
      asked.onupgradeneeded = () => asked.result.createObjectStore(TABLE, { keyPath: 'key' }).createIndex('n', 'n')
      asked.onsuccess = () => {
        const it = asked.result
        it.onclose = () => void (db = null)
        it.onversionchange = () => {
          it.close()
          db = null
        }
        resolve(it)
      }
      asked.onerror = () => reject(asked.error ?? new Error('not opened'))
    }).catch((e: unknown) => {
      db = null
      throw e
    }))
  // The system may take the database from an app in the background: it is opened once more.
  async function run<T>(mode: IDBTransactionMode, work: (t: IDBObjectStore) => IDBRequest<T> | void, again = true) {
    const it = await open()
    let tx: IDBTransaction
    try {
      tx = it.transaction(TABLE, mode)
    } catch (e) {
      db = null
      if (again) return run(mode, work, false)
      throw e
    }
    return new Promise<T | undefined>((resolve, reject) => {
      const asked = work(tx.objectStore(TABLE))
      tx.oncomplete = () => resolve(asked ? asked.result : undefined)
      tx.onabort = () => reject(tx.error ?? new Error('not written'))
    })
  }
  return {
    all: async () => (await run<Change[]>('readonly', (t) => t.getAll())) ?? [],
    put: async (change) => void (await run('readwrite', (t) => void t.put(change))),
    keepOnly: async (of) =>
      void (await run('readwrite', (t) => {
        const walk = t.openCursor()
        walk.onsuccess = () => {
          const at = walk.result
          if (!at) return
          if ((at.value as Change).of !== of) at.delete()
          at.continue()
        }
      })),
    dropUpTo: async (n) =>
      void (await run('readwrite', (t) => {
        const walk = t.index('n').openKeyCursor(IDBKeyRange.upperBound(n))
        walk.onsuccess = () => {
          const at = walk.result
          if (!at) return
          t.delete(at.primaryKey)
          at.continue()
        }
      })),
  }
}
