// The lists of connections: rows with a menu, a few of them on the page, and all of them in a window that reads a page
// at a time, with a search where the server has one.

import { useEffect, useRef, type ReactNode } from 'react'
import { ErrorState } from '@/components/common'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { RowMenu, type RowAction } from '@/components/people/RowMenu'
import { SectionSkeleton } from '@/components/skeletons'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ListSearch } from '@/components/ui/long-list'
import { errorMessage } from '@/api/hooks'
import { tai } from '@/i18n/aiApps'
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

// Rows with their menus.
export function EntryList({ entries, label }: { entries: Entry[]; label: string }) {
  const { box, atRef } = useFocusAfterRemoval(entries.length)
  return (
    <ul
      ref={box}
      tabIndex={-1}
      aria-label={label}
      className={`w-full min-w-0 divide-y divide-border/60 rounded-lg border outline-none focus-visible:ring-2 focus-visible:ring-ring/50 ${entries.length ? '' : 'hidden'}`}
    >
      {entries.map((e, i) => {
        const words = (
          <>
            <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
              <span className="min-w-0 text-sm font-medium break-words">{e.title}</span>
              {e.badge && <Badge variant="secondary">{e.badge}</Badge>}
            </span>
            <span className="block min-w-0 text-xs break-words text-muted-foreground">{e.under}</span>
          </>
        )
        const box = 'grid min-w-0 flex-1 gap-0.5 py-2.5 text-left'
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
                data-slot="ai-open"
                onClick={e.onOpen}
                className={`${box} rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/50`}
              >
                {words}
              </button>
            ) : (
              <div className={box}>{words}</div>
            )}
            {e.actions.length > 0 && <RowMenu label={tai.actionsFor(e.name)} actions={e.actions} />}
          </li>
        )
      })}
    </ul>
  )
}

// The way to the rest of a list, under it: its words begin where the words of the rows do (the list's border and the
// rows' padding), in a column or in a grid.
export function ViewAll({ total, onClick }: { total?: number; onClick: () => void }) {
  return (
    <Button type="button" variant="ghost" size="sm" className="self-start justify-self-start px-3" onClick={onClick}>
      {total !== undefined ? tai.viewAll(total) : tai.viewAllMore}
    </Button>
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
      {hidden && <ViewAll total={total} onClick={onViewAll} />}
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
        message={errorMessage(query.error, tai.loadFailed)}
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
      <div className="flex min-w-0 flex-col gap-3 py-1" data-slot="ai-window">
        {search && <ListSearch value={search.value} onChange={search.onChange} label={search.label} />}
        {actions}
        <ListState query={query} empty={search?.value ? tai.noMatch : empty} count={entries.length} />
        <EntryList entries={entries} label={title} />
        {query.hasNextPage && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="self-center"
            busy={query.isFetchingNextPage && tai.showMore}
            onClick={() => void query.fetchNextPage()}
          >
            {tai.showMore}
          </Button>
        )}
      </div>
      {children}
    </ResponsiveDialog>
  )
}
