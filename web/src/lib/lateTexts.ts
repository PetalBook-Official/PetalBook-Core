// A text the storage of an app had lost, and that came back from the table of its changes (lib/lastingStorage) only after
// the person had typed on in the same place: it was never on the screen, so what they typed does not go on from it. It is put
// where the texts of another window are put.

import { DRAFT_KEYS, keepBeside, readDraft } from '@/editor/draftStore'
import { OLD_PREFIX, RAW_PREFIX, setAsideSource, type RawSource } from '@/source/rawSources'
import { noteOwner } from './capture'
import { rescueText } from './rescuedText'
import { joinLost, TODO_KEYS } from './todoOutbox'
import { TEMPLATE_KEYS, type TemplateDraft } from './templateDrafts'

const parsed = <T>(value: string): T | null => {
  try {
    return JSON.parse(value) as T | null
  } catch {
    return null
  }
}

/** Whether it is safe, or nothing that has to be. */
export function keepLate(key: string, value: string, before: string | null): boolean {
  if (key.startsWith(DRAFT_KEYS)) {
    const ref = key.slice(DRAFT_KEYS.length)
    const d = readDraft(ref, value)
    return !d || d.confirmed !== undefined || keepBeside(ref, d)
  }
  if (key.startsWith(OLD_PREFIX)) {
    const list = parsed<RawSource[]>(value)
    return !Array.isArray(list) || list.every((x) => setAsideSource(key.slice(OLD_PREFIX.length), x).stored)
  }
  if (key.startsWith(RAW_PREFIX)) {
    const raw = parsed<RawSource>(value)
    return typeof raw?.text !== 'string' || setAsideSource(key.slice(RAW_PREFIX.length), raw).stored
  }
  if (key.startsWith(TODO_KEYS)) {
    try {
      joinLost(key, value, before)
      return true
    } catch {
      return false
    }
  }
  // These have one place each, which is taken: they are shown to their owner, to copy.
  const owner = noteOwner(key)
  if (owner !== null) rescueText({ ref: `${encodeURIComponent(owner)}/${key}`, title: '', text: value })
  if (key.startsWith(TEMPLATE_KEYS)) {
    const d = parsed<TemplateDraft>(value)
    if (typeof d?.body === 'string')
      rescueText({ ref: key.slice(TEMPLATE_KEYS.length), title: d.header?.title ?? '', text: d.body })
  }
  return true
}
