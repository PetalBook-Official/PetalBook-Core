import { useEffect, useState } from 'react'
import { Clock } from 'lucide-react'
import type { Job } from '@/api/types'
import { Spinner } from '@/components/common'
import { ProgressBar } from '@/components/ui/progress-bar'
import { Swap } from '@/components/ui/motion'
import { formatBytes } from '@/lib/bytes'
import { momentText } from '@/lib/time'
import { tm } from '@/i18n/moves'

// Whether a moment is over, and drawn again when it is. The longest wait of a timer is about 24 days.
export function usePassed(iso: string | undefined): boolean {
  const at = iso ? Date.parse(iso) : 0
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (at <= now) return
    const left = Math.min(Math.max(at - Date.now() + 50, 0), 2 ** 31 - 1)
    const timer = setTimeout(() => setNow(Date.now()), left)
    return () => clearTimeout(timer)
  }, [at, now])
  return at <= now
}

// How much of it is done, 0 to 1, and null while that is not known. A connection counts the parts of its upload and
// their bytes. A move counts its steps, and the bytes of its upload are a part of the step they belong to.
function shareOf(job: Job): number | null {
  const sent = job.bytesTotal > 0 ? job.bytesDone / job.bytesTotal : null
  if (job.kind === 'remote.connect') return sent ?? (job.total > 0 ? job.done / job.total : null)
  if (job.total <= 0) return null
  return (job.done + (job.step === 'upload' && sent !== null ? sent : 0)) / job.total
}

// A connection to a repository or a storage move that is queued or running: what it is doing in words, how far it is
// where that is known, since when it goes on, and when a job that waits continues. `brief` is for a row of a list,
// which may hold a hundred that wait: there only what runs has a bar.
export function JobSteps({ job, brief = false }: { job: Job; brief?: boolean }) {
  const connect = job.kind === 'remote.connect'
  const steps: Record<string, string> = connect ? tm.job.connectSteps : tm.job.moveSteps
  const soon = usePassed(job.notBefore)
  const waits = job.state === 'queued'
  const words = !waits
    ? ((job.step && steps[job.step]) ?? (connect ? tm.connect.connecting : tm.offer.moving))
    : !job.notBefore
      ? // One that ran already (between two repositories it makes, say) goes on where it was.
        brief
        ? tm.job.inQueue
        : job.started
          ? tm.job.queuedAgain
          : tm.job.queued
      : soon
        ? tm.job.waitingSoon
        : tm.job.waiting(momentText(job.notBefore))
  const measured = !waits || (!brief && !!job.started)
  const share = measured ? shareOf(job) : null
  const facts = [
    connect ? job.total > 0 && tm.job.parts(job.done, job.total) : tm.offer.step(job.done, job.total),
    job.bytesTotal > 0 && tm.job.bytes(formatBytes(job.bytesDone), formatBytes(job.bytesTotal)),
  ].filter(Boolean)
  return (
    <div
      className="grid min-w-0 gap-2"
      data-slot={connect ? 'connect-progress' : 'move-progress'}
      data-job={job.id}
      data-state={job.state}
    >
      <div role="status" className={brief ? 'text-xs' : 'text-sm font-medium'}>
        <Swap on={words}>
          <p className="flex min-w-0 items-start gap-2">
            <span className="flex h-lh shrink-0 items-center">
              {waits ? <Clock aria-hidden="true" className="size-4 text-muted-foreground" /> : <Spinner />}
            </span>
            <span className="min-w-0 break-words">{words}</span>
          </p>
        </Swap>
      </div>
      {share !== null && (
        <ProgressBar
          done={job.done}
          total={job.total}
          share={share}
          label={connect ? tm.connect.progressLabel : tm.offer.progressLabel}
          className={brief ? 'h-1.5' : undefined}
        />
      )}
      {measured && facts.length > 0 && (
        <p className="text-xs text-muted-foreground tabular-nums">{facts.join(' · ')}</p>
      )}
      {!brief && (
        <>
          {waits && job.notBefore && <p className="text-sm text-muted-foreground">{tm.job.waitingWhy}</p>}
          <p className="text-xs text-muted-foreground">{tm.job.started(momentText(job.created))}</p>
          <p className="text-sm text-muted-foreground">{connect ? tm.connect.leave : tm.offer.leave}</p>
        </>
      )}
    </div>
  )
}

// Why a move of a space or of its attachments failed, by its code.
export const moveReason = (code: string | undefined): string =>
  Object.hasOwn(tm.failures, code ?? '') ? (tm.failures as Record<string, string>)[code!] : tm.failures.internal

// What is said of a move that ended without moving. One that failed before the server gave codes has none.
export function moveFailure(job: Job): string {
  if (job.state === 'interrupted') return tm.offer.interrupted
  if (job.state === 'cancelled') return tm.offer.canceled
  // After these two the space is not where it was.
  if (job.code === 'may_follow_either') return tm.offer.unsettled
  if (job.code === 'saved_here_only') return tm.offer.unsent
  if (job.code) return tm.offer.failedWhy(moveReason(job.code))
  return tm.offer.failed
}
