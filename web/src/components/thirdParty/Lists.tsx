// The lists of connections: rows with a menu, a few of them on the page, and all of them in a window that reads a page
// at a time, with a search where the server has one.

import { useEffect, useRef, type ReactNode } from 'react'
import { ErrorState } from '@/components/common'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { RowMenu, type RowAction } from '@/components/people/RowMenu'
import { SectionSkeleton } from '@/components/skeletons'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ListSearch, ShowAll } from '@/components/ui/long-list'
import { errorMessage } from '@/api/hooks'
import { ttp } from '@/i18n/thirdParty'
import { CARD_EDGE } from '@/lib/density'

export const FEW = 5

export interface Entry {
  key: string
  slot: string
  // What the menu of the row is named after.
  name: string
  title: string
  under: ReactNode
  badge?: string
  state?: string
  // The row itself opens something.
  onOpen?: () => void
  actions: RowAction[]
}

// When a row of a list goes away with the focus in it, the focus goes to the row that took its place, or to the list
// when none did. Each row says its place as the focus comes into it.
export function useFocusAfterRemoval(length: number) {
  const box = useRef<HTMLUListElement>(null)
  const atRef = useRef<number | null>(null)
  const count = useRef(length)
  useEffect(() => {
    const fewer = length < count.current
    count.current = length
    if (!fewer || atRef.current === null) return
    // After the question has given the focus back.
    const later = setTimeout(() => {
      const now = document.activeElement
      if (now && now !== document.body && now.isConnected) return
      const rows = box.current?.querySelectorAll(':scope > li')
      const row = rows?.[Math.min(atRef.current ?? 0, rows.length - 1)]
      ;(row?.querySelector<HTMLElement>('button') ?? box.current)?.focus()
    }, 100)
    return () => clearTimeout(later)
  }, [length])
  return { box, atRef }
}

// One piece of the small text under a name. A `name` (of an app, a space, a person) gives way to the others.
export interface Piece {
  text: string
  name?: boolean
}

// The small text of a row. No piece is broken inside: it goes onto the next line as a whole, and one too long for a line
// is cut, the whole of it in its title. The dot before a piece is cut off where the piece begins a line. With `join`,
// the pieces are a list of names that it joins.
export function Pieces({ pieces, join }: { pieces: (Piece | string | false | null | undefined)[]; join?: string }) {
  const list = pieces.filter((p): p is Piece | string => !!p).map((p) => (typeof p === 'string' ? { text: p } : p))
  const dotted = join === undefined
  return (
    <span className="block min-w-0 overflow-hidden" data-slot="pieces">
      <span className={`flex min-w-0 flex-wrap ${dotted ? '-ml-3' : ''}`}>
        {list.map((p, i) => (
          <span
            key={i}
            data-slot="piece"
            className={`flex min-w-0 ${p.name ? 'max-w-max flex-[1_1_6rem]' : 'max-w-full'} ${dotted ? "relative pl-3 before:absolute before:left-1 before:content-['·']" : ''}`}
          >
            <span className="min-w-0 truncate" title={p.text}>
              {p.text}
            </span>
            {!dotted && list[i + 1]?.name && <span className="shrink-0 whitespace-pre">{join}</span>}
          </span>
        ))}
      </span>
    </span>
  )
}

// Rows with their menus.
export function EntryList({ entries, label }: { entries: Entry[]; label: string }) {
  const { box, atRef } = useFocusAfterRemoval(entries.length)
  return (
    <ul
      ref={box}
      tabIndex={-1}
      aria-label={label}
      // No lines between the rows: space parts them, and every row is as tall as the tallest.
      className={`w-full min-w-0 auto-rows-fr grid-cols-[minmax(0,1fr)] rounded-lg border outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${entries.length ? 'grid' : 'hidden'}`}
    >
      {entries.map((e, i) => {
        const words = (
          <>
            <span className="flex min-w-0 items-center gap-2">
              <span className="min-w-0 truncate text-sm font-medium" title={e.title}>
                {e.title}
              </span>
              {e.badge && (
                <Badge variant="secondary" className="shrink-0">
                  {e.badge}
                </Badge>
              )}
            </span>
            <span className="block min-w-0 text-xs break-words text-muted-foreground">{e.under}</span>
          </>
        )
        const box = 'grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)] gap-0.5 py-2.5 text-left max-md:py-1'
        return (
          <li
            key={e.key}
            data-slot={e.slot}
            data-state={e.state}
            onFocus={() => (atRef.current = i)}
            className={`flex min-w-0 items-center gap-2 pr-2 pl-3 ${CARD_EDGE}`}
          >
            {e.onOpen ? (
              <button
                type="button"
                data-slot="third-party-open"
                onClick={e.onOpen}
                className={`${box} rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/50`}
              >
                {words}
              </button>
            ) : (
              <div className={box}>{words}</div>
            )}
            {e.actions.length > 0 && <RowMenu label={ttp.actionsFor(e.name)} actions={e.actions} />}
          </li>
        )
      })}
    </ul>
  )
}

// The first rows of a list, and the way to the rest.
export function Few({
  entries,
  label,
  total,
  more,
  onViewAll,
}: {
  entries: Entry[]
  label: string
  // How many there are in all, where the server says it.
  total?: number
  // There are more than were read.
  more: boolean
  onViewAll: () => void
}) {
  const hidden = more || entries.length > FEW
  return (
    <>
      <EntryList entries={entries.slice(0, FEW)} label={label} />
      {hidden && <ShowAll onClick={onViewAll}>{total !== undefined ? ttp.viewAll(total) : ttp.viewAllMore}</ShowAll>}
    </>
  )
}

export interface Pages {
  isPending: boolean
  isError: boolean
  error: unknown
  hasNextPage: boolean
  isFetchingNextPage: boolean
  fetchNextPage: () => unknown
  refetch: () => unknown
}

export function ListState({ query, empty, count }: { query: Pages; empty: string; count: number }) {
  if (query.isPending) return <SectionSkeleton />
  if (query.isError)
    return (
      <ErrorState
        error={query.error as Error}
        message={errorMessage(query.error, ttp.loadFailed)}
        onRetry={() => void query.refetch()}
      />
    )
  return count === 0 ? <p className="pb-fade text-sm text-muted-foreground">{empty}</p> : null
}

export function ListWindow({
  title,
  onClose,
  search,
  actions,
  query,
  entries,
  empty,
  children,
}: {
  title: string
  onClose: () => void
  search?: { value: string; onChange: (v: string) => void; label: string }
  // What is done with the list as a whole.
  actions?: ReactNode
  query: Pages
  entries: Entry[]
  empty: string
  // Questions and windows that open over this one.
  children?: ReactNode
}) {
  return (
    <ResponsiveDialog open onOpenChange={(open) => !open && onClose()} title={title}>
      <div className="flex min-w-0 flex-col gap-3 py-1" data-slot="third-party-window">
        {search && <ListSearch value={search.value} onChange={search.onChange} label={search.label} />}
        {actions}
        <ListState query={query} empty={search?.value ? ttp.noMatch : empty} count={entries.length} />
        <EntryList entries={entries} label={title} />
        {query.hasNextPage && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="self-center"
            busy={query.isFetchingNextPage && ttp.showMore}
            onClick={() => void query.fetchNextPage()}
          >
            {ttp.showMore}
          </Button>
        )}
      </div>
      {children}
    </ResponsiveDialog>
  )
}
