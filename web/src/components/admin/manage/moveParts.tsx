import { ApiError } from '@/api/client'
import { formatBytes } from '@/lib/bytes'
import { tmv } from '@/i18n/tenantMoves'

// What the two dialogs of moving (a space to another organisation, an organisation into another) share.

type Quota = { ok: true } | { ok: false; quota: string; scope: string; limit: number; used: number }

const amount = (quota: string, n: number) => (quota === 'bytes' ? formatBytes(n) : n.toLocaleString())
const what = (quota: string) => tmv.quotas[quota] ?? quota

// The words of a quota that is over: the one the dry run found, or the one a refusal (507) carries.
export function quotaText(q: { quota: string; limit: number; used: number }): string {
  return tmv.errors.quota(what(q.quota), amount(q.quota, q.used), amount(q.quota, q.limit))
}

// The quota line of a dry run: a quiet line when it fits, an error-styled one that stops the confirmation when not.
export function QuotaLine({ quota, slot }: { quota: Quota; slot: string }) {
  if (quota.ok)
    return (
      <p className="text-xs text-muted-foreground" data-slot={slot}>
        {slot === 'merge-quota' ? tmv.merge.quotaOk : tmv.space.quotaOk}
      </p>
    )
  return (
    <p role="alert" className="text-sm font-medium text-destructive" data-slot={slot}>
      {quotaText(quota)}
    </p>
  )
}

// What a refusal of one of the move calls means, in plain words.
export function moveError(e: unknown, fallback: string): string {
  if (!(e instanceof ApiError)) return fallback
  const text = tmv.errors
  switch (e.code) {
    case 'quota_exceeded': {
      const b = e.body as { quota?: string; limit?: number; used?: number } | undefined
      return b?.quota && typeof b.limit === 'number' && typeof b.used === 'number'
        ? quotaText({ quota: b.quota, limit: b.limit, used: b.used })
        : text.failed
    }
    case 'forbidden':
      return text.forbidden
    case 'invalid':
      return text.invalid
    case 'not_found':
      return text.notFound
    case 'conflict':
    case 'busy':
      return text.conflict
    default:
      return e.message || fallback
  }
}
