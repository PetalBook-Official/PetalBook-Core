import { useEffect, useMemo, useState } from 'react'
import { Download, FileArchive } from 'lucide-react'
import { toast } from 'sonner'
import { myExportUrl } from '@/api/client'
import { exportActive, useMyExports, useStartAccountExport } from '@/api/myExports'
import type { MyExport } from '@/api/types'
import { StatusDot } from '@/components/admin/StatusDot'
import type { StatusTone } from '@/components/admin/StatusBadge'
import { daysUntil, MyExportRow } from '@/components/export/MyExportRow'
import { useRemoveExport } from '@/components/export/useRemoveExport'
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
import { exportErrorText, tmx } from '@/i18n/myExports'
import { SettingsField, SettingsSection } from './SettingsParts'
import { CARD_EDGE } from '@/lib/density'
import { Reveal } from '@/components/ui/motion'

const TONE: Record<MyExport['state'], StatusTone> = {
  queued: 'neutral',
  running: 'info',
  ready: 'success',
  failed: 'danger',
  expired: 'warning',
}

// Download my account data (docs/api.md, "Download my account data"): what the zip holds, one button that asks for it
// (the client asks the person to verify themselves again by itself when the server wants it), and where the last
// request stands. It is a part of Profile, above Delete account, and the one place the copy is shown: its state, its
// download and its delete. Accounts mode only.
// `restricted` is the page of a disabled account (pages/auth/DisabledAccountPage): its session reaches nothing but this,
// so there is no verifying again to promise and no spaces to export.
export function AccountDataSection({ restricted = false }: { restricted?: boolean }) {
  const a = tmx.account
  const list = useMyExports()
  const { busy: removing, remove } = useRemoveExport()
  const start = useStartAccountExport()
  // The newest account data is the first of the person's exports that is one: the list is newest first.
  const last = useMemo(() => list.data?.items.find((e) => e.kind === 'account'), [list.data])
  // One at a time, and one that is ready is kept until it is deleted: asking again only after one failed or expired.
  const active = last !== undefined && exportActive(last)
  const waiting = active || last?.state === 'ready'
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
    <Button
      variant="outline"
      className="pb-fade"
      render={<a href={myExportUrl(last.id)} download data-account-data-download />}
    >
      <Download aria-hidden="true" />
      {a.download}
    </Button>
  )
  const notes = (
    <>
      {/* Also beside a ready copy: deleting it does not end the day's limit, so that is not advised before then. */}
      <Reveal open={held && !(restricted ? waiting : active)}>
        <p className="text-xs text-muted-foreground" data-slot="account-data-wait">
          {a.again(Math.max(1, Math.ceil((nextAt - now) / 60_000)))}
        </p>
      </Reveal>
      <Reveal open={list.isError && !list.data}>
        <p className="text-xs text-destructive">{a.loadFailed}</p>
      </Reveal>
      {/* The page of a disabled account says where the request stands in a line; the settings have a row for it. */}
      <Reveal open={restricted && !!last}>
        {restricted && last && (
          <p
            className={`flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border p-3 text-xs ${CARD_EDGE}`}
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
              <span className="text-destructive [overflow-wrap:anywhere]">
                {tmx.reason(exportErrorText(last.error, last.errorCode))}
              </span>
            )}
          </p>
        )}
      </Reveal>
    </>
  )
  const busy = waiting || held || start.isPending

  // The page of a disabled account has nothing else on it: the list and the button stand there as they were.
  if (restricted)
    return (
      <SettingsSection title={a.title} id="account-data-heading" description={a.help}>
        <div className="flex flex-col gap-3 text-sm" data-slot="account-data">
          {includes}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              disabled={busy}
              busy={start.isPending && a.starting}
              onClick={ask}
              data-account-data-ask
            >
              <FileArchive aria-hidden="true" />
              {a.button}
            </Button>
            {download}
          </div>
          {notes}
        </div>
      </SettingsSection>
    )

  // In the settings a copy is asked for on purpose, in a dialog that says what it holds.
  return (
    <div data-slot="account-data">
      <SettingsField
        inline
        title={a.copyTitle}
        more={a.copyHelp}
        id="account-data-heading"
        below={
          <div className="flex flex-col gap-3 text-sm empty:hidden">
            <Reveal open={!!last}>
              {last && (
                <ul className="@container" aria-label={tmx.accountData}>
                  <MyExportRow item={last} busy={removing} onRemove={remove} />
                </ul>
              )}
            </Reveal>
            <Reveal open={last?.state === 'ready' && !held}>
              <p className="text-xs text-muted-foreground" data-slot="account-data-ready-note">
                {a.readyNote}
              </p>
            </Reveal>
            {notes}
          </div>
        }
      >
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          busy={start.isPending && a.starting}
          onClick={() => setAsking(true)}
          data-account-data-open
        >
          {a.open}
        </Button>
      </SettingsField>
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
    </div>
  )
}
