import type { PageMeta } from '@/api/types'
import { lastingStorage } from './lastingStorage'
import type { HeaderDraft } from './templates'

export const TEMPLATE_KEYS = 'pb.template-draft.'

// What is kept of a template that was typed on and met a conflict, until the person decides: in this browser, per
// person, space and template, like the draft of a page.
export interface TemplateDraft {
  base: { rev: string; meta: PageMeta; body: string }
  header: HeaderDraft
  body: string
  savedAt: number
}
// However old: it was never saved, and is shown beside the template as it is now.
export const readTemplateDraft = (key: string): TemplateDraft | null => {
  try {
    const raw = localStorage.getItem(key)
    if (raw === null) return null
    const d = JSON.parse(raw) as TemplateDraft
    if (typeof d?.base?.rev !== 'string' || typeof d.body !== 'string' || typeof d.header?.title !== 'string') {
      return null
    }
    return d
  } catch {
    return null
  }
}
// Whether it is kept: not when the storage is blocked or full, and then the form alone has the text.
export const writeTemplateDraft = (key: string, d: TemplateDraft): boolean => {
  try {
    const storage = lastingStorage()
    storage?.setItem(key, JSON.stringify(d))
    return storage !== null
  } catch {
    return false
  }
}
export const dropTemplateDraft = (key: string) => {
  try {
    lastingStorage()?.removeItem(key)
  } catch {
    // Nothing to remove.
  }
}
