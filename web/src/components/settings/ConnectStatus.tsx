// How the connection of a space to a repository stands: the server carries it out as a job, so the page can be closed
// and opened again, here or on another device, and shows the same thing.

import { useEffect, useState } from 'react'
import { AlertTriangle, RefreshCw, X } from 'lucide-react'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { useConnecting, useRetryConnect, useSession } from '@/api/hooks'
import { jobActive, useConnectJob } from '@/api/manage'
import type { Job } from '@/api/types'
import { Spinner } from '@/components/common'
import { Button } from '@/components/ui/button'
import { Reveal } from '@/components/ui/motion'
import { CARD_EDGE } from '@/lib/density'
import { t } from '@/i18n'
import { apiErrorText } from '@/i18n/apiErrors'
import { tm } from '@/i18n/moves'
import { JobSteps, usePassed } from './JobSteps'

// The space's connection as the page shows it. While one is asked for here nothing changes: the server answers within
// about ten seconds, and one that is done by then never shows its progress.
export function useShownConnect(space: string): { job: Job | null; connecting: boolean } {
  const { data } = useConnectJob(space)
  const connecting = useConnecting(space)
  const [held, setHeld] = useState<Job | null>(null)
  const now = data ?? null
  if (!connecting && held !== now) setHeld(now)
  return { job: connecting ? held : now, connecting }
}

// A connection that began a moment ago (on another device) is most likely over in a moment: it is named, and its
// progress shows once it takes longer.
const SHORT_MS = 10_000

export function ConnectProgress({ job }: { job: Job }) {
  const [until] = useState(() => {
    const age = Date.now() - Date.parse(job.created)
    return age >= 0 && age < SHORT_MS ? new Date(Date.parse(job.created) + SHORT_MS).toISOString() : undefined
  })
  const long = usePassed(until)
  return (
    <div className={`rounded-lg border bg-muted/20 p-4 ${CARD_EDGE}`} data-slot="connect-status">
      {long ? (
        <JobSteps job={job} />
      ) : (
        <p role="status" className="flex items-center gap-2 text-sm">
          <Spinner />
          {t.remote.connecting}
        </p>
      )}
    </div>
  )
}

// Why it failed, in words of the app. `remote_refused` has four reasons, which the server tells apart only by its fixed
// sentences.
const REFUSED: Record<string, string> = {
  'The space and the repository both have content of their own.': tm.connect.refused.content,
  'The repository refused the credential or the push.': tm.connect.refused.credential,
  'The platform refused the connection.': tm.connect.refused.platform,
  'A rule of the server refuses this connection.': tm.connect.refused.rule,
}
function reasonOf(job: Job): string {
  if (job.state === 'interrupted') return tm.connect.interrupted
  if (job.state === 'cancelled') return tm.connect.canceled
  // It is of the person who started it, who need not be the one who reads this.
  if (job.code === 'forbidden') return tm.connect.noRight
  if (job.code === 'remote_refused' && Object.hasOwn(REFUSED, job.error)) return REFUSED[job.error]
  return (job.code && apiErrorText(job.code, {})) || apiErrorText('internal', {}) || ''
}

// Failures that no setting on the page caused: there is nothing to correct before connecting again.
const NOT_SET = ['forbidden', 'space_changed', 'space_gone']

// A failure stays until it is dismissed on this device, or another connection takes its place.
const seenKey = (space: string) => `pb.connect-seen.${space}`
export function useDismissed(space: string): [(job: Job) => boolean, (job: Job) => void] {
  const [seen, setSeen] = useState<string | null>(() => {
    try {
      return localStorage.getItem(seenKey(space))
    } catch {
      return null
    }
  })
  return [
    (job) => seen === job.id,
    (job) => {
      setSeen(job.id)
      try {
        localStorage.setItem(seenKey(space), job.id)
      } catch {
        // Without storage it is dismissed for as long as the page is open.
      }
    },
  ]
}

export function ConnectFailed({
  space,
  job,
  follows,
  tokenNeeded,
  onTokenNeeded,
  onDismiss,
}: {
  space: string
  job: Job
  // The space follows a repository all the same: the one it had.
  follows: boolean
  // The token is gone, so trying again means entering it in the form.
  tokenNeeded: boolean
  onTokenNeeded: () => void
  onDismiss: () => void
}) {
  const me = useSession().data?.user?.id
  const retry = useRetryConnect(space)
  const mine = job.madeBy.id === me
  const [tried, setTried] = useState<string | null>(null)
  const again = () => {
    setTried(job.id)
    retry.mutate(undefined, {
      onSuccess: (r) => {
        if (!('job' in r)) toast.success(t.remote.connected)
      },
      onError: (e) => {
        if (e instanceof ApiError && e.code === 'credential_needed') onTokenNeeded()
      },
    })
  }
  // A retry that ran and failed has a job of its own, which says why. While the job is still the one that was tried
  // again, the retry did not begin, and the reason is told here.
  const code = retry.error instanceof ApiError ? retry.error.code : ''
  const refusal =
    tried !== job.id || !retry.error || code === 'credential_needed'
      ? ''
      : code === 'unavailable'
        ? tm.connect.notReached
        : retry.error.message
  return (
    <div
      role="alert"
      data-slot="connect-failed"
      data-code={job.code}
      className={`grid min-w-0 gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm ${CARD_EDGE}`}
    >
      <p className="flex min-w-0 items-start gap-1.5 font-medium">
        <span className="flex h-lh shrink-0 items-center">
          <AlertTriangle aria-hidden="true" className="size-4" />
        </span>
        <span className="min-w-0 break-words">{tokenNeeded ? tm.connect.tokenTitle : tm.connect.failedTitle}</span>
      </p>
      <p className="break-words" data-slot="connect-reason">
        {tokenNeeded ? tm.connect.tokenBody : reasonOf(job)}
      </p>
      {follows && <p className="text-muted-foreground">{tm.connect.kept}</p>}
      {!tokenNeeded && (
        <p className="text-muted-foreground">
          {job.retryable
            ? mine
              ? ''
              : tm.connect.startedBy(job.madeBy.username)
            : NOT_SET.includes(job.code ?? '')
              ? tm.connect.anew
              : tm.connect.again}
        </p>
      )}
      <Reveal open={!!refusal}>
        {refusal && (
          <p className="break-words text-destructive" data-slot="connect-refusal">
            {refusal}
          </p>
        )}
      </Reveal>
      <div className="flex flex-wrap gap-2">
        {job.retryable && mine && !tokenNeeded && (
          <Button type="button" busy={retry.isPending && tm.connect.retrying} onClick={again}>
            <RefreshCw aria-hidden="true" />
            {tm.connect.retry}
          </Button>
        )}
        <Button type="button" variant="outline" disabled={retry.isPending} onClick={onDismiss}>
          <X aria-hidden="true" />
          {tm.connect.dismiss}
        </Button>
      </div>
    </div>
  )
}

// Says once that a connection this page showed under way is done; `then` is what else ends with it.
export function useConnectedWord(job: Job | null, then: () => void) {
  const [under, setUnder] = useState<string | null>(null)
  if (job && jobActive(job) && under !== job.id) setUnder(job.id)
  const done = job?.state === 'done' && under === job.id
  useEffect(() => {
    if (!done) return
    toast.success(t.remote.connected)
    then()
    // Once for each connection.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done])
}
