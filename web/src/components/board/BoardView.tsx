import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type RefObject,
} from 'react'
import { scrollFadeTouchClass, useScrollFade } from '@/components/ui/scroll-fade'
import { Link } from 'react-router'
import { MoveRight } from 'lucide-react'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { useBoardColumn, useGroups, usePatchProps, useSpacePermissions, useUrls } from '@/api/hooks'
import type { ListParams, PageSummary, PageType, PropFilter } from '@/api/types'
import { ErrorState, Spinner } from '@/components/common'
import { TagChip } from '@/components/TagChip'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { cardTitleLine } from '@/lib/listView'
import {
  boardColumns,
  cardFieldsOf,
  cardMovable,
  columnDroppable,
  columnFilter,
  type BoardColumn,
} from '@/lib/savedViews'
import { hasValue, showValue } from '@/lib/pageTypes'
import { arrangeBy, MANUAL, placeBefore } from '@/lib/manualOrder'
import { SortHandle, SortLive, SortMoves, sortStateClass, useSortable, type Sorting } from '@/components/views/sortable'
import type { ManualOrder } from '@/components/views/useManualOrder'
import { t } from '@/i18n'
import { tb } from '@/i18n/boards'
import { ExcerptText } from '@/components/files/ExcerptText'
import { RowCheck, usePublishRows, type BulkSelect } from '@/components/files/BulkSelection'
import { peekClick, useEntryPeek, usePeekOrder } from '@/components/peek/PeekProvider'
import { Reveal, Rows } from '@/components/ui/motion'

// The board of a folder or a tag: a column per value of one property, the pages as cards in them. Every column is
// asked for on its own, twenty cards at a time, by the filter that picks its pages (the value, "none of the options",
// "no value"); the counts at the heads come from the index, not from the cards, so a column nobody is in is not even
// asked for, and neither is one that has not come near the visible part of the board. Moving a card to another column
// changes that property of its page: to an option of a select (the value is the typed one), or to "empty". The columns of
// a board made of the values the pages have are text from the index, which is not what a page holds (a number, a
// cut value), so nothing is dropped on them. Without a mouse, a card is reached with Tab (and the arrow keys between
// cards), and its "Move to…" menu lists the columns it can be dropped on.

export type BoardScope = { folder: string } | { tag: string }

interface Props {
  scope: BoardScope
  // The type of the folder (a tag's pages have none): it gives the options, in order, and the fields of a card.
  type: PageType | undefined
  // The property the columns are made of.
  group: string
  sort?: string
  filters: PropFilter[]
  cardFields?: string[]
  // What selects pages (the listing's); null where they cannot be.
  bulk?: BulkSelect | null
  // The view is sorted by hand: its id (the columns are read in its order) and what writes the order; null when not.
  manual?: (ManualOrder & { view: string }) | null
}

// How close to the bottom of a column (in pixels) the next cards are asked for.
const AHEAD_PX = 160
// How far (in pixels) from the visible part of the board a column is asked for.
const COLUMN_AHEAD_PX = 400

// Whether the element has been within `margin` pixels of the visible part of `root`, ever: a column that has been
// asked for stays asked for. Without IntersectionObserver every column is near.
function useSeenIn(root: RefObject<HTMLElement | null>, el: RefObject<HTMLElement | null>, margin: number): boolean {
  const [seen, setSeen] = useState(typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    const target = el.current
    if (seen || !target || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setSeen(true)
      },
      { root: root.current, rootMargin: `0px ${margin}px 0px ${margin}px` },
    )
    io.observe(target)
    return () => io.disconnect()
  }, [root, el, margin, seen])
  return seen
}

export default function BoardView({
  scope,
  type,
  group,
  sort,
  filters,
  cardFields,
  bulk = null,
  manual = null,
}: Props) {
  const { write } = useSpacePermissions()
  const field = type?.fields.find((f) => f.key === group)
  // A select field has its options, in the order of the file; any other property has the values the pages have.
  const options = useMemo(() => (field?.kind === 'select' ? (field.options ?? []) : null), [field])
  const where = useMemo(() => ('folder' in scope ? { folder: scope.folder } : { tag: [scope.tag] }), [scope])
  const groups = useGroups({ key: group, ...where, ...(filters.length ? { filter: filters } : {}) })
  const columns = useMemo(
    () => boardColumns(options, groups.data?.groups, groups.data?.empty, groups.data?.truncated),
    [options, groups.data],
  )
  const scroller = useRef<HTMLDivElement>(null)
  useScrollFade(scroller)
  // The cards each column has loaded, for the side peek's previous and next: column by column, as they are shown.
  const [loaded, setLoaded] = useState<Record<string, string[]>>({})
  const noteRows = useCallback(
    (column: string, ids: string[]) =>
      setLoaded((prev) => (prev[column]?.join('\n') === ids.join('\n') ? prev : { ...prev, [column]: ids })),
    [],
  )
  usePeekOrder(columns.flatMap((c) => loaded[c.id] ?? []))
  const shown = cardFieldsOf(type, cardFields, group)

  const patch = usePatchProps()
  // The card being dragged and the column it comes from.
  const drag = useRef<{ row: PageSummary; column: string } | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set())

  // `said`: the move was asked for without a mouse, and the column it went to is told when it is done.
  const move = (row: PageSummary, from: string, to: BoardColumn, said?: string): Promise<boolean> => {
    if (
      !row.rev ||
      from === to.id ||
      !columnDroppable(to, options !== null) ||
      !cardMovable(row.props, row.partialProps, group)
    )
      return Promise.resolve(false)
    const name = row.title || row.label || tb.board.untitled
    const mark = (on: boolean) =>
      setBusy((prev) => {
        const next = new Set(prev)
        if (on) next.add(row.id)
        else next.delete(row.id)
        return next
      })
    mark(true)
    // Not the callbacks of mutate(): the observer keeps only those of its latest call, so a card whose move was
    // overtaken by another would stay marked as busy, and its failure would not be told.
    return patch
      .mutateAsync({
        id: row.id,
        baseRev: row.rev,
        ...(to.kind === 'empty' ? { unset: [group] } : { set: { [group]: to.value } }),
      })
      .then(
        () => {
          if (said) toast.success(tb.board.moved(name, said))
          return true
        },
        (e: unknown) => {
          // The hook has read the card again; nothing of the move was kept.
          if (e instanceof ApiError && e.code === 'conflict') toast.error(tb.board.conflict(name))
          else toast.error(tb.board.moveFailed(name, e instanceof Error ? e.message : ''))
          return false
        },
      )
      .finally(() => mark(false))
  }

  // A view sorted by hand: a column shows its pages in the view's order, a move within it is written into the order, a
  // card dropped on another column changes its value as it always did and takes its place in the order there. What is
  // moved shows at once (`pending`) until the columns have been read again.
  const [pending, setPending] = useState<{ column: string; seq: string[] } | null>(null)
  const commitColumn = (column: string, seq: string[]) => {
    if (!manual || manual.locked) return Promise.resolve(false)
    setPending({ column, seq })
    return manual.commit(seq).finally(() => setPending((p) => (p?.column === column ? null : p)))
  }
  // Where in the column `to` the card `id` goes: before `before` (last when null).
  const place = async (row: PageSummary, from: string, to: BoardColumn, before: string | null) => {
    const seq = placeBefore(loaded[to.id] ?? [], row.id, before)
    if (from === to.id) {
      if (manual?.enabled) await commitColumn(to.id, seq)
      return
    }
    if (!(await move(row, from, to)) || !manual?.enabled) return
    await commitColumn(to.id, seq)
  }

  if (group === '') return <p className="py-16 text-center text-sm text-muted-foreground">{tb.board.needsGroup}</p>

  const label = (c: BoardColumn) =>
    c.kind === 'other' ? tb.board.other : c.kind === 'empty' ? tb.board.empty : (c.value as string)
  // Where a card can go from the keyboard: the columns a drop is taken on.
  const targets = columns
    .filter((c) => columnDroppable(c, options !== null))
    .map((c) => ({ column: c, title: label(c) }))
  return (
    <div data-slot="board-view" data-group={group} className="grid gap-2">
      <Reveal open={groups.isError}>
        <p className="text-xs text-destructive">{tb.board.groupsFailed}</p>
      </Reveal>
      <div
        ref={scroller}
        className={`${scrollFadeTouchClass} flex items-start pb-3`}
        role="group"
        aria-label={tb.board.label}
      >
        {/* The columns move among themselves; the box around them is what scrolls. */}
        <Rows as="div" className="flex shrink-0 items-start gap-3">
          {columns.map((c, i) => (
            <Column
              key={c.id}
              order={i}
              bulk={bulk}
              column={c}
              scroller={scroller}
              title={label(c)}
              // Asked for once the counts say there is something in it (or they could not be had).
              enabled={groups.isError || (c.count !== undefined && c.count > 0)}
              params={{
                ...where,
                ...(sort ? { sort: sort as ListParams['sort'] } : {}),
                ...(manual && sort === MANUAL ? { view: manual.view } : {}),
                filter: [...filters, columnFilter(c, group, options)],
              }}
              group={group}
              shown={shown.map((f) => ({ key: f.key, label: f.title || f.key }))}
              write={write}
              busy={busy}
              droppable={columnDroppable(c, options !== null)}
              canDrop={(from) =>
                drag.current !== null && (from === c.id ? !!manual?.enabled : columnDroppable(c, options !== null))
              }
              over={over === c.id}
              onOver={(on) => setOver((prev) => (on ? c.id : prev === c.id ? null : prev))}
              onDragStart={(row) => (drag.current = { row, column: c.id })}
              onDragEnd={() => {
                drag.current = null
                setOver(null)
              }}
              onDrop={(before) => {
                const d = drag.current
                drag.current = null
                setOver(null)
                if (!d) return
                if (manual?.enabled && before !== undefined) void place(d.row, d.column, c, before)
                else void move(d.row, d.column, c)
              }}
              manual={manual}
              pending={pending?.column === c.id ? pending.seq : null}
              onReorder={(seq) => void commitColumn(c.id, seq)}
              dragSource={() => drag.current}
              targets={targets}
              onMove={(row, to) => move(row, c.id, to, label(to))}
              onRows={noteRows}
            />
          ))}
        </Rows>
      </div>
      {columns.some((c) => c.kind === 'other') && write && <p className="sr-only">{tb.board.dropOther}</p>}
      {options === null && write && <p className="text-xs text-muted-foreground">{tb.board.valuesReadOnly}</p>}
    </div>
  )
}

function Column({
  column,
  scroller,
  title,
  enabled,
  params,
  group,
  shown,
  write,
  busy,
  droppable: dropTarget,
  canDrop,
  over,
  onOver,
  onDragStart,
  onDragEnd,
  onDrop,
  dragSource,
  targets,
  onMove,
  onRows,
  order,
  bulk,
  manual,
  pending,
  onReorder,
}: {
  column: BoardColumn
  scroller: RefObject<HTMLElement | null>
  title: string
  enabled: boolean
  params: Omit<ListParams, 'cursor' | 'limit' | 'props'>
  group: string
  shown: { key: string; label: string }[]
  write: boolean
  busy: ReadonlySet<string>
  droppable: boolean
  canDrop: (from: string) => boolean
  over: boolean
  onOver: (on: boolean) => void
  onDragStart: (row: PageSummary) => void
  onDragEnd: () => void
  // The card is dropped on the column: before `before` (last when null), or, when the columns are not in a manual
  // order, anywhere (undefined).
  onDrop: (before: string | null | undefined) => void
  dragSource: () => { column: string; row: PageSummary } | null
  targets: { column: BoardColumn; title: string }[]
  onMove: (row: PageSummary, to: BoardColumn) => void
  onRows: (column: string, ids: string[]) => void
  // The place of the column from the left.
  order: number
  bulk: BulkSelect | null
  // The view is sorted by hand (see BoardView), and what is shown of a move not yet read again.
  manual: ManualOrder | null
  pending: string[] | null
  onReorder: (seq: string[]) => void
}) {
  const box = useRef<HTMLElement>(null)
  const near = useSeenIn(scroller, box, COLUMN_AHEAD_PX)
  const asked = enabled && near
  const query = useBoardColumn(params, asked)
  const read = useMemo(() => query.data?.pages.flatMap((p) => p.items) ?? [], [query.data])
  const rows = useMemo(() => arrangeBy(read, pending), [read, pending])
  // The pages of the columns are selected as in the list; the listing is told which they are, column by column.
  usePublishRows(bulk, `${String(order).padStart(3, '0')}${column.id}`, rows)
  useEffect(
    () =>
      onRows(
        column.id,
        rows.map((r) => r.id),
      ),
    [onRows, column.id, rows],
  )
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = query
  const droppable = write && (dropTarget || !!manual?.enabled)
  // Where a card carried over the column would land: before the card `before` (the end when null), as the line shows.
  const [landing, setLanding] = useState<{ id: string; after: boolean } | null>(null)
  const landBefore = useRef<string | null | undefined>(undefined)
  const sorting = useSortable({
    ids: rows.map((r) => r.id),
    enabled: !!manual?.enabled && write,
    group: column.id,
    nameOf: (id) => {
      const r = rows.find((x) => x.id === id)
      return r ? r.title || r.label || tb.board.untitled : ''
    },
    onChange: onReorder,
  })

  return (
    <section
      ref={box}
      data-column={column.id}
      aria-label={tb.board.columnLabel(title, column.count ?? '…')}
      className={`flex w-72 shrink-0 flex-col rounded-xl border bg-muted/30 transition-colors pb-fade ${over ? 'border-ring bg-muted/60' : ''}`}
      onDragOver={(e: DragEvent) => {
        if (!droppable || !dragSource() || !canDrop(dragSource()!.column)) return
        e.preventDefault()
        onOver(true)
        if (!manual?.enabled) return
        // Over a card: before it in its upper half, before the next one in its lower half; elsewhere, last.
        const card = (e.target as HTMLElement).closest<HTMLElement>('[data-card]')
        if (!card) {
          landBefore.current = null
          setLanding(null)
          return
        }
        const r = card.getBoundingClientRect()
        const after = e.clientY > r.top + r.height / 2
        const ids = rows.map((x) => x.id).filter((x) => x !== dragSource()!.row?.id)
        const at = ids.indexOf(card.dataset.card ?? '')
        landBefore.current = at < 0 ? null : after ? (ids[at + 1] ?? null) : ids[at]
        setLanding((prev) =>
          prev?.id === card.dataset.card && prev?.after === after ? prev : { id: card.dataset.card ?? '', after },
        )
      }}
      onDragLeave={(e: DragEvent) => {
        if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) {
          onOver(false)
          landBefore.current = undefined
          setLanding(null)
        }
      }}
      onDrop={(e: DragEvent) => {
        if (!droppable || !dragSource()) return
        e.preventDefault()
        const before = manual?.enabled ? (landBefore.current ?? null) : undefined
        landBefore.current = undefined
        setLanding(null)
        if (canDrop(dragSource()!.column)) onDrop(before)
        else onDragEnd()
      }}
    >
      <header className="flex items-center justify-between gap-2 px-3 py-2 text-sm font-medium">
        <span className={`truncate ${column.kind !== 'option' ? 'text-muted-foreground' : ''}`}>{title}</span>
        <span
          className="rounded-full bg-secondary px-2 text-xs tabular-nums text-muted-foreground"
          data-slot="column-count"
        >
          {column.count ?? '…'}
        </span>
      </header>
      <Rows
        as="div"
        // Under a hand that puts the cards in order they stay where they are.
        still={sorting.dragging !== null}
        className="flex max-h-[calc(100dvh-17rem-var(--bottom-inset))] min-h-16 flex-col gap-2 overflow-y-auto px-2 pb-2 *:shrink-0"
        onScroll={(e) => {
          const el = e.currentTarget
          if (
            el.scrollHeight - el.scrollTop - el.clientHeight < AHEAD_PX &&
            hasNextPage &&
            !isFetchingNextPage &&
            !isFetchNextPageError
          )
            void fetchNextPage()
        }}
      >
        {query.isPending && asked ? (
          <Skeleton className="h-20 w-full" aria-busy="true" />
        ) : query.isError && rows.length === 0 ? (
          <ErrorState
            error={query.error}
            message={t.fmt.labeled(tb.board.loadFailed, query.error.message)}
            onRetry={() => void query.refetch()}
          />
        ) : rows.length === 0 && !asked && enabled ? (
          <Skeleton className="h-20 w-full" aria-hidden="true" />
        ) : rows.length === 0 ? (
          <p className="px-1 py-3 text-center text-xs text-muted-foreground">{tb.board.noCards}</p>
        ) : (
          rows.map((row) => (
            <Card
              key={row.id}
              row={row}
              group={group}
              shown={shown}
              write={write}
              busy={busy.has(row.id)}
              columnId={column.id}
              bulk={bulk}
              sorting={manual?.enabled ? sorting : null}
              landing={landing?.id === row.id ? (landing.after ? 'after' : 'before') : undefined}
              reorderable={!!manual?.enabled}
              onDragStart={onDragStart}
              onDragEnd={onDragEnd}
              targets={targets.filter((x) => x.column.id !== column.id)}
              onMove={(to) => onMove(row, to)}
            />
          ))
        )}
        {manual?.enabled && <SortLive text={sorting.said} />}
        {hasNextPage && (
          <Button
            variant="ghost"
            size="sm"
            className="w-full"
            onClick={() => void fetchNextPage()}
            disabled={isFetchingNextPage}
          >
            {isFetchingNextPage ? <Spinner /> : null}
            {isFetchingNextPage ? tb.board.loadingMore : tb.board.loadMore}
          </Button>
        )}
        {isFetchNextPageError && (
          <ErrorState error={query.error} message={query.error.message} onRetry={() => void fetchNextPage()} />
        )}
      </Rows>
    </section>
  )
}

// The arrow keys move the focus between cards: up and down in a column, left and right to the next column that has
// cards (at the same place, or its last card).
function focusNear(e: KeyboardEvent<HTMLElement>) {
  if (e.target !== e.currentTarget || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return
  const dir = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[e.key]
  if (!dir) return
  const card = e.currentTarget
  const board = card.closest('[data-slot="board-view"]')
  const column = card.closest('[data-column]')
  if (!board || !column) return
  const cardsOf = (c: Element) => [...c.querySelectorAll<HTMLElement>('[data-card]')]
  const here = cardsOf(column)
  const at = here.indexOf(card)
  let next: HTMLElement | undefined
  if (dir[1] !== 0) next = here[at + dir[1]]
  else {
    const cols = [...board.querySelectorAll('[data-column]')]
    for (let i = cols.indexOf(column) + dir[0]; i >= 0 && i < cols.length && !next; i += dir[0]) {
      const there = cardsOf(cols[i])
      next = there[Math.min(at, there.length - 1)]
    }
  }
  if (!next) return
  e.preventDefault()
  next.focus()
}

function Card({
  row,
  group,
  shown,
  write,
  busy,
  columnId,
  bulk,
  sorting,
  landing,
  reorderable,
  onDragStart,
  onDragEnd,
  targets,
  onMove,
}: {
  row: PageSummary
  group: string
  shown: { key: string; label: string }[]
  write: boolean
  busy: boolean
  columnId: string
  bulk: BulkSelect | null
  // Cards of a view sorted by hand: how they are put in order by pointer and keyboard (null when they cannot be), where a
  // card carried over this one would land, and whether a card can be dragged to another place in its own column.
  sorting: Sorting | null
  landing: 'before' | 'after' | undefined
  reorderable: boolean
  onDragStart: (row: PageSummary) => void
  onDragEnd: () => void
  targets: { column: BoardColumn; title: string }[]
  onMove: (to: BoardColumn) => void
}) {
  const urls = useUrls()
  const peek = useEntryPeek(row.id)
  const line = cardTitleLine(row)
  const partial = row.partialProps?.includes(group) === true
  const movable = write && !!row.rev && cardMovable(row.props, row.partialProps, group)
  const values = shown.map((f) => ({ ...f, value: row.props?.[f.key] })).filter((f) => hasValue(f.value))
  const name = row.title || row.label || tb.board.untitled
  return (
    <div
      role="group"
      tabIndex={0}
      onKeyDown={focusNear}
      data-card={row.id}
      data-column-of={columnId}
      data-movable={movable || undefined}
      data-partial={partial || undefined}
      aria-busy={busy || undefined}
      aria-label={name}
      title={write && partial ? tb.board.partial : undefined}
      draggable={(movable || reorderable) && !busy}
      onDragStart={(e) => {
        if (!(movable || reorderable) || busy) return e.preventDefault()
        onDragStart(row)
        e.dataTransfer?.setData('application/x-petalbook-card', row.id)
        if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
      }}
      onDragEnd={onDragEnd}
      aria-selected={bulk?.selected.has(row.id) || undefined}
      {...(sorting ? sorting.itemProps(row.id) : {})}
      data-landing={landing}
      className={`group/sort relative rounded-lg border p-3 text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50 data-[landing=before]:shadow-[inset_0_2px_0_0_var(--color-primary)] data-[landing=after]:shadow-[inset_0_-2px_0_0_var(--color-primary)] ${sorting ? sortStateClass : ''} ${bulk?.selected.has(row.id) ? 'border-primary/60 bg-primary/10' : 'bg-background'} ${movable ? 'cursor-grab active:cursor-grabbing' : ''} ${busy ? 'opacity-60' : ''}`}
    >
      {bulk && (
        <RowCheck
          checked={bulk.selected.has(row.id)}
          label={t.manage.selectRow(name)}
          onPick={(mods) => bulk.pick(row.id, mods)}
          className="float-left -my-2 -ml-2.5 pointer-coarse:-my-3"
        />
      )}
      {sorting && (
        <>
          <span className="float-left -mt-2 -ml-2.5">
            <SortHandle sorting={sorting} id={row.id} name={name} />
          </span>
          <span className="float-right -mt-2 -mr-1.5">
            <SortMoves sorting={sorting} id={row.id} name={name} />
          </span>
        </>
      )}
      {movable && targets.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger
            disabled={busy}
            render={
              <button
                type="button"
                aria-label={tb.board.moveTo(name)}
                title={tb.board.moveTo(name)}
                className="float-right -mt-1 -mr-1 ml-1 flex size-6 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50"
              />
            }
          >
            <MoveRight className="size-3.5" />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-auto min-w-40" aria-label={tb.board.moveTo(name)}>
            {targets.map((x) => (
              <DropdownMenuItem key={x.column.id} data-target={x.column.id} onClick={() => onMove(x.column)}>
                {x.title}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <Link
        to={urls.page(row.id)}
        draggable={false}
        onClick={(e) => peekClick(e, peek)}
        className="flex min-w-0 flex-col justify-center outline-none focus-visible:underline"
      >
        {line ? (
          <>
            <div className="font-medium leading-snug break-words">{line}</div>
            {row.excerpt && (
              <div className="mt-1 line-clamp-2 text-xs leading-relaxed break-words text-muted-foreground">
                <ExcerptText text={row.excerpt} />
              </div>
            )}
          </>
        ) : (
          // Without a title the start of the text stands in for it.
          <div className="line-clamp-2 leading-snug break-words">
            {row.excerpt ? (
              <ExcerptText text={row.excerpt} />
            ) : (
              <span className="text-muted-foreground">{tb.board.untitled}</span>
            )}
          </div>
        )}
      </Link>
      {(row.tags?.length || values.length > 0) && (
        <div className="mt-2 grid gap-1 text-xs text-muted-foreground">
          {values.map((f) => (
            <div key={f.key} data-field={f.key} className="flex min-w-0 gap-1">
              <span className="shrink-0">{f.label}</span>
              <span className="truncate text-foreground">{showValue(f.value)}</span>
            </div>
          ))}
          {row.tags && row.tags.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {row.tags.map((tag) => (
                <TagChip key={tag} tag={tag} />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
