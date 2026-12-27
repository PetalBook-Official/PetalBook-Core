// The table of lib/lastingStorage in memory, for tests, and an app that is killed: what its storage was given after
// `written` is not on the disk.

import type { Change, ChangeTable } from '@/lib/lastingStorage'

export function memoryChanges(): ChangeTable & { rows: Map<string, Change> } {
  const rows = new Map<string, Change>()
  return {
    rows,
    all: async () => [...rows.values()],
    put: async (c) => void rows.set(c.key, { ...c }),
    keepOnly: async (id) => rows.forEach((c) => c.of !== id && rows.delete(c.key)),
    dropUpTo: async (n) => rows.forEach((c) => c.n <= n && rows.delete(c.key)),
  }
}

export function storageOnDisk(): { written: () => void; killed: () => void } {
  let disk: [string, string][] = []
  const written = () => void (disk = Object.entries({ ...localStorage }))
  written()
  return {
    written,
    killed: () => {
      localStorage.clear()
      for (const [k, v] of disk) localStorage.setItem(k, v)
    },
  }
}
