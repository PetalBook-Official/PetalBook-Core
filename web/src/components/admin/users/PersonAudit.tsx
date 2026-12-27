import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { adminApi } from '@/api/admin'
import { keys, useSession } from '@/api/hooks'
import type { AuditItem, User } from '@/api/types'
import { detailText } from '@/components/admin/AuditSection'
import { AuditDrawer } from '../AuditDrawer'
import { AddressPlace, PlaceSource } from '../AddressPlace'
import { actorOf, auditTone, kindLabel, nameIndex } from '../auditView'
import { useAdminPaths } from '../TenantScope'
import { DataTable, type Column } from '@/components/ui/data-table'
import { absoluteTime } from '@/lib/time'
import { useTablePrefs } from '@/lib/tablePrefs'
import { useCursorPages } from '@/lib/useCursorPages'
import { t } from '@/i18n'
import { tc } from '@/i18n/console'
import { tsec } from '@/i18n/security'

// The audit rows about this person, newest first, a page at a time (the server's own paging).
export function PersonAudit({ u }: { u: User }) {
  const prefs = useTablePrefs('person-audit')
  const pages = useCursorPages(`${u.id}|${prefs.prefs.pageSize}`)
  const list = useQuery({
    queryKey: [...keys.users, 'audit', u.id, pages.cursor, prefs.prefs.pageSize],
    queryFn: ({ signal }) =>
      adminApi.audit({ user: u.id, cursor: pages.cursor || undefined, limit: prefs.prefs.pageSize }, signal),
    placeholderData: (prev) => prev,
    staleTime: 10_000,
  })
  const rows = useMemo(() => list.data?.items ?? [], [list.data])
  const next = list.data?.next ?? ''
  const me = useSession().data?.user
  const { path } = useAdminPaths()
  const navigate = useNavigate()
  const [open, setOpen] = useState<AuditItem | null>(null)
  // Who is who comes from what the page holds: this person, the signed-in one, and the rows' own names. An actor not
  // known by name is shown by their short id, as in the audit log.
  const names = useMemo(() => {
    const index = nameIndex(rows, me ? { id: me.id, name: me.name } : undefined)
    index.set(u.id, u.name)
    return index
  }, [rows, me, u.id, u.name])
  const kindCell = (r: AuditItem) => {
    const tone = auditTone(r)
    const label = kindLabel(r.kind)
    return (
      <button
        type="button"
        aria-label={tsec.audit.drawer.open(label)}
        onClick={() => setOpen(r)}
        className="-my-2.5 flex min-h-10 min-w-0 items-center gap-2 py-2.5 text-left outline-none hover:underline focus-visible:underline"
      >
        {tone !== 'neutral' && (
          <span
            aria-hidden="true"
            className={`size-2 shrink-0 rounded-full ${tone === 'danger' ? 'bg-danger' : 'bg-warning'}`}
          />
        )}
        <span className="truncate font-medium">{label}</span>
        {tone !== 'neutral' && (
          <span className="sr-only">{tone === 'danger' ? tsec.audit.toneDanger : tsec.audit.toneWarning}</span>
        )}
      </button>
    )
  }
  const actorText = (r: AuditItem) => {
    const a = actorOf(r, names)
    return (
      <span
        className={`block truncate ${a.kind === 'id' ? 'font-mono text-xs' : ''} ${a.kind === 'none' ? 'text-muted-foreground' : ''}`}
        title={a.title}
      >
        {a.text}
      </span>
    )
  }
  const columns = useMemo<Column<AuditItem>[]>(
    () => [
      { id: 'kind', header: tc.person.audit.kind, required: true, min: 170, cell: kindCell },
      {
        id: 'at',
        header: tc.person.audit.time,
        min: 180,
        priority: 2,
        cell: (r) => <time dateTime={r.at}>{absoluteTime(r.at)}</time>,
      },
      { id: 'actor', header: tc.person.audit.actor, min: 120, priority: 4, cell: actorText },
      {
        id: 'ip',
        header: tc.person.audit.ip,
        min: 200,
        priority: 5,
        cell: (r) => <AddressPlace ip={r.ip} place={r.place} />,
      },
      {
        id: 'detail',
        header: tc.person.audit.detail,
        min: 200,
        priority: 3,
        flex: true,
        cell: (r) => <span className="font-mono text-xs text-muted-foreground">{detailText(r.detail)}</span>,
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [names],
  )
  return (
    <div className="min-w-0 space-y-3" data-slot="person-audit">
      <div>
        <h3 className="text-sm font-semibold">{tc.person.audit.title}</h3>
        <p className="text-xs text-muted-foreground">{tc.person.audit.help}</p>
      </div>
      <DataTable
        card={{
          onOpen: setOpen,
          render: (r) => {
            const tone = auditTone(r)
            return (
              <>
                <div className="flex min-w-0 items-center gap-2">
                  {tone !== 'neutral' && (
                    <span
                      aria-hidden="true"
                      className={`size-2 shrink-0 rounded-full ${tone === 'danger' ? 'bg-danger' : 'bg-warning'}`}
                    />
                  )}
                  <span className="truncate font-medium">{kindLabel(r.kind)}</span>
                  {tone !== 'neutral' && (
                    <span className="sr-only">
                      {tone === 'danger' ? tsec.audit.toneDanger : tsec.audit.toneWarning}
                    </span>
                  )}
                </div>
                <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                  <time dateTime={r.at}>{absoluteTime(r.at)}</time>
                  <span aria-hidden="true">·</span>
                  {actorText(r)}
                </div>
              </>
            )
          },
        }}
        prefs={prefs}
        columns={columns}
        rows={rows}
        rowId={(r) => r.id}
        rowLabel={(r) => kindLabel(r.kind)}
        rowAttrs={(r) => ({ 'data-audit': r.id, 'data-tone': auditTone(r) })}
        loading={list.isPending}
        fetching={list.isFetching && !list.isPending}
        error={list.isError ? t.fmt.labeled(tc.person.audit.loadFailed, list.error.message) : undefined}
        onRetry={() => void list.refetch()}
        empty={tc.person.audit.empty}
        paging={{
          page: pages.page,
          hasPrev: pages.hasPrev,
          hasNext: next !== '',
          onPrev: pages.prev,
          onNext: () => pages.next(next),
        }}
      />
      {/* A phone's cards show no address, so no place. */}
      {rows.some((r) => r.place && !r.place.private) && (
        <PlaceSource source={list.data?.places?.source} credit={list.data?.places?.credit} className="phone:hidden" />
      )}
      <AuditDrawer
        row={open}
        names={names}
        places={list.data?.places}
        onClose={() => setOpen(null)}
        onOnly={(f) => {
          // "Only this actor / target" narrows the audit log itself: it opens there.
          setOpen(null)
          void navigate(`${path('audit', 'audit')}?${new URLSearchParams(f as Record<string, string>).toString()}`)
        }}
      />
    </div>
  )
}
