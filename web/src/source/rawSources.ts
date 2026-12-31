// The source texts of a page that the editor cannot hold, as they are kept on this device (useSourceView). Apart from the
// view, so that who only looks at what is here (editor/unsentOf) does not load an editor.

import { lastingStorage } from '@/lib/lastingStorage'

// Source text whose header cannot be read is not content the editor can hold
// or the server can store, so it is kept here, per page, until it reads again:
// a reload or a closed tab must not lose it.
export const RAW_PREFIX = 'pb.source.'
// Text set aside because the page changed under it (see takeOldSource).
export const OLD_PREFIX = 'pb.source.old.'
// `rev` is the file the text was typed on: text left on a page that has
// changed since is not taken up again without the person saying so.
export interface RawSource {
  rev: string
  text: string
}
export function loadRawSource(ref: string): RawSource | null {
  try {
    const d = JSON.parse(window.localStorage.getItem(RAW_PREFIX + ref) ?? 'null') as RawSource | null
    return d && typeof d.rev === 'string' && typeof d.text === 'string' ? d : null
  } catch {
    return null
  }
}
// Unfinished source text is never taken up again by itself: by the time the
// page is opened again, or when it is replaced under the open view, the page
// or its draft may have been changed elsewhere, and the text would go over
// that unasked. It is set aside in a list of its own, where nothing typed
// later can touch it, and the person is asked about each. Returns the list.
export function readOldSource(ref: string): RawSource[] {
  try {
    const d = JSON.parse(window.localStorage.getItem(OLD_PREFIX + ref) ?? '[]') as unknown
    return Array.isArray(d)
      ? d.filter((x): x is RawSource => !!x && typeof x.rev === 'string' && typeof x.text === 'string')
      : []
  } catch {
    return []
  }
}
// Reports whether the list is stored as given (storage may be blocked or full).
function writeOld(ref: string, list: RawSource[]): boolean {
  try {
    const storage = lastingStorage()
    if (!storage) return false
    if (list.length === 0) storage.removeItem(OLD_PREFIX + ref)
    else storage.setItem(OLD_PREFIX + ref, JSON.stringify(list))
    return true
  } catch {
    return false
  }
}
export function takeOldSource(ref: string): RawSource[] {
  const raw = loadRawSource(ref)
  const list = readOldSource(ref)
  if (!raw) return list
  // Set aside first, and removed from its place only once that is stored: the
  // text is never in neither. When it cannot be stored it stays where it was,
  // and is still offered (from memory) so the person can decide about it now.
  if (!list.some((x) => x.text === raw.text)) list.push(raw)
  if (!writeOld(ref, list)) return list
  saveRawSource(ref, null)
  return readOldSource(ref)
}
// Sets this text aside, and says whether it is stored now. When it is not
// (storage blocked or full) nothing was changed, and the caller must leave the
// text where the person can still see it.
export function setAsideSource(ref: string, raw: RawSource): { stored: boolean; list: RawSource[] } {
  const list = readOldSource(ref)
  if (!list.some((x) => x.text === raw.text)) list.push(raw)
  if (!writeOld(ref, list) || !readOldSource(ref).some((x) => x.text === raw.text))
    return { stored: false, list: readOldSource(ref) }
  if (loadRawSource(ref)?.text === raw.text) saveRawSource(ref, null)
  return { stored: true, list: readOldSource(ref) }
}
// Removes one set-aside text (the person took it up again, or dropped it).
export function dropOldSource(ref: string, raw?: RawSource): RawSource[] {
  const list = raw ? readOldSource(ref).filter((x) => x.text !== raw.text) : []
  writeOld(ref, list)
  // One that could not be set aside is still in its first place.
  if (raw && loadRawSource(ref)?.text === raw.text) saveRawSource(ref, null)
  return list
}
export function saveRawSource(ref: string, raw: RawSource | null) {
  try {
    const storage = lastingStorage()
    if (!storage) return
    if (raw === null) storage.removeItem(RAW_PREFIX + ref)
    else storage.setItem(RAW_PREFIX + ref, JSON.stringify(raw))
  } catch {
    // Storage blocked or full: the text lives in the open view only.
  }
}
