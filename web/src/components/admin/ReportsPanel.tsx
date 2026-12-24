import { useState } from 'react'
import { X } from 'lucide-react'
import { useReports } from '@/api/admin'
import { REPORTS_CLOSED_AT_ONCE, type ReportItem, type ReportState } from '@/api/types'
import { Spinner } from '@/components/common'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DataTable, type Column } from '@/components/ui/data-table'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { FilterChip } from '@/components/ui/filter-chip'
import { floatingBarClass, useBarPresence, useFloatingBar } from '@/components/ui/floating-bar'
import { ListToolbar } from '@/components/ui/list-toolbar'
import { absoluteTime, relativeTime } from '@/lib/time'
import { useTablePrefs } from '@/lib/tablePrefs'
import { tmo } from '@/i18n/moderation'
import { tra } from '@/i18n/reportsAdmin'
import { CloseDialog } from './reports/CloseDialog'
import { ReportDetailView } from './reports/ReportDetail'
import { ReportBadges, useNow, whereOf, type ReportsOnly } from './reports/shared'

// What people reported (docs/api.md, "Reports and content rules"), in the console that handles it: the scope of the
// console says whose reports these are. A list, the open ones by due time or the closed ones the latest first; a report
// opens in a sheet to read it with its copies and to close it; several open ones can be closed in one step. Everything
// a reporter wrote, and everything in a copy, is shown as plain text (a public page's copy in a sandboxed frame).

const STATES: ReportState[] = ['open', 'closed']
// The server counts overdue reports up to here, which stands for this many or more.
const OVERDUE_MAX = 100

export function ReportsPanel() {
  const prefs = useTablePrefs('reports')
  const [state, setState] = useState<ReportState>('open')
  const [only, setOnly] = useState<ReportsOnly | null>(null)
  const [opened, setOpened] = useState<string | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [closing, setClosing] = useState<string[] | null>(null)
  const now = useNow()
  const q = useReports(state, only ? { space: only.space, person: only.person } : {})
  const items = q.data?.pages.flatMap((p) => p.items) ?? []
  const overdue = q.data?.pages[0]?.overdue ?? 0

  const show = (next: ReportsOnly | null) => {
    setOnly(next)
    setPicked(new Set())
    setOpened(null)
  }

  const when = (iso: string) => (
    <time dateTime={iso} title={absoluteTime(iso)}>
      {relativeTime(iso, now)}
    </time>
  )
  const columns: Column<ReportItem>[] = [
    {
      id: 'report',
      header: tra.cols.report,
      required: true,
      min: 240,
      cell: (r) => (
        <div className="flex min-w-0 items-center gap-2">
          <Badge variant="secondary" data-kind={r.kind}>
            {tmo.kinds[r.kind]}
          </Badge>
          {/* Both lines are the button, 44 px high on touch: the cell clips a tap area that reaches out of it. */}
          <button
            type="button"
            onClick={() => setOpened(r.id)}
            aria-label={tra.row.open(r.title)}
            className="group/title block min-w-0 text-left outline-none pointer-coarse:min-h-11 pointer-coarse:py-1"
          >
            <span className="block truncate group-hover/title:underline group-focus-visible/title:underline">
              {r.title}
            </span>
            {whereOf(r) && (
              <span className="block truncate text-xs text-muted-foreground" title={whereOf(r)}>
                {whereOf(r)}
              </span>
            )}
          </button>
        </div>
      ),
    },
    { id: 'reason', header: tra.cols.reason, min: 160, priority: 2, cell: (r) => tmo.categories[r.category] },
    { id: 'count', header: tra.cols.count, min: 70, priority: 4, align: 'right', cell: (r) => r.count },
    state === 'open'
      ? { id: 'due', header: tra.cols.due, min: 120, priority: 3, cell: (r) => when(r.due) }
      : {
          id: 'closed',
          header: tra.cols.closed,
          min: 120,
          priority: 3,
          cell: (r) => (r.outcome ? when(r.outcome.at) : null),
        },
    {
      id: 'status',
      header: tra.cols.status,
      min: 150,
      priority: 1,
      cell: (r) => <ReportBadges report={r} now={now} />,
    },
  ]
  return (
    <div className="min-w-0" data-slot="reports-panel">
      {overdue > 0 && (
        <p className="mb-3 text-sm text-danger-text" data-slot="reports-overdue">
          {tra.overdue(overdue, OVERDUE_MAX)}
        </p>
      )}
      <DataTable
        toolbar={
          <ListToolbar>
            <FilterChip
              required
              name="state"
              label={tra.filter.label}
              allLabel={tra.filter.open}
              value={state}
              onChange={(v) => {
                setState(v as ReportState)
                setPicked(new Set())
              }}
              options={STATES.map((s) => ({ value: s, label: tra.filter[s] }))}
            />
            {only && (
              <span
                className="inline-flex h-8 min-w-0 items-center gap-1 rounded-lg border bg-secondary pr-1 pl-2.5 text-sm pointer-coarse:h-9"
                data-slot="reports-only"
              >
                <span className="min-w-0 truncate">
                  {only.space ? tra.only.space(only.name) : tra.only.person(only.name)}
                </span>
                <button
                  type="button"
                  aria-label={tra.only.clear}
                  title={tra.only.clear}
                  onClick={() => show(null)}
                  className="inline-flex size-6 touch-hit shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-background hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 pointer-coarse:size-7"
                >
                  <X className="size-3.5" aria-hidden="true" />
                </button>
              </span>
            )}
          </ListToolbar>
        }
        card={{
          onOpen: (r) => setOpened(r.id),
          render: (r) => (
            <>
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <Badge variant="secondary" data-kind={r.kind}>
                  {tmo.kinds[r.kind]}
                </Badge>
                <ReportBadges report={r} now={now} />
              </div>
              <div className="mt-1 line-clamp-2 text-sm break-words">{r.title}</div>
              {whereOf(r) && <div className="text-xs break-all text-muted-foreground">{whereOf(r)}</div>}
              <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                <span className="min-w-0 break-words">{tmo.categories[r.category]}</span>
                <span aria-hidden="true">·</span>
                <span>{tra.row.count(r.count)}</span>
                <span aria-hidden="true">·</span>
                {r.state === 'open' ? <span>{tra.row.due(relativeTime(r.due, now))}</span> : null}
                {r.outcome ? when(r.outcome.at) : null}
              </div>
            </>
          ),
        }}
        prefs={prefs}
        columns={columns}
        rows={items}
        rowId={(r) => r.id}
        rowLabel={(r) => `${tmo.kinds[r.kind]} · ${r.title}`}
        rowAttrs={(r) => ({ 'data-slot': 'report-row', 'data-report': r.id, 'data-state': r.state })}
        selection={state === 'open' ? { selected: picked, onChange: setPicked } : undefined}
        bulk={
          <CloseBar count={picked.size} onClose={() => setClosing([...picked])} onClear={() => setPicked(new Set())} />
        }
        loading={q.isPending}
        error={q.isError ? tra.loadFailed : undefined}
        onRetry={() => void q.refetch()}
        empty={<span data-slot="reports-empty">{tra.empty[state]}</span>}
        footer={
          q.hasNextPage ? (
            <Button
              type="button"
              variant="outline"
              className="justify-self-start"
              disabled={q.isFetchingNextPage}
              onClick={() => void q.fetchNextPage()}
            >
              {q.isFetchingNextPage ? <Spinner /> : null}
              {tra.more}
            </Button>
          ) : undefined
        }
      />
      <Dialog open={opened !== null} onOpenChange={(o) => !o && setOpened(null)}>
        <DialogContent scroll className="sm:max-w-2xl" data-slot="report-detail">
          {opened !== null && <ReportDetailView id={opened} onOnly={show} />}
        </DialogContent>
      </Dialog>
      {closing && (
        <CloseDialog
          ids={closing}
          onClose={() => setClosing(null)}
          onClosed={(ids) => setPicked((had) => new Set([...had].filter((id) => !ids.includes(id))))}
        />
      )}
    </div>
  )
}

function CloseBar({ count: ticked, onClose, onClear }: { count: number; onClose: () => void; onClear: () => void }) {
  const shown = ticked > 0
  useFloatingBar(shown)
  // On its way out it says what it said last.
  const bar = useBarPresence(shown, ticked)
  const count = bar.last
  const tooMany = count > REPORTS_CLOSED_AT_ONCE
  if (!bar.render) return null
  return (
    <div
      role="toolbar"
      aria-label={tra.bulk.selected(count)}
      data-slot="bulk-bar"
      data-state={bar.state}
      inert={!shown}
      className={floatingBarClass}
    >
      <span className="pr-1 text-sm font-medium" aria-live="polite">
        {tra.bulk.selected(count)}
      </span>
      {tooMany && <span className="text-xs text-danger-text">{tra.bulk.tooMany(REPORTS_CLOSED_AT_ONCE)}</span>}
      <Button type="button" size="sm" variant="ghost" disabled={tooMany} onClick={onClose}>
        {tra.bulk.close}
      </Button>
      <Button type="button" size="sm" variant="ghost" onClick={onClear}>
        <X aria-hidden="true" />
        {tra.bulk.clear}
      </Button>
    </div>
  )
}
