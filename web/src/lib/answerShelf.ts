// Where an app keeps the last answers of the server between two starts (lib/lastAnswers has the rules): one table of the
// web view's own database. The texts that were not sent are not here (editor/draftStore): nothing this throws away is a
// person's only copy.

export interface Row {
  // The person, the organization and the space it is of, and the question (lib/lastAnswers).
  key: string
  // What a start reads whole, or a page, which is read when it is opened.
  kind: 'frame' | 'page'
  json: string
  // When the server last gave it, and when it was last of use, in ms.
  at: number
  used: number
  bytes: number
}

export interface Shelf {
  frames(prefix: string): Promise<Row[]>
  get(key: string): Promise<Row | null>
  // `still`: asked as the rows are written; false once they are nobody's any more.
  put(rows: Row[], still: () => boolean): Promise<void>
  drop(prefix: string): Promise<void>
  // Everything but what begins so.
  keepOnly(prefix: string): Promise<void>
  clear(): Promise<void>
  // Keeps `most` bytes, what was used last first, and nothing that was not used since `since`. What `stays` says yes to
  // is kept all the same. It is asked for as the rows are looked at; null: it is not known, and nothing goes.
  trim(most: number, since: number, stays: () => ((key: string) => boolean) | null): Promise<void>
  // The kept pages and their sizes, from the indexes: no text is read.
  pages(): Promise<{ key: string; bytes: number }[]>
  // Takes away the pages `goes` says yes to, and resolves to what they took. `goes` is asked for as the rows are looked
  // at; null: it is not known, nothing goes, and the answer is null.
  dropPages(goes: () => ((key: string) => boolean) | null): Promise<number | null>
}

const TABLE = 'answers'
const END = '\uffff'

export function openShelf(name = 'pb.answers'): Shelf {
  let db: Promise<IDBDatabase> | null = null
  const open = () =>
    (db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const asked = indexedDB.open(name, 1)
      asked.onupgradeneeded = () => {
        const table = asked.result.createObjectStore(TABLE, { keyPath: 'key' })
        table.createIndex('kind', 'kind')
        // The size is in the index, so that room is made without a text being read.
        table.createIndex('use', ['used', 'bytes'])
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
    work: (table: IDBObjectStore) => IDBRequest<T> | void,
    again = true,
  ): Promise<T | undefined> {
    const it = await open()
    let tx: IDBTransaction
    try {
      tx = it.transaction(TABLE, mode)
    } catch (e) {
      db = null
      if (again) return run(mode, work, false)
      throw e
    }
    return new Promise((resolve, reject) => {
      const asked = work(tx.objectStore(TABLE))
      tx.oncomplete = () => resolve(asked ? asked.result : undefined)
      tx.onabort = () => reject(tx.error ?? new Error('not written'))
    })
  }

  // The pages, joined from the two indexes by their keys, in one transaction.
  const eachPage = (t: IDBObjectStore, each: (key: string, bytes: number) => void) => {
    const asked = t.index('kind').getAllKeys('page')
    asked.onsuccess = () => {
      const pages = new Set(asked.result as string[])
      const walk = t.index('use').openKeyCursor()
      walk.onsuccess = () => {
        const at = walk.result
        if (!at) return
        const key = at.primaryKey as string
        if (pages.has(key)) each(key, (at.key as [number, number])[1])
        at.continue()
      }
    }
  }

  const under = (prefix: string) => IDBKeyRange.bound(prefix, prefix + END)
  return {
    frames: async (prefix) => {
      const rows = await run<Row[]>('readonly', (t) => t.index('kind').getAll('frame'))
      return (rows ?? []).filter((r) => r.key.startsWith(prefix))
    },
    get: async (key) => (await run<Row | undefined>('readonly', (t) => t.get(key))) ?? null,
    put: async (rows, still) => {
      await run('readwrite', (t) => {
        if (still()) for (const row of rows) t.put(row)
      })
    },
    drop: async (prefix) => void (await run('readwrite', (t) => void t.delete(under(prefix)))),
    keepOnly: async (prefix) =>
      void (await run('readwrite', (t) => {
        t.delete(IDBKeyRange.upperBound(prefix, true))
        t.delete(IDBKeyRange.lowerBound(prefix + END, true))
      })),
    clear: async () => void (await run('readwrite', (t) => void t.clear())),
    trim: async (most, since, stays) =>
      void (await run('readwrite', (t) => {
        const kept = stays()
        if (!kept) return
        let bytes = 0
        const walk = t.index('use').openKeyCursor(null, 'prev')
        walk.onsuccess = () => {
          const at = walk.result
          if (!at) return
          const [used, size] = at.key as [number, number]
          bytes += size
          if ((bytes > most || used < since) && !kept(at.primaryKey as string)) t.delete(at.primaryKey)
          at.continue()
        }
      })),
    pages: async () => {
      const found: { key: string; bytes: number }[] = []
      await run('readonly', (t) => eachPage(t, (key, bytes) => found.push({ key, bytes })))
      return found
    },
    dropPages: async (goes) => {
      let freed: number | null = null
      await run('readwrite', (t) => {
        const go = goes()
        if (!go) return
        freed = 0
        eachPage(t, (key, bytes) => {
          if (!go(key)) return
          freed! += bytes
          t.delete(key)
        })
      })
      return freed
    },
  }
}
