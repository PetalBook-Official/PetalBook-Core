// What the person chose of the server's notices (docs/api.md, "What the person chooses"), with what was said last until
// the server has answered (lib/known), so that nothing comes late.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { pushApi, pushKeys } from '@/api/push'
import { useSession } from '@/api/hooks'
import { PUSH_GROUPS, type PushGroup, type PushKind, type PushPrefs, type PushPrefsPatch } from '@/api/types'
import { isLost } from '@/lib/failure'
import { SITE_PLACE, usePresences, type Known } from '@/lib/known'
import { inLocalPlace } from '@/lib/shell'
import { viewAsId } from '@/lib/viewAs'
import { tn } from '@/i18n/notify'

const KINDS: readonly PushKind[] = ['apns', 'apns_sandbox', 'fcm', 'webpush']

export interface PushHeld {
  // Who the choices are of: a signed-in person, in their account.
  who: string | null
  // Nothing is known yet, and the answer is on its way.
  pending: boolean
  // Null: not known.
  groups: Record<PushGroup, boolean> | null
  details: boolean | null
  // Whether the server can send through each service.
  offered: Record<PushKind, Known>
}

export function usePushPrefs(): PushHeld {
  const session = useSession().data
  const own = session?.mode === 'accounts' && !session.viewAs && viewAsId() === null && !inLocalPlace()
  const who = (own && session.user?.id) || null
  const q = useQuery({
    queryKey: pushKeys.prefs,
    queryFn: ({ signal }) => pushApi.prefs(signal),
    enabled: who !== null,
    staleTime: 5 * 60_000,
    retry: false,
  })
  const data = who === null ? undefined : q.data
  // A server that refuses the question offers none of it. A session for one organization is refused the account's
  // choices and may register all the same (docs/api.md, "Push"): there the browser's key says whether it can.
  const none = who !== null && q.isError && !isLost(q.error)
  const scoped = none && q.error instanceof ApiError && q.error.code === 'session_scoped'
  const key = useQuery({
    queryKey: ['account', 'push-key'],
    queryFn: ({ signal }) => pushApi.browserKey(signal),
    enabled: scoped,
    staleTime: 5 * 60_000,
    retry: false,
  })
  const answers: Record<string, boolean | undefined> = {}
  for (const g of PUSH_GROUPS) answers[`push.${g}`] = data?.groups[g]
  answers['push.details'] = data?.details
  for (const k of KINDS) answers[`push.kind.${k}`] = data ? data.kinds.includes(k) : none ? false : undefined
  if (scoped) answers['push.kind.webpush'] = key.data ? true : key.isError && !isLost(key.error) ? false : undefined
  const last = usePresences(answers, who === null ? null : SITE_PLACE)
  const is = (name: string) => (who === null ? 'unknown' : last[name]!)
  const all = PUSH_GROUPS.every((g) => is(`push.${g}`) !== 'unknown')
  return {
    who,
    pending: who !== null && ((q.isPending && !all) || (scoped && key.isPending)),
    groups:
      all && !none
        ? (Object.fromEntries(PUSH_GROUPS.map((g) => [g, is(`push.${g}`) === 'on'])) as Record<PushGroup, boolean>)
        : null,
    details: is('push.details') === 'unknown' || none ? null : is('push.details') === 'on',
    offered: Object.fromEntries(KINDS.map((k) => [k, is(`push.kind.${k}`)])) as Record<PushKind, Known>,
  }
}

const applied = (p: PushPrefs, patch: PushPrefsPatch): PushPrefs => ({
  ...p,
  groups: { ...p.groups, ...patch.groups },
  details: patch.details ?? p.details,
})

// A switch moves at once, and goes back where the server does not take it.
export function useSetPushPrefs() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: pushApi.setPrefs,
    onMutate: async (patch: PushPrefsPatch) => {
      await qc.cancelQueries({ queryKey: pushKeys.prefs })
      const was = qc.getQueryData<PushPrefs>(pushKeys.prefs)
      if (was) qc.setQueryData(pushKeys.prefs, applied(was, patch))
      return was
    },
    onSuccess: (now) => qc.setQueryData(pushKeys.prefs, now),
    onError: (_e, _patch, was) => {
      if (was) qc.setQueryData(pushKeys.prefs, was)
      toast.error(tn.push.saveFailed)
    },
  })
}
