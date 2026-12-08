// How a listing is shown (list or cards) and what a card says. Pure, so it can
// be tested without a page.

import type { PageSummary } from '@/api/types'
import { lang, type Lang } from '@/i18n'

// The table is only offered for a folder that has a type, the board for a grouping field, reading for folders and tags.
// This is what a folder that has no saved view remembers in the browser: it is the layout of the implicit view.
export type ListViewMode = 'list' | 'cards' | 'table' | 'board' | 'read' | 'calendar' | 'timeline'

// What a listing shows is told apart by its kind and, for a folder or a tag,
// by which one; the space is in the key too. A search is one setting for all
// queries.
export function viewKey(space: string, kind: string, name = ''): string {
  return `pb.view.${space}.${kind}${name === '' ? '' : `.${name}`}`
}

// Storage can be blocked or hold something else: the list is the default.
export function loadView(key: string): ListViewMode {
  try {
    const v = localStorage.getItem(key)
    return v === 'cards' || v === 'table' || v === 'board' || v === 'read' || v === 'calendar' || v === 'timeline'
      ? v
      : 'list'
  } catch {
    return 'list'
  }
}

export function saveView(key: string, mode: ListViewMode): void {
  try {
    if (mode === 'list') localStorage.removeItem(key)
    else localStorage.setItem(key, mode)
  } catch {
    // Storage blocked: the choice lasts until the page is left.
  }
}

// A title with its subtitle as a line: `《title》｜subtitle` in a Chinese interface, where the book-title marks are
// how a title is written; `title – subtitle` in English, where they are not.
export function titleWithSubtitle(title: string, subtitle?: string, ui: Lang = lang): string {
  if (ui === 'en') return subtitle ? `${title} – ${subtitle}` : title
  return subtitle ? `《${title}》｜${subtitle}` : `《${title}》`
}

// The line above a card's text (see titleWithSubtitle). Null for an untitled page, whose card is only its text.
export function cardTitleLine(
  page: Pick<PageSummary, 'title' | 'subtitle' | 'untitled'>,
  ui: Lang = lang,
): string | null {
  if (page.untitled || !page.title) return null
  return titleWithSubtitle(page.title, page.subtitle, ui)
}
