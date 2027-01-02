import { useState } from 'react'
import { cn } from 'cn'
import { Pencil } from 'lucide-react'
import { toast } from 'sonner'
import { ownMovesApi, useOwnSpaces } from '@/api/ownMoves'
import type { MissingPart, OwnMoveTarget, OwnSpace, StartOwnMoves, StartedOwnMoves } from '@/api/types'
import { useStartOwnMoves } from '@/api/ownMoves'
import { FormMessage } from '@/components/auth/Field'
import { ErrorState } from '@/components/common'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { PanelSkeleton } from '@/components/skeletons'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { ScrollDown } from '@/components/ui/scroll-down'
import { ListSearch } from '@/components/ui/long-list'
import { Reveal } from '@/components/ui/motion'
import { NativeSelect } from '@/components/ui/native-select'
import { formatBytes } from '@/lib/bytes'
import { CHECK_LABEL, CHECK_LINE } from '@/lib/listRow'
import { useDebounced } from '@/lib/useDebounced'
import { tor } from '@/i18n/ownRepo'
import type { MoveTarget } from './useTarget'

// Fewer are all in sight: no search is needed.
export const SEARCH_FROM = 8

// The names a person chose for the repositories of a space.
export type ChosenNames = Record<string, { name?: string; assetsName?: string }>
// Which of the two have a last day at all.
export type DueDays = { notes: boolean; assets: boolean }

// What is asked of a space: what it lacks and has a day. One without an attachment has no day for them; where
// attachments have one, it gets their repository too, for later ones.
const whatOf = (s: OwnSpace, days: DueDays): MissingPart[] =>
  s.missing.filter((p) =>
    p === 'notes' ? !!s.deadline : !!s.assetsDeadline || (days.assets && !!s.deadline && s.assetFiles === 0),
  )

const merged = (all: StartedOwnMoves[]): StartedOwnMoves => {
  const more = all.reduce((n, r) => n + (r.skippedMore ?? 0), 0)
  return {
    started: all.reduce((n, r) => n + r.started, 0),
    skipped: all.flatMap((r) => r.skipped),
    ...(more ? { skippedMore: more } : {}),
  }
}

// The most spaces one request names.
const MOST = 1000

// The spaces that have a last day, all chosen: connect once, change a name where wanted, and move them together.
export function MoveList({
  assetsOnly,
  days,
  due,
  where,
  onConnect,
  onStarted,
  onClose,
}: {
  assetsOnly: boolean
  days: DueDays
  // How many have a last day.
  due: number
  where: MoveTarget
  onConnect: () => void
  onStarted: (result: StartedOwnMoves, names: ChosenNames) => void
  onClose: () => void
}) {
  const m = tor.move
  const [q, setQ] = useState('')
  const asked = useDebounced(q.trim(), 300)
  const list = useOwnSpaces({ due: true, q: asked || undefined, ...(assetsOnly ? { what: 'assets' as const } : {}) })
  const items = list.data?.pages.flatMap((p) => p.items) ?? []
  // All are chosen but those in `flipped`, or none but those, so that spaces not loaded count as the rest do.
  const [all, setAll] = useState(true)
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(new Set())
  const [names, setNames] = useState<Record<string, string>>({})
  const chosen = all ? Math.max(0, due - flipped.size) : flipped.size
  const isChosen = (id: string) => all !== flipped.has(id)
  const flip = (id: string) =>
    setFlipped((f) => {
      const next = new Set(f)
      if (!next.delete(id)) next.add(id)
      return next
    })
  const start = useStartOwnMoves()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // A name typed as the proposed one is none typed: the server then picks, and may add a number.
  const proposedOf = (s: OwnSpace, what: MissingPart[]) => (what.includes('notes') ? s.name : s.assetsName)
  const named = (s: OwnSpace, what: MissingPart[]) => {
    const typed = names[s.space.id]?.trim()
    const name = typed === proposedOf(s, what) ? '' : typed
    return { id: s.space.id, ...(name ? (what.includes('notes') ? { name } : { assetsName: name }) : {}) }
  }
  // Every space with a day, also those the list has not loaded.
  const everySpace = async () => {
    const found: OwnSpace[] = []
    let cursor = ''
    do {
      const page = await ownMovesApi.spaces({ due: true, cursor: cursor || undefined, limit: 200 })
      found.push(...page.items)
      cursor = page.next
    } while (cursor)
    return found
  }
  // One request where one says it all; else one for each thing that is asked.
  const requests = async (target: OwnMoveTarget): Promise<StartOwnMoves[]> => {
    const whole =
      all &&
      flipped.size === 0 &&
      Object.entries(names).every(([id, n]) => {
        const s = items.find((x) => x.space.id === id)
        return !n.trim() || (!!s && n.trim() === proposedOf(s, whatOf(s, days)))
      })
    const one: MissingPart[] = days.notes ? ['notes'] : ['assets']
    if (whole && !(days.notes && days.assets)) return [{ what: one, target, all: true, due: true }]
    const groups = new Map<string, { what: MissingPart[]; spaces: ReturnType<typeof named>[] }>()
    for (const s of await everySpace()) {
      const what = whatOf(s, days)
      if (!what.length || !isChosen(s.space.id)) continue
      const key = what.join()
      const group = groups.get(key) ?? { what, spaces: [] }
      group.spaces.push(named(s, what))
      groups.set(key, group)
    }
    if (whole && groups.size === 1) return [{ what: [...groups.values()][0]!.what, target, all: true, due: true }]
    return [...groups.values()].flatMap(({ what, spaces }) =>
      Array.from({ length: Math.ceil(spaces.length / MOST) }, (_, i) => ({
        what,
        target,
        spaces: spaces.slice(i * MOST, (i + 1) * MOST),
      })),
    )
  }
  const go = async () => {
    if (!where.target) return
    setBusy(true)
    setError('')
    const done: StartedOwnMoves[] = []
    const chosenNames: ChosenNames = {}
    try {
      for (const input of await requests(where.target)) {
        done.push(await start.mutateAsync(input))
        for (const { id, ...n } of input.spaces ?? []) if (n.name || n.assetsName) chosenNames[id] = n
      }
      onStarted(merged(done), chosenNames)
    } catch (e) {
      const why = `${m.startFailed}: ${e instanceof Error ? e.message : ''}`
      // Some were started: their progress is what to see; the rest are still to be started.
      if (done.length) {
        toast.error(why)
        onStarted(merged(done), chosenNames)
      } else setError(why)
    } finally {
      setBusy(false)
    }
  }
  // Said once for the list, unless the spaces differ in what is asked of them.
  const kinds = new Set(items.map((s) => whatOf(s, days).join()))
  const suffix = (what: MissingPart[]) =>
    kinds.size < 2 ? '' : what.length === 2 ? m.andAssets : what[0] === 'assets' ? m.onlyAssets : m.onlyNotes
  return (
    <ResponsiveDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={m.title(assetsOnly)}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {m.later}
          </Button>
          <Button disabled={!where.target || chosen === 0} busy={busy} onClick={() => void go()}>
            {m.start(chosen, assetsOnly)}
          </Button>
        </>
      }
    >
      <div className="grid gap-3 py-1" data-slot="move-list">
        {where.failed ? (
          <ErrorState error={where.error} message={m.accountsFailed} onRetry={where.retry} />
        ) : where.pending ? (
          <PanelSkeleton />
        ) : where.target ? (
          <label className="flex items-center gap-3 text-sm">
            <span className="shrink-0 font-medium">{m.account}</span>
            <NativeSelect
              aria-label={m.account}
              value={where.chosen}
              onChange={(e) => where.pick(e.target.value)}
              wrapperClassName="min-w-0 flex-1"
            >
              {where.choices.map((c) => (
                <option key={c.key} value={c.key}>
                  {where.several ? `${c.owner.login} · ${c.provider.name}` : c.owner.login}
                </option>
              ))}
            </NativeSelect>
          </label>
        ) : (
          <div className="grid gap-2 rounded-lg bg-muted/50 px-3 py-3 text-sm">
            <p>{where.connected ? m.noOwner : m.connectHelp(where.platform)}</p>
            <div className="flex justify-end">
              <Button onClick={onConnect}>{m.connect(where.platform)}</Button>
            </div>
          </div>
        )}
        {(due > SEARCH_FROM || q) && (
          <ListSearch value={q} onChange={setQ} label={m.search} className="sm:max-w-none" />
        )}
        {list.isPending ? (
          <PanelSkeleton />
        ) : list.isError ? (
          <ErrorState error={list.error} message={m.loadFailed} onRetry={() => void list.refetch()} />
        ) : (
          <div>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
              <Checkbox
                checked={all && flipped.size === 0}
                indeterminate={chosen > 0 && !(all && flipped.size === 0)}
                onChange={(e) => (setAll(e.target.checked), setFlipped(new Set()))}
              />
              <span className="flex-1 font-medium">{m.all}</span>
              <span className="text-xs text-muted-foreground">{m.chosen(chosen, due)}</span>
            </label>
            <ScrollDown as="ul" className="-mx-1 max-h-64 overscroll-contain px-1" data-slot="move-spaces">
              {items.map((s) => (
                <SpaceRow
                  key={s.space.id}
                  s={s}
                  what={whatOf(s, days)}
                  suffix={suffix(whatOf(s, days))}
                  size={assetsOnly}
                  chosen={isChosen(s.space.id)}
                  onFlip={() => flip(s.space.id)}
                  name={names[s.space.id]}
                  onName={(v) => setNames((n) => ({ ...n, [s.space.id]: v }))}
                />
              ))}
              {items.length === 0 && (
                <li className="py-2 text-sm text-muted-foreground">{asked ? m.noMatch : m.none}</li>
              )}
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
          </div>
        )}
        <p className="text-xs text-muted-foreground">{m.oneWay}</p>
        <Reveal open={!!error}>
          <FormMessage>{error}</FormMessage>
        </Reveal>
      </div>
    </ResponsiveDialog>
  )
}

function SpaceRow({
  s,
  what,
  suffix,
  size,
  chosen,
  onFlip,
  name,
  onName,
}: {
  s: OwnSpace
  what: MissingPart[]
  suffix: string
  // Whether the size of the attachments is told.
  size: boolean
  chosen: boolean
  onFlip: () => void
  name: string | undefined
  onName: (v: string) => void
}) {
  const m = tor.move
  const [editing, setEditing] = useState(false)
  const proposed = what.includes('notes') ? s.name : s.assetsName
  return (
    <li className="pb-3" data-slot="move-space" data-space={s.space.id}>
      {/* The name is at the foot of its 44 px, next to the repository's: the space above a short one parts the rows. */}
      <label className={cn(CHECK_LABEL, 'min-h-11 cursor-pointer content-end gap-x-3 text-sm')}>
        <Checkbox checked={chosen} onChange={onFlip} aria-label={s.space.name} className={CHECK_LINE} />
        <span className="flex min-w-0 items-baseline gap-3">
          <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{s.space.name}</span>
          {size && <span className="shrink-0 text-xs text-muted-foreground">{formatBytes(s.assetBytes)}</span>}
        </span>
      </label>
      {/* Indented by the box and the gap, to stand under the name. */}
      <div className="min-w-0 pl-7 pointer-coarse:pl-[1.875rem]">
        <div className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground" data-slot="repo-name">
          {editing && chosen ? (
            <Input
              autoFocus
              aria-label={m.repoName(s.space.name)}
              value={name ?? proposed}
              onChange={(e) => onName(e.target.value)}
              onBlur={() => setEditing(false)}
              onKeyDown={(e) => e.key === 'Enter' && setEditing(false)}
              autoComplete="off"
              spellCheck={false}
              className="h-8 min-w-0 flex-1 text-xs pointer-coarse:h-9"
            />
          ) : (
            <>
              <span className="min-w-0 [overflow-wrap:anywhere]">
                {name?.trim() || proposed}
                {suffix && ` · ${suffix}`}
              </span>
              <Button
                variant="ghost"
                size="icon-sm"
                className="-my-1 shrink-0"
                disabled={!chosen}
                aria-label={m.repoName(s.space.name)}
                title={m.rename}
                onClick={() => setEditing(true)}
              >
                <Pencil aria-hidden="true" className="size-3.5" />
              </Button>
            </>
          )}
        </div>
      </div>
    </li>
  )
}
