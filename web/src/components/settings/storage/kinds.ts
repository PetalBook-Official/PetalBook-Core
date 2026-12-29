import { tds } from '@/i18n/deviceStorage'
import type { Kind } from '@/lib/deviceStorage'

// What each kind is called, and its color: the same wherever the kind is shown (index.css, --storage-*).
export const LABELS: Record<Kind['id'], () => string> = {
  spaces: () => tds.spaces,
  attachments: () => tds.attachments,
  opened: () => tds.opened,
  onlyHere: () => tds.onlyHere,
  local: () => tds.local,
  pages: () => tds.pages,
  localAttachments: () => tds.localAttachments,
  versions: () => tds.versions,
  others: () => tds.others.label,
  content: () => tds.cloud.content,
  cloudAttachments: () => tds.localAttachments,
  free: () => tds.cloud.free,
}

// What a name alone leaves open, said under it.
export const NOTES: Partial<Record<Kind['id'], () => string>> = {
  attachments: () => tds.attachmentsNote,
  others: () => tds.others.note,
}

export const ATTACHMENTS = { color: 'var(--storage-1)', line: 'bg-storage-1' }
export const OPENED = { color: 'var(--storage-2)', line: 'bg-storage-2' }
export const PAGES = { color: 'var(--storage-3)', line: 'bg-storage-3' }
export const ONLY_HERE = { color: 'var(--storage-4)', line: 'bg-storage-4' }
const LOCAL = { color: 'var(--storage-5)', line: 'bg-storage-5' }
const OTHERS = { color: 'var(--storage-6)', line: 'bg-storage-6' }

export const HUES: Record<Kind['id'], { color: string; line: string }> = {
  attachments: ATTACHMENTS,
  opened: OPENED,
  spaces: PAGES,
  onlyHere: ONLY_HERE,
  local: LOCAL,
  localAttachments: ATTACHMENTS,
  pages: PAGES,
  versions: ONLY_HERE,
  others: OTHERS,
  content: PAGES,
  cloudAttachments: ATTACHMENTS,
  free: { color: 'var(--muted)', line: 'bg-muted ring-1 ring-inset ring-border' },
}
