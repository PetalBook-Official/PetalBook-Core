// What everyone in the organization may do in a space, as the Share dialog and the members of a space show it
// (docs/api.md, "Sharing: a space open to its organization"): the choice, what limits it, and the question before it
// becomes wider. Narrowing applies at once. The question is drawn by the caller (a second step of its dialog, or a
// dialog of its own).

import { useId, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { useSetSharing, useSharing } from '@/api/hooks'
import type { SharingAccess, SharingReason, SpaceInfo, SpaceSharing } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { Button } from '@/components/ui/button'
import { Reveal } from '@/components/ui/motion'
import { Skeleton } from '@/components/ui/skeleton'
import { failureText } from '@/lib/failure'
import { useNotice } from '@/lib/useNotice'
import { t } from '@/i18n'
import { tr } from '@/i18n/roles'
import { tsh } from '@/i18n/sharing'
import { ACCESS_ICON, accessLabel, AccessSelect } from './AccessSelect'

const RANK: Record<SharingAccess, number> = { none: 0, read: 1, edit: 2 }

export function useAccessControl(space: SpaceInfo, enabled = true) {
  const query = useSharing(space.id, enabled)
  const save = useSetSharing(space.id)
  // The wider access asked about, not yet saved.
  const [asking, setAsking] = useState<SharingAccess | null>(null)
  // What is on its way: the choice shows it, and the stored one again if it is refused.
  const [sent, setSent] = useState<SharingAccess | null>(null)
  // The last one asked about: the question keeps its words while it closes.
  const [asked, setAsked] = useState<SharingAccess>('read')
  const notice = useNotice()

  const send = async (access: SharingAccess) => {
    notice.say('')
    setSent(access)
    try {
      await save.mutateAsync(access)
      toast.success(access === 'none' ? tsh.closed : tsh.saved)
    } catch (e) {
      const outranked = e instanceof ApiError && (e.body as { reason?: unknown } | undefined)?.reason === 'outranked'
      notice.say(t.fmt.labeled(tsh.saveFailed, outranked ? tr.space.outranked : failureText(e)))
    } finally {
      setSent(null)
      setAsking(null)
    }
  }
  const choose = (access: SharingAccess) => {
    const stored = query.data?.access ?? 'none'
    if (RANK[access] > RANK[stored]) {
      notice.say('')
      setAsked(access)
      setAsking(access)
    } else void send(access)
  }
  return {
    space,
    query,
    asking,
    asked,
    sent,
    notice,
    choose,
    confirm: () => asking && void send(asking),
    cancel: () => setAsking(null),
  }
}

export type AccessControlState = ReturnType<typeof useAccessControl>

// The words of the question, for whoever draws it.
export function question(space: string, org: string, access: SharingAccess) {
  return access === 'edit'
    ? { title: tsh.editTitle(space, org), text: tsh.editText(org), confirm: tsh.allow }
    : { title: tsh.openTitle(space, org), text: tsh.openText(org), confirm: tsh.open }
}

// Why the choice kept is not what counts, or not every choice can be picked.
const bySite = (r: SharingReason | null) => r?.by !== 'tenant'
const notAllowed = (r: SharingReason | null) => (bySite(r) ? tsh.notAllowedBySite : tsh.notAllowedByOrganization)

// `label` names the control where the plain words would not say what it is for.
export function AccessControl({ control, label }: { control: AccessControlState; label?: string }) {
  const { query, sent, notice } = control
  const notes = useId()
  if (query.isPending)
    return (
      <div className="pb-late">
        <Skeleton className="h-9 w-full rounded-lg" />
      </div>
    )
  if (query.isError)
    return (
      <div className="pb-fade flex flex-wrap items-center gap-2 text-sm text-muted-foreground" role="alert">
        <span className="min-w-0 flex-1">{tsh.loadFailed}</span>
        <Button type="button" variant="outline" size="sm" onClick={() => void query.refetch()}>
          {tsh.retry}
        </Button>
      </div>
    )
  const v = query.data
  const org = v.organization
  if (!org) return <Note>{control.space.personal ? tsh.personalSpace : tsh.noOrganization}</Note>
  const forced = v.reason?.mode === 'lock'
  const lines = noteLines(v, org.name)
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {forced || !v.canChange ? (
        <FixedAccess access={forced ? v.inEffect : v.access} org={org.name} />
      ) : (
        <AccessSelect
          value={sent ?? v.access}
          org={org.name}
          label={label}
          busy={sent !== null}
          describedBy={lines.length ? notes : undefined}
          reason={(a) =>
            v.narrowOnly && RANK[a] > RANK[v.access]
              ? tsh.narrowOnlyShort
              : v.allowed.includes(a)
                ? undefined
                : notAllowed(v.reason)
          }
          onChange={control.choose}
        />
      )}
      <Reveal open={lines.length > 0}>
        <div id={notes} className="grid gap-1">
          {lines.map((line) => (
            <Note key={line}>{line}</Note>
          ))}
        </div>
      </Reveal>
      <FormNotice attempt={notice.attempt} stale={notice.stale}>
        {notice.text}
      </FormNotice>
    </div>
  )
}

function noteLines(v: SpaceSharing, org: string): string[] {
  const forced = v.reason?.mode === 'lock'
  const lines: string[] = []
  if (forced) lines.push(tsh.forced)
  else {
    if (v.inEffect !== v.access) {
      const limited = bySite(v.reason) ? tsh.limitedBySite : tsh.limitedByOrganization
      lines.push(limited(accessLabel(v.inEffect, org)))
    }
    if (!v.canChange) lines.push(tsh.readOnly)
    else if (v.narrowOnly) lines.push(tsh.narrowOnly)
  }
  if (v.reason?.note) lines.push(tsh.note(v.reason.note))
  return lines
}

// The access of someone who cannot change it: the same field, without the arrow.
export function FixedAccess({ access, org }: { access: SharingAccess; org: string }) {
  const Icon = ACCESS_ICON[access]
  return (
    <p
      data-slot="access-fixed"
      className="flex min-h-9 min-w-0 items-center gap-2 rounded-lg bg-muted/60 px-2.5 py-1.5 text-sm"
    >
      <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 break-words">{accessLabel(access, org)}</span>
    </p>
  )
}

function Note({ children }: { children: ReactNode }) {
  return <p className="text-xs break-words text-muted-foreground">{children}</p>
}
