import { useEffect, useState } from 'react'
import { Download, RotateCcw, Trash2 } from 'lucide-react'
import { Link } from 'react-router'
import { ApiError } from '@/api/client'
import {
  exportDownloadUrl,
  useConfirm,
  useDeleteExport,
  useExports,
  usePurge,
  useRecycle,
  useRestore,
} from '@/api/manage'
import type { ConfirmAction, ExportRec, RecycleItem, RestoreResult, User } from '@/api/types'
import { FormMessage } from '@/components/auth/Field'
import { Spinner } from '@/components/common'
import { Button } from '@/components/ui/button'
import { DataTable, RowAction, type Column } from '@/components/ui/data-table'
import { FilterChip } from '@/components/ui/filter-chip'
import { ListToolbar } from '@/components/ui/list-toolbar'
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
import { formatBytes } from '@/lib/bytes'
import { spaceUrls } from '@/lib/urls'
import { absoluteTime } from '@/lib/time'
import { useDebounced } from '@/lib/useDebounced'
import { useTablePrefs } from '@/lib/tablePrefs'
import { tc } from '@/i18n/console'
import { RowActionsMenu } from '../RowActionsMenu'
import { StatusDot } from '../StatusDot'
import type { StatusTone } from '../StatusBadge'
import { tg } from '@/i18n/manage'
import { BulkBar } from './BulkBar'
import { BulkDialog } from './BulkDialog'
import { ExportDialog } from './ExportDialog'
import { JobWatch } from './JobProgress'
import { daysLeft, ListFooter, manageError, UserPicker, useIsSite, tapTarget, fitScreen } from './shared'

const nameOf = (i: RecycleItem) =>
  i.kind === 'user' ? (i.user?.username ?? '') : i.kind === 'tenant' ? (i.name ?? '') : (i.space?.name ?? '')

// The recycle bin: what was deleted, how many days it has left, and what can be done with it; then the exports.
export function RecyclePanel() {
  return (
    <div className="space-y-10">
      <Bin />
      <ExportsSection />
    </div>
  )
}

// The bin of the Users section, and the one of the Spaces section: the same list, opened on one kind. The exports (of
// spaces) are with the spaces.
export function DeletedPeople() {
  return <Bin initialKind="user" />
}
export function DeletedSpaces() {
  return (
    <div className="space-y-10">
      <Bin initialKind="space" />
      <ExportsSection />
    </div>
  )
}

const tl = tc.lists.recycle

// A days-left count as a dot: the last days are the dangerous ones.
const leftTone = (left: number): StatusTone => (left <= 3 ? 'danger' : left <= 7 ? 'warning' : 'neutral')

function Bin({ initialKind = '' }: { initialKind?: '' | 'user' | 'space' }) {
  const site = useIsSite()
  const prefs = useTablePrefs('recycle')
  const [text, setText] = useState('')
  const q = useDebounced(text.trim(), 300)
  const [kind, setKind] = useState<string>(initialKind)
  const list = useRecycle({ q: q || undefined, kind: kind || undefined })
  const items = list.data?.pages.flatMap((p) => p.items) ?? []
  const [restoring, setRestoring] = useState<RecycleItem | null>(null)
  const [purge, setPurge] = useState<RecycleItem | null>(null)
  const [exporting, setExporting] = useState<RecycleItem | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [bulk, setBulk] = useState<ConfirmAction | null>(null)

  const left = (i: RecycleItem) => daysLeft(i.purgeAt)
  const leftDot = (i: RecycleItem) => (
    <span data-slot="days-left" title={tg.recycle.leftOn(absoluteTime(i.purgeAt))} className="inline-flex min-w-0">
      <StatusDot tone={leftTone(left(i))}>{tg.recycle.left(left(i))}</StatusDot>
    </span>
  )
  const kindLine = (i: RecycleItem) => (
    <>
      {tg.recycle.kinds[i.kind]}
      {i.space?.personal && ` · ${tg.recycle.personal}`}
    </>
  )
  // What else is true of an item, under its name: why, what is wrong, what is going on.
  const notes = (i: RecycleItem) => {
    const beingPurged = i.state === 'purging'
    return (
      <>
        {i.reason && <div className="text-xs text-muted-foreground">{tg.recycle.reason(i.reason)}</div>}
        {i.kind === 'tenant' && (
          <div className="text-xs text-muted-foreground" data-slot="tenant-note">
            {tg.recycle.tenantNote}
          </div>
        )}
        {!i.restorable && !beingPurged && i.kind !== 'tenant' && (
          <div className="text-xs text-warning-text">
            {tg.recycle.notRestorable}：{i.problems.join('；')}
          </div>
        )}
        {beingPurged && (
          <div role="status" className="text-xs text-muted-foreground">
            {tg.recycle.purging}
          </div>
        )}
        {i.job && i.state !== 'ready' && (
          <div className="mt-1 max-w-sm" data-slot="item-job">
            <JobWatch id={i.job} />
          </div>
        )}
      </>
    )
  }
  const deletedLine = (i: RecycleItem) =>
    `${tg.recycle.deletedBy(i.deletedBy.username, absoluteTime(i.deletedAt))}${i.with.length > 0 ? ` · ${tg.recycle.with(i.with.length)}` : ''}`

  const columns: Column<RecycleItem>[] = [
    {
      id: 'name',
      header: tl.cols.name,
      required: true,
      min: 220,
      weight: 4,
      cell: (i) => (
        <div className="min-w-0 py-1">
          <div className="truncate font-medium">{nameOf(i)}</div>
          <div className="truncate text-xs text-muted-foreground">{kindLine(i)}</div>
          {notes(i)}
        </div>
      ),
    },
    { id: 'left', header: tl.cols.left, min: 130, weight: 1.5, priority: 1, cell: leftDot },
    { id: 'size', header: tl.cols.size, min: 90, weight: 1, priority: 3, cell: (i) => formatBytes(i.bytes) },
    { id: 'deleted', header: tl.cols.deleted, min: 220, weight: 3, priority: 2, cell: deletedLine },
  ]

  // The common, harmless action is the icon; exporting and purging early are under "⋯".
  const restoreIcon = (i: RecycleItem) =>
    i.kind !== 'tenant' ? (
      <RowAction
        iconOnly
        icon={<RotateCcw aria-hidden="true" />}
        label={tg.recycle.restore}
        ariaLabel={tg.recycle.restoreFor(nameOf(i))}
        disabled={!i.restorable || i.state === 'purging'}
        onClick={() => setRestoring(i)}
      />
    ) : null
  const menu = (i: RecycleItem) => (
    <RowActionsMenu
      label={tl.pickLabel(nameOf(i))}
      actions={[
        {
          label: tg.recycle.export,
          icon: <Download />,
          hidden: i.kind !== 'space',
          disabled: i.state === 'purging',
          onSelect: () => setExporting(i),
        },
        {
          label: tg.recycle.purge,
          icon: <Trash2 />,
          danger: true,
          separated: true,
          hidden: !site,
          disabled: i.state === 'purging',
          onSelect: () => setPurge(i),
        },
      ]}
    />
  )
  const both = (i: RecycleItem) => (
    <>
      {restoreIcon(i)}
      {menu(i)}
    </>
  )

  return (
    <section aria-label={tg.recycle.title} data-slot="recycle" className="min-w-0 space-y-3">
      <DataTable
        toolbar={
          <ListToolbar
            search={{ value: text, onChange: setText, label: tg.recycle.search, placeholder: tg.recycle.search }}
            help={<p>{tg.recycle.help}</p>}
            active={kind !== ''}
            onClear={() => setKind('')}
          >
            <FilterChip
              name="kind"
              label={tl.kind}
              allLabel={tg.recycle.kindAll}
              value={kind}
              onChange={setKind}
              options={[
                { value: 'space', label: tg.recycle.kinds.space },
                { value: 'user', label: tg.recycle.kinds.user },
                ...(site ? [{ value: 'tenant', label: tg.recycle.kinds.tenant }] : []),
              ]}
            />
          </ListToolbar>
        }
        card={{
          render: (i) => (
            <>
              <div className="truncate font-medium">{nameOf(i)}</div>
              <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                {leftDot(i)}
                <span aria-hidden="true">·</span>
                <span>{kindLine(i)}</span>
                <span aria-hidden="true">·</span>
                <span>{formatBytes(i.bytes)}</span>
              </div>
              <div className="text-xs text-muted-foreground">{deletedLine(i)}</div>
              {notes(i)}
            </>
          ),
          actions: both,
        }}
        prefs={prefs}
        columns={columns}
        rows={items}
        rowId={(i) => i.id}
        rowLabel={nameOf}
        rowAttrs={(i) => ({ 'data-item': i.id, 'data-kind': i.kind })}
        loading={list.isPending}
        error={list.isError && !list.data ? tg.recycle.loadFailed : undefined}
        onRetry={() => void list.refetch()}
        empty={q ? tg.recycle.noMatch(q) : tg.recycle.empty}
        selection={{ selected: picked, onChange: setPicked }}
        bulk={
          <BulkBar
            count={picked.size}
            actions={site ? ['restore', 'purge'] : ['restore']}
            onAction={setBulk}
            onClear={() => setPicked(new Set())}
          />
        }
        actions={both}
        footer={
          items.length > 0 ? (
            <ListFooter
              shown={items.length}
              more={!!list.hasNextPage}
              loading={list.isFetchingNextPage}
              onMore={() => void list.fetchNextPage()}
            />
          ) : undefined
        }
      />
      {restoring && <RestoreDialog item={restoring} onClose={() => setRestoring(null)} />}
      {purge && <PurgeDialog item={purge} onClose={() => setPurge(null)} />}
      {exporting && (
        <ExportDialog request={{ items: [exporting.id] }} name={nameOf(exporting)} onClose={() => setExporting(null)} />
      )}
      {bulk && (
        <BulkDialog
          action={bulk}
          label={tg.bulk.actions[bulk]}
          request={{ items: [...picked] }}
          onClose={() => {
            setBulk(null)
            setPicked(new Set())
          }}
        />
      )}
    </section>
  )
}

// Restoring: what comes back, what is left out; a space with no owner left needs a new one named.
function RestoreDialog({ item, onClose }: { item: RecycleItem; onClose: () => void }) {
  const restore = useRestore()
  const [owner, setOwner] = useState<User | null>(null)
  const [needsOwner, setNeedsOwner] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState<RestoreResult | null>(null)
  const name = nameOf(item)
  const go = () => {
    setError('')
    restore.mutate(
      { item: item.id, ...(owner ? { owner: owner.id } : {}) },
      {
        onSuccess: setDone,
        onError: (e) => {
          if (e instanceof ApiError && e.code === 'owner_required') setNeedsOwner(true)
          setError(manageError(e))
        },
      },
    )
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={`${fitScreen} sm:max-w-lg`} data-slot="restore-dialog">
        {done ? (
          <div className="grid gap-4">
            <DialogHeader>
              <DialogTitle>{tg.recycle.restoreDone(name)}</DialogTitle>
              {done.restored.spaces && (
                <DialogDescription>{tg.recycle.restoreSpaces(done.restored.spaces.length)}</DialogDescription>
              )}
            </DialogHeader>
            {done.skipped.length > 0 && (
              <section
                role="alert"
                className="grid gap-1 rounded-lg border border-warning/50 bg-warning-soft p-3 text-sm"
                data-slot="restore-skipped"
              >
                <h4 className="font-medium">{tg.recycle.restoreSkipped}</h4>
                <ul className="list-disc pl-5 text-xs">
                  {done.skipped.map((s, i) => (
                    <li key={i}>
                      {s.user
                        ? tg.recycle.skippedUser(s.name)
                        : s.group
                          ? tg.recycle.skippedGroup(s.name)
                          : tg.recycle.skippedSpace(s.name, s.reason)}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {(done.transfers?.length ?? 0) > 0 && (
              <section className="grid gap-1 text-sm" data-slot="restore-transfers">
                <h4 className="font-medium">{tg.recycle.restoreTransfers}</h4>
                <ul className="list-disc pl-5 text-xs">
                  {done.transfers!.map((t) => (
                    <li key={t.space}>
                      {t.name} → {t.toUsername}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {(done.left?.length ?? 0) > 0 && (
              <section className="grid gap-1 text-sm" data-slot="restore-left">
                <h4 className="font-medium">{tg.recycle.restoreLeft}</h4>
                <ul className="list-disc pl-5 text-xs">
                  {done.left!.map((l) => (
                    <li key={l.space}>{l.name}</li>
                  ))}
                </ul>
              </section>
            )}
            <DialogFooter>
              <Button className={tapTarget} type="button" onClick={onClose}>
                {tg.bulk.close}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="grid gap-4">
            <DialogHeader>
              <DialogTitle>{tg.recycle.restoreTitle(name)}</DialogTitle>
              <DialogDescription>
                {item.kind === 'user' ? tg.recycle.restoreUserHelp : tg.recycle.restoreHelp}
              </DialogDescription>
            </DialogHeader>
            {needsOwner && (
              <div className="grid gap-1" data-slot="restore-owner">
                <p className="text-sm">{tg.recycle.restoreOwnerHelp}</p>
                <UserPicker label={tg.recycle.restoreOwner} value={owner} onChange={setOwner} />
              </div>
            )}
            <FormMessage>{error}</FormMessage>
            <DialogFooter>
              <Button className={tapTarget} type="button" variant="outline" onClick={onClose}>
                {tg.cancel}
              </Button>
              <Button
                className={tapTarget}
                type="button"
                disabled={restore.isPending || (needsOwner && !owner)}
                onClick={go}
              >
                {restore.isPending && <Spinner />}
                {tg.recycle.restoreConfirm}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

// Purging early, for site administrators: a fresh confirmation each time the dialog opens, then the name typed.
function PurgeDialog({ item, onClose }: { item: RecycleItem; onClose: () => void }) {
  const confirm = useConfirm()
  const purge = usePurge()
  const [token, setToken] = useState<string | null>(null)
  const [typed, setTyped] = useState('')
  const [error, setError] = useState('')
  const [started, setStarted] = useState(false)
  const name = nameOf(item)
  const { mutate: ask } = confirm
  const look = () => {
    setError('')
    setToken(null)
    ask(
      { action: 'purge', items: [item.id] },
      {
        onSuccess: (r) => setToken(r.confirm),
        onError: (e) => setError(manageError(e)),
      },
    )
  }
  // A fresh confirmation each time the dialog opens.
  useEffect(() => {
    ask(
      { action: 'purge', items: [item.id] },
      {
        onSuccess: (r) => setToken(r.confirm),
        onError: (e) => setError(manageError(e)),
      },
    )
  }, [ask, item.id])
  const go = () => {
    if (!token) return
    setError('')
    purge.mutate(
      { item: item.id, confirm: token },
      {
        onSuccess: () => {
          setStarted(true)
        },
        onError: (e) => {
          if (e instanceof ApiError && (e.code === 'confirm_stale' || e.status === 404)) {
            setToken(null)
            setError(`${manageError(e)} ${tg.bulk.lookAgain}`)
          } else setError(manageError(e))
        },
      },
    )
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className={`${fitScreen} sm:max-w-md`} data-slot="purge-dialog">
        <DialogHeader>
          <DialogTitle>{tg.recycle.purgeTitle(name)}</DialogTitle>
          <DialogDescription>{tg.recycle.purgeHelp}</DialogDescription>
        </DialogHeader>
        {started ? (
          <p role="status" className="text-sm">
            {tg.recycle.purgeStarted}
          </p>
        ) : (
          <div className="grid gap-3">
            <p className="text-xs text-muted-foreground">{tg.recycle.purgeBytes(formatBytes(item.bytes))}</p>
            <div className="grid gap-1.5">
              <Label htmlFor="purge-name">{tg.recycle.purgeType}</Label>
              <code className="rounded-md bg-muted px-2 py-1 text-sm break-all select-all">{name}</code>
              <Input
                id="purge-name"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            {!token && !error && <p className="text-xs text-muted-foreground">{tg.recycle.purgeChecking}</p>}
            <FormMessage>{error}</FormMessage>
            {!token && error && (
              <Button type="button" variant="outline" size="sm" className={`w-fit ${tapTarget}`} onClick={look}>
                {tg.bulk.lookAgain}
              </Button>
            )}
          </div>
        )}
        <DialogFooter>
          {started ? (
            <Button className={tapTarget} type="button" onClick={onClose}>
              {tg.bulk.close}
            </Button>
          ) : (
            <>
              <Button className={tapTarget} type="button" variant="outline" onClick={onClose}>
                {tg.cancel}
              </Button>
              <Button
                className={tapTarget}
                type="button"
                variant="destructive"
                disabled={!token || purge.isPending || typed.trim().normalize('NFC') !== name.normalize('NFC')}
                onClick={go}
              >
                {purge.isPending && <Spinner />}
                {tg.recycle.purgeConfirm}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

const EXPORT_TONE: Record<ExportRec['state'], StatusTone> = {
  queued: 'neutral',
  running: 'info',
  ready: 'success',
  failed: 'danger',
}

function ExportsSection() {
  const list = useExports()
  const del = useDeleteExport()
  const prefs = useTablePrefs('exports')
  const items = list.data?.pages.flatMap((p) => p.items) ?? []
  const names = (e: ExportRec) =>
    e.spaces.map((s, i) => (
      <span key={`${s.spaceId}:${i}`}>
        {i > 0 && '、'}
        {s.open ? (
          <Link
            to={spaceUrls(s.spaceId).home()}
            className="underline underline-offset-4 hover:text-primary"
            data-slot="export-space-link"
          >
            {s.name || s.spaceId}
          </Link>
        ) : (
          s.name || s.spaceId
        )}
      </span>
    ))
  const plain = (e: ExportRec) => e.spaces.map((s) => s.name || s.spaceId).join('、')
  const state = (e: ExportRec) => <StatusDot tone={EXPORT_TONE[e.state]}>{tg.exports.state[e.state]}</StatusDot>
  const notes = (e: ExportRec) => (
    <>
      {(e.state === 'queued' || e.state === 'running') && (
        <div className="mt-1 max-w-sm" data-slot="export-job">
          <JobWatch id={e.id} />
        </div>
      )}
      {e.state === 'failed' && e.error && <div className="text-xs text-danger-text">{e.error}</div>}
      {e.warnings.length > 0 && (
        <div className="text-xs text-warning-text" data-slot="export-warnings">
          {tg.exports.warnings}：{e.warnings.join('；')}
        </div>
      )}
    </>
  )
  const download = (e: ExportRec) =>
    e.state === 'ready' ? (
      <RowAction
        iconOnly
        icon={<Download aria-hidden="true" />}
        label={tg.exports.download}
        ariaLabel={tg.exports.downloadFor(e.id)}
        render={<a href={exportDownloadUrl(e.id)} download />}
      />
    ) : null
  const menu = (e: ExportRec) => (
    <RowActionsMenu
      label={tl.pickLabel(plain(e))}
      actions={[
        {
          label: tg.exports.delete,
          icon: <Trash2 />,
          danger: true,
          disabled: del.isPending,
          onSelect: () => del.mutate(e.id),
        },
      ]}
    />
  )
  const both = (e: ExportRec) => (
    <>
      {download(e)}
      {menu(e)}
    </>
  )
  const columns: Column<ExportRec>[] = [
    {
      id: 'spaces',
      header: tl.exportCols.spaces,
      required: true,
      min: 220,
      weight: 4,
      cell: (e) => (
        <div className="min-w-0 py-1">
          <div className="truncate font-medium">{names(e)}</div>
          {e.history && <div className="text-xs text-muted-foreground">{tg.exports.history}</div>}
          {notes(e)}
        </div>
      ),
    },
    { id: 'state', header: tl.exportCols.state, min: 150, weight: 1.5, priority: 1, cell: state },
    {
      id: 'size',
      header: tl.exportCols.size,
      min: 90,
      weight: 1,
      priority: 3,
      cell: (e) => (e.state === 'ready' ? formatBytes(e.bytes) : ''),
    },
    {
      id: 'expires',
      header: tl.exportCols.expires,
      min: 150,
      weight: 1.5,
      priority: 2,
      cell: (e) => <span data-slot="export-expires">{tg.exports.expires(daysLeft(e.expires))}</span>,
    },
    {
      id: 'by',
      header: tl.exportCols.by,
      min: 200,
      weight: 2.5,
      priority: 4,
      cell: (e) => tg.exports.madeBy(e.madeBy.username, absoluteTime(e.created)),
    },
  ]
  return (
    <section aria-labelledby="exports-heading" className="min-w-0 space-y-3">
      <h2 id="exports-heading" className="text-base font-semibold">
        {tg.exports.title}
      </h2>
      <div data-slot="export-list" className="min-w-0">
        <DataTable
          toolbar={<ListToolbar help={<p>{tg.exports.help}</p>} />}
          card={{
            render: (e) => (
              <>
                <div className="truncate font-medium">{names(e)}</div>
                {e.history && <div className="text-xs text-muted-foreground">{tg.exports.history}</div>}
                <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                  {state(e)}
                  {e.state === 'ready' && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{formatBytes(e.bytes)}</span>
                    </>
                  )}
                  <span aria-hidden="true">·</span>
                  <span>{tg.exports.expires(daysLeft(e.expires))}</span>
                </div>
                <div className="mt-0.5 truncate text-xs text-muted-foreground">
                  {tg.exports.madeBy(e.madeBy.username, absoluteTime(e.created))}
                </div>
                {notes(e)}
              </>
            ),
            actions: both,
          }}
          prefs={prefs}
          columns={columns}
          rows={items}
          rowId={(e) => e.id}
          rowLabel={plain}
          rowAttrs={(e) => ({ 'data-export': e.id, 'data-state': e.state })}
          loading={list.isPending}
          error={list.isError && !list.data ? tg.exports.loadFailed : undefined}
          onRetry={() => void list.refetch()}
          empty={tg.exports.empty}
          actions={both}
        />
      </div>
    </section>
  )
}
