import { useState } from 'react'
import { Check, X } from 'lucide-react'
import { toast } from 'sonner'
import { useApprovals, useDecideApproval } from '@/api/safeguards'
import { ApiError } from '@/api/client'
import type { ApprovalExport, ApprovalRequest } from '@/api/types'
import { FormMessage } from '@/components/auth/Field'
import { ErrorState, PageFallback } from '@/components/common'
import { SettingsSection } from '@/components/settings/SettingsParts'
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
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { tsg } from '@/i18n/safeguards'
import { absoluteTime, relativeTime } from '@/lib/time'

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

export function ApprovalsPanel() {
  const q = useApprovals()
  const items = q.data?.approvals ?? []
  return (
    <div className="max-w-3xl">
      <SettingsSection
        title={ta.title}
        description={`${ta.help}${items.length > 0 ? ` ${ta.count(items.length)}.` : ''}`}
        id="approvals"
      >
        {q.isPending ? (
          <PageFallback />
        ) : q.isError ? (
          <ErrorState message={ta.loadFailed} onRetry={() => void q.refetch()} />
        ) : items.length === 0 ? (
          <p className="text-sm text-muted-foreground" data-slot="approvals-empty">
            {ta.empty}
          </p>
        ) : (
          <ul className="grid min-w-0 gap-3" data-slot="approvals">
            {items.map((a) => (
              <ApprovalRow key={a.id} a={a} />
            ))}
          </ul>
        )}
      </SettingsSection>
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

function ApprovalRow({ a }: { a: ApprovalRequest }) {
  const decide = useDecideApproval()
  const [denying, setDenying] = useState(false)
  const [error, setError] = useState('')
  const go = (approve: boolean) => {
    setError('')
    decide.mutate(
      { id: a.id, approve },
      {
        onSuccess: () => toast.success(approve ? ta.approved(a.requester.name) : ta.denied(a.requester.name)),
        onError: (e) => setError(explain(e)),
      },
    )
  }
  return (
    <li className="grid min-w-0 gap-2 rounded-lg border p-4" data-slot="approval" data-kind={a.kind}>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="min-w-0 text-sm font-medium break-words">{ta.kinds[a.kind] ?? a.kind}</span>
        <Badge variant="outline">{ta.org(a.tenant.name)}</Badge>
      </div>
      <p className="min-w-0 text-sm break-words">
        {ta.requester(a.requester.name)} · {ta.subject(a.subject.name)}
      </p>
      {a.export && <ExportHolds e={a.export} />}
      {a.reason !== '' && <p className="min-w-0 text-sm break-words">{ta.reason(a.reason)}</p>}
      <p className="text-xs text-muted-foreground">
        {ta.asked(relativeTime(a.created))} · {ta.expires(absoluteTime(a.expires))}
      </p>
      <FormMessage>{error}</FormMessage>
      <div className="flex min-w-0 flex-col gap-2 @xl:flex-row">
        <Button
          type="button"
          size="sm"
          className="h-10 sm:h-8"
          disabled={decide.isPending}
          aria-label={ta.approveLabel(a.requester.name)}
          onClick={() => go(true)}
        >
          <Check aria-hidden="true" />
          {ta.approve}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-10 sm:h-8"
          disabled={decide.isPending}
          aria-label={ta.denyLabel(a.requester.name)}
          onClick={() => setDenying(true)}
        >
          <X aria-hidden="true" />
          {ta.deny}
        </Button>
      </div>
      <AlertDialog open={denying} onOpenChange={setDenying}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="break-words">{ta.denyTitle(a.requester.name)}</AlertDialogTitle>
            <AlertDialogDescription>{ta.denyBody}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{ta.cancel}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => go(false)}>
              {ta.deny}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  )
}
