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
import { ArrowRight, ChevronDown, FileText, Loader2, Search, X } from 'lucide-react'
import { keys, useSpaceId, useSpaces, useUrls } from '@/api/hooks'
import { isNewer, spaceApi } from '@/api/client'
import { useSpaceState } from '@/components/layout/useSpaceState'
import type { PageSummary } from '@/api/types'
import { TagChip, TagColorsScope } from '@/components/TagChip'
import { Button } from '@/components/ui/button'
import { DialogOverlay, DialogPortal, DialogTitle } from '@/components/ui/dialog'
import { Arrive, Rows, Swap } from '@/components/ui/motion'
import { NativeSelect } from '@/components/ui/native-select'
import { scrollFadeClass, useScrollFade } from '@/components/ui/scroll-fade'
import { FoundText, PlainText } from '@/components/files/EntryRows'
import { ExcerptText } from '@/components/files/ExcerptText'
import { ROW_FOUND, ROW_ICON, ROW_ONE } from '@/lib/listRow'
import { absoluteTime } from '@/lib/time'
import { spaceUrls } from '@/lib/urls'
import { useDebounced } from '@/lib/useDebounced'
import { LayerPartsContext, useLayerPart } from '@/lib/backing'
import { useLayer } from '@/lib/layers'
import { useCoarsePointer } from '@/hooks/use-coarse-pointer'
import { useIsMobile } from '@/hooks/use-mobile'
import { t } from '@/i18n'
import { inShell, opensWindows } from '@/lib/shell'
import {
  AllSpacesEmpty,
  AllSpacesFooter,
  GroupHeading,
  MoreInSpace,
  ScopeSwitch,
  useAllSpacesSearch,
  type SearchScope,
} from './AllSpaces'
import { useScrolledUnder } from '@/lib/scrolledUnder'
import { FORCED_EDGE, FORCED_FOCUS, QUIET, QUIET_PLACEHOLDER } from './capsule'
import { FilterChips } from './FilterChips'
import {
  buildSearchParams,
  effectiveSort,
  emptyFilters,
  filtersToQuery,
  groupByTime,
  hasFilters,
  withDrafts,
  type SearchFilters,
  type SearchSort,
} from './searchModel'

// ⌘K / Ctrl+K, and the sidebar's search box, open this dialog: results as you
// type, filters as chips, and on a wide screen a preview of the highlighted page.

const LIMIT = 40
const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform)

interface SearchControl {
  open: () => void
  close: () => void
  isOpen: boolean
}
const Ctx = createContext<SearchControl | null>(null)

// What the sidebar's search box calls. Outside the provider (a test that mounts
// the sidebar alone) it does nothing.
export function useSearchDialog(): SearchControl {
  return useContext(Ctx) ?? { open: () => {}, close: () => {}, isOpen: false }
}

// Another dialog is on screen (settings, the quick note): the shortcut must not
// stack the search on it. The search's own dialog is not counted.
const otherDialogOpen = () =>
  [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]')].some(
    (el) => !el.hasAttribute('data-search-dialog'),
  )

export function SearchDialogProvider({ children }: { children: ReactNode }) {
  // Its results are of the space it was opened in, and open there: it goes when another is shown.
  const [open, setOpen, close] = useSpaceState<true>()
  const show = useCallback(() => setOpen(true), [setOpen])
  const parts = useLayer(open !== null, close)
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      // The editor takes ⌘K for its link box: a handled key is not the search's too.
      if (e.defaultPrevented) return
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'k') return
      // Not while a settings or other dialog has the screen.
      if (otherDialogOpen()) return
      e.preventDefault()
      show()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [show])
  const value = useMemo(() => ({ open: show, close, isOpen: open !== null }), [show, close, open])
  return (
    <Ctx.Provider value={value}>
      {children}
      {/* Mounted only while open: its state (text, filters) starts fresh each time and nothing is asked before then. */}
      {/* The tags' colors once for all its results' chips. */}
      {open && (
        <LayerPartsContext.Provider value={parts}>
          <TagColorsScope>
            <SearchDialog onClose={close} />
          </TagColorsScope>
        </LayerPartsContext.Provider>
      )}
    </Ctx.Provider>
  )
}

function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded border bg-muted px-1 font-sans text-[10px] text-muted-foreground">{children}</kbd>
}

// The search field of a phone, 44 px high and higher only with large text; and the circle beside it, which large text
// makes no wider than a round button of the top bar (bars.css).
const FIELD = `flex min-h-[44px] min-w-0 flex-1 items-center gap-2 rounded-full bg-(--dialog-capsule) px-[14px] ${FORCED_EDGE} keys:forced-colors:has-[input:focus-visible]:outline-2`
const CLOSE = `size-[min(2.75rem,max(12vw,44px))] rounded-full border-transparent bg-(--dialog-capsule) shadow-none pointer-coarse:size-[min(2.75rem,max(12vw,44px))] ${FORCED_FOCUS}`

const optionId = (id: string) => `search-option-${id}`

export function SearchDialog({ onClose }: { onClose: () => void }) {
  const popup = useLayerPart('popup', useExitGhost())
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
  const phone = useIsMobile()
  // The keys are said where a keyboard and a mouse are what the person has first; a touch screen has none of that bar.
  const touched = useCoarsePointer()
  const keysBar = !phone && !touched
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const chips = useRef<HTMLDivElement>(null)
  useScrolledUnder(chips, () => ({ box: list.current, window: false }))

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
  // This space's answer: the pages, then those only the person's own draft matches.
  const here = useMemo(() => withDrafts(query.data?.items ?? [], query.data?.drafts), [query.data])
  // What can be chosen and opened, in the order shown: a page of this space, or of any group.
  const rows = useMemo(
    () =>
      scope === 'all'
        ? all.groups.flatMap((g) => g.items.map((p) => ({ key: `${g.space.id}/${p.id}`, space: g.space.id, page: p })))
        : here.map((p) => ({ key: p.id, space, page: p })),
    [scope, all.groups, here, space],
  )
  const items = useMemo(() => rows.map((r) => r.page), [rows])
  const typing = debounced !== text
  const failed = scope === 'all' ? all.query.isError : query.isError
  const pending = scope === 'all' ? all.on && all.query.isPending : query.isPending
  const refreshing = (scope === 'all' ? all.query.isFetching : query.isFetching) || typing
  const byTime = effectiveSort(debounced, sort) === 'updated'
  // By time, the drafts keep their place after the pages, under a heading of their own.
  const groups = useMemo(() => {
    if (!byTime || scope !== 'here') return [{ group: null, items }]
    const files = query.data?.items ?? []
    const timed = groupByTime(files, now)
    const drafts = items.slice(files.length)
    return drafts.length ? [...timed, { group: 'drafts' as const, items: drafts }] : timed
  }, [byTime, scope, items, query.data, now])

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
    // An app with one window: the page opens here.
    if (newTab && opensWindows()) {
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
  // With no bar at the bottom, the way to all the results ends the list: on a phone one that has more than it shows, only
  // of the answer to what is typed now: while another is on screen, it is not known.
  const more = scope === 'here' && filtered && !typing && !query.isPlaceholderData && Boolean(query.data?.next)

  return (
    <DialogPrimitive.Root open onOpenChange={(o) => !o && onClose()}>
      <DialogPortal>
        <DialogOverlay page />
        <DialogPrimitive.Popup
          data-slot="search-dialog"
          ref={popup}
          data-search-dialog=""
          data-layer="window"
          initialFocus={input}
          className="fixed inset-0 z-50 flex flex-col overflow-x-hidden overflow-y-auto bg-popover text-sm text-popover-foreground outline-none duration-base ease-enter data-closed:duration-fast data-closed:ease-out data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fill-mode-forwards data-closed:fade-out-0 md:inset-auto md:h-[min(36rem,80dvh)] md:w-[min(58rem,calc(100vw-3rem))] md:-translate-x-1/2 md:rounded-xl md:shadow-2xl md:ring-1 md:ring-foreground/10 md:data-open:zoom-in-95"
        >
          <DialogTitle className="sr-only">{t.search.title}</DialogTitle>
          <div data-slot="search-head" className={`flex items-center gap-2 px-3 ${phone ? 'pt-2 pb-1' : 'border-b'}`}>
            {/* On a phone the field is a capsule, and the button that closes a circle beside it, as Back is. */}
            <div data-slot="search-field" className={phone ? FIELD : 'contents'}>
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
                className={`min-w-0 flex-1 bg-transparent text-base outline-none md:text-sm ${phone ? `self-stretch ${QUIET_PLACEHOLDER}` : 'h-12 placeholder:text-muted-foreground'}`}
              />
              {refreshing && (
                <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" aria-label={t.search.loading} />
              )}
            </div>
            <DialogPrimitive.Close
              render={<Button variant="ghost" size="icon-sm" className={phone ? CLOSE : 'md:hidden'} />}
            >
              <X className={phone ? 'size-[min(1.25rem,6.5vw)]' : undefined} />
              <span className="sr-only">{t.common.close}</span>
            </DialogPrimitive.Close>
          </div>
          <div
            ref={chips}
            className={`flex flex-wrap items-center justify-between px-3 ${phone ? 'bar-strip z-1 isolate gap-3 py-2.5 [--background:var(--popover)]' : 'gap-2 border-b py-2'}`}
          >
            {several && <ScopeSwitch value={scope} onChange={setChosen} compact={phone} className="max-md:w-full" />}
            {scope === 'here' && (
              <ChipRow phone={phone} on={JSON.stringify(filters)}>
                <FilterChips filters={filters} onChange={setFilters} />
                {showSort ? (
                  <SortChoice phone={phone} value={sort} onChange={setSort} />
                ) : (
                  // Its room is kept while there are no words to sort by, so nothing below moves when they are typed. A
                  // phone needs none: the sort joins the end of the chips' line.
                  !phone && (
                    <div data-slot="sort-room" aria-hidden="true" className="h-7 w-30 shrink-0 pointer-coarse:h-9" />
                  )
                )}
              </ChipRow>
            )}
          </div>
          <div className="flex min-h-40 flex-1">
            <div
              ref={list}
              data-pane-scroll=""
              className="min-w-0 flex-1 overflow-y-auto overscroll-contain @container"
              aria-busy={refreshing}
            >
              <Swap on={scope}>
                {failed ? (
                  <div className="flex flex-col items-center gap-3 px-4 py-12 text-center">
                    <p className="text-sm text-muted-foreground">
                      {t.fmt.labeled(t.search.failed, (scope === 'all' ? all.query.error : query.error)?.message ?? '')}
                    </p>
                    {!isNewer(scope === 'all' ? all.query.error : query.error) && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => void (scope === 'all' ? all.query.refetch() : query.refetch())}
                      >
                        {t.list.retry}
                      </Button>
                    )}
                  </div>
                ) : (
                  <Arrive
                    waiting={
                      pending && (
                        <p className="px-4 py-10 text-center text-sm text-muted-foreground">{t.search.loading}</p>
                      )
                    }
                  >
                    {scope === 'all' ? (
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
                            <div
                              role="presentation"
                              className="px-4 pt-2.5 pb-1 text-xs font-medium text-muted-foreground"
                            >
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
                    {/* After the list, not in it: it is no option, and the arrows go round the options alone. */}
                    {!keysBar && (phone ? more : filtered) && (
                      <div className="px-1.5 pb-1.5">
                        <Button variant="ghost" className="w-full text-muted-foreground" onClick={seeAll}>
                          {t.search.seeAll}
                          <ArrowRight />
                        </Button>
                      </div>
                    )}
                  </Arrive>
                )}
              </Swap>
            </div>
            <Preview page={active} />
          </div>
          {keysBar && (
            <div
              data-slot="search-keys"
              className="flex items-center justify-between gap-3 border-t px-3 py-2 text-xs text-muted-foreground"
            >
              <span className="flex items-center gap-1.5">
                <Kbd>↑</Kbd>
                <Kbd>↓</Kbd>
                {t.search.hintMove}
                <Kbd>↵</Kbd>
                {t.search.hintOpen}
                {opensWindows() && (
                  <>
                    <Kbd>{isMac ? '⌘↵' : 'Ctrl+↵'}</Kbd>
                    {inShell() ? t.search.hintNewTabInApp : t.search.hintNewTab}
                  </>
                )}
                <Kbd>Esc</Kbd>
                {t.search.hintClose}
              </span>
              {/* There from the start, unseen: the bar keeps its height. */}
              <Button
                variant="ghost"
                size="sm"
                className={filtered ? 'ml-auto pb-fade' : 'invisible ml-auto'}
                aria-hidden={!filtered || undefined}
                onClick={seeAll}
              >
                {filtered && (
                  <>
                    {t.search.seeAll}
                    <ArrowRight />
                  </>
                )}
              </Button>
            </div>
          )}
        </DialogPrimitive.Popup>
      </DialogPortal>
    </DialogPrimitive.Root>
  )
}

// The line of the chips and the sort. On a phone it is one row from edge to edge that scrolls sideways, fading where
// there is more (the room above and below is the chips' tap area, which a scroller would cut); wider, the
// chips go onto more lines and the sort stays at their right.
function ChipRow({ phone, on, children }: { phone: boolean; on: string; children: ReactNode }) {
  const strip = useRef<HTMLDivElement>(null)
  useScrollFade(strip)
  return (
    <Rows
      as="div"
      box={strip}
      on={on}
      data-slot="search-chips"
      className={
        phone
          ? `${scrollFadeClass} -mx-3 -my-1.5 flex w-[calc(100%+1.5rem)] items-center gap-1.5 px-3 py-1.5`
          : 'flex min-w-0 flex-1 basis-[32rem] items-center gap-2'
      }
    >
      {children}
    </Rows>
  )
}

// The order of the results. On a phone it looks like one more chip: the select itself lies over it unseen, 44 px high,
// with the large text that keeps iOS from zooming in on it.
function SortChoice({
  phone,
  value,
  onChange,
}: {
  phone: boolean
  value: SearchSort
  onChange: (v: SearchSort) => void
}) {
  return (
    <div
      className={
        phone
          ? 'relative h-8 shrink-0 rounded-full border border-transparent bg-(--dialog-capsule) pb-fade keys:has-[select:focus-visible]:ring-2 keys:has-[select:focus-visible]:ring-ring/50 keys:forced-colors:has-[select:focus-visible]:outline-2 keys:forced-colors:has-[select:focus-visible]:outline-solid'
          : 'w-30 shrink-0 pb-fade'
      }
    >
      {phone && (
        <span
          aria-hidden="true"
          className={`flex h-full items-center gap-1.5 px-2.5 text-[0.8125rem] whitespace-nowrap ${QUIET}`}
        >
          {t.search.sorts[value]}
          <ChevronDown className="size-3 opacity-60" />
        </span>
      )}
      <NativeSelect
        className={phone ? 'h-11!' : 'h-7 text-xs'}
        wrapperClassName={phone ? 'absolute inset-x-0 top-1/2 h-11 -translate-y-1/2 opacity-0' : undefined}
        aria-label={t.search.sortLabel}
        value={value}
        onChange={(e) => onChange(e.target.value as SearchSort)}
      >
        <option value="relevance">{t.search.sorts.relevance}</option>
        <option value="updated">{t.search.sorts.updated}</option>
      </NativeSelect>
    </div>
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
      // It has the height of its row (lib/listRow), not the least height of an option (index.css).
      data-touch-free
      className={`mx-1.5 flex cursor-default items-center gap-2.5 rounded-lg px-2.5 transition-colors duration-fast motion-reduce:transition-none ${query.trim() ? ROW_FOUND : ROW_ONE} ${selected ? 'bg-accent text-accent-foreground' : ''}`}
    >
      <span className={ROW_ICON}>
        <FileText aria-hidden="true" />
      </span>
      {query.trim() ? <FoundText page={page} query={query} /> : <PlainText page={page} />}
    </li>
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
        <div className="grid gap-3 pb-fade">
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
