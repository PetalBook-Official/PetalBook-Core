// Which texts the person deleted as they signed out (components/layout/useSignOut), by page. An editor that still has one
// of them open, in this window or another, would write it to the storage once more as it goes: it asks here first. A text
// is known by its mark, which counts its edits (editMark.ts), so what was typed since is another text and is kept.

import type { KeyValueStorage } from './draftStore'
import { sha256Hex } from './digest'

const PREFIX = 'pb.letgo.'

interface Note {
  marks: string[]
  // Source text has no mark: what it says, as a digest.
  sources: string[]
  at: number
}

const own = (): KeyValueStorage | null => {
  try {
    return window.localStorage
  } catch {
    return null
  }
}
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [])

function read(raw: string | null): Note | null {
  if (raw === null) return null
  try {
    const n = JSON.parse(raw) as Partial<Note> | null
    return { marks: strings(n?.marks), sources: strings(n?.sources), at: typeof n?.at === 'number' ? n.at : 0 }
  } catch {
    return null
  }
}
function noteOf(ref: string, storage: KeyValueStorage | null): Note | null {
  try {
    return read(storage?.getItem(PREFIX + ref) ?? null)
  } catch {
    return null
  }
}

// `ref`: of the page. Says whether it is noted.
export function letGo(ref: string, marks: string[], sources: string[], storage = own(), now = Date.now()): boolean {
  if (marks.length + sources.length === 0) return true
  const before = noteOf(ref, storage)
  const note: Note = {
    marks: [...new Set([...(before?.marks ?? []), ...marks])],
    sources: [...new Set([...(before?.sources ?? []), ...sources.map(sha256Hex)])],
    at: now,
  }
  try {
    if (!storage) return false
    storage.setItem(PREFIX + ref, JSON.stringify(note))
    return true
  } catch {
    return false
  }
}

export const markLetGo = (ref: string, mark: string | undefined, storage = own()): boolean =>
  !!mark && (noteOf(ref, storage)?.marks.includes(mark) ?? false)
export const sourceLetGo = (ref: string, text: string, storage = own()): boolean => {
  const note = noteOf(ref, storage)
  return note !== null && note.sources.length > 0 && note.sources.includes(sha256Hex(text))
}

// A window that was left open longer than this has read the news of the sign-out by then.
export function pruneLetGo(storage: KeyValueStorage, now: number, age: number): void {
  try {
    const old: string[] = []
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i)
      if (key?.startsWith(PREFIX) && !(Math.abs(now - (read(storage.getItem(key))?.at ?? 0)) <= age)) old.push(key)
    }
    old.forEach((key) => storage.removeItem(key))
  } catch {
    // Best effort.
  }
}
