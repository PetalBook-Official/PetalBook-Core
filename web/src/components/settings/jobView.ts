// A connection to a repository or a storage move, a job of the server's, in words and numbers: for the card of the space's
// settings and for the administrators' list.

import { useEffect, useState } from 'react'
import type { ConnectStep, Job } from '@/api/types'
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

const CONNECT_STEPS: ConnectStep[] = ['check', 'history', 'upload', 'confirm', 'switch']

export interface JobView {
  // Queued: it waits for its turn, or for a time.
  waits: boolean
  // How much is done, 0 to 1; null while that is not known.
  share: number | null
  // What the person should know meanwhile, in one line.
  line: string
  // The bytes sent while the history is uploaded, else what it is doing.
  amount: string
  // "Step 3 of 5"; empty before it has begun.
  step: string
  // The step it is at, in words.
  doing: string
}

// How much of it is done. A connection counts the bytes of its upload. A move counts its steps, and the bytes of its
// upload are a part of the step they belong to.
function shareOf(job: Job): number | null {
  const sent = job.bytesTotal > 0 ? job.bytesDone / job.bytesTotal : null
  if (job.kind === 'remote.connect') return sent ?? (job.total > 0 ? job.done / job.total : null)
  if (job.total <= 0) return null
  return (job.done + (job.step === 'upload' && sent !== null ? sent : 0)) / job.total
}

export function useJobView(job: Job | null | undefined): JobView {
  const soon = usePassed(job?.notBefore)
  if (!job) return { waits: false, share: null, line: '', amount: '', step: '', doing: '' }
  const connect = job.kind === 'remote.connect'
  const waits = job.state === 'queued'
  // One that ran already (between two repositories it makes, say) goes on where it was.
  const begun = !waits || !!job.started
  const words: Record<string, string> = connect ? tm.job.connectSteps : tm.job.moveSteps
  const doing = (begun && job.step && words[job.step]) || ''
  const steps = connect ? CONNECT_STEPS.length : job.total
  const at = connect ? CONNECT_STEPS.indexOf(job.step as ConnectStep) + 1 : Math.min(job.done + 1, job.total)
  const line = !waits
    ? job.step === 'switch'
      ? tm.card.switching
      : tm.card.leave
    : job.notBefore
      ? soon
        ? tm.job.waitingSoon
        : tm.job.waiting(momentText(job.notBefore))
      : job.started
        ? tm.job.queuedAgain
        : tm.job.queued
  return {
    waits,
    share: begun ? shareOf(job) : null,
    line,
    amount:
      begun && job.bytesTotal > 0 && (job.step === 'upload' || !doing)
        ? tm.job.bytes(formatBytes(job.bytesDone), formatBytes(job.bytesTotal))
        : doing,
    step: begun && at > 0 ? tm.card.step(at, steps) : '',
    doing,
  }
}

// Why a move of a space or of its attachments failed, by its code.
export const moveReason = (code: string | undefined): string =>
  Object.hasOwn(tm.failures, code ?? '') ? (tm.failures as Record<string, string>)[code!] : tm.failures.internal

// The attachment a move failed for, after the reason: its name without the folder, and its size when that is known.
export function withFile(reason: string, file: { path?: string; bytes?: number } | undefined): string {
  if (!file?.path) return reason
  return tm.withFile(reason, file.path.slice(file.path.lastIndexOf('/') + 1), file.bytes ? formatBytes(file.bytes) : '')
}

// After these two the space is not where it was, and only an administrator can go on.
export const moveStuck = (job: Job): boolean =>
  job.state === 'failed' && (job.code === 'may_follow_either' || job.code === 'saved_here_only')

// Why a move ended without moving. One that failed before the server gave codes says no more than that.
export function whyMoveEnded(job: Job): string {
  if (job.state === 'interrupted') return tm.ended.interrupted
  if (job.state === 'cancelled') return tm.ended.canceled
  if (job.code === 'may_follow_either') return tm.ended.unsettled
  if (job.code === 'saved_here_only') return tm.ended.unsent
  return withFile(
    moveReason(job.code),
    job.failed.find((f) => f.path),
  )
}
