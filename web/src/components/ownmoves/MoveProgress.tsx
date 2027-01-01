import { useState } from 'react'
import { useCancelOwnMove, useOwnMoves, useStartOwnMoves } from '@/api/ownMoves'
import type { OwnMove, StartedOwnMoves } from '@/api/types'
import { FormMessage } from '@/components/auth/Field'
import { ErrorState } from '@/components/common'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { PanelSkeleton } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ListSearch } from '@/components/ui/long-list'
import { Reveal } from '@/components/ui/motion'
import { ProgressBar } from '@/components/ui/progress-bar'
import { ScrollDown } from '@/components/ui/scroll-down'
import { formatBytes } from '@/lib/bytes'
import { momentText } from '@/lib/time'
import { useDebounced } from '@/lib/useDebounced'
import { tor } from '@/i18n/ownRepo'
import { SEARCH_FROM, type ChosenNames } from './MoveList'
import type { MoveTarget } from './useTarget'

const AUTHORIZE = new Set([
  'not_connected',
  'connection_expired',
  'connection_missing',
  'installation_gone',
  'app_missing_permission',
  'owner_not_allowed',
])

// What is put right in the space's own sync settings, where going on without what is lost is asked about.
const IN_SYNC = new Set(['history_incomplete', 'attachments_unreachable'])

// How far the moves are, the same on every device: the failed ones first, each with what helps.
export function MoveProgress({
  skipped,
  where,
  names,
  onNamed,
  onConnect,
  onSync,
  onClose,
}: {
  // What the last start left out.
  skipped: StartedOwnMoves | null
  where: MoveTarget
  // The names chosen for repositories, which trying again sends again.
  names: ChosenNames
  onNamed: (names: ChosenNames) => void
  onConnect: () => void
  // Opens a space's own sync settings.
  onSync: (space: string) => void
  onClose: () => void
}) {
  const m = tor.move
  const [q, setQ] = useState('')
  const asked = useDebounced(q.trim(), 300)
  const list = useOwnMoves({ q: asked || undefined })
  const summary = list.data?.pages[0]?.summary
  const items = list.data?.pages.flatMap((p) => p.items) ?? []
  const active = !!summary && summary.running + summary.waiting > 0
  // Once something has moved, what not to do with what was made.
  const moved = !active && !!summary && summary.done > 0
  return (
    <ResponsiveDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={m.movingTitle}
      footer={
        <Button variant="outline" onClick={onClose}>
          {m.close}
        </Button>
      }
    >
      <div className="grid gap-3 py-1" data-slot="move-progress">
        {summary && (
          <div className="grid gap-1.5 rounded-lg bg-muted/50 px-3 py-3">
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="font-medium">{m.count(summary.done, summary.total - summary.cancelled)}</span>
              {summary.secondsLeft !== null && (
                <span className="text-xs text-muted-foreground" data-slot="move-time">
                  {m.seconds(summary.secondsLeft)}
                </span>
              )}
            </div>
            <ProgressBar done={summary.done} total={summary.total - summary.cancelled} label={m.movingTitle} />
            {summary.limitedUntil && (
              <p className="text-xs text-muted-foreground">
                {m.limited(momentText(summary.limitedUntil), where.platform)}
              </p>
            )}
          </div>
        )}
        <Skipped result={skipped} />
        {((summary?.total ?? 0) > SEARCH_FROM || q) && (
          <ListSearch value={q} onChange={setQ} label={m.search} className="sm:max-w-none" />
        )}
        {list.isPending ? (
          <PanelSkeleton />
        ) : list.isError ? (
          <ErrorState error={list.error} message={m.loadFailed} onRetry={() => void list.refetch()} />
        ) : (
          <ScrollDown as="ul" className="-mx-1 max-h-72 overscroll-contain px-1" data-slot="moves">
            {items.map((item) => (
              <Row
                key={item.space.id}
                item={item}
                where={where}
                names={names}
                onNamed={onNamed}
                onConnect={onConnect}
                onSync={onSync}
              />
            ))}
            {items.length === 0 && asked && <li className="py-2 text-sm text-muted-foreground">{m.noMatch}</li>}
            {list.hasNextPage && (
              <li className="flex justify-center py-2">
                <Button
                  variant="outline"
                  size="sm"
                  busy={list.isFetchingNextPage}
                  onClick={() => void list.fetchNextPage()}
                >
                  {m.more}
                </Button>
              </li>
            )}
          </ScrollDown>
        )}
        <Reveal open={active || moved}>
          {(active || moved) && (
            <p className="text-xs text-muted-foreground">{active ? m.canClose : m.keepRepos(where.platform)}</p>
          )}
        </Reveal>
      </div>
    </ResponsiveDialog>
  )
}

function Skipped({ result }: { result: StartedOwnMoves | null }) {
  const m = tor.move
  if (!result?.skipped.length) return null
  return (
    <div className="grid gap-1 rounded-lg border p-3 text-sm" role="alert" data-slot="move-skipped">
      <p className="font-medium">{m.skipped(result.skipped.length + (result.skippedMore ?? 0))}</p>
      <ScrollDown as="ul" className="max-h-32 text-xs text-muted-foreground">
        {result.skipped.map((s) => (
          <li key={s.space.id} className="py-0.5 [overflow-wrap:anywhere]">
            {s.space.name ?? s.space.id}: {m.codes[s.code] ?? m.codes.other}
            {s.files?.map((f) => (
              <span key={f.path} className="block break-all">
                {m.fileSize(f.path, formatBytes(f.bytes))}
              </span>
            ))}
          </li>
        ))}
      </ScrollDown>
    </div>
  )
}

const hostOf = (url: string) => {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

function Row({
  item,
  where,
  names,
  onNamed,
  onConnect,
  onSync,
}: {
  item: OwnMove
  where: MoveTarget
  names: ChosenNames
  onNamed: (names: ChosenNames) => void
  onConnect: () => void
  onSync: (space: string) => void
}) {
  const m = tor.move
  const start = useStartOwnMoves()
  const cancel = useCancelOwnMove()
  const [renaming, setRenaming] = useState(false)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const failed = item.state === 'failed'
  const repo = item.repo ?? item.assetsRepo
  const code = item.code ?? ''
  const authorize = AUTHORIZE.has(code)
  const taken = code === 'name_taken'
  const retry = async () => {
    // The account the repository was made in, else the one chosen now. A name of it may have a "/" of its own.
    const target = where.target
    const host = repo ? hostOf(repo.htmlUrl) : ''
    const provider = where.providers.find((p) => p.host === host)?.id ?? target?.provider
    const owner = repo ? repo.fullName.slice(0, repo.fullName.lastIndexOf('/')) : target?.owner
    if (!provider || !owner) return onConnect()
    setError('')
    try {
      const given = name.trim()
      const chosen = {
        ...names[item.space.id],
        ...(given ? (item.what.includes('notes') ? { name: given } : { assetsName: given }) : {}),
      }
      if (given) onNamed({ [item.space.id]: chosen })
      const done = await start.mutateAsync({
        spaces: [{ id: item.space.id, ...chosen }],
        what: item.what,
        target: target?.provider === provider && target.owner === owner ? target : { provider, owner, private: true },
      })
      const left = done.skipped[0]
      if (left) return setError(m.codes[left.code] ?? m.codes.other)
      setRenaming(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : '')
    }
  }
  const state = failed
    ? (m.codes[code] ?? m.codes.other)
    : item.state === 'running'
      ? item.step
        ? m.steps[item.step]
        : ''
      : item.state === 'waiting'
        ? m.waiting
        : item.state === 'done'
          ? m.done
          : m.canceled
  const running = item.state === 'running' && item.bytesTotal !== null
  return (
    <li className="grid gap-1 py-2" data-slot="move" data-state={item.state}>
      <div className="flex items-baseline gap-3 text-sm">
        <span className="min-w-0 flex-1 font-medium [overflow-wrap:anywhere]">{item.space.name}</span>
        {running && (
          <span className="shrink-0 text-xs text-muted-foreground">
            {m.bytes(formatBytes(item.bytesDone), formatBytes(item.bytesTotal!))}
          </span>
        )}
      </div>
      <p className={`text-xs ${failed ? 'text-destructive' : 'text-muted-foreground'}`}>{state}</p>
      {running && <ProgressBar done={item.bytesDone} total={item.bytesTotal!} label={item.space.name} />}
      {failed &&
        item.files?.map((f) => (
          <p key={f.path} className="text-xs break-all text-muted-foreground">
            {m.fileSize(f.path, formatBytes(f.bytes))}
          </p>
        ))}
      {failed && item.attachment && (
        <p className="text-xs break-all text-muted-foreground">
          {m.fileSize(item.attachment.path, formatBytes(item.attachment.bytes))}
        </p>
      )}
      <Reveal open={failed && renaming}>
        {failed && renaming && (
          <Input
            aria-label={m.newName}
            placeholder={m.newName}
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
        )}
      </Reveal>
      <Reveal open={!!error}>
        <FormMessage>{error}</FormMessage>
      </Reveal>
      {item.state === 'waiting' && (
        <div className="flex justify-end">
          <Button variant="ghost" busy={cancel.isPending} onClick={() => cancel.mutate(item.space.id)}>
            {m.cancel}
          </Button>
        </div>
      )}
      {failed && IN_SYNC.has(code) && (
        <div className="flex justify-end">
          <Button variant="outline" onClick={() => onSync(item.space.id)}>
            {m.syncSettings}
          </Button>
        </div>
      )}
      {failed && !IN_SYNC.has(code) && (
        <div className="flex justify-end gap-2">
          {authorize && (
            <Button variant="outline" onClick={onConnect}>
              {m.authorize}
            </Button>
          )}
          {taken && !renaming ? (
            <Button variant="outline" onClick={() => setRenaming(true)}>
              {m.rename}
            </Button>
          ) : (
            <Button
              variant="outline"
              disabled={taken && !name.trim()}
              busy={start.isPending}
              onClick={() => void retry()}
            >
              {m.retry}
            </Button>
          )}
        </div>
      )}
    </li>
  )
}
