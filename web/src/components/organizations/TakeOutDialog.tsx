import { useState } from 'react'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { useRemovalPlan, useTakeOut } from '@/api/organizations'
import { usePeopleSearch, type PersonRef } from '@/api/people'
import { FormMessage } from '@/components/auth/Field'
import { ErrorState, Spinner } from '@/components/common'
import { PanelSkeleton } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { useDebounced } from '@/lib/useDebounced'
import { torg } from '@/i18n/orgs'
import { tps } from '@/i18n/pageSharing'
import type { MembershipRemovalPlan } from '@/api/types'
import { Reveal } from '@/components/ui/motion'

// Taking a person out of an organization (docs/api.md, "Joining, leaving, and creating organizations"): the person
// leaving it (user null), or an administrator removing a member. It reads the plan (what is recycled, handed on or
// left, what ends with it), asks who takes over each space that has no one to, and then does it. The account is never
// touched.
export function TakeOutDialog({
  tenant,
  tenantName,
  user,
  name,
  onClose,
  onDone,
}: {
  tenant: string
  tenantName: string
  // The member an administrator removes: null when the person leaves themself.
  user: string | null
  // How the member is called (their own name when they leave).
  name: string
  onClose: () => void
  onDone?: () => void
}) {
  const plan = useRemovalPlan(tenant, user)
  const act = useTakeOut(tenant, user)
  const [heirs, setHeirs] = useState<Record<string, string>>({})
  const [error, setError] = useState('')
  const p = plan.data
  const needs = p?.needsHeir ?? []
  const blocked = (p?.blockers.length ?? 0) > 0
  // Who takes each space over: the one picked, else the one the plan suggests, shown chosen; the server hands nothing
  // on that is not sent here.
  const heirOf = (n: (typeof needs)[number]) => heirs[n.id] ?? n.suggested?.id ?? ''
  const ready = !!p && !blocked && needs.every((n) => heirOf(n))

  const confirm = () => {
    if (!ready || act.isPending) return
    setError('')
    act.mutate(
      { transfers: Object.fromEntries(needs.map((n) => [n.id, heirOf(n)])) },
      {
        onSuccess: () => {
          toast.success(user ? torg.takenOut(name) : torg.left(tenantName))
          onDone?.()
          onClose()
        },
        onError: (e) => {
          // A space changed hands meanwhile: read the plan again.
          if (e instanceof ApiError && (e.code === 'heir_required' || e.code === 'conflict')) void plan.refetch()
          setError(e instanceof ApiError ? e.message : torg.planFailed)
        },
      },
    )
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl" data-slot="take-out">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            confirm()
          }}
        >
          <DialogHeader>
            <DialogTitle className="break-words">
              {user ? torg.removeTitle(name) : torg.leaveTitle(tenantName)}
            </DialogTitle>
            <DialogDescription>{user ? torg.removeHelp : torg.leaveHelp}</DialogDescription>
          </DialogHeader>
          {plan.isPending ? (
            <PanelSkeleton />
          ) : plan.isError ? (
            <ErrorState
              error={plan.error}
              message={plan.error instanceof ApiError ? plan.error.message : torg.planFailed}
              onRetry={() => void plan.refetch()}
            />
          ) : (
            p && (
              <div className="flex flex-col gap-3 text-sm" data-slot="take-out-plan">
                {p.recycle.length > 0 && (
                  <section className="grid gap-1" data-slot="plan-recycle">
                    <h4 className="font-medium">{torg.recycle}</h4>
                    <ul className="grid gap-0.5">
                      {p.recycle.map((r) => (
                        <li key={r.space.id} className="break-words">
                          {r.space.name}
                        </li>
                      ))}
                    </ul>
                    <p className="text-xs text-muted-foreground">{torg.recycleDays(p.recycleDays)}</p>
                  </section>
                )}
                {p.transfer.length > 0 && (
                  <section className="grid gap-1" data-slot="plan-transfer">
                    <h4 className="font-medium">{torg.transfer}</h4>
                    <ul className="grid gap-0.5">
                      {p.transfer.map((t) => (
                        <li key={t.space.id} className="break-words">
                          {t.space.name} {torg.transferTo(t.to.username, torg.whys[t.why] ?? t.why)}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                {p.leave.length > 0 && (
                  <section className="grid gap-1" data-slot="plan-leave">
                    <h4 className="font-medium">{torg.leaves}</h4>
                    <ul className="grid gap-0.5">
                      {p.leave.map((l) => (
                        <li key={l.space.id} className="break-words">
                          {l.space.name}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                {p.openedByLink.count > 0 && <Opened plan={p} self={user === null} />}
                <p>{torg.revoke(p.revoke.tokens, p.revoke.grants, p.revoke.groups)}</p>
                {!user && p.onlyWayIn && (
                  <p role="alert" className="break-words text-destructive" data-slot="only-way-in">
                    {torg.onlyWayIn(tenantName)}
                  </p>
                )}
                {needs.length > 0 && (
                  <section className="grid gap-3" data-slot="plan-heir">
                    <p role="alert" className="text-destructive">
                      {torg.needsHeir(user === null, needs.length)}
                    </p>
                    {needs.map((n) => (
                      <HeirPicker
                        key={n.id}
                        space={n}
                        exclude={user ?? ''}
                        suggested={n.suggested}
                        value={heirOf(n)}
                        onChange={(v) => setHeirs((h) => ({ ...h, [n.id]: v }))}
                      />
                    ))}
                  </section>
                )}
                <Reveal open={!!blocked}>
                  <ul role="alert" className="grid gap-1 text-destructive" data-slot="blockers">
                    {p.blockers.map((b) => (
                      <li key={b.reason}>{torg.blockers[b.reason] ?? b.message ?? b.reason}</li>
                    ))}
                  </ul>
                </Reveal>
              </div>
            )
          )}
          <Reveal open={!!error}>
            <FormMessage>{error}</FormMessage>
          </Reveal>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {torg.cancel}
            </Button>
            <Button type="submit" variant="destructive" disabled={!ready || act.isPending}>
              {act.isPending && <Spinner />}
              {act.isPending ? torg.working : user ? torg.confirmRemove : torg.confirmLeave}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// The pages of the organization the person opened by a link: they may still have the links.
function Opened({ plan, self }: { plan: MembershipRemovalPlan; self: boolean }) {
  const { count, pages } = plan.openedByLink
  const words = tps.openedByLink
  return (
    <section className="grid min-w-0 gap-1" data-slot="plan-opened">
      <h4 className="font-medium">{words.title(self, count)}</h4>
      <ul className="grid max-h-32 gap-0.5 overflow-y-auto">
        {pages.map((x) => (
          <li key={`${x.space}/${x.page}`} className="truncate" title={x.title}>
            {x.title || words.hidden} <span className="text-muted-foreground">· {x.spaceName}</span>
          </li>
        ))}
        {count > pages.length && <li className="text-muted-foreground">{words.more(count - pages.length)}</li>}
      </ul>
      <p className="text-xs text-muted-foreground">{words.text(self)}</p>
    </section>
  )
}

// Chooses who takes over one space: searched among the people of the space's organization (the space's own search).
function HeirPicker({
  space,
  exclude,
  suggested,
  value,
  onChange,
}: {
  space: { id: string; name: string }
  // The person going: they cannot be their own heir.
  exclude: string
  // The plan's suggestion (the earliest editor who may take it over), chosen until another is.
  suggested: { id: string; username: string } | null
  value: string
  onChange: (id: string) => void
}) {
  const [term, setTerm] = useState('')
  // Who was chosen stays in the list when a new search no longer finds them; the suggestion is the first chosen.
  const [chosen, setChosen] = useState<PersonRef | null>(
    suggested ? { id: suggested.id, username: suggested.username, name: suggested.username } : null,
  )
  const found = usePeopleSearch(useDebounced(term.trim(), 250), true, { space: space.id })
  const matches = (found.data?.people ?? []).filter((x) => x.id !== exclude)
  const people = chosen && !matches.some((x) => x.id === chosen.id) ? [chosen, ...matches] : matches
  const label = torg.heirFor(space.name)
  return (
    <div className="grid gap-1.5" data-slot="heir-picker">
      <Label className="break-words">{label}</Label>
      <Input
        type="search"
        data-ghost-text=""
        value={term}
        onChange={(e) => setTerm(e.target.value)}
        placeholder={torg.heirSearch}
        aria-label={`${label}: ${torg.heirSearch}`}
        autoComplete="off"
        spellCheck={false}
      />
      <NativeSelect
        aria-label={label}
        value={value}
        onChange={(e) => {
          setChosen(people.find((x) => x.id === e.target.value) ?? null)
          onChange(e.target.value)
        }}
      >
        <option value="">{torg.heirChoose}</option>
        {people.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name === x.username ? x.username : `${x.name} (${x.username})`}
          </option>
        ))}
      </NativeSelect>
      {term.trim().length >= 2 && !found.isFetching && matches.length === 0 && (
        <p className="text-xs text-muted-foreground">{torg.heirNone}</p>
      )}
    </div>
  )
}
