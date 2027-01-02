// What can be done about an attachment repository besides moving in and out (docs/api.md, "Another attachment
// repository" and GET/DELETE .../assets/missing): moving to another one, and the files the server has no copy of.

import { useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { useConnectAssets, useMissingAssets, useRemoveMissingAssets } from '@/api/hooks'
import type { AssetsRemote, ConnectAssetsInput } from '@/api/types'
import { FormMessage } from '@/components/auth/Field'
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
import { Button } from '@/components/ui/button'
import { Reveal } from '@/components/ui/motion'
import { ScrollDown } from '@/components/ui/scroll-down'
import { formatBytes } from '@/lib/bytes'
import { CARD_EDGE } from '@/lib/density'
import { tor } from '@/i18n/ownRepo'
import { AssetsRepositoryFields, useAssetsRepository } from './AssetsRepositoryFields'

// What is asked before the new repository is taken without the files nothing has a copy of.
interface Ask {
  input: ConnectAssetsInput
  title: string
  words: string
  // What becomes of the files; not said when the server has a copy of every one.
  keeps: string
}

// The server says no more of a refusal of this kind than its sentence does: the ones this page can meet are told in
// its own words, any other as the server wrote it, without the words the client has for every conflict.
const REFUSALS = [
  ['has files', 'notEmpty'],
  ['being moved', 'beingMoved'],
  ['has not ended', 'notEnded'],
] as const
const saidBy = (e: unknown) => (e instanceof ApiError ? `${e.serverMessage ?? ''} ${e.message}` : '')
function reason(e: unknown): string {
  const known = e instanceof ApiError && e.code === 'conflict' && REFUSALS.find(([words]) => saidBy(e).includes(words))
  if (known) return tor.assets[known[1]]
  const said = e instanceof ApiError && e.code === 'conflict' ? (e.serverMessage ?? e.message) : undefined
  return `${tor.assets.changeFailed}: ${said ?? (e instanceof Error ? e.message : '')}`
}

// The way to another repository, in one row with whatever else can be done with this one (`leading`). `last` is what
// was sent before: a move that stopped is tried again with it, for the server does not say where it was to go. A space
// made at a storage target (`bound`) keeps the repository it has, and is offered no other.
export function AnotherRepository({
  space,
  v,
  last,
  onSent,
  leading,
  bound,
  token,
  setToken,
}: {
  space: string
  v: AssetsRemote
  last: ConnectAssetsInput | null
  onSent: (input: ConnectAssetsInput) => void
  leading: ReactNode
  bound: boolean
  token: string
  setToken: (token: string) => void
}) {
  const a = tor.assets
  const connect = useConnectAssets(space)
  const [open, setOpen] = useState(false)
  const form = `assets:${space}:another:`
  const f = useAssetsRepository({ space, form, token, current: v })
  const [error, setError] = useState('')
  const [files, setFiles] = useState<string[]>([])
  const [ask, setAsk] = useState<Ask | null>(null)
  // What was sent before, while the rule still takes it.
  const again = last && (!f.named || ('sync' in last && last.sync.provider === f.platform?.id)) ? last : null
  const stopped = v.move?.direction === 'across' && v.move.state === 'failed'

  // `startAgain` is only ever sent from the question below, right after the person said yes to it.
  const send = async (input: ConnectAssetsInput) => {
    setError('')
    setFiles([])
    try {
      const now = await connect.mutateAsync(input)
      setAsk(null)
      setOpen(false)
      f.reset()
      setToken('')
      const moving = now.move?.direction === 'across' && ['copying', 'switching'].includes(now.move.state)
      toast.success(moving ? a.changed : now.url === v.url ? a.saved : a.switched)
    } catch (e) {
      const body = (e instanceof ApiError ? e.body : undefined) as
        { files?: unknown; bytes?: number | null; replaced?: boolean } | undefined
      if (e instanceof ApiError && e.code === 'attachments_unreachable' && !input.startAgain) {
        const count = typeof body?.files === 'number' ? body.files : null
        const again = { ...input, startAgain: true }
        const size = typeof body?.bytes === 'number' ? formatBytes(body.bytes) : ''
        // Another repository is at the old one's address. Only files the server knows of are counted, so it is never
        // said here that it has a copy of every one.
        const words = body?.replaced === true ? a.againReplaced(count, size) : undefined
        if (count === 0)
          return setAsk({ input: again, title: a.againNoneTitle, words: words ?? a.againNone, keeps: '' })
        return setAsk({
          input: again,
          title: a.againTitle,
          words: words ?? a.againBody(count, size),
          keeps: a.againKeeps,
        })
      }
      setAsk(null)
      // The old one can be read after all, the server says: nothing is left out, so it is sent plainly, once.
      if (
        e instanceof ApiError &&
        e.code === 'conflict' &&
        input.startAgain &&
        saidBy(e).includes('without startAgain')
      ) {
        const plain = { ...input }
        delete plain.startAgain
        return send(plain)
      }
      setOpen(true)
      if (Array.isArray(body?.files)) setFiles((body.files as { path: string }[]).map((f) => f.path))
      setError(reason(e))
    }
  }
  const start = (input: ConnectAssetsInput) => {
    onSent(input)
    void send(input)
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (connect.isPending || !f.input) return
    start(f.input)
  }
  return (
    <div data-slot="assets-another">
      <Reveal open={!open}>
        {!open && (
          <div className="flex flex-wrap justify-end gap-2">
            {leading}
            {!bound && (
              <Button type="button" variant="outline" onClick={() => setOpen(true)}>
                {a.another}
              </Button>
            )}
            {stopped && !bound && (
              <Button
                type="button"
                busy={connect.isPending && a.changing}
                onClick={() => (again ? start(again) : setOpen(true))}
              >
                {tor.move.retry}
              </Button>
            )}
          </div>
        )}
      </Reveal>
      <Reveal open={open}>
        {open && (
          <form className={`grid gap-3 rounded-lg border p-3 ${CARD_EDGE}`} onSubmit={submit} noValidate>
            <div>
              <h3 className="text-sm font-medium">{a.another}</h3>
              {!f.same && <p className="text-xs text-muted-foreground">{a.anotherHelp}</p>}
            </div>
            <AssetsRepositoryFields f={f} token={token} setToken={setToken} />
            <Reveal open={!!error}>
              <FormMessage>{error}</FormMessage>
              <FileNames paths={files} />
            </Reveal>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => (setOpen(false), setError(''), setFiles([]), f.reset(), setToken(''))}
              >
                {a.cancel}
              </Button>
              <Button type="submit" disabled={!f.input} busy={connect.isPending && a.changing}>
                {a.change}
              </Button>
            </div>
          </form>
        )}
      </Reveal>
      <AlertDialog open={ask !== null} onOpenChange={(o) => !o && setAsk(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{ask?.title}</AlertDialogTitle>
            <AlertDialogDescription>{ask?.words}</AlertDialogDescription>
          </AlertDialogHeader>
          {ask?.keeps && <p className="text-sm text-muted-foreground">{ask.keeps}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel>{a.cancel}</AlertDialogCancel>
            <AlertDialogAction
              busy={connect.isPending && a.changing}
              onClick={(e) => {
                e.preventDefault()
                if (ask) void send(ask.input)
              }}
            >
              {a.again}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function FileNames({ paths }: { paths: string[] }) {
  if (paths.length === 0) return null
  return (
    <ScrollDown as="ul" className="mt-1 max-h-32 text-xs break-all text-muted-foreground">
      {paths.map((p) => (
        <li key={p}>{p}</li>
      ))}
    </ScrollDown>
  )
}

export function MissingFiles({ space }: { space: string }) {
  const a = tor.assets
  const list = useMissingAssets(space)
  const remove = useRemoveMissingAssets(space)
  const [ask, setAsk] = useState(false)
  const items = list.data?.pages.flatMap((p) => p.items) ?? []
  const take = async () => {
    try {
      const done = await remove.mutateAsync()
      toast.success(a.takenOff(done.removed, done.kept))
    } catch (e) {
      toast.error(`${a.takeOffFailed}: ${e instanceof Error ? e.message : ''}`)
    }
    setAsk(false)
  }
  return (
    <Reveal open={items.length > 0}>
      {items.length > 0 && (
        <div className={`grid gap-2 rounded-lg border p-3 ${CARD_EDGE}`} data-slot="assets-missing">
          <div>
            <h3 className="text-sm font-medium">{a.missing(items.length, !!list.hasNextPage)}</h3>
            <p className="text-xs text-muted-foreground">{a.missingHelp}</p>
          </div>
          <ScrollDown as="ul" className="max-h-40 overscroll-contain text-xs">
            {items.map((f) => (
              <li key={f.path} className="flex items-baseline gap-3 py-1.5">
                <span className="min-w-0 flex-1 break-all">{f.path.replace(/^assets\//, '')}</span>
                <span className="shrink-0 text-muted-foreground">
                  {f.bytes === null ? a.unknownSize : formatBytes(f.bytes)}
                </span>
              </li>
            ))}
          </ScrollDown>
          <div className="flex justify-end gap-2">
            {list.hasNextPage && (
              <Button variant="ghost" busy={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>
                {a.more}
              </Button>
            )}
            <Button variant="ghost" className="-mr-2.5 text-muted-foreground" onClick={() => setAsk(true)}>
              {a.takeOff}
            </Button>
          </div>
        </div>
      )}
      <AlertDialog open={ask} onOpenChange={setAsk}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{a.takeOffTitle}</AlertDialogTitle>
            <AlertDialogDescription>{a.takeOffBody}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{a.cancel}</AlertDialogCancel>
            <AlertDialogAction
              busy={remove.isPending}
              onClick={(e) => {
                e.preventDefault()
                void take()
              }}
            >
              {a.takeOffConfirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Reveal>
  )
}
