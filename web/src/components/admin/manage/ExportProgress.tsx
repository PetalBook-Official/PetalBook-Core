import type { ExportDetail, ExportRec } from '@/api/types'
import { formatBytes } from '@/lib/bytes'
import { relativeTime } from '@/lib/time'
import { tg } from '@/i18n/manage'

// A running export that has not written for this long is said to have made no progress.
const STALLED_MS = 5 * 60_000

// What a site administrator reads under a queued or running export, in one line: when it started, that it has stopped
// making progress, which attempt it is, and why it waits (how many are ahead, or that the disk or the load holds it).
// Nothing is guessed here: every word is a field of `detail`.
export function detailLine(d: ExportDetail, state: ExportRec['state'], now: number = Date.now()): string[] {
  const out: string[] = []
  if (d.started) out.push(tg.exports.detail.started(relativeTime(d.started, now)))
  if (state === 'running') {
    const last = Date.parse(d.progressed)
    if (!Number.isNaN(last) && now - last > STALLED_MS)
      out.push(tg.exports.detail.noProgress(Math.floor((now - last) / 60_000)))
  }
  if (d.attempt > 1) out.push(tg.exports.detail.attempt(d.attempt))
  if (state === 'queued' && d.waiting) {
    out.push(d.waiting.paused === 'disk' ? tg.exports.detail.pausedDisk : tg.exports.detail.ahead(d.waiting.ahead))
  }
  if (state === 'running') {
    if (d.paused === 'disk') out.push(tg.exports.detail.pausedDisk)
    else if (d.paused === 'load') out.push(tg.exports.detail.pausedLoad)
  }
  return out
}

// The progress of an export being made, from the row the list already read (no request of its own). It is a site
// administrator's: the server answers `detail` for them only, and for anyone else the counts are 0, so this shows the
// state alone (the status dot of the row says it) and no bar.
export function ExportProgress({ e }: { e: ExportRec }) {
  const d = e.detail
  if (!d) return null
  const pct = e.total > 0 ? Math.min(100, Math.round((e.done / e.total) * 100)) : 0
  const parts = detailLine(d, e.state)
  return (
    <div className="grid gap-1" data-slot="job-progress" data-state={e.state}>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={Math.max(e.total, 1)}
        aria-valuenow={e.done}
      >
        <div className="h-full bg-primary transition-[width] duration-base ease-move" style={{ width: `${pct}%` }} />
      </div>
      <p role="status" className="text-xs tabular-nums text-muted-foreground" data-slot="export-count">
        {e.state === 'running' && e.total > 0
          ? tg.jobs.progress(e.done, e.total, e.bytesDone > 0 ? formatBytes(e.bytesDone) : '')
          : e.state === 'queued'
            ? tg.jobs.queued
            : tg.jobs.running}
      </p>
      {parts.length > 0 && (
        <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]" data-slot="export-detail">
          {parts.join(' · ')}
        </p>
      )}
    </div>
  )
}
