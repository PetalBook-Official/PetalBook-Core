// How wide a page's column is (docs/api.md, "Page width"). Three widths: standard (39rem, a comfortable reading measure), wide (52rem) and full
// (the whole pane, less its padding). A page may name one in its header (`page_width`, stored in the file, so everyone sees
// the same); a page that names none takes the person's own default, kept with their other preferences (`pb.page.width`,
// synced across devices like the others), and that is `standard` until they choose.

import { useSyncExternalStore } from 'react'
import type { PageMeta } from '@/api/types'
import { t } from '@/i18n'
import { prefsStore } from './prefsStore'
import { syncedPrefs } from './syncedPrefs'

export type PageWidth = 'standard' | 'wide' | 'full'
export const PAGE_WIDTHS: readonly PageWidth[] = ['standard', 'wide', 'full']
export const PAGE_WIDTH_PREF = 'pb.page.width'
// The header key that holds a page's own width.
export const PAGE_WIDTH_KEY = 'page_width'

// The name of a width, as the page's menu and the settings say it.
export const widthName = (w: PageWidth): string => t.pageWidth[w]

export const isPageWidth = (v: unknown): v is PageWidth => v === 'standard' || v === 'wide' || v === 'full'

// The width a header names, or null for none (a value that is none of the three is none, as the engine reads it).
export function pageWidthOf(meta: PageMeta | undefined): PageWidth | null {
  const v = meta?.[PAGE_WIDTH_KEY]
  const s = typeof v === 'string' ? v.trim() : ''
  return isPageWidth(s) ? s : null
}

// The width a page is shown at: its own, else the person's default.
export const widthOfPage = (meta: PageMeta | undefined, fallback: PageWidth): PageWidth => pageWidthOf(meta) ?? fallback

export function getDefaultWidth(): PageWidth {
  const v = prefsStore().read(PAGE_WIDTH_PREF)
  return isPageWidth(v) ? v : 'standard'
}

const listeners = new Set<() => void>()
export function setDefaultWidth(w: PageWidth): void {
  if (w === 'standard') prefsStore().remove(PAGE_WIDTH_PREF)
  else prefsStore().write(PAGE_WIDTH_PREF, w)
  listeners.forEach((fn) => fn())
}

// What an open page follows: the default changes under it (the settings changed it, or the person's file arrived).
function subscribe(fn: () => void): () => void {
  listeners.add(fn)
  const off = syncedPrefs()?.subscribe(fn)
  return () => {
    listeners.delete(fn)
    off?.()
  }
}
export const useDefaultWidth = (): PageWidth => useSyncExternalStore(subscribe, getDefaultWidth)

// The width a page is shown at, as it is now: the header's, else the default. Read in the render, so the column is right
// at the first paint.
export function usePageWidth(meta: PageMeta | undefined): PageWidth {
  return widthOfPage(meta, useDefaultWidth())
}
