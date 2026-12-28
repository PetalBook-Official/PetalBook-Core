// Where an app keeps the files that were opened in spaces it does not keep on the device (lib/openedFiles has the rules):
// a database of the web view's own, beside that of the pages (lib/answerShelf), so that no file takes the room of a text.
// What a file is and its bytes are in two tables: which one goes, or was opened again, is told without reading a file.

export interface FileRow {
  // The person, the organization, the space and the path from its root, as lib/lastAnswers begins its keys.
  key: string
  // Its version, as the server names it.
  etag: string | null
  type: string
  name: string
  // When the server last gave it, and when it was last opened, in ms.
  at: number
  used: number
  bytes: number
}

export interface FileShelf {
  row(key: string): Promise<FileRow | null>
  get(key: string): Promise<(FileRow & { data: ArrayBuffer }) | null>
  // `still`: asked as it is written; false once it is nobody's any more.
  put(row: FileRow, data: ArrayBuffer, still: () => boolean): Promise<void>
  touch(key: string, seen: Partial<Pick<FileRow, 'at' | 'used'>>): Promise<void>
  remove(key: string): Promise<void>
  // All that begins so.
  drop(prefix: string): Promise<void>
  // Everything but what begins so.
  keepOnly(prefix: string): Promise<void>
  clear(): Promise<void>
  // Keeps `most` bytes, what was opened last first, and nothing that was not opened since `since`.
  trim(most: number, since: number): Promise<void>
  size(prefix: string): Promise<number>
}

/** How long the database is waited for, in ms: to say what is there, to read a file, and to write or remove. */
export const patience = { ask: 500, read: 2000, write: 5000 }
/** It did not answer in that time. What was asked may still be done. */
export class Late extends Error {}
async function within<T>(ms: number, work: Promise<T>): Promise<T> {
  let late: ReturnType<typeof setTimeout> | undefined
  const over = new Promise<never>((_, no) => (late = setTimeout(() => no(new Late('the database is silent')), ms)))
  return Promise.race([work, over]).finally(() => clearTimeout(late))
}
// A database that hangs holds up nothing: whoever asks it is told that it failed.
const inTime = (s: FileShelf): FileShelf => ({
  row: (key) => within(patience.ask, s.row(key)),
  size: (prefix) => within(patience.ask, s.size(prefix)),
  get: (key) => within(patience.read, s.get(key)),
  put: (row, data, still) => within(patience.write, s.put(row, data, still)),
  touch: (key, seen) => within(patience.write, s.touch(key, seen)),
  remove: (key) => within(patience.write, s.remove(key)),
  drop: (prefix) => within(patience.write, s.drop(prefix)),
  keepOnly: (prefix) => within(patience.write, s.keepOnly(prefix)),
  clear: () => within(patience.write, s.clear()),
  trim: (most, since) => within(patience.write, s.trim(most, since)),
})

let shelf: FileShelf | null | undefined
/** For tests. */
export function useFiles(s: FileShelf | null): void {
  shelf = s && inTime(s)
}
export const theFiles = (): FileShelf | null =>
  shelf === undefined ? (shelf = 'indexedDB' in globalThis ? inTime(openFiles()) : null) : shelf

const ROWS = 'files'
const DATA = 'data'
const END = '\uffff'

export function openFiles(name = 'pb.opened'): FileShelf {
  let db: Promise<IDBDatabase> | null = null
  const open = () =>
    (db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const asked = indexedDB.open(name, 1)
      asked.onupgradeneeded = () => {
        // The size is in the index, so that room is made without a row being read.
        asked.result.createObjectStore(ROWS, { keyPath: 'key' }).createIndex('use', ['used', 'bytes'])
        asked.result.createObjectStore(DATA)
      }
      asked.onsuccess = () => {
        const it = asked.result
        const over = () => void (db = null)
        it.onclose = over
        it.onversionchange = () => {
          it.close()
          over()
        }
        resolve(it)
      }
      asked.onerror = () => reject(asked.error ?? new Error('not opened'))
    }).catch((e: unknown) => {
      db = null
      throw e
    }))

  // The system may take the database from an app in the background: it is opened once more.
  async function run<T>(
    mode: IDBTransactionMode,
    work: (rows: IDBObjectStore, data: IDBObjectStore) => (() => T) | void,
    again = true,
  ): Promise<T | undefined> {
    const it = await open()
    let tx: IDBTransaction
    try {
      tx = it.transaction([ROWS, DATA], mode)
    } catch (e) {
      db = null
      if (again) return run(mode, work, false)
      throw e
    }
    return new Promise((resolve, reject) => {
      const got = work(tx.objectStore(ROWS), tx.objectStore(DATA))
      tx.oncomplete = () => resolve(got?.())
      tx.onabort = () => reject(tx.error ?? new Error('not written'))
    })
  }
  const remove = (...ranges: IDBKeyRange[]) =>
    run('readwrite', (rows, data) => {
      for (const range of ranges) for (const t of [rows, data]) t.delete(range)
    })
  const under = (prefix: string) => IDBKeyRange.bound(prefix, prefix + END)

  return {
    row: async (key) =>
      (await run('readonly', (rows) => {
        const asked = rows.get(key) as IDBRequest<FileRow | undefined>
        return () => asked.result
      })) ?? null,
    get: async (key) =>
      (await run('readonly', (rows, data) => {
        const row = rows.get(key) as IDBRequest<FileRow | undefined>
        const bytes = data.get(key) as IDBRequest<ArrayBuffer | undefined>
        return () => (row.result && bytes.result ? { ...row.result, data: bytes.result } : null)
      })) ?? null,
    put: async (row, bytes, still) => {
      await run('readwrite', (rows, data) => {
        if (!still()) return
        rows.put(row)
        data.put(bytes, row.key)
      })
    },
    touch: async (key, seen) => {
      await run('readwrite', (rows) => {
        const asked = rows.get(key) as IDBRequest<FileRow | undefined>
        asked.onsuccess = () => asked.result && rows.put({ ...asked.result, ...seen })
      })
    },
    remove: async (key) => void (await remove(IDBKeyRange.only(key))),
    drop: async (prefix) => void (await remove(under(prefix))),
    keepOnly: async (prefix) =>
      void (await remove(IDBKeyRange.upperBound(prefix, true), IDBKeyRange.lowerBound(prefix + END, true))),
    clear: async () =>
      void (await run('readwrite', (rows, data) => {
        rows.clear()
        data.clear()
      })),
    trim: async (most, since) => {
      await run('readwrite', (rows, data) => {
        let sum = 0
        const walk = rows.index('use').openKeyCursor(null, 'prev')
        walk.onsuccess = () => {
          const at = walk.result
          if (!at) return
          const [used, bytes] = at.key as [number, number]
          sum += bytes
          if (sum > most || used < since) for (const t of [rows, data]) t.delete(at.primaryKey)
          at.continue()
        }
      })
    },
    size: async (prefix) =>
      (await run('readonly', (rows) => {
        let sum = 0
        const walk = rows.index('use').openKeyCursor()
        walk.onsuccess = () => {
          const at = walk.result
          if (!at) return
          if ((at.primaryKey as string).startsWith(prefix)) sum += (at.key as [number, number])[1]
          at.continue()
        }
        return () => sum
      })) ?? 0,
  }
}
