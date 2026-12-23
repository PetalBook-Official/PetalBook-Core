import { useState } from 'react'
import { Link } from 'react-router'
import { Download, Trash2, X } from 'lucide-react'
import { exportActive } from '@/api/myExports'
import { myExportUrl } from '@/api/client'
import type { MyExport } from '@/api/types'
import { StatusDot } from '@/components/admin/StatusDot'
import type { StatusTone } from '@/components/admin/StatusBadge'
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
import { formatBytes } from '@/lib/bytes'
import { absoluteTime } from '@/lib/time'
import { spaceUrls } from '@/lib/urls'
import { tmx } from '@/i18n/myExports'
import { CARD_EDGE } from '@/lib/density'
import { Reveal } from '@/components/ui/motion'

const TONE: Record<MyExport['state'], StatusTone> = {
  queued: 'neutral',
  running: 'info',
  ready: 'success',
  failed: 'danger',
  expired: 'warning',
}

const DAY = 86_400_000

// Whole days until a moment, rounded up (0 once it has passed or is today).
export const daysUntil = (iso: string, now: number = Date.now()): number => {
  const at = Date.parse(iso)
  return Number.isNaN(at) ? 0 : Math.max(0, Math.ceil((at - now) / DAY))
}

// One export made in the background: what it is of, where it is, and what can be done with it. A ready one is downloaded
// with a plain link (never fetched into memory); deleting asks first, and for one that is still being made the same button
// calls it off.
export function MyExportRow({
  item,
  busy,
  onRemove,
}: {
  item: MyExport
  busy: boolean
  onRemove: (e: MyExport) => void
}) {
  const [asking, setAsking] = useState(false)
  const active = exportActive(item)
  const account = item.kind === 'account'
  const name = account ? (
    <span className="font-medium [overflow-wrap:anywhere]">{tmx.accountData}</span>
  ) : item.space.open ? (
    <Link
      to={spaceUrls(item.space.id).home()}
      className="touch-hit-y font-medium underline-offset-4 outline-none [overflow-wrap:anywhere] hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      {item.space.name}
    </Link>
  ) : (
    <span className="font-medium [overflow-wrap:anywhere]">{item.space.name}</span>
  )
  // Only a ready export has a size: while it is made the person is told its state and nothing more.
  const size = item.state === 'ready' ? formatBytes(item.bytes) : ''
  const expiry =
    item.state === 'expired'
      ? tmx.expiredOn(absoluteTime(item.expires))
      : item.state === 'ready'
        ? tmx.expires(daysUntil(item.expires))
        : ''
  const meta = [
    tmx.format[item.format] ?? item.format,
    account ? '' : item.folder === '' ? tmx.wholeSpace : tmx.folder(item.folder),
    size,
    expiry,
  ].filter(Boolean)

  return (
    <li
      data-export={item.id}
      data-state={item.state}
      className={`flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border bg-card p-3 text-card-foreground ${CARD_EDGE}`}
    >
      <div className="min-w-0 basis-full @lg:basis-0 @lg:flex-1">
        <div className="min-w-0 text-sm">{name}</div>
        <p
          className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground"
          data-slot="meta"
        >
          {meta.map((m, i) => (
            <span key={i} className="inline-flex items-center gap-x-2 [overflow-wrap:anywhere]">
              {i > 0 && <span aria-hidden="true">·</span>}
              {m}
            </span>
          ))}
        </p>
        {!account && !item.space.open && <p className="mt-1 text-xs text-muted-foreground">{tmx.spaceGone}</p>}
        <Reveal open={item.state === 'failed' && item.error !== ''}>
          <p className="mt-1 text-xs text-destructive [overflow-wrap:anywhere]" data-slot="reason">
            {tmx.reason(item.error)}
          </p>
        </Reveal>
        {item.warnings.length > 0 && (
          <details className="pb-fade mt-1 text-xs text-muted-foreground" data-slot="warnings">
            <summary className="cursor-pointer touch-hit-y">{tmx.warnings(item.warnings.length)}</summary>
            <ul className="mt-1 list-disc space-y-0.5 pl-5">
              {item.warnings.map((w, i) => (
                <li key={i} className="[overflow-wrap:anywhere]">
                  {w}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>
      <StatusDot key={item.state} tone={TONE[item.state]} className="pb-fade shrink-0 text-xs">
        {tmx.state[item.state] ?? item.state}
      </StatusDot>
      <div
        className="ml-auto flex flex-wrap items-center gap-2 @lg:shrink-0"
        role="group"
        aria-label={account ? tmx.accountData : item.space.name}
      >
        {item.state === 'ready' && (
          <Button className="pb-fade" render={<a href={myExportUrl(item.id)} download data-export-download />}>
            <Download aria-hidden="true" />
            {tmx.download}
          </Button>
        )}
        <Button type="button" variant="outline" disabled={busy} onClick={() => setAsking(true)} data-export-remove>
          {active ? <X aria-hidden="true" /> : <Trash2 aria-hidden="true" />}
          {active ? tmx.cancel : tmx.delete}
        </Button>
      </div>
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{active ? tmx.cancelTitle : tmx.deleteTitle}</AlertDialogTitle>
            <AlertDialogDescription>{active ? tmx.cancelBody : tmx.deleteBody}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{active ? tmx.keepGoing : tmx.keep}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setAsking(false)
                onRemove(item)
              }}
            >
              {active ? tmx.cancel : tmx.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  )
}
