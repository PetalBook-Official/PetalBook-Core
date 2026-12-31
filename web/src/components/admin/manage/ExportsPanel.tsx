import { Download, Trash2 } from 'lucide-react'
import { Link } from 'react-router'
import { exportDownloadUrl, useDeleteExport, useExports } from '@/api/manage'
import type { ExportRec } from '@/api/types'
import { DataTable, RowAction, type Column } from '@/components/ui/data-table'
import { ListToolbar } from '@/components/ui/list-toolbar'
import { formatBytes } from '@/lib/bytes'
import { spaceUrls } from '@/lib/urls'
import { absoluteTime } from '@/lib/time'
import { useTablePrefs } from '@/lib/tablePrefs'
import { tc } from '@/i18n/console'
import { exportErrorText } from '@/i18n/myExports'
import { tg } from '@/i18n/manage'
import { RowActionsMenu } from '../RowActionsMenu'
import { ExportLacks } from '@/components/export/ExportLacks'
import { StatusDot } from '../StatusDot'
import type { StatusTone } from '../StatusBadge'
import { ExportProgress } from './ExportProgress'
import { daysLeft } from './shared'

const tl = tc.lists.recycle

const EXPORT_TONE: Record<ExportRec['state'], StatusTone> = {
  queued: 'neutral',
  running: 'info',
  ready: 'success',
  failed: 'danger',
}

// The administration's exports (docs/api.md, "Exports"): the ones made of the spaces and the people of the console's
// scope (a site administrator's: all of them), with their state, size and expiry, to download or delete.
export function ExportsPanel() {
  const list = useExports()
  const del = useDeleteExport()
  const prefs = useTablePrefs('exports')
  const items = list.data?.pages.flatMap((p) => p.items) ?? []
  const names = (e: ExportRec) =>
    e.spaces.map((s, i) => (
      <span key={`${s.spaceId}:${i}`}>
        {i > 0 && '、'}
        {s.open ? (
          <Link
            to={spaceUrls(s.spaceId).home()}
            className="underline underline-offset-4 hover:text-primary"
            data-slot="export-space-link"
          >
            {s.name || s.spaceId}
          </Link>
        ) : (
          s.name || s.spaceId
        )}
      </span>
    ))
  const plain = (e: ExportRec) => e.spaces.map((s) => s.name || s.spaceId).join('、')
  const state = (e: ExportRec) => <StatusDot tone={EXPORT_TONE[e.state]}>{tg.exports.state[e.state]}</StatusDot>
  const notes = (e: ExportRec) => (
    <>
      {(e.state === 'queued' || e.state === 'running') && (
        <div className="mt-1 max-w-sm" data-slot="export-job">
          <ExportProgress e={e} />
        </div>
      )}
      {e.state === 'failed' && e.error && (
        <div className="text-xs text-danger-text">{exportErrorText(e.error, e.errorCode)}</div>
      )}
      <ExportLacks missing={e.missing} warnings={e.warnings} lacks={e.lacks} slot="export-warnings" />
    </>
  )
  const download = (e: ExportRec) =>
    e.state === 'ready' ? (
      <RowAction
        iconOnly
        icon={<Download aria-hidden="true" />}
        label={tg.exports.download}
        ariaLabel={tg.exports.downloadFor(e.id)}
        render={<a href={exportDownloadUrl(e.id)} download />}
      />
    ) : null
  const menu = (e: ExportRec) => (
    <RowActionsMenu
      label={tl.pickLabel(plain(e))}
      actions={[
        {
          label: tg.exports.delete,
          icon: <Trash2 />,
          danger: true,
          disabled: del.isPending,
          onSelect: () => del.mutate(e.id),
        },
      ]}
    />
  )
  const both = (e: ExportRec) => (
    <>
      {download(e)}
      {menu(e)}
    </>
  )
  const columns: Column<ExportRec>[] = [
    {
      id: 'spaces',
      header: tl.exportCols.spaces,
      required: true,
      min: 220,
      cell: (e) => (
        <div className="min-w-0 py-1">
          <div className="truncate font-medium">{names(e)}</div>
          {e.history && <div className="text-xs text-muted-foreground">{tg.exports.history}</div>}
          {notes(e)}
        </div>
      ),
    },
    { id: 'state', header: tl.exportCols.state, min: 150, priority: 1, cell: state },
    {
      id: 'size',
      header: tl.exportCols.size,
      min: 90,
      priority: 3,
      cell: (e) => (e.state === 'ready' ? formatBytes(e.bytes) : ''),
    },
    {
      id: 'expires',
      header: tl.exportCols.expires,
      min: 150,
      priority: 2,
      cell: (e) => <span data-slot="export-expires">{tg.exports.expires(daysLeft(e.expires))}</span>,
    },
    {
      id: 'by',
      header: tl.exportCols.by,
      min: 200,
      priority: 4,
      cell: (e) => tg.exports.madeBy(e.madeBy.username, absoluteTime(e.created)),
    },
  ]
  return (
    <section aria-label={tg.exports.title} className="min-w-0">
      <div data-slot="export-list" className="min-w-0">
        <DataTable
          toolbar={<ListToolbar help={<p>{tg.exports.help}</p>} />}
          card={{
            render: (e) => (
              <>
                <div className="truncate font-medium">{names(e)}</div>
                {e.history && <div className="text-xs text-muted-foreground">{tg.exports.history}</div>}
                <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                  {state(e)}
                  {e.state === 'ready' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{formatBytes(e.bytes)}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>{tg.exports.expires(daysLeft(e.expires))}</span>
                </div>
                <div className="mt-0.5 truncate text-xs text-muted-foreground">
                  {tg.exports.madeBy(e.madeBy.username, absoluteTime(e.created))}
                </div>
                {notes(e)}
              </>
            ),
            actions: both,
          }}
          prefs={prefs}
          columns={columns}
          rows={items}
          rowId={(e) => e.id}
          rowLabel={plain}
          rowAttrs={(e) => ({ 'data-export': e.id, 'data-state': e.state })}
          loading={list.isPending}
          error={list.isError && !list.data ? tg.exports.loadFailed : undefined}
          onRetry={() => void list.refetch()}
          empty={tg.exports.empty}
          actions={both}
        />
      </div>
    </section>
  )
}
