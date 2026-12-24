// What the settings know of the connection of a space to a repository: the server carries it out as a job, so the page can
// be closed and opened again, here or on another device, and shows the same thing.

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useConnecting } from '@/api/hooks'
import { jobActive, useConnectJob } from '@/api/manage'
import type { Job } from '@/api/types'
import { t } from '@/i18n'
import { apiErrorText } from '@/i18n/apiErrors'
import { tm } from '@/i18n/moves'
import { usePassed } from './jobView'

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
export function useTakesLong(job: Job | null): boolean {
  const [seen, setSeen] = useState<{ id?: string; until?: string }>({})
  if (seen.id !== job?.id) {
    const from = job ? Date.parse(job.created) : 0
    // Compared with this device's clock at the moment the job is first seen.
    // eslint-disable-next-line react-hooks/purity
    const age = Date.now() - from
    setSeen({ id: job?.id, until: job && age >= 0 && age < SHORT_MS ? new Date(from + SHORT_MS).toISOString() : '' })
  }
  return usePassed(seen.until || undefined)
}

// Why it failed, in words of the app, by its code. What can be done about a refusal is said with it.
const REFUSED: Record<string, string> = {
  both_have_content: tm.connect.refused.content,
  remote_refused: tm.connect.refused.credential,
  connection_refused: tm.connect.refused.platform,
  connection_not_allowed: tm.connect.refused.rule,
}
export function whyNotConnected(job: Job): string {
  if (job.state === 'interrupted') return tm.connect.interrupted
  if (job.state === 'cancelled') return tm.connect.canceled
  // It is of the person who started it, who need not be the one who reads this.
  if (job.code === 'forbidden') return tm.connect.noRight
  if (job.code && Object.hasOwn(REFUSED, job.code)) return REFUSED[job.code]
  return (job.code && apiErrorText(job.code, {})) || apiErrorText('internal', {}) || ''
}

// A failure stays until it is dismissed on this device, or another connection or move takes its place.
export function useDismissed(kind: 'connect' | 'move', space: string): [(job: Job) => boolean, (job: Job) => void] {
  const key = `pb.${kind}-seen.${space}`
  const [seen, setSeen] = useState<string | null>(() => {
    try {
      return localStorage.getItem(key)
    } catch {
      return null
    }
  })
  return [
    (job) => seen === job.id,
    (job) => {
      setSeen(job.id)
      try {
        localStorage.setItem(key, job.id)
      } catch {
        // Without storage it is dismissed for as long as the page is open.
      }
    },
  ]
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
