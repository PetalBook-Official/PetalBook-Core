import { useMemo, type ReactNode } from 'react'
import { Link } from 'react-router'
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'
import { ArrowRight } from 'lucide-react'
import { keys } from '@/api/hooks'
import { api } from '@/api/client'
import type { SearchGroup } from '@/api/types'
import { SpaceMark } from '@/components/spaces/SpaceMark'
import { Segmented, SegmentedIndicator } from '@/components/ui/segmented'
import { Button } from '@/components/ui/button'
import { spaceUrls } from '@/lib/urls'
import { t } from '@/i18n'
import { FORCED_EDGE, FORCED_FOCUS, QUIET } from './capsule'
import { withDrafts } from './searchModel'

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
  // In each group the pages that only a draft matches stand after the others.
  const data = query.data
  const groups = useMemo(
    () => (data?.pages ?? []).flatMap((p) => p.groups).map((g) => ({ ...g, items: withDrafts(g.items, g.drafts) })),
    [data],
  )
  return {
    query,
    // Whether there is a text to ask for (a shorter one asks nothing).
    on,
    tooShort: enabled && length < MIN,
    groups,
    searched: last?.searched ?? 0,
    total: last?.total ?? 0,
    skipped: last?.skipped ?? { archived: 0, disabled: 0 },
    hasMore: query.hasNextPage,
  }
}
export type AllSpacesSearch = ReturnType<typeof useAllSpacesSearch>

// With the system's own colors the chosen one has the system's color for it: the highlight's ground would not be seen.
const CHOSEN =
  'forced-colors:focus-visible:-outline-offset-4 forced-colors:focus-visible:outline-[HighlightText] forced-colors:forced-color-adjust-none forced-colors:bg-[Highlight] forced-colors:text-[HighlightText]'

// "In this space" / "In all spaces".
export function ScopeSwitch({
  value,
  onChange,
  className = '',
  compact = false,
}: {
  value: SearchScope
  onChange: (v: SearchScope) => void
  className?: string
  // Lower to the eye (34 px in all), on the ground of the dialog on a phone. Large words take a second line.
  compact?: boolean
}) {
  const words = t.search.scope
  if (!compact)
    return (
      <div data-slot="search-scope" className={`sm:w-fit ${className}`}>
        <Segmented
          label={words.label}
          value={value}
          options={[
            { value: 'here', label: words.here },
            { value: 'all', label: words.all },
          ]}
          onChange={(v) => onChange(v as SearchScope)}
          className="sm:[&>button]:px-4 sm:[&>button]:whitespace-nowrap"
        />
      </div>
    )
  const choice = (v: SearchScope, label: string) => (
    <button
      type="button"
      aria-pressed={value === v}
      onClick={() => onChange(v)}
      className={`relative min-h-7.5 min-w-0 flex-1 rounded-full px-3 py-0.5 text-[0.8rem] leading-tight font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 touch-hit-y ${FORCED_FOCUS} ${
        value === v ? `text-foreground ${CHOSEN}` : `${QUIET} hover:text-foreground`
      }`}
    >
      {label}
    </button>
  )
  return (
    <div
      role="group"
      aria-label={words.label}
      data-slot="search-scope"
      className={`relative inline-flex gap-0.5 rounded-full bg-(--dialog-capsule) p-0.5 max-sm:w-full ${FORCED_EDGE} ${className}`}
    >
      {/* It has the dialog's ground, or the page's darker one. */}
      <SegmentedIndicator at={value === 'here' ? 0 : 1} count={2} ground="bg-popover dark:bg-background" />
      {choice('here', words.here)}
      {choice('all', words.all)}
    </div>
  )
}

// A group's heading: the space's icon and name.
export function GroupHeading({ group }: { group: SearchGroup }) {
  return (
    <div className="flex min-w-0 items-center gap-2 px-4 pt-3 pb-1 text-xs/4 font-medium text-muted-foreground">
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
        className="max-w-full text-muted-foreground"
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
      className="flex flex-col items-start gap-2 px-4 py-3 text-xs text-muted-foreground pb-fade"
      data-slot="search-all-footer"
    >
      <p>{t.search.all.progress(searched, total)}</p>
      {hasMore && (
        <Button
          variant="outline"
          busy={fetching && t.search.all.searchingMore}
          onClick={() => void query.fetchNextPage()}
        >
          {t.search.all.searchMore}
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
