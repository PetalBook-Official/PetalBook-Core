// The own list of `attachments.types` as it is typed (docs/api.md, "Which types may be attached").

import { AT_SHOWN, SHOWN_TYPES } from '@/lib/fileTypes'

export interface Entries {
  // The extensions, in lower case without a dot, sorted, each once; jpg with jpeg, htm with html, tif with tiff.
  exts: string[]
  // The first entry that is none, with its last part where that would be one (tar.gz: gz).
  wrong?: { entry: string; use?: string }
}

const PAIRS = [
  ['jpg', 'jpeg'],
  ['htm', 'html'],
  ['tif', 'tiff'],
]

const isExt = (e: string) => /^[a-z0-9]{1,10}$/.test(e)

export function cleanEntries(text: string): Entries {
  const exts = new Set<string>()
  let wrong: Entries['wrong']
  for (const raw of text.split(/[\s,，、;；]+/)) {
    const e = raw.replace(/^\*?\./, '').toLowerCase()
    if (!e) continue
    if (isExt(e)) {
      exts.add(e)
      for (const other of PAIRS.find((p) => p.includes(e)) ?? []) exts.add(other)
      continue
    }
    const last = e.slice(e.lastIndexOf('.') + 1)
    wrong ??= { entry: raw, ...(e.includes('.') && isExt(last) ? { use: last } : {}) }
  }
  return { exts: [...exts].sort(), wrong }
}

/** What is stored: "@shown" first, then the extensions it does not hold already. */
export function listOf(shown: boolean, exts: readonly string[]): string[] {
  return shown ? [AT_SHOWN, ...exts.filter((e) => !SHOWN_TYPES.includes(e))] : [...exts]
}
