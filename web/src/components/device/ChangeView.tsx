import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { ArrowLeft } from 'lucide-react'
import { ErrorState, Spinner } from '@/components/common'
import { Button, buttonVariants } from '@/components/ui/button'
import { DialogBody, DialogFooter, DialogHeader } from '@/components/ui/dialog'
import { Arrive } from '@/components/ui/motion'
import { scrollFadeDownClass, useScrollFadeDown } from '@/components/ui/scroll-fade'
import type { VersionContent } from '@/diff'
import { t } from '@/i18n'
import { tk } from '@/i18n/kept'
import { API_BASE, fileUrl } from '@/api/client'
import { formatBytes } from '@/lib/bytes'
import { chunk } from '@/lib/chunk'
import type { ItemSide } from '@/lib/deviceCopies'
import { addressOnDevice } from '@/lib/fileAddress'
import { extOf, PICTURE_TYPES } from '@/lib/fileTypes'
import { touchHit } from '@/lib/touch'
import { spaceUrls } from '@/lib/urls'
import { cn } from '@/lib/utils'
import { isClosedKind } from './reasons'
import { versionsOf, type Change, type Versions } from './changeVersions'

const ChangeText = chunk(() => import('./ChangeText'))

// Both texts together, in letters: to compare more than this, and to draw it, takes a phone many seconds in which nothing
// else moves.
const MOST = 400_000

type State = Versions | 'loading' | 'failed' | 'gone'

// What one change is: the last version the server is known to have had, compared with the one on this device. It stands
// in the window its list is in (WithChange). Looking at it changes nothing.
export function ChangeView({
  change,
  onBack,
  back,
  onLeave,
}: {
  change: Change
  onBack: () => void
  // What the way back is called.
  back: string
  // Before the page is opened. Without it that is not offered.
  onLeave?: () => void
}) {
  const [state, setState] = useState<State>('loading')
  const [error, setError] = useState<unknown>()
  const [turn, setTurn] = useState(0)
  useEffect(() => {
    const stop = new AbortController()
    versionsOf(change, stop.signal).then(
      (v) => !stop.signal.aborted && setState(v ?? 'gone'),
      (e: unknown) => {
        if (stop.signal.aborted) return
        setError(e)
        setState('failed')
      },
    )
    return () => stop.abort()
  }, [change, turn])
  const start = useRef<HTMLButtonElement>(null)
  useEffect(() => start.current?.focus({ preventScroll: true }), [])
  const body = useRef<HTMLDivElement>(null)
  useScrollFadeDown(body)
  const [bar, setBar] = useState<HTMLElement | null>(null)

  const words = tk.diff
  const v = typeof state === 'string' ? null : state
  // A text of this window is always of a page; a file that is none has no id.
  const isPage = !change.item || !!change.item.page || !change.item.path
  const page = change.item?.page ?? (change.text?.ref ? decodeURIComponent(change.text.ref.split('/')[2] ?? '') : '')
  const about = v ? aboutOf(v, isPage) : ''
  // Also when what is different cannot be shown.
  // (One that cannot be read here does not open either.)
  const kind = (v ?? change.item)?.kind
  const opens = isPage && !!page && !!onLeave && state !== 'loading' && kind !== 'deleted' && !isClosedKind(kind)
  return (
    <>
      <DialogHeader className="pr-9" data-slot="change-head">
        <div className="flex min-w-0 items-center gap-1.5">
          <Button
            ref={start}
            type="button"
            variant="ghost"
            size="icon-sm"
            className={cn('-my-1.5 -ml-1.5 shrink-0 pointer-coarse:-my-2.5', touchHit)}
            onClick={onBack}
            aria-label={back}
            title={back}
          >
            <ArrowLeft />
          </Button>
          {/* (The window keeps its name, which is the title of what this stands in the place of.) */}
          <h2 className="-my-1 truncate py-1 font-heading text-base leading-none font-medium">
            {change.name || t.editor.untitled}
          </h2>
        </div>
        {about && <p className="text-sm text-muted-foreground">{about}</p>}
      </DialogHeader>
      <DialogBody ref={body} className={cn('shrink! grid-cols-[minmax(0,1fr)]', scrollFadeDownClass)}>
        <Arrive
          waiting={
            state === 'loading' && (
              <p role="status" data-slot="change-loading" className="flex items-center gap-2 text-muted-foreground">
                <Spinner />
                {words.loading}
              </p>
            )
          }
        >
          {state === 'gone' && <p>{words.gone}</p>}
          {state === 'failed' && (
            <ErrorState
              error={error}
              message={words.failed}
              onRetry={() => {
                setState('loading')
                setTurn((n) => n + 1)
              }}
            />
          )}
          {v && <Place v={v} isPage={isPage} />}
          {v && (isPage ? <Text change={change} v={v} bar={bar} /> : <File space={change.space} v={v} />)}
        </Arrive>
      </DialogBody>
      <DialogFooter className="flex items-center not-has-[a,button]:hidden">
        <div ref={setBar} className="flex min-w-0 grow items-center gap-1" />
        {opens && (
          <Link
            to={spaceUrls(change.space).page(page)}
            onClick={onLeave}
            className={cn('ml-2', buttonVariants({ variant: 'outline', size: 'sm' }), touchHit)}
          >
            {words.open}
          </Link>
        )}
      </DialogFooter>
    </>
  )
}

// What the two sides are, in a line under the name; nothing where they are not shown.
function aboutOf(v: Versions, isPage: boolean): string {
  const { server, device } = v
  if (!isPage) return device && server ? '' : tk.list.kinds[device ? 'new' : 'deleted']
  if (whyNot(v)) return ''
  if (!device) return tk.diff.isDeleted
  if (v.serverUnknown) return tk.diff.serverUnknown
  if (!server) return tk.diff.isNew
  return server.why === 'missing' ? tk.diff.serverMissing : ''
}

const movedOf = ({ server, device }: Versions) => !!server?.path && !!device?.path && server.path !== device.path
const folderOf = (path = '') => path.slice(0, Math.max(0, path.lastIndexOf('/')))

const FACTS = 'grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 rounded-lg border bg-muted/30 p-3 text-sm'
const Fact = ({ name, children }: { name: string; children: string }) => (
  <div className="contents">
    <dt className="text-muted-foreground">{name}</dt>
    <dd className="[overflow-wrap:anywhere]">{children}</dd>
  </div>
)

// Where it was and where it is, when that is what changed.
function Place({ v, isPage }: { v: Versions; isPage: boolean }) {
  if (!movedOf(v)) return null
  const shown = (path: string) => {
    const at = isPage ? path.replace(/\.md$/i, '') : path
    return (at.includes('/') ? at : `${tk.diff.top}/${at}`).split('/').join(' / ')
  }
  return (
    <dl data-slot="change-place" className={FACTS}>
      <Fact name={tk.diff.was}>{shown(v.server!.path!)}</Fact>
      <Fact name={tk.diff.now}>{shown(v.device!.path!)}</Fact>
    </dl>
  )
}

const WHY = { too_large: 'tooLarge', not_text: 'notText' } as const
// Why the text cannot be shown; '' when it can. (A version of the server that is not here leaves the other to show.)
function whyNot({ kind, server, device }: Versions): string {
  if (kind === 'newer') return tk.diff.newer
  if (kind === 'deleted' && (!server || server.why === 'missing')) return tk.diff.deletedUnknown
  const why = device?.why ?? (device && server?.why === 'missing' ? undefined : server?.why)
  if (why) return tk.diff[WHY[why as keyof typeof WHY] ?? 'unreadable']
  if (device?.body === undefined && server?.body === undefined) return tk.diff.unreadable
  return (server?.body?.length ?? 0) + (device?.body?.length ?? 0) > MOST ? tk.diff.tooLarge : ''
}
const contentOf = (s: ItemSide | undefined): VersionContent | null =>
  s?.body === undefined ? null : { meta: s.meta ?? {}, body: s.body }

function Text({ change, v, bar }: { change: Change; v: Versions; bar: HTMLElement | null }) {
  const { server, device } = v
  const [older, newer] = useMemo(() => {
    const [was, now] = [contentOf(server), contentOf(device)]
    // Nothing to compare it with, or all of it is new or gone: it is shown as it is.
    if (!was || !now || v.serverUnknown) return [now ?? was, now ?? was]
    return [was, now]
  }, [v, server, device])
  const why = whyNot(v)
  if (why) return <p>{why}</p>
  if (v.raw)
    return <pre className="font-mono text-xs/5 [overflow-wrap:anywhere] whitespace-pre-wrap">{newer!.body}</pre>
  return (
    <ChangeText
      space={change.space}
      folder={folderOf(device?.path ?? server?.path)}
      older={older}
      newer={newer}
      moved={movedOf(v)}
      onDevice={!!change.item}
      bar={bar}
      waiting={
        <p role="status" className="flex items-center gap-2 text-muted-foreground">
          <Spinner />
          {tk.diff.loading}
        </p>
      }
    />
  )
}

// A file that is no page: its name and how large it is, and a picture itself.
function File({ space, v: { server, device } }: { space: string; v: Versions }) {
  const [broken, setBroken] = useState(false)
  const path = device?.path ?? server?.path ?? ''
  const sizes = [server?.size, device?.size].filter((n) => n !== undefined).map(formatBytes)
  // (One that was deleted here is only on the server.)
  const url = device ? addressOnDevice(fileUrl(space, path)) : fileUrl(space, path).replace(/^\/device\/api/, API_BASE)
  return (
    <>
      <dl className={FACTS}>
        <Fact name={tk.diff.file}>{path.slice(path.lastIndexOf('/') + 1)}</Fact>
        {sizes.length > 0 && <Fact name={tk.diff.size}>{[...new Set(sizes)].join(' → ')}</Fact>}
      </dl>
      {!broken && PICTURE_TYPES.includes(extOf(path)) && (
        <img
          src={url}
          alt=""
          onError={() => setBroken(true)}
          className="max-h-[60dvh] max-w-full justify-self-center rounded-lg object-contain"
        />
      )}
    </>
  )
}
