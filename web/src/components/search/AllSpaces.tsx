import type { ReactNode } from 'react'
import { Link } from 'react-router'
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'
import { ArrowRight, Loader2 } from 'lucide-react'
import { keys } from '@/api/hooks'
import { api } from '@/api/client'
import type { SearchGroup } from '@/api/types'
import { SpaceMark } from '@/components/spaces/SpaceMark'
import { Button } from '@/components/ui/button'
import { touchHeight } from '@/lib/touch'
import { spaceUrls } from '@/lib/urls'
import { t } from '@/i18n'

// The search over every space (docs/api.md, "Searching every space"): results by space, never one ranked list, since
// relevance is only comparable inside one space's index. A request may stop early and give a cursor; "Search more
// spaces" asks for the rest and the groups pile up.

export type SearchScope = 'here' | 'all'

// The text the server takes: 2 to 200 characters.
const MIN = 2
const MAX = 200

export function useAllSpacesSearch(text: string, enabled: boolean) {
  const q = text.trim()
  const length = [...q].length
  const on = enabled && length >= MIN && length <= MAX
  const query = useInfiniteQuery({
    queryKey: keys.searchAll(q),
    queryFn: ({ pageParam, signal }) => api.searchAll(q, pageParam || undefined, signal),
    initialPageParam: '',
    getNextPageParam: (last) => last.next || undefined,
    enabled: on,
    placeholderData: keepPreviousData,
    staleTime: 5_000,
    refetchOnWindowFocus: false,
  })
  const pages = query.data?.pages ?? []
  const last = pages.at(-1)
  return {
    query,
    // Whether there is a text to ask for (a shorter one asks nothing).
    on,
    tooShort: enabled && length < MIN,
    groups: pages.flatMap((p) => p.groups),
    searched: last?.searched ?? 0,
    total: last?.total ?? 0,
    skipped: last?.skipped ?? { archived: 0, disabled: 0 },
    hasMore: query.hasNextPage,
  }
}
export type AllSpacesSearch = ReturnType<typeof useAllSpacesSearch>

// "In this space" / "In all spaces".
export function ScopeSwitch({
  value,
  onChange,
  className = '',
}: {
  value: SearchScope
  onChange: (v: SearchScope) => void
  className?: string
}) {
  const choice = (v: SearchScope, label: string) => (
    <button
      type="button"
      aria-pressed={value === v}
      onClick={() => onChange(v)}
      className={`min-h-9 flex-1 rounded-md px-3 text-[0.8rem] font-medium whitespace-nowrap outline-none focus-visible:ring-3 focus-visible:ring-ring/50 max-md:min-h-11 pointer-coarse:min-h-11 ${
        value === v ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
      }`}
    >
      {label}
    </button>
  )
  return (
    <div
      role="group"
      aria-label={t.search.scope.label}
      data-slot="search-scope"
      className={`inline-flex rounded-lg bg-muted p-0.5 ${className}`}
    >
      {choice('here', t.search.scope.here)}
      {choice('all', t.search.scope.all)}
    </div>
  )
}

// A group's heading: the space's icon and name.
export function GroupHeading({ group }: { group: SearchGroup }) {
  return (
    <div className="flex min-w-0 items-center gap-2 px-4 pt-3 pb-1 text-xs font-medium text-muted-foreground">
      <SpaceMark icon={group.space.icon} className="size-4" />
      <span className="truncate" data-slot="search-group-name">
        {group.space.name}
      </span>
    </div>
  )
}

// "More in this space": that space's own search with the same text.
export function MoreInSpace({ group, q, onNavigate }: { group: SearchGroup; q: string; onNavigate?: () => void }) {
  if (!group.more) return null
  return (
    <div className="px-2.5 pb-1">
      <Button
        variant="ghost"
        size="sm"
        className={`${touchHeight} max-w-full text-muted-foreground`}
        render={<Link to={spaceUrls(group.space.id).search(q)} onClick={onNavigate} />}
        nativeButton={false}
        aria-label={t.search.all.moreInSpace(group.space.name)}
      >
        <span className="truncate">{t.search.all.moreInSpaceCount}</span>
        <ArrowRight />
      </Button>
    </div>
  )
}

// How far the search got, "Search more spaces" while some are left, and the spaces that were not searched.
export function AllSpacesFooter({ state }: { state: AllSpacesSearch }) {
  const { query, searched, total, skipped, hasMore } = state
  const fetching = query.isFetchingNextPage
  const skippedCount = skipped.archived + skipped.disabled
  if (!state.on || query.isPending || query.isError) return null
  return (
    <div
      className="flex flex-col items-start gap-2 px-4 py-3 text-xs text-muted-foreground"
      data-slot="search-all-footer"
    >
      <p>{t.search.all.progress(searched, total)}</p>
      {hasMore && (
        <Button
          variant="outline"
          className={touchHeight}
          disabled={fetching}
          onClick={() => void query.fetchNextPage()}
        >
          {fetching && <Loader2 className="animate-spin" />}
          {fetching ? t.search.all.searchingMore : t.search.all.searchMore}
        </Button>
      )}
      {skippedCount > 0 && <p>{t.search.all.notSearched(skipped.archived, skipped.disabled)}</p>}
    </div>
  )
}

// What stands in place of the groups when there are none.
export function AllSpacesEmpty({ state }: { state: AllSpacesSearch }): ReactNode {
  if (state.tooShort || !state.on) return t.search.all.prompt
  if (state.groups.length > 0) return null
  return state.hasMore ? t.search.all.noneYet : t.search.all.none
}
