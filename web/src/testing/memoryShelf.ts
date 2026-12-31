// The table of lib/answerShelf in memory, for tests: it outlives the page that is closed, as the device's does.

import type { Row, Shelf } from '@/lib/answerShelf'

export function memoryShelf(): Shelf & { rows: Map<string, Row> } {
  const rows = new Map<string, Row>()
  const drop = (gone: (r: Row) => boolean) => rows.forEach((r) => gone(r) && rows.delete(r.key))
  return {
    rows,
    frames: async (prefix) => [...rows.values()].filter((r) => r.kind === 'frame' && r.key.startsWith(prefix)),
    get: async (key) => rows.get(key) ?? null,
    put: async (more, still) => {
      if (still()) for (const r of more) rows.set(r.key, { ...r })
    },
    drop: async (prefix) => drop((r) => r.key.startsWith(prefix)),
    keepOnly: async (prefix) => drop((r) => !r.key.startsWith(prefix)),
    clear: async () => rows.clear(),
    trim: async (most, since, stays) => {
      const kept = stays()
      if (!kept) return
      let bytes = 0
      for (const r of [...rows.values()].sort((a, b) => b.used - a.used || b.bytes - a.bytes)) {
        bytes += r.bytes
        if ((bytes > most || r.used < since) && !kept(r.key)) rows.delete(r.key)
      }
    },
    pages: async () => [...rows.values()].filter((r) => r.kind === 'page').map((r) => ({ key: r.key, bytes: r.bytes })),
    dropPages: async (goes) => {
      const go = goes()
      if (!go) return null
      let freed = 0
      for (const r of [...rows.values()])
        if (r.kind === 'page' && go(r.key)) {
          freed += r.bytes
          rows.delete(r.key)
        }
      return freed
    },
  }
}
