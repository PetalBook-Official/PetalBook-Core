import { useJob } from '@/api/manage'
import type { Job } from '@/api/types'
import { ProgressBar } from '@/components/ui/progress-bar'
import { formatBytes } from '@/lib/bytes'
import { tg } from '@/i18n/manage'

// The bar and the words of a job that is not a bulk action: an export being made, an item of the recycle bin being
// moved, restored or purged. Which job is the caller's: JobWatch asks the server about it (useJob), and only while it
// is queued or running.
function words(job: Job, statusOnly = false): string {
  switch (job.state) {
    case 'queued':
      return tg.jobs.queued
    case 'running':
      return job.total > 0 && !statusOnly
        ? tg.jobs.progress(job.done, job.total, job.bytesDone > 0 ? formatBytes(job.bytesDone) : '')
        : tg.jobs.running
    case 'done':
      return tg.jobs.done
    case 'failed':
      return tg.jobs.failed(job.error || job.failed[0]?.error || '')
    case 'interrupted':
      return tg.jobs.interrupted
    case 'cancelled':
      return tg.jobs.canceled
  }
}

// `statusOnly`: the state in words, with no bar and no counts (what anyone but a site administrator is told of an export).
export function JobBar({ job, statusOnly = false }: { job: Job; statusOnly?: boolean }) {
  const bad = job.state === 'failed' || job.state === 'interrupted'
  if (statusOnly)
    return (
      <p
        role="status"
        className={`text-xs ${bad ? 'text-destructive' : 'text-muted-foreground'}`}
        data-slot="job-progress"
        data-job={job.id}
        data-state={job.state}
      >
        {words(job, true)}
      </p>
    )
  return (
    <div className="grid gap-1" data-slot="job-progress" data-job={job.id} data-state={job.state}>
      <ProgressBar
        className="h-1.5"
        done={job.done}
        total={job.total}
        share={job.total > 0 ? job.done / job.total : job.state === 'done' ? 1 : 0}
        bad={bad}
      />
      <p role="status" className={`text-xs tabular-nums ${bad ? 'text-destructive' : 'text-muted-foreground'}`}>
        {words(job)}
      </p>
    </div>
  )
}

export function JobWatch({ id, statusOnly = false }: { id: string; statusOnly?: boolean }) {
  const job = useJob(id)
  if (!job.data) return null
  return <JobBar job={job.data} statusOnly={statusOnly} />
}
