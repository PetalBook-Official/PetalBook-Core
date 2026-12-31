import type { ReactNode } from 'react'
import { ApiError } from '@/api/client'
import { formatBytes } from '@/lib/bytes'
import { tmv } from '@/i18n/tenantMoves'

// What the two dialogs of moving (a space to another organization, an organization into another) share.

type Quota = { ok: true } | { ok: false; quota: string; scope: string; limit: number; used: number }

const amount = (quota: string, n: number) => (quota === 'bytes' ? formatBytes(n) : n.toLocaleString())
const what = (quota: string) => tmv.quotas[quota] ?? quota

// The words of a quota that is over: the one the dry run found, or the one a refusal (507) carries.
export function quotaText(q: { quota: string; limit: number; used: number }): string {
  return tmv.errors.quota(what(q.quota), amount(q.quota, q.used), amount(q.quota, q.limit))
}

// A long name in large text can take the whole of a small screen with the title and the buttons: what is between them
// keeps some room, and the whole dialog scrolls then (as over a keyboard, edges.css).
export const planDialog = 'overflow-y-auto'
export const planBody = 'min-h-20'

// What a dry run says. It has no control of its own, so it takes the focus itself: the keys can then scroll through a
// long one, between the title and the buttons of the dialog.
export function PlanBox({ label, slot, children }: { label: string; slot: string; children: ReactNode }) {
  return (
    <div
      role="group"
      aria-label={label}
      tabIndex={0}
      // The browser would bring the middle of a long one into view.
      onFocus={(e) => {
        const box = e.currentTarget
        if (e.target === box && box.matches(':focus-visible')) box.scrollIntoView({ block: 'start' })
      }}
      className="grid gap-3 rounded-lg text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      data-slot={slot}
    >
      {children}
    </div>
  )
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
    case 'attachments_not_allowed':
      return text.attachmentsNotAllowed
    case 'attachments_unreachable':
      return text.attachmentsUnreachable
    case 'conflict':
    case 'busy':
      return text.conflict
    default:
      return e.message || fallback
  }
}
