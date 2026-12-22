// What a row of a list of pages says besides its title and its date: nothing, until the person asks for it ("Show in
// list", in the "…" of the top bar). One choice for every list of pages, kept with the person's other preferences
// (prefsStore, which carries `pb.files.` to their other browsers).
//
// With any of them on, every row of the list has room for a second line, also one that has nothing to say there: the
// rows of a list are always of one height.

import { useMemo, useSyncExternalStore } from 'react'
import type { PageSummary } from '@/api/types'
import { prefsStore } from '@/lib/prefsStore'

// In the order they stand in on the line.
export const DETAILS = ['folder', 'tags', 'sources', 'text'] as const
export type Detail = (typeof DETAILS)[number]
export const DETAILS_KEY = 'pb.files.details'

const listeners = new Set<() => void>()

function stored(): string {
  const v = prefsStore().read(DETAILS_KEY)
  // Names this version does not know are left alone.
  return Array.isArray(v) ? DETAILS.filter((d) => v.includes(d)).join(' ') : ''
}

function subscribe(fn: () => void) {
  listeners.add(fn)
  // The store of a person tells when their file has been read (another browser may have changed the choice).
  const off = (prefsStore() as Partial<{ subscribe: (fn: () => void) => () => void }>).subscribe?.(fn)
  return () => {
    listeners.delete(fn)
    off?.()
  }
}

export function setListDetail(d: Detail, on: boolean): void {
  const now = new Set(stored().split(' '))
  if (on) now.add(d)
  else now.delete(d)
  prefsStore().write(
    DETAILS_KEY,
    DETAILS.filter((x) => now.has(x)),
  )
  for (const fn of listeners) fn()
}

/** What the person's lists show, and the way to change it: every list on the screen follows at once. */
export function useListDetails(): [ReadonlySet<Detail>, (d: Detail, on: boolean) => void] {
  const names = useSyncExternalStore(subscribe, stored)
  const set = useMemo(() => new Set(names.split(' ').filter(Boolean) as Detail[]), [names])
  return [set, setListDetail]
}

/** The ones a list can show: a list of one folder's pages has no use for their folder. */
export const detailsFor = (spansFolders: boolean): readonly Detail[] =>
  spansFolders ? DETAILS : DETAILS.filter((d) => d !== 'folder')

export type SecondPart = { kind: Detail; text: string }

/** The second line of a page's row, part by part. */
export function secondLine(page: PageSummary, shown: ReadonlySet<Detail>, spansFolders: boolean): SecondPart[] {
  const out: SecondPart[] = []
  if (spansFolders && shown.has('folder') && page.folder) out.push({ kind: 'folder', text: page.folder })
  if (shown.has('tags')) for (const text of page.tags ?? []) out.push({ kind: 'tags', text })
  if (shown.has('sources')) for (const text of page.source) out.push({ kind: 'sources', text })
  // An untitled page has its first line for a title already.
  const text = page.untitled ? '' : page.subtitle || (textLines(page)[0] ?? '')
  if (shown.has('text') && text) out.push({ kind: 'text', text })
  return out
}

// A line of an excerpt as its words: a task's mark is left out, as a box in a row is the one that selects the row.
const words = (line: string) => line.replace(/^\s*\[[ xX]\]\s+/, '').trim()

// The lines of a page's text that say something the title does not (a text often opens with its title again).
const textLines = (page: Pick<PageSummary, 'excerpt' | 'label'>) =>
  (page.excerpt ?? '')
    .split('\n')
    .map(words)
    .filter((l) => l !== '' && l !== words(page.label))

/** The text of a page that a search found, under its title. An untitled page's title is its first line, cut: the text
 *  goes on from there. */
export function foundLines(page: Pick<PageSummary, 'excerpt' | 'label' | 'untitled'>): string[] {
  const [first, ...rest] = textLines(page)
  if (first === undefined) return []
  const title = words(page.label).replace(/…$/, '')
  if (!page.untitled || title === '' || !first.startsWith(title)) return [first, ...rest]
  return [`… ${first.slice(title.length).trim()}`, ...rest]
}
