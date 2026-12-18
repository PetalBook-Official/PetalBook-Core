import { useMemo } from 'react'
import { Link } from 'react-router'
import { Download, FileArchive } from 'lucide-react'
import { toast } from 'sonner'
import { myExportUrl } from '@/api/client'
import { exportActive, useMyExports, useStartAccountExport } from '@/api/myExports'
import type { MyExport } from '@/api/types'
import { StatusDot } from '@/components/admin/StatusDot'
import type { StatusTone } from '@/components/admin/StatusBadge'
import { daysUntil } from '@/components/export/MyExportRow'
import { Button } from '@/components/ui/button'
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
// request stands, with its link to My exports. Accounts mode only: the profile panel is not shown without accounts.
export function AccountDataSection() {
  const a = tmx.account
  const list = useMyExports(true)
  const start = useStartAccountExport()
  // The newest account data is the first of the person's exports that is one: the list is newest first.
  const last = useMemo(() => list.data?.items.find((e) => e.kind === 'account'), [list.data])
  // One at a time, and one that is ready is kept until it is deleted: asking again only after one failed or expired.
  const waiting = last !== undefined && (exportActive(last) || last.state === 'ready')
  const ask = () =>
    start.mutate(undefined, {
      onSuccess: () => toast.success(a.started, { duration: 4000 }),
      onError: (err) => toast.error(err instanceof Error && err.message ? err.message : a.loadFailed),
    })
  const statusText = (e: MyExport): string => {
    switch (e.state) {
      case 'queued':
        return a.queued
      case 'running':
        return a.running
      case 'ready':
        return a.ready(formatBytes(e.bytes), daysUntil(e.expires))
      case 'expired':
        return a.expired
      default:
        return a.failed
    }
  }
  return (
    <SettingsSection title={a.title} id="account-data-heading" description={a.help}>
      <div className="grid gap-3 text-sm" data-slot="account-data">
        <div>
          <p className="font-medium">{a.includesTitle}</p>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-muted-foreground">
            {a.includes.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
        <p className="text-muted-foreground">{a.notIncluded}</p>
        <p className="text-xs text-muted-foreground">{a.limits}</p>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" disabled={waiting || start.isPending} onClick={ask} data-account-data-ask>
            <FileArchive aria-hidden="true" />
            {start.isPending ? a.starting : a.button}
          </Button>
          {last?.state === 'ready' && (
            <Button variant="outline" render={<a href={myExportUrl(last.id)} download data-account-data-download />}>
              <Download aria-hidden="true" />
              {a.download}
            </Button>
          )}
          <Button variant="outline" render={<Link to="/exports" />}>
            {a.open}
          </Button>
        </div>
        {list.isError && !list.data && <p className="text-xs text-destructive">{a.loadFailed}</p>}
        {last && (
          <p
            className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border p-3 text-xs"
            data-slot="account-data-status"
            data-state={last.state}
          >
            <span className="font-medium">{a.status}</span>
            <StatusDot tone={TONE[last.state]} className="text-xs">
              {tmx.state[last.state] ?? last.state}
            </StatusDot>
            <span className="text-muted-foreground [overflow-wrap:anywhere]">{statusText(last)}</span>
            {last.state === 'failed' && last.error !== '' && (
              <span className="text-destructive [overflow-wrap:anywhere]">{tmx.reason(last.error)}</span>
            )}
          </p>
        )}
      </div>
    </SettingsSection>
  )
}
