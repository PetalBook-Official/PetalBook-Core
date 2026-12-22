import { useExitGhost } from '@/components/ui/exitGhost'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { useNavigate } from 'react-router'
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ArrowRight, FileText, Folder, Loader2, Search, X } from 'lucide-react'
import { keys, useSpaceId, useSpaces, useUrls } from '@/api/hooks'
import { spaceApi } from '@/api/client'
import type { PageSummary } from '@/api/types'
import { TagChip, TagColorsScope } from '@/components/TagChip'
import { Button } from '@/components/ui/button'
import { DialogOverlay, DialogPortal, DialogTitle } from '@/components/ui/dialog'
import { NativeSelect } from '@/components/ui/native-select'
import { ExcerptText } from '@/components/files/ExcerptText'
import { absoluteTime, relativeTime } from '@/lib/time'
import { spaceUrls } from '@/lib/urls'
import { useDebounced } from '@/lib/useDebounced'
import { useCloseWatcher } from '@/hooks/use-close-watcher'
import { useIsMobile } from '@/hooks/use-mobile'
import { t } from '@/i18n'
import {
  AllSpacesEmpty,
  AllSpacesFooter,
  GroupHeading,
  MoreInSpace,
  ScopeSwitch,
  useAllSpacesSearch,
  type SearchScope,
} from './AllSpaces'
import { FilterChips } from './FilterChips'
import {
  buildSearchParams,
  effectiveSort,
  emptyFilters,
  filtersToQuery,
  groupByTime,
  hasFilters,
  snippetOf,
  type SearchFilters,
  type SearchSort,
} from './searchModel'

// ⌘K / Ctrl+K, and the sidebar's search box, open this dialog: results as you
// type, filters as chips, and on a wide screen a preview of the highlighted page.

const LIMIT = 40
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

interface SearchControl {
  open: () => void
}
const Ctx = createContext<SearchControl | null>(null)

// What the sidebar's search box calls. Outside the provider (a test that mounts
// the sidebar alone) it does nothing.
export function useSearchDialog(): SearchControl {
  return useContext(Ctx) ?? { open: () => {} }
}

// Another dialog is on screen (settings, the quick note): the shortcut must not
// stack the search on it. The search's own dialog is not counted.
const otherDialogOpen = () =>
  [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].some(
    (el) => !el.hasAttribute('data-search-dialog'),
  )

export function SearchDialogProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const show = useCallback(() => setOpen(true), [])
  // Only on a phone: a watcher takes Escape too, which with a keyboard is first the open menu's.
  const phone = useIsMobile()
  useCloseWatcher(open && phone, () => setOpen(false))
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'k') return
      // Not while a settings or other dialog has the screen.
      if (otherDialogOpen()) return
      e.preventDefault()
      setOpen(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const value = useMemo(() => ({ open: show }), [show])
  return (
    <Ctx.Provider value={value}>
      {children}
      {/* Mounted only while open: its state (text, filters) starts fresh each time and nothing is asked before then. */}
      {/* The tags' colors once for all its results' chips. */}
      {open && (
        <TagColorsScope>
          <SearchDialog onClose={() => setOpen(false)} />
        </TagColorsScope>
      )}
    </Ctx.Provider>
  )
}

function Highlighted({ text, query }: { text: string | undefined; query: string }) {
  const segments = snippetOf(text, query)
  return (
    <>
      {segments.map((s, i) =>
        s.hit ? (
          <mark key={i} className="rounded-sm bg-brand/20 text-inherit">
            {s.text}
          </mark>
        ) : (
          <span key={i}>{s.text}</span>
        ),
      )}
    </>
  )
}

function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border bg-muted px-1 font-sans text-[10px] text-muted-foreground">{children}</kbd>
}

const optionId = (id: string) => `search-option-${id}`

export function SearchDialog({ onClose }: { onClose: () => void }) {
  const ghost = useExitGhost()
  const navigate = useNavigate()
  const urls = useUrls()
  const space = useSpaceId()
  const [text, setText] = useState('')
  const [filters, setFilters] = useState<SearchFilters>(emptyFilters)
  const [sort, setSort] = useState<SearchSort>('relevance')
  // Where to search: the space the person is in, or every space they may read.
  const [chosen, setChosen] = useState<SearchScope>('here')
  const spaces = useSpaces()
  const several = (spaces.data?.spaces.length ?? 0) > 1
  const scope: SearchScope = several ? chosen : 'here'
  const [activeId, setActiveId] = useState<string | null>(null)
  // The reader's clock when the dialog opened; the date presets and the time
  // groups are worked out from it.
  const [now] = useState(() => new Date())
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)

  // The request follows the text a moment after typing stops. A request that is
  // still on its way when the text changes again is canceled: the query layer
  // aborts the one whose key is no longer wanted.
  const debounced = useDebounced(text, 200)
  const params = useMemo(() => buildSearchParams(debounced, filters, sort, now), [debounced, filters, sort, now])
  const query = useQuery({
    queryKey: [...keys.pages(space), 'search', params],
    queryFn: ({ signal }) => spaceApi(space).listPages({ ...params, limit: LIMIT }, signal),
    enabled: space !== '' && scope === 'here',
    placeholderData: keepPreviousData,
    staleTime: 5_000,
  })
  const all = useAllSpacesSearch(debounced, scope === 'all')
  // What can be chosen and opened, in the order shown: a page of this space, or of any group.
  const rows = useMemo(
    () =>
      scope === 'all'
        ? all.groups.flatMap((g) => g.items.map((p) => ({ key: `${g.space.id}/${p.id}`, space: g.space.id, page: p })))
        : (query.data?.items ?? []).map((p) => ({ key: p.id, space, page: p })),
    [scope, all.groups, query.data, space],
  )
  const items = useMemo(() => rows.map((r) => r.page), [rows])
  const typing = debounced !== text
  const failed = scope === 'all' ? all.query.isError : query.isError
  const pending = scope === 'all' ? all.on && all.query.isPending : query.isPending
  const refreshing = (scope === 'all' ? all.query.isFetching : query.isFetching) || typing
  const byTime = effectiveSort(debounced, sort) === 'updated'
  const groups = useMemo(
    () => (byTime && scope === 'here' ? groupByTime(items, now) : [{ group: null, items }]),
    [byTime, scope, items, now],
  )

  const activeIndex = Math.max(
    0,
    rows.findIndex((r) => r.key === activeId),
  )
  const activeRow = rows[activeIndex]
  const active: PageSummary | undefined = activeRow?.page

  useEffect(() => {
    if (activeRow)
      list.current?.querySelector(`[id="${optionId(activeRow.key)}"]`)?.scrollIntoView?.({ block: 'nearest' })
  }, [activeRow])

  const open = (row: { space: string; page: PageSummary }, newTab: boolean) => {
    const to = spaceUrls(row.space).page(row.page.id)
    if (newTab) {
      window.open(to, '_blank', 'noopener')
      return
    }
    onClose()
    navigate(to)
  }

  const seeAll = () => {
    onClose()
    const q =
      scope === 'all' ? new URLSearchParams({ q: text.trim(), scope: 'all' }) : filtersToQuery(text, filters, now)
    navigate(`${urls.base}/search?${q.toString()}`)
  }

  const move = (delta: number) => {
    if (rows.length === 0) return
    const next = (activeIndex + delta + rows.length) % rows.length
    setActiveId(rows[next].key)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // Keys that confirm an IME candidate belong to the IME.
    if (e.nativeEvent.isComposing) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      move(1)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      move(-1)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (activeRow) open(activeRow, e.metaKey || e.ctrlKey)
      else if (text.trim()) seeAll()
    }
  }

  const filtered = text.trim() !== '' || hasFilters(filters)
  const showSort = text.trim() !== '' && scope === 'here'

  return (
    <DialogPrimitive.Root open onOpenChange={(o) => !o && onClose()}>
      <DialogPortal>
        <DialogOverlay />
        <DialogPrimitive.Popup
          data-slot="search-dialog"
          ref={ghost}
          data-search-dialog=""
          initialFocus={input}
          className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-popover text-sm text-popover-foreground outline-none duration-100 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fill-mode-forwards data-closed:fade-out-0 md:inset-auto md:top-[10vh] md:left-1/2 md:h-[min(36rem,80dvh)] md:w-[min(58rem,calc(100vw-3rem))] md:-translate-x-1/2 md:rounded-xl md:shadow-2xl md:ring-1 md:ring-foreground/10 md:data-open:zoom-in-95"
        >
          <DialogTitle className="sr-only">{t.search.title}</DialogTitle>
          <div className="flex items-center gap-2 border-b px-3">
            <Search className="size-4 shrink-0 text-muted-foreground" />
            <input
              ref={input}
              type="text"
              role="combobox"
              aria-expanded="true"
              aria-controls="search-results"
              aria-activedescendant={activeRow ? optionId(activeRow.key) : undefined}
              aria-autocomplete="list"
              autoComplete="off"
              spellCheck={false}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder={t.search.placeholder}
              aria-label={t.search.title}
              className="h-12 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-sm"
            />
            {refreshing && (
              <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" aria-label={t.search.loading} />
            )}
            <DialogPrimitive.Close render={<Button variant="ghost" size="icon-sm" className="md:hidden" />}>
              <X />
              <span className="sr-only">{t.common.close}</span>
            </DialogPrimitive.Close>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
            {several && <ScopeSwitch value={scope} onChange={setChosen} className="max-md:w-full" />}
            {scope === 'here' && <FilterChips filters={filters} onChange={setFilters} />}
            {showSort && (
              <div className="w-36">
                <NativeSelect
                  className="h-7 text-xs"
                  aria-label={t.search.sortLabel}
                  value={sort}
                  onChange={(e) => setSort(e.target.value as SearchSort)}
                >
                  <option value="relevance">{t.search.sorts.relevance}</option>
                  <option value="updated">{t.search.sorts.updated}</option>
                </NativeSelect>
              </div>
            )}
          </div>
          <div className="flex min-h-0 flex-1">
            <div ref={list} className="min-w-0 flex-1 overflow-y-auto overscroll-contain" aria-busy={refreshing}>
              {failed ? (
                <div className="flex flex-col items-center gap-3 px-4 py-12 text-center">
                  <p className="text-sm text-muted-foreground">
                    {t.fmt.labeled(t.search.failed, (scope === 'all' ? all.query.error : query.error)?.message ?? '')}
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => void (scope === 'all' ? all.query.refetch() : query.refetch())}
                  >
                    {t.list.retry}
                  </Button>
                </div>
              ) : pending ? (
                <p className="px-4 py-10 text-center text-sm text-muted-foreground">{t.search.loading}</p>
              ) : scope === 'all' ? (
                <div id="search-results" aria-label={t.search.all.groups}>
                  {all.groups.map((g) => (
                    <section key={g.space.id} aria-label={g.space.name} data-slot="search-group">
                      <GroupHeading group={g} />
                      <ul role="listbox" aria-label={g.space.name}>
                        {g.items.map((p) => {
                          const key = `${g.space.id}/${p.id}`
                          return (
                            <Result
                              key={key}
                              rowKey={key}
                              page={p}
                              query={debounced}
                              selected={key === activeRow?.key}
                              onHover={() => setActiveId(key)}
                              onOpen={(newTab) => open({ space: g.space.id, page: p }, newTab)}
                            />
                          )
                        })}
                      </ul>
                      <MoreInSpace group={g} q={debounced.trim()} onNavigate={onClose} />
                    </section>
                  ))}
                  {all.groups.length === 0 && (
                    <p className="px-4 py-12 text-center text-sm text-muted-foreground">
                      <AllSpacesEmpty state={all} />
                    </p>
                  )}
                  <AllSpacesFooter state={all} />
                </div>
              ) : items.length === 0 ? (
                <p className="px-4 py-12 text-center text-sm text-muted-foreground">
                  {filtered ? t.search.empty : t.search.emptyRecent}
                </p>
              ) : (
                <ul
                  id="search-results"
                  role="listbox"
                  aria-label={filtered ? t.search.results : t.search.recent}
                  className="py-1"
                >
                  {groups.map((g) => (
                    <li key={g.group ?? 'all'} role="presentation">
                      <div role="presentation" className="px-4 pt-2.5 pb-1 text-xs font-medium text-muted-foreground">
                        {g.group ? t.search.groups[g.group] : text.trim() ? t.search.results : t.search.recent}
                      </div>
                      <ul role="presentation">
                        {g.items.map((p) => (
                          <Result
                            key={p.id}
                            rowKey={p.id}
                            page={p}
                            query={debounced}
                            selected={p.id === active?.id}
                            onHover={() => setActiveId(p.id)}
                            onOpen={(newTab) => open({ space, page: p }, newTab)}
                          />
                        ))}
                      </ul>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <Preview page={active} />
          </div>
          <div className="flex items-center justify-between gap-3 border-t px-3 py-2 text-xs text-muted-foreground">
            <span className="hidden items-center gap-1.5 md:flex">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd>
              {t.search.hintMove}
              <Kbd>↵</Kbd>
              {t.search.hintOpen}
              <Kbd>{isMac ? '⌘↵' : 'Ctrl+↵'}</Kbd>
              {t.search.hintNewTab}
              <Kbd>Esc</Kbd>
              {t.search.hintClose}
            </span>
            {filtered && (
              <Button variant="ghost" size="sm" className="ml-auto" onClick={seeAll}>
                {t.search.seeAll}
                <ArrowRight />
              </Button>
            )}
          </div>
        </DialogPrimitive.Popup>
      </DialogPortal>
    </DialogPrimitive.Root>
  )
}

function Result({
  rowKey,
  page,
  query,
  selected,
  onHover,
  onOpen,
}: {
  // What the option is told apart by: the page's id, in a search over every space with the space's before it.
  rowKey: string
  page: PageSummary
  query: string
  selected: boolean
  onHover: () => void
  onOpen: (newTab: boolean) => void
}) {
  return (
    <li
      id={optionId(rowKey)}
      role="option"
      aria-selected={selected}
      onMouseMove={onHover}
      onClick={(e) => onOpen(e.metaKey || e.ctrlKey)}
      className={`mx-1.5 flex cursor-default items-start gap-3 rounded-lg px-2.5 py-2 ${selected ? 'bg-accent text-accent-foreground' : ''}`}
    >
      <ResultBody page={page} query={query} />
    </li>
  )
}

// What a result shows: the page's name and time, its folder, a snippet with the matches marked, and its tags.
export function ResultBody({ page, query }: { page: PageSummary; query: string }) {
  const name = page.label || t.list.blankPage
  return (
    <>
      <FileText className="mt-0.5 size-[18px] shrink-0 text-muted-foreground" />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className={`truncate text-[0.95rem] ${page.untitled ? 'text-muted-foreground' : 'font-medium'}`}>
            <Highlighted text={name} query={query} />
          </span>
          <time
            dateTime={page.updated}
            title={absoluteTime(page.updated)}
            className="ml-auto shrink-0 text-xs whitespace-nowrap text-muted-foreground tabular-nums"
          >
            {relativeTime(page.updated)}
          </time>
        </div>
        <div className="mt-0.5 flex items-center gap-1 text-xs text-muted-foreground">
          <Folder className="size-3 shrink-0" />
          <span className="truncate">{page.folder || t.nav.rootFolder}</span>
        </div>
        {page.excerpt && (
          <div className="mt-1 line-clamp-2 text-[0.8rem] leading-snug break-words text-muted-foreground">
            <ExcerptText text={page.excerpt} body={(l) => <Highlighted text={l} query={query} />} />
          </div>
        )}
        {page.tags && page.tags.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {page.tags.slice(0, 4).map((tag) => (
              <TagChip key={tag} tag={tag} />
            ))}
          </div>
        )}
      </div>
    </>
  )
}

// What the listing already carries about the highlighted page; nothing more is asked for.
function Preview({ page }: { page: PageSummary | undefined }) {
  return (
    <aside
      aria-label={t.search.preview}
      className="hidden w-[22rem] shrink-0 overflow-y-auto overscroll-contain border-l bg-muted/30 p-5 lg:block"
    >
      {page ? (
        <div className="grid gap-3">
          <div>
            <h3 className={`text-base leading-snug font-semibold ${page.untitled ? 'text-muted-foreground' : ''}`}>
              {page.label || t.list.blankPage}
            </h3>
            {page.subtitle && <p className="mt-0.5 text-sm text-muted-foreground">{page.subtitle}</p>}
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
            <dt className="text-muted-foreground">{t.search.previewFolder}</dt>
            <dd className="truncate">{page.folder || t.nav.rootFolder}</dd>
            <dt className="text-muted-foreground">{t.search.previewUpdated}</dt>
            <dd>{absoluteTime(page.updated)}</dd>
            {page.created && (
              <>
                <dt className="text-muted-foreground">{t.search.previewCreated}</dt>
                <dd>{page.created}</dd>
              </>
            )}
            {page.source && (
              <>
                <dt className="text-muted-foreground">{t.search.previewSource}</dt>
                <dd className="break-all">{page.source}</dd>
              </>
            )}
          </dl>
          {page.tags && page.tags.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {page.tags.map((tag) => (
                <TagChip key={tag} tag={tag} />
              ))}
            </div>
          )}
          {page.excerpt ? (
            <p className="text-[0.85rem] leading-relaxed break-words whitespace-pre-line">
              <ExcerptText text={page.excerpt} />
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">{t.search.previewEmpty}</p>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{t.search.previewNone}</p>
      )}
    </aside>
  )
}
