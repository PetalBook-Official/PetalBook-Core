import { useState } from 'react'
import { Check, X } from 'lucide-react'
import { toast } from 'sonner'
import { useApprovals, useDecideApproval } from '@/api/safeguards'
import { ApiError } from '@/api/client'
import type { ApprovalExport, ApprovalRequest } from '@/api/types'
import { FormMessage } from '@/components/auth/Field'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { DataTable, type Column } from '@/components/ui/data-table'
import { FilterChip } from '@/components/ui/filter-chip'
import { ListToolbar } from '@/components/ui/list-toolbar'
import { tsg } from '@/i18n/safeguards'
import { absoluteTime, relativeTime } from '@/lib/time'
import { useTablePrefs } from '@/lib/tablePrefs'
import { tc } from '@/i18n/console'
import { RowActionsMenu } from './RowActionsMenu'
import { StatusDot } from './StatusDot'

// What waits for a second administrator (docs/api.md, "Administrators' views of people"): views of a person and
// exports of their data that another administrator asked for. The one asking never sees their own request here and
// cannot decide it. Approving lets the requester send the same request again; denying ends it.

const ta = tsg.approvals

const explain = (e: unknown): string =>
  e instanceof ApiError && (e.status === 404 || e.status === 409)
    ? ta.gone
    : e instanceof ApiError
      ? e.message || ta.failed
      : ta.failed

const tl = tc.lists.approvals
const DAY = 86_400_000

export function ApprovalsPanel() {
  const q = useApprovals()
  const decide = useDecideApproval()
  const prefs = useTablePrefs('approvals')
  const [text, setText] = useState('')
  const [kind, setKind] = useState('')
  const [denying, setDenying] = useState<ApprovalRequest | null>(null)
  const [error, setError] = useState('')
  const all = q.data?.approvals ?? []
  const needle = text.trim().toLowerCase()
  const items = all.filter(
    (a) =>
      (!kind || a.kind === kind) &&
      (!needle || [a.requester.name, a.subject.name, a.tenant.name].some((n) => n.toLowerCase().includes(needle))),
  )
  const go = (a: ApprovalRequest, approve: boolean) => {
    setError('')
    decide.mutate(
      { id: a.id, approve },
      {
        onSuccess: () => toast.success(approve ? ta.approved(a.requester.name) : ta.denied(a.requester.name)),
        onError: (e) => setError(explain(e)),
      },
    )
  }
  const menu = (a: ApprovalRequest) => (
    <RowActionsMenu
      label={tl.pickLabel(a.requester.name)}
      actions={[
        { label: ta.approve, icon: <Check />, disabled: decide.isPending, onSelect: () => go(a, true) },
        { label: ta.deny, icon: <X />, danger: true, disabled: decide.isPending, onSelect: () => setDenying(a) },
      ]}
    />
  )
  // A request that lapses within a day is a warning: it is gone if nobody decides.
  const lapses = (a: ApprovalRequest) =>
    Date.parse(a.expires) - Date.now() < DAY ? (
      <StatusDot tone="warning">{tl.soon(absoluteTime(a.expires))}</StatusDot>
    ) : (
      <time dateTime={a.expires}>{absoluteTime(a.expires)}</time>
    )
  const columns: Column<ApprovalRequest>[] = [
    {
      id: 'kind',
      header: tl.cols.kind,
      required: true,
      min: 220,
      weight: 4,
      cell: (a) => (
        <div className="min-w-0 py-1">
          <div className="truncate font-medium">{ta.kinds[a.kind] ?? a.kind}</div>
          {a.reason !== '' && (
            <div className="text-xs break-words text-muted-foreground [overflow-wrap:anywhere]">
              {ta.reason(a.reason)}
            </div>
          )}
          {a.export && <ExportHolds e={a.export} />}
        </div>
      ),
    },
    { id: 'requester', header: tl.cols.requester, min: 120, weight: 1.5, priority: 1, cell: (a) => a.requester.name },
    { id: 'subject', header: tl.cols.subject, min: 120, weight: 1.5, priority: 1, cell: (a) => a.subject.name },
    { id: 'org', header: tl.cols.org, min: 120, weight: 1.5, priority: 3, cell: (a) => a.tenant.name },
    {
      id: 'asked',
      header: tl.cols.asked,
      min: 110,
      weight: 1.2,
      priority: 4,
      cell: (a) => <time dateTime={a.created}>{relativeTime(a.created)}</time>,
    },
    { id: 'expires', header: tl.cols.expires, min: 160, weight: 1.8, priority: 2, cell: lapses },
  ]
  return (
    <div className="min-w-0 space-y-4" data-slot="approvals">
      <FormMessage>{error}</FormMessage>
      <DataTable
        toolbar={
          <ListToolbar
            search={{ value: text, onChange: setText, label: tl.search, placeholder: tl.searchPlaceholder }}
            help={<p>{ta.help}</p>}
            active={kind !== ''}
            onClear={() => setKind('')}
            trailing={
              all.length > 0 ? <span className="px-2 text-sm text-muted-foreground">{ta.count(all.length)}</span> : null
            }
          >
            <FilterChip
              name="kind"
              label={tl.kind}
              allLabel={tl.kindAll}
              value={kind}
              onChange={setKind}
              options={Object.entries(ta.kinds).map(([value, label]) => ({ value, label }))}
            />
          </ListToolbar>
        }
        card={{
          render: (a) => (
            <>
              <div className="truncate font-medium">{ta.kinds[a.kind] ?? a.kind}</div>
              <div className="truncate text-xs text-muted-foreground">
                {ta.requester(a.requester.name)} · {ta.subject(a.subject.name)}
              </div>
              {a.reason !== '' && (
                <div className="text-xs break-words text-muted-foreground [overflow-wrap:anywhere]">
                  {ta.reason(a.reason)}
                </div>
              )}
              {a.export && <ExportHolds e={a.export} />}
              <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                {Date.parse(a.expires) - Date.now() < DAY ? (
                  <StatusDot tone="warning">{tl.soon(absoluteTime(a.expires))}</StatusDot>
                ) : (
                  <span>{ta.expires(absoluteTime(a.expires))}</span>
                )}
                <span aria-hidden="true">·</span>
                <span>{a.tenant.name}</span>
              </div>
            </>
          ),
          actions: menu,
        }}
        prefs={prefs}
        columns={columns}
        rows={items}
        rowId={(a) => a.id}
        rowLabel={(a) => a.requester.name}
        rowAttrs={(a) => ({ 'data-slot': 'approval', 'data-kind': a.kind })}
        loading={q.isPending}
        error={q.isError ? ta.loadFailed : undefined}
        onRetry={() => void q.refetch()}
        empty={all.length === 0 ? <span data-slot="approvals-empty">{ta.empty}</span> : tl.noMatch}
        actions={menu}
      />
      <AlertDialog open={denying !== null} onOpenChange={(o) => !o && setDenying(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="break-words">
              {denying ? ta.denyTitle(denying.requester.name) : ''}
            </AlertDialogTitle>
            <AlertDialogDescription>{ta.denyBody}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{ta.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (denying) go(denying, false)
                setDenying(null)
              }}
            >
              {ta.deny}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

// What an export would hold: the spaces by name, the recycled ones, and whether the history goes too.
function ExportHolds({ e }: { e: ApprovalExport }) {
  return (
    <dl className="grid min-w-0 gap-1 text-sm" data-slot="approval-export">
      {e.spaces.length > 0 && (
        <div className="min-w-0 break-words">
          <dt className="inline font-medium">{ta.spaces}: </dt>
          <dd className="inline">{e.spaces.map((s) => s.name).join(', ')}</dd>
        </div>
      )}
      {e.items.length > 0 && (
        <div className="min-w-0 break-words">
          <dt className="inline font-medium">{ta.items}: </dt>
          <dd className="inline">{e.items.map((s) => s.name).join(', ')}</dd>
        </div>
      )}
      {e.history && <div className="min-w-0 font-medium">{ta.history}</div>}
    </dl>
  )
}
