import { useState } from 'react'
import { Check, X } from 'lucide-react'
import { toast } from 'sonner'
import { useJoinDecision, useJoinRequests } from '@/api/admin'
import { ApiError } from '@/api/client'
import type { JoinRequest, JoinRequestState } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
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
import { Button } from '@/components/ui/button'
import { DataTable, type Column } from '@/components/ui/data-table'
import { FilterChip } from '@/components/ui/filter-chip'
import { ListToolbar } from '@/components/ui/list-toolbar'
import { tdom } from '@/i18n/domains'
import { absoluteTime, relativeTime } from '@/lib/time'
import { useTablePrefs } from '@/lib/tablePrefs'
import { tc } from '@/i18n/console'
import { RowActionsMenu } from './RowActionsMenu'
import { StatusDot } from './StatusDot'
import type { StatusTone } from './StatusBadge'

// A tenant's requests to join by email domain (3.6 d5): people who signed up with an address on one of its verified
// domains whose join is "request". An administrator approves (the account is made) or denies each; the decided ones
// show on asking. One component for the organization's console and the site's page of a tenant.

const tr = tdom.requests

const explain = (e: unknown): string => (e instanceof ApiError ? e.message || tdom.failed : tdom.failed)

const tl = tc.lists.requests
const TONE: Record<JoinRequestState, StatusTone> = {
  pending: 'warning',
  approved: 'success',
  denied: 'danger',
  withdrawn: 'neutral',
  expired: 'neutral',
  cancelled: 'neutral',
}

// `asking`: some verified domain of the tenant asks for approval. Without it, and with nothing waiting, nothing is shown.
// `heading`: the list says what it is (in a settings page); the site's own page already has its title.
export function JoinRequests({
  tenant,
  asking,
  heading = true,
}: {
  tenant: string
  asking: boolean
  heading?: boolean
}) {
  const [all, setAll] = useState(false)
  const q = useJoinRequests(tenant, all)
  const decide = useJoinDecision(tenant)
  const prefs = useTablePrefs('join-requests')
  const [denying, setDenying] = useState<JoinRequest | null>(null)
  const [error, setError] = useState('')
  const items = q.data?.pages.flatMap((p) => p.items) ?? []
  if (!asking && !all && q.isSuccess && items.length === 0) return null

  const go = (r: JoinRequest, approve: boolean) => {
    setError('')
    decide.mutate(
      { id: r.id, approve },
      {
        onSuccess: () => toast.success(approve ? tr.approved(r.name) : tr.denied(r.name)),
        onError: (e) => setError(explain(e)),
      },
    )
  }
  const menu = (r: JoinRequest) =>
    r.state === 'pending' ? (
      <RowActionsMenu
        label={tl.pickLabel(r.name)}
        actions={[
          {
            label: tr.approve,
            icon: <Check />,
            disabled: decide.isPending,
            onSelect: () => go(r, true),
          },
          { label: tr.denyAsk, icon: <X />, danger: true, disabled: decide.isPending, onSelect: () => setDenying(r) },
        ]}
      />
    ) : null
  // An account that asks, or that the approval made, has a username; a new person has none yet.
  const who = (r: JoinRequest) => (r.username ? tr.line(r.username, r.email) : r.email)
  const state = (r: JoinRequest) => <StatusDot tone={TONE[r.state]}>{tr.states[r.state]}</StatusDot>
  const ends = (r: JoinRequest) =>
    r.state === 'pending'
      ? tr.expires(absoluteTime(r.expires))
      : r.decidedAt
        ? tr.decided(absoluteTime(r.decidedAt), r.decidedBy?.name ?? '')
        : ''
  const columns: Column<JoinRequest>[] = [
    {
      id: 'person',
      header: tl.cols.person,
      required: true,
      min: 180,
      cell: (r) => (
        <div className="min-w-0">
          <div className="truncate font-medium">{r.name}</div>
          <div className="truncate text-xs text-muted-foreground">{who(r)}</div>
        </div>
      ),
    },
    { id: 'state', header: tl.cols.state, min: 110, priority: 1, cell: state },
    {
      id: 'asked',
      header: tl.cols.asked,
      min: 110,
      priority: 2,
      cell: (r) => <time dateTime={r.created}>{relativeTime(r.created)}</time>,
    },
    { id: 'ends', header: tl.cols.ends, min: 160, priority: 3, cell: ends },
  ]
  const id = `join-requests-${tenant}`
  return (
    <section
      id={id}
      aria-labelledby={heading ? `${id}-title` : undefined}
      aria-label={heading ? undefined : tr.title}
      className="flex min-w-0 flex-col gap-3"
    >
      {heading && (
        <h2 id={`${id}-title`} className="text-base font-semibold">
          {tr.title}
        </h2>
      )}
      <FormNotice>{error}</FormNotice>
      <div data-slot="join-requests" className="min-w-0">
        <DataTable
          toolbar={
            <ListToolbar help={<p>{tr.help}</p>} active={all} onClear={() => setAll(false)}>
              <FilterChip
                name="show"
                label={tl.show}
                allLabel={tl.waitingOnly}
                value={all ? 'all' : ''}
                onChange={(v) => setAll(v === 'all')}
                options={[{ value: 'all', label: tr.showAll }]}
              />
            </ListToolbar>
          }
          card={{
            render: (r) => (
              <>
                <div className="truncate font-medium">{r.name}</div>
                <div className="truncate text-xs text-muted-foreground">{who(r)}</div>
                <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                  {state(r)}
                  <span aria-hidden="true">·</span>
                  <span>{tr.asked(relativeTime(r.created))}</span>
                  {ends(r) && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{ends(r)}</span>
                    </>
                  )}
                </div>
              </>
            ),
            actions: menu,
          }}
          prefs={prefs}
          columns={columns}
          rows={items}
          rowId={(r) => r.id}
          rowLabel={(r) => r.name}
          rowAttrs={(r) => ({ 'data-slot': 'join-request', 'data-state': r.state })}
          loading={q.isPending}
          error={q.isError ? tr.loadFailed : undefined}
          onRetry={() => void q.refetch()}
          empty={<span data-slot="join-requests-empty">{all ? tr.emptyAll : tr.empty}</span>}
          actions={menu}
          footer={
            q.hasNextPage ? (
              <Button
                type="button"
                variant="outline"
                busy={q.isFetchingNextPage && tr.more}
                onClick={() => void q.fetchNextPage()}
              >
                {tr.more}
              </Button>
            ) : undefined
          }
        />
      </div>
      <AlertDialog open={denying !== null} onOpenChange={(o) => !o && setDenying(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="break-words">{denying ? tr.denyTitle(denying.name) : ''}</AlertDialogTitle>
            <AlertDialogDescription>{tr.denyBody}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                if (denying) go(denying, false)
                setDenying(null)
              }}
            >
              {tr.deny}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}
