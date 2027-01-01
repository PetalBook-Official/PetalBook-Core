import { useRef, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import {
  Archive,
  ChevronRight,
  CircleAlert,
  CirclePause,
  Cloud,
  CloudOff,
  Link2,
  Paperclip,
  RefreshCw,
  Undo2,
  Unlink,
} from 'lucide-react'
import { ApiError } from '@/api/client'
import {
  useActiveSpace,
  useAssetsRemote,
  useConnectAssets,
  useDisconnectAssets,
  useMoveAssets,
  useMoveAssetsBack,
  useRemote,
  useRemovedAttachments,
} from '@/api/hooks'
import { useBucketAllowed } from '@/api/siteBucket'
import type { AssetMove, AssetsRemote, RemoteState, ConnectRemoteInput } from '@/api/types'
import { Field, FormMessage } from '@/components/auth/Field'
import { ErrorState } from '@/components/common'
import { PanelSkeleton } from '@/components/skeletons'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useRefusal } from '@/components/layout/useSpaceState'
import { formatBytes } from '@/lib/bytes'
import { momentText } from '@/lib/time'
import { t } from '@/i18n'
import { ts } from '@/i18n/storage'
import { tor } from '@/i18n/ownRepo'
import { AnotherRepository, MissingFiles } from './AssetsOtherRepository'
import { RemovedDialog } from '@/components/checks/AttachmentCleanup'
import { placeOf } from '@/lib/attachmentPlace'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { ProgressBar } from '@/components/ui/progress-bar'
import { dropKept, useKept } from '@/lib/kept'
import { moveReason, usePassed, withFile } from './jobView'
import { CARD_EDGE } from '@/lib/density'
import { Reveal, Swap, useOpening } from '@/components/ui/motion'

const STATE_ICON: Record<RemoteState, typeof Cloud> = {
  ok: Cloud,
  offline: CloudOff,
  rewritten: CirclePause,
  error: CircleAlert,
}

// A space that keeps its attachments inside its own repository and is bigger than this (on the server, MB of 1024 KB)
// gets a reminder to move them out.
export const LARGE_SPACE_BYTES = 500 * 1024 * 1024

const underWay = (v: AssetsRemote | null | undefined) => v?.move?.state === 'copying' || v?.move?.state === 'switching'

// Whether the attachments are somewhere else than in the space's own repository, and not on their way back only.
export const assetsApart = (v: AssetsRemote | null | undefined): boolean => {
  if (!v) return false
  const back = v.move?.direction === 'back' && v.move.state === 'done'
  return !back && (v.provider === 'bucket' || (!!v.move && (v.move.direction === 'back' || v.move.state === 'done')))
}

// Where the attachments of a space are (docs/api.md, "Server storage"), as one row under the place of the space, with the
// progress of a move of them; pressed, it opens what can be done: a second repository or the site's bucket for the files
// of assets/, and the way there and back. Where nothing can be done, the row only names the place. `held`: why nothing of
// it can be changed now.
export function AssetsRow({ space, held }: { space: string; held: string }) {
  const a = ts.assets
  const remote = useRemote(space)
  const { spaces } = useActiveSpace()
  const storage = spaces.find((s) => s.id === space)?.storage
  // A space with no remote keeps its attachments in the space, so neither a repository nor the bucket is offered for it.
  const followed = remote.data !== null && remote.data !== undefined
  // Somewhere this page does not know: nothing of it is changed here, and nothing is asked. On the server's disk they can
  // go to a repository once the space has a remote of its own; the bucket takes none from there.
  const kept = placeOf(storage?.assets)
  const onDisk = kept === 'disk'
  const apart = kept === 'other' || (onDisk && !followed)
  const changeable = followed && !apart
  const offered = useBucketAllowed(changeable && !onDisk)
  const assets = useAssetsRemote(space, changeable)
  const v = changeable ? assets.data : null
  const [open, setOpen] = useState(false)
  // Held here, so that it is there again when the dialog was closed by accident; gone with the page.
  const [token, setToken] = useState('')
  // What was last sent towards another repository, held in the same way.
  const [sent, setSent] = useState<ConnectRemoteInput | null>(null)
  const row = useRef<HTMLButtonElement>(null)
  const inBucket = v?.provider === 'bucket'
  const size = storage?.bytes ?? 0
  const moving = underWay(v)
  const large =
    followed && storage?.assets === 'space' && size >= LARGE_SPACE_BYTES && !inBucket && !moving && v !== undefined
  const failed = v?.move?.state === 'failed'
  const trouble = v && v.state !== 'ok' ? a.state[v.state] : ''
  const label = failed ? (v?.move?.direction === 'back' ? a.statesBack.failed : a.states.failed) : ''
  const value = apart
    ? a.where[kept]
    : followed && assets.isPending
      ? onDisk
        ? a.where.disk
        : ''
      : followed && assets.isError
        ? a.unread
        : moving
          ? a.moving
          : label ||
            trouble ||
            (v
              ? inBucket
                ? a.where.bucket
                : onDisk
                  ? a.where.disk
                  : assetsApart(v) || !v.move
                    ? a.where.repository
                    : a.where.space
              : onDisk
                ? a.where.disk
                : a.where.space)
  const bad = failed || !!trouble || (changeable && assets.isError)
  const told = (
    <>
      <Paperclip aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
      <span className="shrink-0">{a.title}</span>
      <Swap
        on={value}
        className={`ml-auto min-w-0 text-right break-words ${bad ? 'text-destructive' : 'text-muted-foreground'}`}
      >
        {value}
      </Swap>
    </>
  )
  return (
    <div className="min-w-0" data-slot="assets-row">
      {apart ? (
        <div className="flex min-h-11 w-full min-w-0 items-center gap-3 px-4 py-2 text-sm">
          {told}
          {/* The room of the arrow, so that the value stands where those of the rows around it do. */}
          <span aria-hidden="true" className="size-4 shrink-0" />
        </div>
      ) : (
        <button
          ref={row}
          type="button"
          aria-haspopup="dialog"
          className="pb-press flex min-h-11 w-full min-w-0 items-center gap-3 rounded-lg px-4 py-2 text-left text-sm outline-none hover:bg-muted/70 focus-visible:ring-3 focus-visible:ring-ring/50 active:bg-muted"
          onClick={() => setOpen(true)}
        >
          {told}
          <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        </button>
      )}
      <Reveal open={moving}>
        {moving && v?.move && (
          <div className="px-4 pt-1 pb-2">
            <Progress move={v.move} bucket={inBucket} />
          </div>
        )}
      </Reveal>
      <Reveal open={large}>
        {large && (
          <p className="px-4 pb-2 text-xs text-muted-foreground" data-slot="assets-hint">
            {a.large.hint(formatBytes(size))}
          </p>
        )}
      </Reveal>
      {(onDisk || kept === 'bucket') && <RemovedRow bytes={storage?.removedBytes ?? 0} />}
      <ResponsiveDialog open={open} onOpenChange={setOpen} title={a.title} finalFocus={() => row.current ?? true}>
        <div className="flex min-w-0 flex-col gap-3 py-1" data-slot="assets-dialog">
          <Reveal open={!!held}>
            <p className="text-sm text-muted-foreground" data-slot="assets-held">
              {held}
            </p>
          </Reveal>
          <fieldset className="contents" disabled={!!held}>
            {!followed ? (
              <p className="text-sm text-muted-foreground">{a.onServer}</p>
            ) : assets.isPending ? (
              <PanelSkeleton />
            ) : assets.isError ? (
              <ErrorState
                error={assets.error}
                message={t.fmt.labeled(a.connectFailed, assets.error.message)}
                onRetry={() => void assets.refetch()}
              />
            ) : (
              <AssetsBody
                space={space}
                v={assets.data}
                onDisk={onDisk}
                offered={offered}
                large={large ? size : null}
                token={token}
                setToken={setToken}
                sent={sent}
                setSent={setSent}
              />
            )}
          </fieldset>
        </div>
      </ResponsiveDialog>
    </div>
  )
}

// What a cleanup took away and can still be put back (30 days): apart from what the space holds, as it is not counted.
// `bytes` is what the space's own answer says of them, so that the row is there before the list is.
function RemovedRow({ bytes }: { bytes: number }) {
  const a = ts.assets
  const removed = useRemovedAttachments(true)
  const [open, setOpen] = useState(false)
  const items = removed.data ?? []
  const some = removed.data ? items.length > 0 : bytes > 0
  return (
    <>
      <Reveal open={some}>
        {some && (
          <button
            type="button"
            aria-haspopup="dialog"
            data-slot="assets-removed"
            className="pb-press flex min-h-11 w-full min-w-0 items-center gap-3 rounded-lg px-4 py-2 text-left text-sm outline-none hover:bg-muted/70 focus-visible:ring-3 focus-visible:ring-ring/50 active:bg-muted"
            onClick={() => setOpen(true)}
          >
            <Undo2 aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1">
              <span className="block break-words">{a.removed}</span>
              <span className="block text-xs text-muted-foreground">{a.notCounted}</span>
            </span>
            <span className="max-w-[45%] text-right break-words text-muted-foreground">
              {removed.data
                ? a.removedSize(items.length, formatBytes(items.reduce((n, i) => n + i.bytes, 0)))
                : formatBytes(bytes)}
            </span>
            <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          </button>
        )}
      </Reveal>
      <RemovedDialog open={open} onOpenChange={setOpen} />
    </>
  )
}

// What the space does with its attachments: not connected, in the bucket or in a repository of their own.
function AssetsBody({
  space,
  v,
  onDisk,
  offered,
  large,
  token,
  setToken,
  sent,
  setSent,
}: {
  space: string
  v: AssetsRemote | null
  onDisk: boolean
  offered: boolean
  // The size of a space that is large enough to be told to move its attachments out.
  large: number | null
  token: string
  setToken: (token: string) => void
  sent: ConnectRemoteInput | null
  setSent: (input: ConnectRemoteInput) => void
}) {
  // The space was made at a storage target: it stays at what it has there.
  const credential = useRemote(space).data?.credential
  const bound = credential?.type === 'connection' && (credential.via === 'tenant' || credential.via === 'site')
  const a = ts.assets
  const inBucket = v?.provider === 'bucket'
  const body = useOpening<HTMLDivElement>(v === null ? 'none' : inBucket ? 'bucket' : 'connected')
  return (
    <div ref={body} className="flex flex-col gap-3">
      {v === null ? (
        <>
          {large !== null && <LargeNotice size={large} how={offered ? 'toEither' : 'toConnect'} />}
          <p className="text-sm text-muted-foreground">{onDisk ? a.introDisk : a.intro}</p>
          <ConnectAssets space={space} token={token} setToken={setToken} />
          {offered && <BucketOffer space={space} />}
          {/* What was missed by a move stays listed after the repository is let go. */}
          <MissingFiles space={space} />
        </>
      ) : inBucket ? (
        <InBucket space={space} v={v} />
      ) : (
        <>
          {large !== null && <LargeNotice size={large} how="toRepository" />}
          <Connected space={space} v={v} onDisk={onDisk} />
          <MissingFiles space={space} />
          {!underWay(v) && (
            <AnotherRepository
              space={space}
              v={v}
              bound={bound}
              last={sent}
              onSent={setSent}
              // Only while nothing has been moved into it, or all has come back.
              leading={
                (!v.move || (v.move.direction === 'back' && v.move.state === 'done')) && <Disconnect space={space} />
              }
            />
          )}
        </>
      )}
    </div>
  )
}

// The space is large and keeps its attachments itself: they all sit on the server's disk while it is in use, which a
// repository or the bucket would not ask of it. The way out is just below.
function LargeNotice({ size, how }: { size: number; how: 'toRepository' | 'toEither' | 'toConnect' }) {
  const l = ts.assets.large
  return (
    <div
      role="note"
      data-slot="assets-large"
      className={`grid gap-1 rounded-lg border border-amber-500/50 bg-amber-500/10 p-3 text-sm ${CARD_EDGE}`}
    >
      <p>{l.body(formatBytes(size))}</p>
      <p className="text-muted-foreground">{l[how]}</p>
    </div>
  )
}

// The site has a bucket and the settings let this space use it: the way in.
function BucketOffer({ space }: { space: string }) {
  const b = ts.assets.bucket
  return (
    <div className={`grid gap-2 rounded-lg border p-3 ${CARD_EDGE}`} data-slot="bucket-offer">
      <h3 className="text-sm font-medium">{b.move}</h3>
      <p className="text-xs text-muted-foreground">{b.moveHelp}</p>
      <MoveToBucketButton space={space} running={false} failed={false} />
    </div>
  )
}

// The space keeps its attachments in the site's bucket: where they are, the move under way or done, and the way back.
function InBucket({ space, v }: { space: string; v: AssetsRemote }) {
  const a = ts.assets
  const b = a.bucket
  const moving = v.move?.state === 'copying' || v.move?.state === 'switching'
  const back = v.move?.direction === 'back'
  const movedBack = back && v.move?.state === 'done'
  const movedIn = v.move?.direction === 'in' && v.move.state === 'done'
  const failed = v.move?.state === 'failed'
  return (
    <div className="flex flex-col gap-4" data-slot="in-bucket">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={v.state === 'ok' ? 'secondary' : 'outline'} className="gap-1">
          <Archive className="size-3.5" aria-hidden />
          {b.badge}
        </Badge>
      </div>
      <p className="text-sm text-muted-foreground">{b.help}</p>
      <Reveal open={v.state !== 'ok'}>
        <p className="text-sm text-muted-foreground">{v.error || b.offline}</p>
      </Reveal>
      <div className={`flex flex-col gap-2 rounded-lg border p-3 ${CARD_EDGE}`}>
        <h3 className="text-sm font-medium">
          {movedBack || (v.move?.direction === 'in' && !movedIn) ? b.move : b.back}
        </h3>
        <p className="text-xs text-muted-foreground">
          {movedBack ? b.backDone : v.move?.direction === 'in' && !movedIn ? b.moveHelp : b.backHelp}
        </p>
        {v.move && !movedIn && !movedBack && <Progress move={v.move} bucket />}
        <Reveal open={failed}>{v.move?.state === 'failed' && <MoveFailed move={v.move} />}</Reveal>
        {movedBack && <MoveToBucketButton space={space} running={false} failed={false} />}
        {v.move?.direction === 'in' && !movedIn && (
          <MoveToBucketButton space={space} running={moving} failed={failed} />
        )}
        {(!v.move || movedIn || (back && !movedBack)) && (
          <MoveBackButton space={space} running={moving} failed={failed} bucket />
        )}
      </div>
    </div>
  )
}

function ConnectAssets({
  space,
  token,
  setToken,
}: {
  space: string
  token: string
  setToken: (token: string) => void
}) {
  const connect = useConnectAssets(space)
  const a = ts.assets
  const form = `assets:${space}:`
  const [url, setUrl] = useKept(`${form}url`, '')
  const [error, setError] = useRefusal()
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (connect.isPending) return
    if (url.trim() === '') return setError(t.remote.urlRequired)
    setError('')
    try {
      await connect.mutateAsync({ url: url.trim(), credential: { type: 'token', ...(token ? { token } : {}) } })
      setToken('')
      dropKept(form)
      toast.success(a.connected)
    } catch (err) {
      setError(t.fmt.labeled(a.connectFailed, err instanceof Error ? err.message : ''))
    }
  }
  return (
    <form className="flex max-w-xl flex-col gap-3" onSubmit={(e) => void submit(e)} noValidate>
      <Field
        label={a.address}
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        placeholder="https://github.com/owner/notes-assets.git"
        autoComplete="off"
        spellCheck={false}
      />
      <Field
        label={a.token}
        type="password"
        value={token}
        onChange={(e) => setToken(e.target.value)}
        autoComplete="off"
      />
      <Reveal open={!!error}>
        <FormMessage>{error}</FormMessage>
      </Reveal>
      <div>
        <Button type="submit" busy={connect.isPending && a.connecting}>
          <Link2 aria-hidden="true" />
          {a.connect}
        </Button>
      </div>
    </form>
  )
}

function Connected({ space, v, onDisk }: { space: string; v: AssetsRemote; onDisk: boolean }) {
  const a = ts.assets
  const Icon = STATE_ICON[v.state]
  const moving = v.move?.state === 'copying' || v.move?.state === 'switching'
  const back = v.move?.direction === 'back'
  // A move to another repository, under way or stopped: the files are in this one until it ends.
  const across = v.move?.direction === 'across' && v.move.state !== 'done' ? v.move : null
  // The attachments are in the attachment repository for good once a move in is done; after a move back the space
  // keeps them itself and the repository can be let go.
  const movedIn = (v.move?.direction === 'in' || v.move?.direction === 'across') && v.move.state === 'done'
  const movedBack = back && v.move?.state === 'done'
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={v.state === 'ok' ? 'secondary' : 'outline'} className="gap-1">
          <Icon className="size-3.5" aria-hidden />
          {a.state[v.state]}
        </Badge>
        <span className="min-w-0 break-all font-mono text-xs">{v.url}</span>
      </div>
      <Reveal open={v.state !== 'ok'}>
        <p className="text-sm text-muted-foreground">{v.error || a.offlineBody}</p>
      </Reveal>
      <Reveal open={v.state === 'offline'}>
        <p className="text-xs text-muted-foreground">{a.offlineBody}</p>
      </Reveal>

      {across ? (
        <div className={`flex flex-col gap-2 rounded-lg border p-3 ${CARD_EDGE}`} data-slot="assets-across">
          <h3 className="text-sm font-medium">
            {across.state === 'failed' ? tor.assets.another : tor.assets.changingTitle}
          </h3>
          {across.state === 'failed' ? (
            <>
              <p className="text-xs text-muted-foreground">{tor.assets.stopped}</p>
              <MoveFailed move={across} />
            </>
          ) : (
            <Progress move={across} />
          )}
        </div>
      ) : (
        <div className={`flex flex-col gap-2 rounded-lg border p-3 ${CARD_EDGE}`}>
          <h3 className="text-sm font-medium">{movedIn || back ? a.moveBack : a.move}</h3>
          <p className="text-xs text-muted-foreground">
            {movedBack
              ? a.moveBackDone
              : movedIn || back
                ? a.moveBackHelp
                : v.move?.state === 'done'
                  ? a.states.done
                  : onDisk
                    ? a.moveHelpDisk
                    : a.moveHelp}
          </p>
          {!v.move && !onDisk && <p className="text-xs text-muted-foreground">{a.keepsOld}</p>}
          {v.move && v.move.state !== 'done' && <Progress move={v.move} />}
          <Reveal open={v.move?.state === 'failed'}>
            {v.move?.state === 'failed' && <MoveFailed move={v.move} />}
          </Reveal>
          {!v.move && <MoveButton space={space} running={false} failed={false} />}
          {v.move?.direction === 'in' && v.move.state !== 'done' && (
            <MoveButton space={space} running={moving} failed={v.move.state === 'failed'} />
          )}
          {(movedIn || (back && !movedBack)) && (
            <MoveBackButton space={space} running={moving} failed={v.move?.state === 'failed'} />
          )}
        </div>
      )}
    </div>
  )
}

// Letting the repository go, with its question.
function Disconnect({ space }: { space: string }) {
  const a = ts.assets
  const disconnect = useDisconnectAssets(space)
  const [confirm, setConfirm] = useState(false)
  const doDisconnect = async () => {
    try {
      await disconnect.mutateAsync()
      toast.success(a.disconnected)
    } catch (e) {
      toast.error(t.fmt.labeled(a.disconnectFailed, e instanceof Error ? e.message : ''))
    }
    setConfirm(false)
  }
  return (
    <>
      <Button variant="outline" onClick={() => setConfirm(true)}>
        <Unlink aria-hidden="true" />
        {a.disconnect}
      </Button>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{a.disconnectTitle}</AlertDialogTitle>
            <AlertDialogDescription>{a.disconnectHelp}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.remote.disconnectCancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              busy={disconnect.isPending && a.disconnect}
              onClick={() => void doDisconnect()}
            >
              {a.disconnect}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

function Progress({ move, bucket = false }: { move: AssetMove; bucket?: boolean }) {
  const a = ts.assets
  const words = bucket ? a.bucket : a
  const soon = usePassed(move.notBefore)
  const label =
    move.waiting && move.notBefore
      ? soon
        ? a.waitingSoon
        : a.waiting(momentText(move.notBefore))
      : (move.direction === 'back' ? words.statesBack : words.states)[move.state]
  const share = move.bytes > 0 ? move.bytesDone / move.bytes : move.files > 0 ? move.filesDone / move.files : 0
  return (
    <div className="grid min-w-0 gap-1.5 pb-fade" data-slot="assets-progress">
      <ProgressBar
        done={move.bytes > 0 ? move.bytesDone : move.filesDone}
        total={move.bytes > 0 ? move.bytes : move.files}
        share={Math.min(1, share)}
        label={a.progressLabel}
        className="h-1.5"
      />
      <p className="flex min-w-0 flex-wrap justify-between gap-x-4 text-xs text-muted-foreground tabular-nums">
        <span>{label}</span>
        <span>
          {move.bytes > 0
            ? `${formatBytes(move.bytesDone)} / ${formatBytes(move.bytes)}`
            : a.progress(move.filesDone, move.files)}
        </span>
      </p>
    </div>
  )
}

// Why a move of the attachments failed. Which attachment differs, or has a name of its own, only the server's sentence
// says.
function MoveFailed({ move }: { move: NonNullable<AssetsRemote['move']> }) {
  return (
    <div className="grid gap-1">
      <FormMessage>{withFile(moveReason(move.code), move.attachment)}</FormMessage>
      {move.code === 'attachments_differ' && move.error && (
        <p className="text-xs break-words text-muted-foreground">{move.error}</p>
      )}
    </div>
  )
}

// Why a move of the attachments was refused. Their cooldown is counted apart from that of the space, so it is told of
// them (docs/api.md, "Cooldown").
function moveProblem(e: unknown): string {
  if (e instanceof ApiError && e.code === 'move_cooldown') {
    const at = (e.body as { retryAt?: unknown } | undefined)?.retryAt
    if (typeof at === 'string' && momentText(at)) return ts.assets.cooldown(momentText(at))
  }
  return e instanceof Error ? e.message : ''
}

function MoveButton({ space, running, failed }: { space: string; running: boolean; failed: boolean }) {
  const move = useMoveAssets(space)
  const a = ts.assets
  const start = async () => {
    try {
      const r = await move.mutateAsync(undefined)
      if (!r.move) toast(a.moveNothing)
      else toast(a.moveStarted)
    } catch (e) {
      toast.error(t.fmt.labeled(a.moveFailed, moveProblem(e)))
    }
  }
  return (
    <div>
      <Button
        variant="outline"
        busy={(running || move.isPending) && (failed ? a.retry : a.moveStart)}
        onClick={() => void start()}
      >
        <RefreshCw aria-hidden="true" />
        {failed ? a.retry : a.moveStart}
      </Button>
    </div>
  )
}

// Moving the attachments into the site's bucket: confirmed first, as the new attachments go there from then on. A move that
// stopped is tried again with no question.
function MoveToBucketButton({ space, running, failed }: { space: string; running: boolean; failed: boolean }) {
  const move = useMoveAssets(space)
  const b = ts.assets.bucket
  const [confirm, setConfirm] = useState(false)
  const start = async () => {
    setConfirm(false)
    try {
      const r = await move.mutateAsync('bucket')
      toast(r.move ? b.moveStarted : b.moveNothing)
    } catch (e) {
      toast.error(t.fmt.labeled(b.moveFailed, moveProblem(e)))
    }
  }
  const busy = running || move.isPending
  return (
    <div>
      <Button
        variant="outline"
        busy={busy && (failed ? ts.assets.retry : b.moveStart)}
        onClick={() => (failed ? void start() : setConfirm(true))}
      >
        <RefreshCw aria-hidden="true" />
        {failed ? ts.assets.retry : b.moveStart}
      </Button>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{b.moveTitle}</AlertDialogTitle>
            <AlertDialogDescription>{b.moveConfirmHelp}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{ts.assets.moveBackCancel}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void start()}>{b.moveStart}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

// Moving the attachments back to the server, or from the bucket into the space: confirmed first, as they take room there.
function MoveBackButton({
  space,
  running,
  failed,
  bucket = false,
}: {
  space: string
  running: boolean
  failed: boolean
  bucket?: boolean
}) {
  const move = useMoveAssetsBack(space)
  const a = ts.assets
  const [confirm, setConfirm] = useState(false)
  const start = async () => {
    setConfirm(false)
    try {
      const r = await move.mutateAsync()
      if (!r.move) toast(a.moveBackNothing)
      else toast(a.moveBackStarted)
    } catch (e) {
      toast.error(t.fmt.labeled(a.moveBackFailed, moveProblem(e)))
    }
  }
  const busy = running || move.isPending
  return (
    <div>
      <Button
        variant="outline"
        busy={busy && (failed ? a.retry : a.moveBackStart)}
        onClick={() => (failed ? void start() : setConfirm(true))}
      >
        <Undo2 aria-hidden="true" />
        {failed ? a.retry : a.moveBackStart}
      </Button>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{bucket ? a.bucket.backTitle : a.moveBackTitle}</AlertDialogTitle>
            <AlertDialogDescription>{bucket ? a.bucket.backConfirmHelp : a.moveBackConfirmHelp}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{a.moveBackCancel}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void start()}>{a.moveBackStart}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
