import { useEffect, useMemo, useState } from 'react'
import { Download, FileArchive } from 'lucide-react'
import { toast } from 'sonner'
import { myExportUrl } from '@/api/client'
import { exportActive, useMyExports, useStartAccountExport } from '@/api/myExports'
import type { MyExport, MyExportList } from '@/api/types'
import type { UseQueryResult } from '@tanstack/react-query'
import { StatusDot } from '@/components/admin/StatusDot'
import type { StatusTone } from '@/components/admin/StatusBadge'
import { daysUntil } from '@/components/export/MyExportRow'
import { fitScreen } from '@/components/admin/manage/shared'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { formatBytes } from '@/lib/bytes'
import { tmx } from '@/i18n/myExports'
import { SettingsSection } from './SettingsParts'

const TONE: Record<MyExport['state'], StatusTone> = {
  queued: 'neutral',
  running: 'info',
  ready: 'success',
  failed: 'danger',
  expired: 'warning',
}

// Download my account data (docs/api.md, "Download my account data"): what the zip holds, one button that asks for it
// (the client asks the person to verify themselves again by itself when the server wants it), and where the last
// request stands. It is a part of the My data section, beside the person's exports. Accounts mode only.
// `restricted` is the page of a disabled account (pages/auth/DisabledAccountPage): its session reaches nothing but this,
// so there is no list of exports beside it, no verifying again to promise, and no spaces to export.
export function AccountDataSection({
  restricted = false,
  shared,
}: {
  restricted?: boolean
  // The list of exports when the page that holds the section reads it already (one reader, one poll).
  shared?: UseQueryResult<MyExportList>
}) {
  const a = tmx.account
  const own = useMyExports(shared === undefined)
  const list = shared ?? own
  const start = useStartAccountExport()
  // The newest account data is the first of the person's exports that is one: the list is newest first.
  const last = useMemo(() => list.data?.items.find((e) => e.kind === 'account'), [list.data])
  // One at a time, and one that is ready is kept until it is deleted: asking again only after one failed or expired.
  const waiting = last !== undefined && (exportActive(last) || last.state === 'ready')
  // The day's limit: the server says when it ends. The time left is shown in hours and minutes, and read again each
  // half minute while it holds, so the button comes back by itself.
  const nextAt = Date.parse(list.data?.limits.accountNextAllowed ?? '')
  const [now, setNow] = useState(() => Date.now())
  const held = Number.isFinite(nextAt) && nextAt > now
  useEffect(() => {
    if (!Number.isFinite(nextAt)) return
    const id = window.setInterval(() => setNow(Date.now()), 30_000)
    return () => window.clearInterval(id)
  }, [nextAt])
  const [asking, setAsking] = useState(false)
  const ask = () => {
    // The question is answered: a step-up asking for the password comes alone, over the page.
    setAsking(false)
    start.mutate(undefined, {
      onSuccess: () => toast.success(restricted ? a.startedDisabled : a.started, { duration: 4000 }),
      onError: (err) => toast.error(err instanceof Error && err.message ? err.message : a.askFailed),
    })
  }
  const statusText = (e: MyExport): string => {
    switch (e.state) {
      // The state itself is the dot's label: the line adds only what the label does not say.
      case 'queued':
      case 'running':
        return ''
      case 'ready':
        return a.ready(formatBytes(e.bytes), daysUntil(e.expires))
      case 'expired':
        return a.expired
      default:
        return a.failed
    }
  }
  const includes = (
    <>
      <div>
        <p className="font-medium">{a.includesTitle}</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">
          {a.includes.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </div>
      <p className="text-muted-foreground">{restricted ? a.notIncludedDisabled : a.notIncluded}</p>
      <p className="text-xs text-muted-foreground">{restricted ? a.limitsDisabled : a.limits}</p>
    </>
  )
  const download = last?.state === 'ready' && (
    <Button variant="outline" render={<a href={myExportUrl(last.id)} download data-account-data-download />}>
      <Download aria-hidden="true" />
      {a.download}
    </Button>
  )
  const notes = (
    <>
      {held && !waiting && (
        <p className="text-xs text-muted-foreground" data-slot="account-data-wait">
          {a.again(Math.max(1, Math.ceil((nextAt - now) / 60_000)))}
        </p>
      )}
      {list.isError && !list.data && <p className="text-xs text-destructive">{a.loadFailed}</p>}
      {!restricted && last?.state === 'ready' && (
        <p className="text-xs text-muted-foreground" data-slot="account-data-ready-note">
          {a.readyInList}
        </p>
      )}
      {/* A ready one is in the list of exports, with its download: the line is for what the list does not say. The
          page of a disabled account has no list. */}
      {last && (restricted || last.state !== 'ready') && (
        <p
          className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border p-3 text-xs"
          data-slot="account-data-status"
          data-state={last.state}
        >
          <span className="font-medium">{a.status}</span>
          <StatusDot tone={TONE[last.state]} className="text-xs">
            {tmx.state[last.state] ?? last.state}
          </StatusDot>
          {statusText(last) !== '' && (
            <span className="text-muted-foreground [overflow-wrap:anywhere]">{statusText(last)}</span>
          )}
          {last.state === 'failed' && last.error !== '' && (
            <span className="text-destructive [overflow-wrap:anywhere]">{tmx.reason(last.error)}</span>
          )}
        </p>
      )}
    </>
  )
  const busy = waiting || held || start.isPending

  // The page of a disabled account has nothing else on it: the list and the button stand there as they were.
  if (restricted)
    return (
      <SettingsSection title={a.title} id="account-data-heading" description={a.help}>
        <div className="grid gap-3 text-sm" data-slot="account-data">
          {includes}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" disabled={busy} onClick={ask} data-account-data-ask>
              <FileArchive aria-hidden="true" />
              {start.isPending ? a.starting : a.button}
            </Button>
            {download}
          </div>
          {notes}
        </div>
      </SettingsSection>
    )

  // In the settings it is one quiet row: a copy is asked for on purpose, in a dialog that says what it holds.
  return (
    <section aria-labelledby="account-data-heading" className="grid gap-3 text-sm" data-slot="account-data">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border p-3">
        <div className="min-w-0 flex-1 basis-56">
          <h3 id="account-data-heading" className="text-sm font-medium">
            {a.copyTitle}
          </h3>
          <p className="text-xs text-muted-foreground">{a.copyHelp}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => setAsking(true)}
            data-account-data-open
          >
            {start.isPending ? a.starting : a.open}
          </Button>
        </div>
      </div>
      {notes}
      <Dialog open={asking} onOpenChange={setAsking}>
        <DialogContent className={`${fitScreen} sm:max-w-md`} data-slot="account-data-dialog">
          <DialogHeader>
            <DialogTitle>{a.dialogTitle}</DialogTitle>
            <DialogDescription>{a.help}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 text-sm">{includes}</div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setAsking(false)}>
              {tmx.job.keep}
            </Button>
            <Button type="button" disabled={busy} onClick={ask} data-account-data-ask>
              <FileArchive aria-hidden="true" />
              {a.confirm}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  )
}
