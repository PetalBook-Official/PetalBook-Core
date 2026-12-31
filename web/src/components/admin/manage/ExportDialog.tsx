import { useState } from 'react'
import { Link } from 'react-router'
import { ApiError } from '@/api/client'
import { useCreateExport } from '@/api/manage'
import { approvalOf } from '@/api/safeguards'
import type { ExportRequest, Job } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { useAdminPaths, useIsSiteAdministrator } from '../TenantScope'
import { tg } from '@/i18n/manage'
import { tsg } from '@/i18n/safeguards'
import { JobWatch } from './JobProgress'
import { daysLeft, manageError, useIsSite, fitScreen } from './shared'
import { Checkbox } from '@/components/ui/checkbox'
import { CHECK_LABEL, CHECK_LINE } from '@/lib/listRow'
import { CARD_EDGE } from '@/lib/density'

// Starts an export of some spaces (or recycle items). The history is the site's.
export function ExportDialog({
  request,
  name,
  onClose,
}: {
  request: ExportRequest
  name: string
  onClose: () => void
}) {
  const site = useIsSite()
  // The progress of an export is the site administrators' to see; anyone else is told its state.
  const seesProgress = useIsSiteAdministrator()
  const make = useCreateExport()
  const { path: adminPath } = useAdminPaths()
  const [history, setHistory] = useState(false)
  const [error, setError] = useState('')
  const [made, setMade] = useState<Job | null>(null)
  // An export of a person's data may wait for a second administrator; the same request is sent again once they have.
  const [held, setHeld] = useState(false)
  const go = () => {
    setError('')
    make.mutate(
      { ...request, history: site && history },
      {
        onSuccess: (r) => {
          setHeld(false)
          setMade(r.job)
        },
        onError: (e) => {
          setHeld(approvalOf(e) !== null)
          // Asked for a person alone, a request with no space, or with more than one export takes, is refused as an invalid one.
          const none = request.user !== undefined && e instanceof ApiError && e.code === 'invalid'
          setError(approvalOf(e) !== null ? '' : none ? tg.exports.noneToExport : manageError(e))
        },
      },
    )
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent sheet className={`${fitScreen} sm:max-w-md`} data-slot="export-dialog">
        <DialogHeader>
          <DialogTitle>
            {tg.exports.dialogTitle}：{name}
          </DialogTitle>
          <DialogDescription>
            {request.user
              ? site
                ? tg.exports.dialogHelpPerson
                : tg.exports.dialogHelpPersonOrg
              : tg.exports.dialogHelp}
            <span className="mt-1 block">{tg.exports.otherDrafts}</span>
          </DialogDescription>
        </DialogHeader>
        {made ? (
          <div className="grid gap-3">
            <p role="status" className="text-sm">
              {tg.exports.started(Math.max(1, made.expires ? daysLeft(made.expires) : 1))}
            </p>
            <JobWatch id={made.id} statusOnly={!seesProgress} />
          </div>
        ) : (
          <>
            {site && (
              <label className={`${CHECK_LABEL} gap-x-2 text-sm`}>
                <Checkbox className={CHECK_LINE} checked={history} onChange={(e) => setHistory(e.target.checked)} />
                <span>
                  {tg.exports.history2}
                  <span className="block text-xs text-muted-foreground">{tg.exports.history2Help}</span>
                </span>
              </label>
            )}
            {held && (
              <div
                className={`grid gap-2 rounded-lg border p-3 text-sm ${CARD_EDGE}`}
                role="status"
                data-slot="export-waiting"
              >
                <p className="font-medium">{tsg.exportWaiting.title}</p>
                <p className="text-muted-foreground">{tsg.exportWaiting.body}</p>
                <Link
                  to={adminPath('users', 'approvals')}
                  onClick={onClose}
                  className="justify-self-start font-medium underline underline-offset-4"
                >
                  {tsg.exportWaiting.link}
                </Link>
              </div>
            )}
            <FormNotice>{error}</FormNotice>
          </>
        )}
        <DialogFooter>
          {made ? (
            <>
              <Button type="button" variant="outline" render={<Link to={adminPath('exports')} onClick={onClose} />}>
                {tg.exports.goList}
              </Button>
              <Button type="button" onClick={onClose}>
                {tg.bulk.close}
              </Button>
            </>
          ) : (
            <>
              <Button type="button" variant="outline" onClick={onClose}>
                {tg.cancel}
              </Button>
              <Button
                type="button"
                busy={make.isPending && (held ? tsg.exportWaiting.again : tg.exports.start)}
                onClick={go}
              >
                {held ? tsg.exportWaiting.again : tg.exports.start}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
