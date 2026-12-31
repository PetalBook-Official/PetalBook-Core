// The dialog that changes where a space is stored: the places it may go to, then either a word before it is moved, or
// connecting a repository of the person's own.

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useConnecting } from '@/api/hooks'
import type { Job, StorageMode } from '@/api/types'
import { FormMessage, FormNotice } from '@/components/auth/Field'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Reveal, Steps } from '@/components/ui/motion'
import { tm } from '@/i18n/moves'
import { tsg } from '@/i18n/setup'
import type { StayingFiles } from '@/lib/attachmentPlace'
import { formatBytes } from '@/lib/bytes'
import { PLACE_ICON } from '@/lib/placeIcons'
import { ConnectForm, type TypedToken } from './ConnectForm'
import type { Choice } from './storagePlaces'

// `list`: the places. A place: the word before the move there, or, for one's own repository, the form.
export type ChangeStage = 'list' | StorageMode

export function ChangePlace({
  space,
  from,
  choices,
  open,
  onOpenChange,
  finalFocus,
  stage,
  setStage,
  cooldownHours,
  moving,
  error,
  stay,
  onMove,
  tokenFor,
  typed,
  onTyped,
  onRefused,
  onDone,
}: {
  space: string
  from: StorageMode
  choices: Choice[]
  open: boolean
  onOpenChange: (open: boolean) => void
  finalFocus: () => HTMLElement | true
  stage: ChangeStage
  setStage: (stage: ChangeStage) => void
  // How long the person has to wait after a move, which is said before one begins; 0 when there is no wait, or when it is
  // not known.
  cooldownHours: number
  // A move is being asked for.
  moving: boolean
  // Why it was refused.
  error: string
  // The server has asked whether the attachments may stay with it.
  stay: StayingFiles | null
  onMove: (to: StorageMode) => void
  tokenFor: Job | null
  typed: TypedToken | null
  onTyped: (typed: TypedToken | null) => void
  onRefused: () => void
  onDone: () => void
}) {
  const connecting = useConnecting(space)
  const busy = connecting || moving
  const body = useRef<HTMLDivElement>(null)
  // The plain form of one's own repository has its button in the foot.
  const [plain, setPlain] = useState(false)
  const [foot, setFoot] = useState<HTMLDivElement | null>(null)
  // From step to step focus goes along: to the way back, and back to the place that was looked at.
  const was = useRef(stage)
  useEffect(() => {
    const before = was.current
    was.current = stage
    if (!open || before === stage) return
    const to = stage === 'list' ? `[data-place="${before}"]` : '[data-back]'
    body.current?.parentElement?.parentElement?.querySelector<HTMLElement>(to)?.focus({ preventScroll: true })
  }, [stage, open])
  const place = stage !== 'list' && stage !== 'own' ? stage : null
  return (
    <ResponsiveDialog
      open={open}
      // What the server answers has a place to be said.
      busy={busy}
      onOpenChange={(next) => (next || !busy) && onOpenChange(next)}
      title={stage === 'own' ? tsg.remote.title : place ? tm.change.moveTo(tm.to[place]) : tm.change.title}
      finalFocus={finalFocus}
      fade
      footRef={stage === 'own' && plain ? setFoot : undefined}
      footer={
        place && (
          <>
            <Button type="button" variant="outline" data-back="" disabled={moving} onClick={() => setStage('list')}>
              {tm.change.back}
            </Button>
            <Button type="button" busy={moving && tm.change.starting} onClick={() => onMove(place)}>
              {stay ? tm.stay.moveConfirm : tm.change.start}
            </Button>
          </>
        )
      }
    >
      <div ref={body}>
        <Steps step={stage} depth={stage === 'list' ? 0 : 1} className="flex min-w-0 flex-col gap-4 py-1">
          {stage === 'list' ? (
            <ul key="list" className="-mx-2 flex flex-col gap-1" data-slot="change-places">
              {choices.map((c) => (
                <li key={c.mode}>
                  <PlaceRow choice={c} onChoose={() => setStage(c.mode)} />
                </li>
              ))}
            </ul>
          ) : place ? (
            <div key={place} className="flex min-w-0 flex-col gap-2 text-sm" data-slot="change-confirm">
              <p>{tm.change.keeps[from]}</p>
              <Reveal open={!!stay}>
                {stay && (
                  <div data-slot="attachments-stay">
                    <FormMessage tone="info">
                      {tm.stay.move(tm.to[place], stay.files, formatBytes(stay.bytes))}
                    </FormMessage>
                  </div>
                )}
              </Reveal>
              {cooldownHours > 0 && <p className="text-muted-foreground">{tm.change.cooldown(cooldownHours)}</p>}
              <FormNotice stale={moving}>{error}</FormNotice>
            </div>
          ) : (
            <div key="own" className="flex min-w-0 flex-col gap-2" data-slot="change-own">
              {tokenFor && <FormMessage tone="info">{tm.connect.tokenBody}</FormMessage>}
              <ConnectForm
                key={tokenFor?.id ?? 'form'}
                space={space}
                existing={null}
                tokenFor={tokenFor}
                typed={typed}
                onTyped={onTyped}
                onRefused={onRefused}
                onDone={onDone}
                foot={foot}
                onPlain={setPlain}
                lead={
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    data-back=""
                    disabled={connecting}
                    onClick={() => setStage('list')}
                  >
                    <ChevronLeft aria-hidden="true" />
                    {tm.change.back}
                  </Button>
                }
              />
            </div>
          )}
        </Steps>
      </div>
    </ResponsiveDialog>
  )
}

export function PlaceTile({ children }: { children: ReactNode }) {
  return (
    <span
      aria-hidden="true"
      className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted [&_svg]:size-5"
    >
      {children}
    </span>
  )
}

function PlaceRow({ choice, onChoose }: { choice: Choice; onChoose: () => void }) {
  const Icon = PLACE_ICON[choice.mode]
  const words = (
    <>
      <PlaceTile>
        <Icon />
      </PlaceTile>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm font-medium">
          <span className="min-w-0 break-words">{tm.places[choice.mode]}</span>
          {choice.recommended && <Badge variant="secondary">{tm.change.recommended}</Badge>}
        </span>
        <span className="block text-xs break-words text-muted-foreground">
          {choice.why ?? tm.change.places[choice.mode]}
        </span>
      </span>
    </>
  )
  const row = 'flex min-h-14 w-full items-center gap-3 rounded-lg px-2 py-2 text-left'
  if (choice.why)
    return (
      <div className={`${row} [&>span:first-child]:opacity-50`} data-place={choice.mode} data-held="">
        {words}
      </div>
    )
  return (
    <button
      type="button"
      data-place={choice.mode}
      className={`${row} pb-press outline-none hover:bg-muted/70 focus-visible:ring-3 focus-visible:ring-ring/50 active:bg-muted`}
      onClick={onChoose}
    >
      {words}
      <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
    </button>
  )
}
