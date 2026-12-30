// The rows of a link that the Share dialog of a page and the one of a space have alike: its end date and replacing it,
// the way to who opened it, and that list, a step of its own.

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import type { usePageOpeners } from '@/api/pageSharing'
import type { PageOpener } from '@/api/types'
import { ErrorState } from '@/components/common'
import { Avatar } from '@/components/people/Avatar'
import { Button } from '@/components/ui/button'
import { DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Reveal, Rows } from '@/components/ui/motion'
import { ScrollDown } from '@/components/ui/scroll-down'
import { Skeleton } from '@/components/ui/skeleton'
import { shortDate } from '@/lib/time'
import { tps } from '@/i18n/pageSharing'
import { ChoiceMenu } from './GeneralSelect'

export const ended = (ends: string | null) => ends !== null && Date.parse(ends) <= Date.now()

export function OpenedRow({ opened, onClick }: { opened: number; onClick: () => void }) {
  return (
    <button
      type="button"
      data-return="page-opened"
      onClick={onClick}
      className="flex min-h-9 w-full min-w-0 touch-hit-y items-center gap-2 rounded-lg text-left text-sm outline-none transition-colors duration-fast hover:bg-muted/70 focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <span className="min-w-0 flex-1 break-words">{opened > 0 ? tps.opened(opened) : tps.openedNone}</span>
      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
    </button>
  )
}

// The end of the chosen day where the person is.
const endOfDay = (d: Date) =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59).toISOString().replace(/\.\d{3}Z$/, 'Z')
const inDays = (n: number) => {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return endOfDay(d)
}
const dayValue = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export function LinkRows({
  ends,
  canChange,
  canRenew,
  busy,
  onEnds,
  onRenew,
}: {
  ends: string | null
  // May set the end; `canRenew`: may replace the link, and take its end away.
  canChange: boolean
  canRenew: boolean
  busy: boolean
  onEnds: (ends: string | null) => void
  onRenew: () => void
}) {
  const [picking, setPicking] = useState(false)
  const [day, setDay] = useState('')
  const date = ends === null ? '' : shortDate(new Date(ends))
  const words = ends === null ? tps.endsNever : ended(ends) ? tps.endedOn(date) : tps.endsOn(date)
  // The date typed was the last change asked for: its button shows the wait.
  const [byDate, setByDate] = useState(false)
  const set = () => {
    setByDate(true)
    const [y, m, d] = day.split('-').map(Number)
    if (!y || !m || !d) return
    setPicking(false)
    onEnds(endOfDay(new Date(y, m - 1, d)))
  }
  const past = day !== '' && day < dayValue(new Date())
  return (
    <section className="grid min-w-0 gap-2" aria-labelledby="share-link-title">
      <h3 id="share-link-title" className="text-sm font-medium">
        {tps.link}
      </h3>
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {canChange ? (
          <div className="min-w-0 flex-1 basis-48">
            <ChoiceMenu
              slot="page-ends"
              label={tps.ends}
              value={ends === null ? 'never' : ''}
              text={words}
              textClass={ended(ends) ? 'text-destructive' : ''}
              choices={[
                // An administrator who is not a member can only bring the end forward.
                ...(canRenew ? [{ value: 'never', name: tps.endsNever }] : []),
                { value: '7', name: tps.ends7 },
                { value: '30', name: tps.ends30 },
                { value: 'pick', name: tps.endsPick },
              ]}
              busy={busy}
              spin={false}
              align="start"
              onChange={(c) => {
                setPicking(c === 'pick')
                setByDate(false)
                if (c === 'never') onEnds(null)
                else if (c === '7') onEnds(inDays(7))
                else if (c === '30') onEnds(inDays(30))
              }}
            />
          </div>
        ) : (
          <p className="min-w-0 flex-1 text-sm break-words">{words}</p>
        )}
        {canRenew && (
          <Button type="button" data-return="page-renew" variant="outline" disabled={busy} onClick={onRenew}>
            {tps.renew}
          </Button>
        )}
      </div>
      <Reveal open={picking}>
        <form
          className="flex min-w-0 flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            if (!past) set()
          }}
        >
          <Input
            type="date"
            aria-label={tps.endDate}
            aria-invalid={past || undefined}
            className="min-w-0 flex-1 basis-40"
            min={dayValue(new Date())}
            value={day}
            onChange={(e) => setDay(e.target.value)}
          />
          <Button type="submit" variant="outline" busy={busy && byDate && tps.set} disabled={busy || !day || past}>
            {tps.set}
          </Button>
          <Reveal open={past} className="basis-full">
            <p role="alert" className="text-xs text-destructive">
              {tps.endPast}
            </p>
          </Reveal>
        </form>
      </Reveal>
    </section>
  )
}

export function Opened({
  list,
  unblocks,
  onBlock,
  onUnblock,
  onAdd,
  named,
  onBack,
  notice,
}: {
  list: ReturnType<typeof usePageOpeners>
  unblocks: boolean
  onBlock: (p: PageOpener) => void
  onUnblock: (p: PageOpener) => void
  // Adds one of them by name; undefined where that cannot be done. `named`: who is there by name.
  onAdd?: (p: PageOpener) => void
  named: ReadonlySet<string>
  onBack: () => void
  notice: ReactNode
}) {
  const people = list.data?.pages.flatMap((p) => p.people) ?? []
  const back = useRef<HTMLButtonElement>(null)
  useEffect(() => back.current?.focus(), [])
  return (
    <div className="flex min-w-0 flex-col gap-4">
      <DialogHeader>
        <DialogTitle className="pr-8 leading-snug break-words">{tps.openedTitle}</DialogTitle>
      </DialogHeader>
      {list.isPending ? (
        <div className="pb-late grid gap-2">
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      ) : list.isError && !list.data ? (
        <ErrorState error={list.error} message={tps.openedFailed} onRetry={() => void list.refetch()} />
      ) : people.length === 0 && !list.hasNextPage ? (
        <p className="text-sm text-muted-foreground">{tps.openedEmpty}</p>
      ) : (
        <ScrollDown className="max-h-[min(20rem,45dvh)] min-w-0 overflow-x-hidden overscroll-contain">
          <Rows as="ul" className="flex flex-col gap-px">
            {people.map((p) => (
              <li key={p.id} className="flex min-h-12 min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
                <Avatar id={p.id} name={p.name} username={p.username} size={32} />
                <span className="min-w-0 flex-1 basis-32">
                  <span className="block truncate text-sm/5 font-medium">{p.name}</span>
                  <span className="block truncate text-xs/4 text-muted-foreground">
                    {p.blocked && `${tps.blocked} · `}
                    {tps.openedOn(shortDate(new Date(p.at)))}
                  </span>
                </span>
                {p.blocked ? (
                  unblocks && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      aria-label={tps.unblockNamed(p.name)}
                      onClick={() => onUnblock(p)}
                    >
                      {tps.unblock}
                    </Button>
                  )
                ) : (
                  <span className="flex shrink-0 items-center gap-1">
                    {onAdd && !named.has(p.id) && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={tps.addNamed(p.name)}
                        onClick={() => onAdd(p)}
                      >
                        {tps.addAs}
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      aria-label={tps.blockNamed(p.name)}
                      onClick={() => onBlock(p)}
                    >
                      {tps.block}
                    </Button>
                  </span>
                )}
              </li>
            ))}
          </Rows>
          {list.hasNextPage && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              busy={list.isFetchingNextPage}
              onClick={() => void list.fetchNextPage()}
            >
              {tps.showMore}
            </Button>
          )}
        </ScrollDown>
      )}
      {notice}
      <div className="dialog-foot">
        <Button ref={back} type="button" variant="outline" onClick={onBack}>
          {tps.back}
        </Button>
      </div>
    </div>
  )
}
