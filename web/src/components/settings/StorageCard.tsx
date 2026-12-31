// Where a space is stored, in one card: the place, a move or a connection on its way with how far it is, why one failed,
// and trouble with the sync. What changes any of it is in dialogs: the place (ChangePlace), the repository it follows
// (ManageRemote) and the attachments (AssetsSection).

import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import {
  useAssetsRemote,
  useEffectiveStorageMode,
  useMoveStorage,
  useRemote,
  useRetryConnect,
  useSession,
} from '@/api/hooks'
import { jobActive, useKnownConnect, useSpaceMove } from '@/api/manage'
import type { Job, Remote, SpaceInfo, StorageMode } from '@/api/types'
import { ErrorState } from '@/components/common'
import { useRefusal } from '@/components/layout/useSpaceState'
import { PanelSkeleton } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Reveal, Swap } from '@/components/ui/motion'
import { ProgressBar } from '@/components/ui/progress-bar'
import { t } from '@/i18n'
import { tm } from '@/i18n/moves'
import { can as may } from '@/lib/access'
import { attachmentsStay, type StayingFiles } from '@/lib/attachmentPlace'
import { dayText } from '@/lib/dayText'
import { CARD_EDGE } from '@/lib/density'
import { dropKept } from '@/lib/kept'
import { moveError } from '@/lib/moveError'
import { PLACE_ICON } from '@/lib/placeIcons'
import { relativeTime } from '@/lib/time'
import { AssetsRow, assetsApart } from './AssetsSection'
import { ChangePlace, PlaceTile, type ChangeStage } from './ChangePlace'
import { connectForm, type TypedToken } from './ConnectForm'
import { useConnectedWord, useDismissed, useShownConnect, useTakesLong, whyNotConnected } from './ConnectStatus'
import { moveStuck, useJobView, usePassed, whyMoveEnded, type JobView } from './jobView'
import { ManageRemote } from './ManageRemote'
import { RemoteTrouble } from './RemoteTrouble'
import { SettingsSection } from './SettingsParts'
import { choicesFrom, destinationOf, modeOf, rememberMove, repositoryOf } from './storagePlaces'
import { StartAgainDialog } from './StartAgainDialog'

export function StorageCard({ current }: { current: SpaceInfo }) {
  const remote = useRemote(current.id)
  return (
    <SettingsSection title={tm.card.title} id="storage-title">
      {remote.isPending ? (
        <PanelSkeleton />
      ) : remote.isError ? (
        <ErrorState
          error={remote.error}
          message={t.fmt.labeled(t.remote.loadFailed, remote.error.message)}
          onRetry={() => void remote.refetch()}
        />
      ) : (
        <Stored current={current} remote={remote.data} />
      )}
    </SettingsSection>
  )
}

// A move that is done is told for this long.
const TOLD_MS = 24 * 3600_000

function Stored({ current, remote }: { current: SpaceInfo; remote: Remote | null }) {
  const space = current.id
  const from = modeOf(remote)
  const effective = useEffectiveStorageMode().data ?? null
  const me = useSession().data?.user
  const mayMove = !current.personal && (current.role === 'owner' || may(me, 'tenant.spaces.manage'))
  const assets = useAssetsRemote(space, remote !== null)

  // What is on its way, and how it ended.
  const latest = useSpaceMove(space)
  const { job: connect } = useShownConnect(space)
  const known = useKnownConnect(space)
  const move = latest.data?.job
  const moving = jobActive(move)
  const connecting = !moving && jobActive(connect ?? undefined)
  const active = moving || connecting
  const [moveSeen, dismissMove] = useDismissed('move', space)
  const [connectSeen, dismissConnect] = useDismissed('connect', space)
  // When the page was opened: what was done long before is no news.
  const [opened] = useState(() => Date.now())

  // The cooldown binds an owner; an administrator who moves for others has none.
  const free = usePassed(latest.data?.retryAt)
  const again = current.role === 'owner' && !free ? dayText(latest.data!.retryAt!) : ''
  const choices = choicesFrom({
    from,
    places: effective?.places ?? null,
    mayMove,
    wait: again && tm.change.wait(again),
    assetsApart: assetsApart(assets.data),
    level: effective?.level,
  })
  const changeable = choices.some((c) => !c.idle)

  // The dialogs. One of the two is open at most, and none while something is on its way: the card tells of that.
  const [dialog, setDialog] = useState<'change' | 'manage' | null>(null)
  const [stage, setStage] = useState<ChangeStage>('list')
  const [editing, setEditing] = useState(false)
  if (active && dialog) setDialog(null)
  if (dialog === 'manage' && !remote) setDialog(null)
  if (active && stage !== 'list' && stage !== 'own') setStage('list')
  // A space whose repository belongs to its place has none of its own to edit any more.
  if (from !== 'own' && editing) setEditing(false)
  // The form is for a space that follows nothing: it goes when the space was connected without an answer to it.
  if (from !== 'server' && stage === 'own') {
    setStage('list')
    if (dialog === 'change') setDialog(null)
  }
  useEffect(() => {
    if (from === 'tenant' || from === 'site') dropKept(`${connectForm(space)}edit:`)
  }, [from, space])
  const card = useRef<HTMLDivElement>(null)
  const opener = useRef<HTMLButtonElement | null>(null)
  // The button that opened the dialog, or the card when that button is gone.
  const back = () => (opener.current?.isConnected ? opener.current : (card.current ?? true))
  const openDialog = (which: 'change' | 'manage', by: HTMLButtonElement) => {
    opener.current = by
    setError('')
    setStay(null)
    if (which === 'change' && stage !== 'own') setStage('list')
    setDialog(which)
  }

  // Connecting. The job whose retry asked for the token again: the form for it stays as it is, with what was typed and
  // what the server said, until a connection is under way or made.
  const [tokenFor, setTokenFor] = useState<Job | null>(null)
  const [typed, setTyped] = useState<TypedToken | null>(null)
  // The job that had failed when the server refused what the form sent: the form says why, so that one is not told as
  // well. Any other is.
  const [told, setTold] = useState<string | null>(null)
  if (connecting && tokenFor) setTokenFor(null)
  // The token is not held once it has served.
  if (typed && (connecting || (remote && typed.form === `${connectForm(space)}new:`))) setTyped(null)
  const onRefused = () => {
    const now = known()
    setTold(now && !jobActive(now) ? now.id : null)
  }
  const onDone = () => {
    setTokenFor(null)
    setEditing(false)
    setStage('list')
    setDialog(null)
  }
  useConnectedWord(connect, () => dropKept(connectForm(space)))
  const toForm = (by: HTMLButtonElement) => {
    if (remote) setEditing(true)
    else setStage('own')
    openForm(by)
  }
  const openForm = (by: HTMLButtonElement) => {
    opener.current = by
    setDialog(remote ? 'manage' : 'change')
  }

  // Moving.
  const start = useMoveStorage(space)
  const [error, setError] = useRefusal()
  // What was refused is told by what is under way, and is no longer true once that has ended.
  if (error && active) setError('')
  // A move that waits for the person's word about the attachments that stay on the server.
  const [stay, setStay] = useState<(StayingFiles & { to: StorageMode }) | null>(null)
  const go = (to: StorageMode) => {
    setError('')
    start.mutate(
      { mode: to, ...(stay?.to === to ? { attachments: 'stay' as const } : {}) },
      {
        onSuccess: (r) => {
          if ('job' in r) rememberMove(space, r.job.id, to)
        },
        onError: (e) => {
          const asked = attachmentsStay(e)
          if (!asked) return setError(moveError(e))
          // Also one that was tried again from the card: the question is in the dialog.
          setStay({ ...asked, to })
          setStage(to)
          setDialog('change')
        },
      },
    )
  }

  // What the card tells: the later one of the two, when both ended.
  const newer = (a: Job, b: Job | null | undefined) => !b || a.created >= b.created
  const moveFailed =
    !!move &&
    !moving &&
    move.state !== 'done' &&
    !moveSeen(move) &&
    !connecting &&
    !(connect?.state === 'done' && !newer(move, connect))
  const connectFailed =
    !!connect &&
    !active &&
    !moveFailed &&
    connect.state !== 'done' &&
    connect.id !== told &&
    from !== 'tenant' &&
    from !== 'site' &&
    !connectSeen(connect) &&
    !(move?.state === 'done' && !newer(connect, move))
  const failed = moveFailed ? move : connectFailed ? connect : null
  const to = move && (moving || moveFailed) ? destinationOf(space, move, from, effective) : null

  const repository = remote && from === 'own' ? repositoryOf(remote.url) : null
  const here = repository ? tm.card.stillAt(repository.name) : tm.card.still(tm.to[from])

  const view = useJobView(moving ? move : connecting ? connect : null)
  const long = useTakesLong(connecting ? connect : null)
  // A queued one that never ran has nothing to measure yet.
  const measured = (moving || (connecting && long)) && (view.share !== null || view.amount !== '')

  const title = moving
    ? to
      ? tm.card.movingTo(tm.to[to])
      : tm.card.moving
    : connecting
      ? connect?.address
        ? tm.card.connectingTo(repositoryOf(connect.address).name)
        : tm.card.connecting
      : moveFailed
        ? to
          ? tm.card.moveFailedTo(tm.to[to])
          : tm.card.moveFailed
        : connectFailed
          ? tm.card.connectFailed
          : (repository?.name ?? tm.places[from])
  const line = active ? view.line : failed ? (moveStuck(failed) ? '' : here) : quietLine()
  function quietLine(): string {
    const wait = changeable ? '' : again
    // A move cannot end at a repository of one's own: that was connected since.
    if (move?.state === 'done' && from !== 'own' && (wait || opened - Date.parse(move.updated) < TOLD_MS))
      return wait ? tm.card.movedUntil(dayText(move.updated), wait) : tm.card.moved(dayText(move.updated))
    const synced = remote?.lastSync ? tm.card.synced(relativeTime(remote.lastSync)) : tm.card.now[from]
    return [repository?.host, synced, wait && tm.card.until(wait)].filter(Boolean).join(' · ')
  }
  const Icon = failed ? AlertTriangle : PLACE_ICON[(moving && to) || (connecting ? 'own' : from)]
  const kind = moving ? 'moving' : connecting ? 'connecting' : failed ? 'failed' : 'place'
  const buttons = kind === 'place' ? (remote ? 1 : 0) + (changeable ? 1 : 0) : 0

  return (
    <>
      <div
        ref={card}
        tabIndex={-1}
        role="group"
        aria-labelledby="storage-place"
        data-slot="storage-card"
        data-kind={kind}
        className={`@container flex min-w-0 flex-col gap-3 rounded-xl border p-4 outline-none ${CARD_EDGE}`}
      >
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <Swap
            on={`${kind} ${title}`}
            className={buttons > 1 ? 'min-w-[min(12rem,100%)] flex-1' : 'min-w-[min(6rem,100%)] flex-1'}
          >
            <span className="flex min-w-0 items-center gap-3">
              <PlaceTile>
                <Icon />
              </PlaceTile>
              <span className="min-w-0 flex-1">
                <span
                  id="storage-place"
                  className="block text-sm font-medium [overflow-wrap:anywhere]"
                  data-slot="storage-title"
                >
                  {title}
                </span>
                {line && (
                  <span
                    className="block text-xs text-pretty break-words text-muted-foreground"
                    data-slot="storage-line"
                  >
                    {line}
                  </span>
                )}
              </span>
            </span>
          </Swap>
          {buttons > 0 && (
            <div className="pb-fade flex max-w-full shrink-0 flex-wrap gap-2">
              {remote && (
                <Button type="button" variant="outline" onClick={(e) => openDialog('manage', e.currentTarget)}>
                  {tm.card.manage}
                </Button>
              )}
              {changeable && (
                <Button type="button" variant="outline" onClick={(e) => openDialog('change', e.currentTarget)}>
                  {tm.card.change}
                </Button>
              )}
            </div>
          )}
        </div>
        {/* Said once for each step, and not each time a number changes. */}
        <p className="sr-only" role="status" data-slot="storage-said">
          {active ? [title, measured && view.step, measured && view.doing].filter(Boolean).join(' · ') : ''}
        </p>
        <Reveal open={measured}>
          {measured && (
            <Progress
              view={view}
              job={(moving ? move : connect)!}
              slot={moving ? 'move-progress' : 'connect-progress'}
            />
          )}
        </Reveal>
        <Reveal open={!!failed}>
          {failed &&
            (moveFailed ? (
              <MoveFailed
                key={failed.id}
                job={failed}
                busy={start.isPending}
                error={error}
                onRetry={
                  moveStuck(failed) || !mayMove
                    ? undefined
                    : (by) => {
                        if (!to) return openDialog('change', by)
                        opener.current = by
                        go(to)
                      }
                }
                onClose={() => {
                  dismissMove(failed)
                  setError('')
                  card.current?.focus()
                }}
              />
            ) : (
              <ConnectFailed
                key={failed.id}
                space={space}
                job={failed}
                tokenNeeded={tokenFor?.id === failed.id}
                onTokenNeeded={(by) => {
                  setTokenFor(failed)
                  toForm(by)
                }}
                onAgain={remote || choices.some((c) => c.mode === 'own') ? toForm : undefined}
                onClose={() => {
                  dismissConnect(failed)
                  setTokenFor(null)
                  dropKept(`${connectForm(space)}token:`)
                  card.current?.focus()
                }}
              />
            ))}
        </Reveal>
        <Reveal open={kind === 'place' && !!remote && remote.state !== 'ok'}>
          {remote && remote.state !== 'ok' && <RemoteTrouble space={space} remote={remote} />}
        </Reveal>
      </div>
      <AssetsRow space={space} held={moving ? tm.connect.moving : connecting ? tm.connect.busy : ''} />
      <ChangePlace
        space={space}
        from={from}
        choices={choices}
        open={dialog === 'change'}
        onOpenChange={(open) => setDialog(open ? 'change' : null)}
        finalFocus={back}
        stage={stage}
        setStage={(next) => {
          setError('')
          setStay(null)
          setStage(next)
        }}
        cooldownHours={current.role === 'owner' ? (effective?.cooldownHours ?? 0) : 0}
        moving={start.isPending}
        error={error}
        stay={stay && stay.to === stage ? stay : null}
        onMove={go}
        tokenFor={tokenFor}
        typed={typed}
        onTyped={setTyped}
        onRefused={onRefused}
        onDone={onDone}
      />
      <Manage remote={remote}>
        {(shown) => (
          <ManageRemote
            space={space}
            remote={shown}
            open={dialog === 'manage' && remote !== null}
            onOpenChange={(open) => setDialog(open ? 'manage' : null)}
            finalFocus={back}
            editing={editing}
            setEditing={(next) => {
              setEditing(next)
              if (!next) setTokenFor(null)
            }}
            tokenFor={tokenFor}
            typed={typed}
            onTyped={setTyped}
            onRefused={onRefused}
            onDone={onDone}
          />
        )}
      </Manage>
    </>
  )
}

// The dialog closes over the repository it was about when that has been disconnected.
function Manage({ remote, children }: { remote: Remote | null; children: (shown: Remote) => React.ReactNode }) {
  const [shown, setShown] = useState(remote)
  if (remote && remote !== shown) setShown(remote)
  return shown && children(shown)
}

function Progress({ view, job, slot }: { view: JobView; job: Job; slot: string }) {
  return (
    <div className="grid min-w-0 gap-1.5" data-slot={slot} data-job={job.id} data-state={job.state}>
      {view.share !== null && (
        <ProgressBar
          done={job.done}
          total={job.total}
          share={view.share}
          label={job.kind === 'remote.connect' ? tm.card.connectProgress : tm.card.moveProgress}
        />
      )}
      <p className="flex min-w-0 flex-wrap justify-between gap-x-4 text-xs text-muted-foreground tabular-nums">
        <span className="min-w-0 break-words">{view.amount}</span>
        <span className="shrink-0">{view.step}</span>
      </p>
    </div>
  )
}

function MoveFailed({
  job,
  busy,
  error,
  onRetry,
  onClose,
}: {
  job: Job
  busy: boolean
  // Why trying again was refused.
  error: string
  // Not after an end that only an administrator can go on from.
  onRetry?: (by: HTMLButtonElement) => void
  onClose: () => void
}) {
  return (
    <div className="grid min-w-0 gap-3 text-sm" data-slot="move-ended" data-state={job.state}>
      <p role="alert" className="break-words text-destructive" data-slot="failure-reason">
        {error || whyMoveEnded(job)}
      </p>
      <div className="flex flex-wrap gap-2">
        {onRetry && (
          <Button type="button" busy={busy && tm.card.retrying} onClick={(e) => onRetry(e.currentTarget)}>
            <RefreshCw aria-hidden="true" />
            {tm.card.retry}
          </Button>
        )}
        <Button type="button" variant="outline" disabled={busy} onClick={onClose}>
          {tm.card.close}
        </Button>
      </div>
    </div>
  )
}

function ConnectFailed({
  space,
  job,
  tokenNeeded,
  onTokenNeeded,
  onAgain,
  onClose,
}: {
  space: string
  job: Job
  // The token is gone, so trying again means entering it in the form.
  tokenNeeded: boolean
  onTokenNeeded: (by: HTMLButtonElement) => void
  // To the form, with what was typed.
  onAgain?: (by: HTMLButtonElement) => void
  onClose: () => void
}) {
  const me = useSession().data?.user?.id
  const retry = useRetryConnect(space)
  const mine = job.madeBy.id === me
  const [asking, setAsking] = useState(false)
  const startOver = useRef<HTMLButtonElement>(null)
  const again = (by: HTMLButtonElement | null, startAgain?: boolean) =>
    retry.mutate(startAgain, {
      onSuccess: (r) => {
        if (!('job' in r)) toast.success(t.remote.connected)
      },
      onError: (e) => {
        if (e instanceof ApiError && e.code === 'credential_needed') onTokenNeeded(by ?? startOver.current!)
      },
    })
  // A retry that ran and failed has a job of its own, which says why. While the job is still this one, the retry did not
  // begin, and the reason is told here.
  const code = retry.error instanceof ApiError ? retry.error.code : ''
  const refusal =
    !retry.error || code === 'credential_needed'
      ? ''
      : code === 'unavailable'
        ? tm.connect.notReached
        : retry.error.message
  return (
    <div className="grid min-w-0 gap-3 text-sm" data-slot="connect-failed" data-code={job.code}>
      <div role="alert" className="grid min-w-0 gap-1">
        <p className="break-words text-destructive" data-slot="failure-reason">
          {refusal || (tokenNeeded ? tm.connect.tokenTitle : whyNotConnected(job))}
        </p>
        {job.retryable && !mine && (
          <p className="break-words text-muted-foreground">{tm.connect.startedBy(job.madeBy.username)}</p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {job.retryable && mine ? (
          tokenNeeded ? (
            <Button type="button" onClick={(e) => onTokenNeeded(e.currentTarget)}>
              {tm.connect.enterToken}
            </Button>
          ) : (
            <Button type="button" busy={retry.isPending && tm.card.retrying} onClick={(e) => again(e.currentTarget)}>
              <RefreshCw aria-hidden="true" />
              {tm.card.retry}
            </Button>
          )
        ) : (
          onAgain && (
            <Button type="button" onClick={(e) => onAgain(e.currentTarget)}>
              {tm.connect.again}
            </Button>
          )
        )}
        {job.startAgain && mine && !tokenNeeded && (
          <Button
            ref={startOver}
            type="button"
            variant="outline"
            disabled={retry.isPending}
            onClick={() => setAsking(true)}
          >
            {t.remote.startAgain}
          </Button>
        )}
        <Button type="button" variant="outline" disabled={retry.isPending} onClick={onClose}>
          {tm.card.close}
        </Button>
      </div>
      <StartAgainDialog open={asking} onOpenChange={setAsking} onConfirm={() => again(null, true)} />
    </div>
  )
}
