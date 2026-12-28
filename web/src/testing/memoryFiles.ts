// The tables of lib/fileShelf in memory, for tests: they outlive the page that is closed, as the device's do.

import type { FileRow, FileShelf } from '@/lib/fileShelf'

export function memoryFiles(): FileShelf & { rows: Map<string, FileRow & { data: ArrayBuffer }>; full: boolean } {
  const rows = new Map<string, FileRow & { data: ArrayBuffer }>()
  const drop = (gone: (key: string) => boolean) => [...rows.keys()].forEach((k) => gone(k) && rows.delete(k))
  const it = {
    rows,
    // The device has no room.
    full: false,
    row: async (key: string) => rows.get(key) ?? null,
    get: async (key: string) => rows.get(key) ?? null,
    put: async (row: FileRow, data: ArrayBuffer, still: () => boolean) => {
      if (it.full) throw new DOMException('full', 'QuotaExceededError')
      if (still()) rows.set(row.key, { ...row, data })
    },
    touch: async (key: string, seen: Partial<Pick<FileRow, 'at' | 'used'>>) => {
      const had = rows.get(key)
      if (had) rows.set(key, { ...had, ...seen })
    },
    remove: async (key: string) => void rows.delete(key),
    drop: async (prefix: string) => drop((k) => k.startsWith(prefix)),
    keepOnly: async (prefix: string) => drop((k) => !k.startsWith(prefix)),
    clear: async () => rows.clear(),
    trim: async (most: number, since: number) => {
      let bytes = 0
      for (const r of [...rows.values()].sort((a, b) => b.used - a.used || b.bytes - a.bytes)) {
        bytes += r.bytes
        if (bytes > most || r.used < since) rows.delete(r.key)
      }
    },
    size: async (prefix: string) =>
      [...rows.values()].filter((r) => r.key.startsWith(prefix)).reduce((n, r) => n + r.bytes, 0),
  }
  return it
}
