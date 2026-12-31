// The general access of a space, as the Share dialog and the members of a space show it (docs/api.md, "Sharing: a space
// open to its organization"): the choice, what limits it, and the question before it becomes wider. Narrowing applies at
// once. The question is drawn by the caller (a second step of its dialog, or a dialog of its own).

import { useId, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { useSetSharing, useSharing } from '@/api/hooks'
import type { GeneralAccess, SharingReason, SpaceInfo, SpaceSharing } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { Button } from '@/components/ui/button'
import { Reveal } from '@/components/ui/motion'
import { Skeleton } from '@/components/ui/skeleton'
import { failureText } from '@/lib/failure'
import { useLastingNotice } from '@/lib/useNotice'
import { t } from '@/i18n'
import { tr } from '@/i18n/roles'
import { tsh } from '@/i18n/sharing'
import { tps } from '@/i18n/pageSharing'
import { isLinkStep } from '@/lib/pageAddress'
import {
  allows,
  generalLabel,
  isKnown,
  MEMBERS_ONLY,
  sameGeneral,
  stepOf,
  widens,
  STEPS,
  type Question,
} from './general'
import { GeneralSelect } from './GeneralSelect'

export function useGeneralControl(space: SpaceInfo, enabled = true) {
  const query = useSharing(space.id, enabled)
  const save = useSetSharing(space.id)
  // The wider access asked about, not yet saved.
  const [asking, setAsking] = useState<GeneralAccess | null>(null)
  // What is on its way: the choice shows it, and the stored one again if it is refused.
  const [sent, setSent] = useState<GeneralAccess | null>(null)
  // The last one asked about: the question keeps its words while it closes.
  const [asked, setAsked] = useState<GeneralAccess>({ who: 'organization', access: 'read' })
  const notice = useLastingNotice()

  const send = async (general: GeneralAccess) => {
    notice.say('')
    setSent(general)
    try {
      await save.mutateAsync(general)
      toast.success(general.who === 'members' ? tsh.closed : tsh.saved)
    } catch (e) {
      const outranked = e instanceof ApiError && (e.body as { reason?: unknown } | undefined)?.reason === 'outranked'
      notice.say(t.fmt.labeled(tsh.saveFailed, outranked ? tr.space.outranked : failureText(e)))
    } finally {
      setSent(null)
      setAsking(null)
    }
  }
  const choose = (general: GeneralAccess) => {
    if (widens(query.data?.general ?? MEMBERS_ONLY, general)) {
      notice.say('')
      setAsked(general)
      setAsking(general)
    } else void send(general)
  }
  return {
    space,
    query,
    asking,
    // The words of the question, for whoever draws it.
    question: questionOf(asked, space.name, query.data?.organization?.name ?? ''),
    sent,
    notice,
    choose,
    confirm: () => asking && void send(asking),
    cancel: () => setAsking(null),
  }
}

export type GeneralControl = ReturnType<typeof useGeneralControl>

const questionOf = (g: GeneralAccess, space: string, org: string): Question =>
  stepOf(g.who).question?.(g.access, space, org) ?? { title: '', text: '', confirm: '' }

// Why the choice kept is not what counts, or not every choice can be picked.
const bySite = (r: SharingReason | null) => r?.by !== 'tenant'
const notAllowed = (r: SharingReason | null) => (bySite(r) ? tsh.notAllowedBySite : tsh.notAllowedByOrganization)

// `label` names the control where the plain words would not say what it is for.
export function GeneralAccessField({ control, label }: { control: GeneralControl; label?: string }) {
  const { query, sent, notice } = control
  const notes = useId()
  if (query.isPending)
    return (
      <div className="pb-late">
        <Skeleton className="h-9 w-full rounded-lg" />
        <Skeleton className="mt-2 h-3 w-1/2" />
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
  const org = v.organization?.name ?? ''
  // The link of a space is there on every server that says who may choose it; a space without an organization has
  // nothing else to give.
  const links = v.canLink !== undefined && !control.space.personal
  if (!v.organization && !links) return <Note>{control.space.personal ? tsh.personalSpace : tsh.noOrganization}</Note>
  const forced = v.reason?.mode === 'lock'
  const lines = noteLines(v, org)
  // Leaving the link's step takes what choosing it does; an administrator who is not a member may narrow from it.
  const editable = v.canChange && isKnown(v.general) && (!isLinkStep(v.general.who) || v.canLink || v.narrowOnly)
  const steps = STEPS.filter((s) => (s.who === 'organization' ? !!v.organization : s.who === 'signedIn' ? links : true))
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {forced || !editable ? (
        <FixedAccess general={forced ? v.inEffect : v.general} org={org} />
      ) : (
        <GeneralSelect
          value={sent ?? v.general}
          org={org}
          steps={steps}
          label={label}
          busy={sent !== null}
          describedBy={lines.length ? notes : undefined}
          why={(g) =>
            v.narrowOnly && widens(v.general, g)
              ? tsh.narrowOnlyShort
              : !allows(v.choices, g)
                ? notAllowed(v.reason)
                : isLinkStep(g.who) && !v.canLink && !v.narrowOnly && !sameGeneral(g, v.general)
                  ? tps.linkSteps
                  : undefined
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
    if (v.takenDown) lines.push(tps.takenDown)
    else if (!sameGeneral(v.inEffect, v.general)) {
      const limited = bySite(v.reason) ? tsh.limitedBySite : tsh.limitedByOrganization
      lines.push(limited(generalLabel(v.inEffect, org)))
    }
    if (!v.canChange) lines.push(tsh.readOnly)
    else if (v.narrowOnly) lines.push(tsh.narrowOnly)
  }
  if (v.reason?.note) lines.push(tsh.note(v.reason.note))
  return lines
}

// The access where it cannot be changed: who and what in one sentence, without the arrow.
export function FixedAccess({ general, org }: { general: GeneralAccess; org: string }) {
  const { icon: Icon } = stepOf(general.who)
  return (
    <p
      data-slot="general-fixed"
      className="flex min-h-9 min-w-0 items-center gap-2 rounded-lg bg-muted/60 px-2.5 py-1.5 text-sm"
    >
      <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 break-words">{generalLabel(general, org)}</span>
    </p>
  )
}

function Note({ children }: { children: ReactNode }) {
  return <p className="text-xs break-words text-muted-foreground">{children}</p>
}
