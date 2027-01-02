import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { useStoragePolicy, useStoragePreview } from '@/api/admin'
import { asksForRepositories } from '@/api/settingsFold'
import { useProlongStorage, usePeople, useStorageOrganizations } from '@/api/manage'
import type { MissingFilter, StorageDue, StorageExtensionInput } from '@/api/types'
import { FormMessage } from '@/components/auth/Field'
import { ErrorState } from '@/components/common'
import { ResponsiveDialog } from '@/components/people/ResponsiveDialog'
import { PanelSkeleton } from '@/components/skeletons'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ScrollDown } from '@/components/ui/scroll-down'
import { Input } from '@/components/ui/input'
import { ListSearch } from '@/components/ui/long-list'
import { Reveal } from '@/components/ui/motion'
import { ProgressBar } from '@/components/ui/progress-bar'
import { Segmented } from '@/components/ui/segmented'
import { longDate } from '@/lib/time'
import { useDebounced } from '@/lib/useDebounced'
import { tor } from '@/i18n/ownRepo'
import { joinedCounts } from './StorageLevels'
import { RowActionsMenu } from './RowActionsMenu'

type Kind = 'user' | 'tenant'
type Entry = Partial<StorageDue> & { id: string; name: string }

// Who is not done with the move to repositories of their own (docs/api.md, "Who is not done"): how far it is, and the
// people and the organizations that still have a last day, which can be prolonged for one of them.
export function StoragePending() {
  const p = tor.pending
  const [kind, setKind] = useState<Kind>('user')
  const [missing, setMissing] = useState<MissingFilter>('any')
  const [q, setQ] = useState('')
  const asked = useDebounced(q, 300)
  const params = { missing, q: asked.trim() || undefined, sort: 'deadline' as const }
  const people = usePeople(params, kind === 'user')
  const orgs = useStorageOrganizations(params, kind === 'tenant')
  const list = kind === 'user' ? people : orgs
  const items: Entry[] =
    kind === 'user'
      ? (people.data?.pages.flatMap((x) => x.items) ?? []).map((i) => ({
          ...i,
          id: i.user.id,
          name: i.user.name || i.user.username,
        }))
      : (orgs.data?.pages.flatMap((x) => x.items) ?? []).map((i) => ({ ...i, id: i.tenant.id, name: i.tenant.name }))
  const [prolong, setProlong] = useState<Entry | null>(null)
  const filtered = missing !== 'any' || !!params.q
  return (
    <div className="grid w-full max-w-3xl min-w-0 grid-cols-1 gap-3" data-slot="storage-pending">
      <Totals />
      <div className="flex flex-wrap items-center gap-2">
        <Segmented
          label={p.title}
          value={kind}
          onChange={(v) => setKind(v as Kind)}
          options={[
            { value: 'user', label: p.people },
            { value: 'tenant', label: p.organizations },
          ]}
        />
        <Segmented
          label={p.filter}
          value={missing}
          onChange={(v) => setMissing(v as MissingFilter)}
          options={[
            { value: 'any', label: p.all },
            { value: 'notes', label: p.notes },
            { value: 'assets', label: p.assets },
          ]}
        />
      </div>
      <ListSearch value={q} onChange={setQ} label={kind === 'user' ? p.search : p.searchOrganizations} />
      {list.isPending ? (
        <PanelSkeleton />
      ) : list.isError ? (
        <ErrorState error={list.error} message={p.loadFailed} onRetry={() => void list.refetch()} />
      ) : items.length === 0 ? (
        <p className="pb-fade text-sm text-muted-foreground" data-slot="pending-none">
          {filtered ? tor.move.noMatch : p.none}
        </p>
      ) : (
        <ScrollDown className="max-h-[28rem] overscroll-contain">
          <ul>
            {items.map((e) => (
              <li key={e.id} className="flex min-h-11 items-center gap-3 py-2 text-sm" data-slot="pending-row">
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2">
                    <span className="min-w-0 font-medium [overflow-wrap:anywhere]">{e.name}</span>
                    {!!e.missing?.length && <Badge variant="secondary">{p.lacks(e.missing)}</Badge>}
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {[p.spaces(Math.max(e.dueSpaces ?? 0, e.dueAssets ?? 0)), e.reason ? p.reason[e.reason] : '']
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                <span className="shrink-0 text-xs text-muted-foreground">{lastDayOf(e)}</span>
                <RowActionsMenu
                  label={p.actions(e.name)}
                  actions={[{ label: p.prolong, onSelect: () => setProlong(e) }]}
                />
              </li>
            ))}
          </ul>
          {list.hasNextPage && (
            <div className="flex justify-center py-2">
              <Button
                variant="outline"
                size="sm"
                busy={list.isFetchingNextPage}
                onClick={() => void list.fetchNextPage()}
              >
                {p.more}
              </Button>
            </div>
          )}
        </ScrollDown>
      )}
      {prolong && <Prolong kind={kind} entry={prolong} onClose={() => setProlong(null)} />}
    </div>
  )
}

// The nearest of the two days; a prolonged one is the later, and is what counts.
const lastOf = (e: Entry) => ([e.deadline, e.assetsDeadline].filter(Boolean) as string[]).sort()[0]
function lastDayOf(e: Entry): string {
  const day = lastOf(e)
  return day ? longDate(day) : ''
}

// How many of the spaces that are asked are done: notes and attachments apart when they have levels of their own.
function Totals() {
  const policy = useStoragePolicy().data
  const notes = policy?.remotes.scope ?? 'off'
  const separate = !!policy?.assets.separate
  const assets = separate ? (policy?.assets.scope ?? 'off') : notes
  const preview = useStoragePreview(
    asksForRepositories(notes) || asksForRepositories(assets) ? { level: notes } : null,
  ).data
  const bars: { label: string; own: number; due: number }[] = []
  // While the attachments go with the notes there is one bar, which counts what either still lacks.
  const counts = preview && (separate ? preview : joinedCounts(preview))
  if (counts && asksForRepositories(notes)) bars.push({ label: tor.pending.notes, own: counts.own, due: counts.due })
  if (preview?.assets && separate)
    bars.push({ label: tor.pending.assets, own: preview.assets.own, due: preview.assets.due })
  return (
    <Reveal open={bars.length > 0}>
      {bars.length > 0 && (
        <div className="grid gap-3 rounded-lg bg-muted/50 px-3 py-3" data-slot="pending-totals">
          {bars.map((b) => (
            <div key={b.label} className="grid gap-1.5">
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="font-medium">{b.label}</span>
                <span className="text-xs text-muted-foreground">{tor.pending.done(b.own, b.own + b.due)}</span>
              </div>
              <ProgressBar done={b.own} total={b.own + b.due} label={b.label} />
            </div>
          ))}
        </div>
      )}
    </Reveal>
  )
}

const dayOf = (at: Date) =>
  `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`

function Prolong({ kind, entry, onClose }: { kind: Kind; entry: Entry; onClose: () => void }) {
  const p = tor.pending
  const prolong = useProlongStorage()
  const [day, setDay] = useState('')
  const [error, setError] = useState('')
  const [now] = useState(() => new Date())
  // The last day there is now; only a later one moves anything.
  const present = lastOf(entry)
  const after = new Date(Math.max(now.getTime(), present ? Date.parse(present) : 0))
  const min = dayOf(new Date(after.getFullYear(), after.getMonth(), after.getDate() + 1))
  const submit = async (ev: FormEvent) => {
    ev.preventDefault()
    if (!day || prolong.isPending) return
    if (day < min) return setError(p.tooEarly)
    // The whole of the day chosen, where the administrator is.
    const input: StorageExtensionInput = { kind, id: entry.id, until: new Date(`${day}T23:59:59`).toISOString() }
    try {
      const done = await prolong.mutateAsync(input)
      if (done.spaces > 0) toast.success(p.prolonged(done.spaces))
      else toast.info(p.unchanged)
      onClose()
    } catch (e) {
      setError(`${p.prolongFailed}: ${e instanceof Error ? e.message : ''}`)
    }
  }
  return (
    <ResponsiveDialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={p.prolongTitle(entry.name)}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            {p.cancel}
          </Button>
          <Button type="submit" form="prolong-form" disabled={!day} busy={prolong.isPending}>
            {p.prolongConfirm}
          </Button>
        </>
      }
    >
      <form id="prolong-form" className="grid gap-2 py-1" onSubmit={(e) => void submit(e)} noValidate>
        {present && <p className="text-sm">{p.present(longDate(present))}</p>}
        <label className="grid gap-1.5 text-sm font-medium">
          {p.day}
          <Input type="date" min={min} value={day} onChange={(e) => (setDay(e.target.value), setError(''))} />
        </label>
        <p className="text-xs text-muted-foreground">{p.prolongHelp}</p>
        <Reveal open={!!error}>
          <FormMessage>{error}</FormMessage>
        </Reveal>
      </form>
    </ResponsiveDialog>
  )
}
