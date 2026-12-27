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

import type { KeyValueStorage } from '@/editor/draftStore'
import { inShell } from './shell'

export interface Change {
  key: string
  // null: removed.
  value: string | null
  n: number
}
export interface ChangeTable {
  all(): Promise<Change[]>
  put(change: Change): Promise<void>
  // Those numbered `n` or lower.
  dropUpTo(n: number): Promise<void>
}

const COUNT = 'pb.changes'
// Word to the other windows, of no use to a start.
const PASSING = 'pb.saved.'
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
// Written in this window before the table was read: it is later than all that is in it.
const changed = new Set<string>()

const bare = (): Storage | null => {
  try {
    return window.localStorage
  } catch {
    return null
  }
}
const counted = (storage: Storage): number => Number(storage.getItem(COUNT)) || 0

function note(storage: Storage, key: string, value: string | null): void {
  const to = theTable()
  if (!to || key.startsWith(PASSING)) return
  last = Math.max(Date.now(), last + 1, counted(storage) + 1)
  // (Before the table was read the storage may lack changes with a lower number.)
  if (restored) {
    try {
      storage.setItem(COUNT, String(last))
    } catch {
      // It is full: the change is put back once more, which changes nothing.
    }
  } else changed.add(key)
  void to.put({ key, value, n: last }).catch(() => undefined)
}

const lasting: KeyValueStorage = {
  get length() {
    return window.localStorage.length
  },
  key: (i) => window.localStorage.key(i),
  getItem: (key) => window.localStorage.getItem(key),
  setItem(key, value) {
    window.localStorage.setItem(key, value)
    note(window.localStorage, key, value)
  },
  removeItem(key) {
    // (One the storage has lost may be in the table still.)
    if (restored && window.localStorage.getItem(key) === null) return
    window.localStorage.removeItem(key)
    note(window.localStorage, key, null)
  },
}

/** The storage of the web view, for what must not be lost; null where there is none. */
export function lastingStorage(): KeyValueStorage | null {
  const storage = bare()
  return storage && inShell() && theTable() ? lasting : storage
}

/** Before the first screen of an app: what its storage lost with the last end is put back. */
export async function restoreStorage(): Promise<void> {
  const storage = bare()
  const from = inShell() && storage ? theTable() : null
  if (!storage || !from) return
  const has = counted(storage)
  const work = from.all().then((all) => {
    let whole = true
    for (const { key, value, n } of all.filter((c) => c.n > has).sort((a, b) => a.n - b.n)) {
      last = Math.max(last, n)
      if (changed.has(key)) continue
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
    if (last > has) storage.setItem(COUNT, String(last))
    void from.dropUpTo(Math.min(has, Date.now() - DAY)).catch(() => undefined)
  })
  let late: ReturnType<typeof setTimeout> | undefined
  await Promise.race([work.catch(() => undefined), new Promise<void>((r) => (late = setTimeout(r, patience.open)))])
  clearTimeout(late)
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
