import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import {
  Archive,
  ArchiveRestore,
  Ban,
  CircleCheck,
  Download,
  Eye,
  Globe,
  GlobeLock,
  HardDrive,
  Lock,
  LockOpen,
  MoreHorizontal,
  ExternalLink,
  Pin,
  PinOff,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  Building2,
  Trash2,
  UserRoundCheck,
  UserRoundCog,
} from 'lucide-react'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import {
  useAdminSpacesPage,
  useArchiveSpace,
  useEvictSpace,
  usePutSpaceStorage,
  useResizeSpace,
  useRestoreSpace,
  useSetSpaceDisabled,
  useTakeOverSpace,
  useTransferSpace,
  useUserSearch,
  USER_SEARCH_LIMIT,
} from '@/api/admin'
import { useSession } from '@/api/hooks'
import type { AdminSpace, CacheState, ConfirmAction, SpaceSort, User } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { DataTable, RowAction, type Column } from '@/components/ui/data-table'
import { FilterChip, ToggleChip } from '@/components/ui/filter-chip'
import { Input } from '@/components/ui/input'
import { ListToolbar } from '@/components/ui/list-toolbar'
import { Label } from '@/components/ui/label'
import { NativeSelect } from '@/components/ui/native-select'
import { can, memberOf } from '@/lib/access'
import { formatBytes } from '@/lib/bytes'
import { absoluteTime } from '@/lib/time'
import { tg } from '@/i18n/manage'
import { BulkBar } from './manage/BulkBar'
import { BulkDialog } from './manage/BulkDialog'
import { DeleteSpaceDialog } from './manage/DeleteSpaceDialog'
import { ExportDialog } from './manage/ExportDialog'
import { MoveSpaceTenantDialog } from './manage/MoveSpaceTenantDialog'
import { LocationBadge, useIsSite } from './manage/shared'
import { StatusDot } from './StatusDot'
import { useScope } from './TenantScope'
import { actionError } from './spaceActionError'
import { TakedownDialog } from './TakedownDialog'
import { useLiftTakedown } from './useLiftTakedown'
import { useFeature } from '@/lib/features'
import { isOn, useWhileClosed } from '@/lib/known'
import { ViewDialog } from './manage/ViewDialog'
import { spaceUrls } from '@/lib/urls'
import { useCursorPages } from '@/lib/useCursorPages'
import { useDebounced } from '@/lib/useDebounced'
import { useTablePrefs } from '@/lib/tablePrefs'
import { tc } from '@/i18n/console'
import { t } from '@/i18n'
import { ta } from '@/i18n/admin'
import { tp } from '@/i18n/publish'
import { tmv } from '@/i18n/tenantMoves'
import { ts } from '@/i18n/storage'

const isSort = (v: string): v is SpaceSort => v === 'created' || v === 'name' || v === 'bytes' || v === 'lastUsed'

type Action = {
  kind:
    | 'transfer'
    | 'takeover'
    | 'movetenant'
    | 'disable'
    | 'delete'
    | 'evict'
    | 'archive'
    | 'view'
    | 'export'
    | 'takedown'
    | 'lift'
  space: AdminSpace
}

// A space is active, switched off by an administrator, or has its public pages taken down.
const statusDot = (s: AdminSpace) =>
  s.disabled ? (
    <StatusDot tone="warning" wrap>
      {s.disabledBy === 'site' ? ta.spaces.disabledBySite : ta.spaces.disabled}
    </StatusDot>
  ) : s.publishing?.takenDown ? (
    <StatusDot tone="warning" wrap>
      {s.publishing.takenDownBy === 'site' ? tp.admin.badgeBySite : tp.admin.badge}
    </StatusDot>
  ) : (
    <StatusDot tone="success">{ta.spaces.active}</StatusDot>
  )

// What the remote filter offers (and what an address may seed it with).
const REMOTE_FILTERS = ['', 'none', 'ok', 'offline', 'error', 'rescued'] as const

// Every space on the server, a page at a time, with what an administrator may do
// to one. The list is read from stored values only: the server never walks the
// spaces to answer it, so sizes are as old as the last measurement.
export function SpacesPanel() {
  // What to show: all spaces, those past their deadline for a remote, or those in one cache state.
  // The address can say it (the home's "View all": ?remote=error, ?filter=overdue): what it names is where the list starts.
  const [seed] = useSearchParams()
  // The address may give a search (a public site's "Open in All spaces": ?q=name).
  const [text, setText] = useState(() => seed.get('q') ?? '')
  const q = useDebounced(text.trim(), 300)
  const [filter, setFilter] = useState(() => (seed.get('filter') === 'overdue' ? 'overdue' : ''))
  const site = useIsSite()
  const prefs = useTablePrefs('admin-spaces')
  const [sort, setSort] = useState<{ key: SpaceSort; order: 'asc' | 'desc' }>(() => {
    // The address can say it too (the storage page's "View all": ?sort=bytes&order=desc).
    const key = seed.get('sort') ?? ''
    const order = seed.get('order')
    return isSort(key)
      ? {
          key,
          order: order === 'asc' || order === 'desc' ? order : key === 'created' || key === 'name' ? 'asc' : 'desc',
        }
      : { key: 'created', order: 'asc' }
  })
  const [remote, setRemote] = useState(() => {
    const r = seed.get('remote') ?? ''
    return (REMOTE_FILTERS as readonly string[]).includes(r) ? r : ''
  })
  const [idle, setIdle] = useState('')
  const [pinnedOnly, setPinnedOnly] = useState(false)
  const [exemptOnly, setExemptOnly] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [bulk, setBulk] = useState<ConfirmAction | null>(null)
  const params = {
    q: q || undefined,
    cache: filter === 'overdue' ? undefined : (filter as CacheState) || undefined,
    overdue: filter === 'overdue' || undefined,
    sort: sort.key,
    order: sort.order,
    remote: (remote || undefined) as 'none' | 'ok' | 'offline' | 'error' | 'rescued' | undefined,
    idleDays: idle ? Number(idle) : undefined,
    pinned: pinnedOnly || undefined,
    exempt: exemptOnly || undefined,
    limit: prefs.prefs.pageSize,
  }
  const pages = useCursorPages(JSON.stringify(params))
  const spaces = useAdminSpacesPage({ ...params, cursor: pages.cursor || undefined })
  const setDisabled = useSetSpaceDisabled()
  const lift = useLiftTakedown()
  const putStorage = usePutSpaceStorage()
  const restoreSpace = useRestoreSpace()
  const [action, setAction] = useState<Action | null>(null)

  const items = spaces.data?.items ?? []
  const next = spaces.data?.next ?? ''
  const enable = async (s: AdminSpace) => {
    try {
      await setDisabled.mutateAsync({ id: s.id, disabled: false })
      toast.success(ta.spaces.enabledDone)
    } catch (e) {
      toast.error(actionError(e))
    }
  }

  const changeStorage = async (
    s: AdminSpace,
    input: { pin?: boolean; exempt?: boolean; keep?: boolean },
    done: string,
  ) => {
    try {
      await putStorage.mutateAsync({ id: s.id, ...input })
      toast.success(done)
    } catch (e) {
      toast.error(e instanceof ApiError && e.message ? e.message : ts.spaces.changeFailed)
    }
  }

  const restore = async (s: AdminSpace) => {
    try {
      await restoreSpace.mutateAsync(s.id)
      toast.success(ts.spaces.restoreDone)
    } catch (e) {
      toast.error(e instanceof ApiError && e.message ? e.message : ts.spaces.restoreFailed)
    }
  }

  const columns = useMemo<Column<AdminSpace>[]>(
    () => [
      {
        id: 'name',
        header: ta.spaces.name,
        required: true,
        min: 180,
        sortKey: 'name',
        cell: (s) => (
          <div className="flex min-w-0 items-center gap-x-2">
            <span className="truncate font-medium">{s.name}</span>
            {s.personal && <Badge variant="outline">{ta.spaces.personal}</Badge>}
          </div>
        ),
      },
      {
        id: 'owner',
        header: ta.spaces.owner,
        min: 140,
        priority: 2,
        cell: (s) =>
          s.owner ? (
            <>
              <div className="truncate">{s.owner.name}</div>
              <div className="truncate text-xs text-muted-foreground">{s.owner.username}</div>
            </>
          ) : (
            <span className="text-muted-foreground">{ta.spaces.noOwner}</span>
          ),
      },
      {
        id: 'members',
        header: ta.spaces.members,
        min: 80,
        priority: 5,
        align: 'right',
        cell: (s) => s.members,
      },
      {
        id: 'size',
        header: ta.spaces.size,
        min: 100,
        priority: 3,
        sortKey: 'bytes',
        cell: (s) => <SizeCell space={s} />,
      },
      {
        id: 'where',
        header: tg.spaces.where,
        min: 130,
        priority: 6,
        cell: (s) => (
          <LocationBadge location={s.location} counted={s.counted} mode={s.storage.mode} target={s.storage.target} />
        ),
      },
      {
        id: 'sync',
        header: ta.spaces.sync,
        min: 100,
        priority: 7,
        cell: (s) => ta.spaces.syncStates[s.sync],
      },
      {
        id: 'status',
        header: ta.spaces.status,
        min: 90,
        priority: 2,
        cell: statusDot,
      },
      {
        id: 'cache',
        header: ts.spaces.cache,
        min: 170,
        priority: 4,
        cell: (s) => (
          <div data-slot="space-cache">
            <CacheCell space={s} />
          </div>
        ),
      },
      {
        id: 'created',
        header: tc.users.cols.created,
        min: 140,
        priority: 8,
        sortKey: 'created',
        cell: (s) => <time dateTime={s.created}>{absoluteTime(s.created)}</time>,
      },
    ],
    [],
  )

  const filtered = filter !== '' || remote !== '' || idle !== '' || pinnedOnly || exemptOnly
  const rowActions = (s: AdminSpace, menuOnly = false) => (
    <RowActions
      menuOnly={menuOnly}
      space={s}
      site={site}
      onAction={(kind) => (kind === 'lift' ? void lift(s.id) : setAction({ kind, space: s }))}
      onEnable={() => void enable(s)}
      onPin={() =>
        void changeStorage(
          s,
          { pin: !s.storage.pinned },
          s.storage.pinned ? ts.spaces.unpinnedDone : ts.spaces.pinnedDone,
        )
      }
      onExempt={() => void changeStorage(s, { exempt: !s.storage.exempt }, ts.spaces.exemptDone)}
      onKeep={() =>
        void changeStorage(s, { keep: !s.storage.kept }, s.storage.kept ? ts.spaces.unkeepDone : ts.spaces.keepDone)
      }
      onRestore={() => void restore(s)}
    />
  )
  return (
    <div className="min-w-0 space-y-4">
      <DataTable
        toolbar={
          <ListToolbar
            search={{
              value: text,
              onChange: setText,
              label: ta.spaces.search,
              placeholder: ta.spaces.searchPlaceholder,
            }}
            help={
              <>
                <p>{ta.spaces.help}</p>
                {!site && <p className="mt-2">{tg.spaces.personalNote}</p>}
              </>
            }
            active={filtered}
            onClear={() => {
              setFilter('')
              setRemote('')
              setIdle('')
              setPinnedOnly(false)
              setExemptOnly(false)
            }}
          >
            <FilterChip
              name="filter"
              label={ts.spaces.filter}
              allLabel={ts.spaces.filterAll}
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'overdue', label: ts.spaces.filterOverdue },
                ...(['local', 'full', 'partial', 'evicted', 'archived'] as const).map((c) => ({
                  value: c,
                  label: ts.spaces.caches[c],
                })),
              ]}
            />
            <FilterChip
              name="remote"
              label={tg.spaces.remote}
              allLabel={tg.spaces.remotes['']}
              value={remote}
              onChange={setRemote}
              options={REMOTE_FILTERS.filter((k) => k !== '').map((k) => ({ value: k, label: tg.spaces.remotes[k] }))}
            />
            <FilterChip
              name="idle"
              label={tg.spaces.idle}
              allLabel={tg.spaces.idles['']}
              value={idle}
              onChange={setIdle}
              options={(['30', '90', '180'] as const).map((k) => ({ value: k, label: tg.spaces.idles[k] }))}
            />
            <ToggleChip name="pinned" label={tg.spaces.pinned} on={pinnedOnly} onChange={setPinnedOnly} />
            <ToggleChip name="exempt" label={tg.spaces.exempt} on={exemptOnly} onChange={setExemptOnly} />
          </ListToolbar>
        }
        card={{
          href: (s) => spaceUrls(s.id).home(),
          render: (s) => (
            <>
              <div className="flex min-w-0 items-center gap-x-2">
                <span className="truncate font-medium pointer-coarse:leading-5">{s.name}</span>
                {s.personal && <Badge variant="outline">{ta.spaces.personal}</Badge>}
              </div>
              <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 pointer-coarse:mt-0.5 text-xs text-muted-foreground">
                {statusDot(s)}
                <span aria-hidden="true">·</span>
                <span>{s.sizeBytes !== null ? formatBytes(s.sizeBytes) : ta.spaces.notMeasured}</span>
                <span aria-hidden="true">·</span>
                <span className="truncate">{s.owner ? s.owner.name : ta.spaces.noOwner}</span>
              </div>
            </>
          ),
          actions: (s) => rowActions(s, true),
        }}
        prefs={prefs}
        columns={columns}
        rows={items}
        rowId={(s) => s.id}
        rowLabel={(s) => s.name}
        rowAttrs={(s) => ({ 'data-space': s.id })}
        loading={spaces.isPending}
        fetching={spaces.isFetching && !spaces.isPending}
        error={spaces.isError ? t.fmt.labeled(ta.spaces.loadFailed, spaces.error.message) : undefined}
        onRetry={() => void spaces.refetch()}
        empty={q ? ta.spaces.noMatch(q) : filtered ? tc.lists.noMatch : ta.spaces.empty}
        paging={{
          page: pages.page,
          hasPrev: pages.hasPrev,
          hasNext: next !== '',
          onPrev: pages.prev,
          onNext: () => pages.next(next),
        }}
        sort={sort}
        onSort={(s) => isSort(s.key) && setSort({ key: s.key, order: s.order })}
        selection={{ selected: picked, onChange: setPicked }}
        bulk={
          <BulkBar
            count={picked.size}
            actions={
              site
                ? ['delete_spaces', 'disable_spaces', 'enable_spaces', 'export', 'evict', 'pin', 'unpin']
                : ['delete_spaces', 'disable_spaces', 'enable_spaces', 'export']
            }
            onAction={setBulk}
            onClear={() => setPicked(new Set())}
          />
        }
        actions={(s) => rowActions(s)}
      />

      {action?.kind === 'transfer' && <TransferDialog space={action.space} onClose={() => setAction(null)} />}
      {action?.kind === 'takeover' && <TakeOverDialog space={action.space} onClose={() => setAction(null)} />}
      {action?.kind === 'movetenant' && <MoveSpaceTenantDialog space={action.space} onClose={() => setAction(null)} />}
      {action?.kind === 'disable' && <DisableDialog space={action.space} onClose={() => setAction(null)} />}
      {action?.kind === 'takedown' && <TakedownDialog space={action.space} onClose={() => setAction(null)} />}
      {action?.kind === 'delete' && (
        <DeleteSpaceDialog
          id={action.space.id}
          name={action.space.name}
          personal={action.space.personal}
          onClose={() => setAction(null)}
        />
      )}
      {action?.kind === 'view' && (
        <ViewDialog space={action.space.id} name={action.space.name} onClose={() => setAction(null)} />
      )}
      {action?.kind === 'export' && (
        <ExportDialog
          request={{ spaces: [action.space.id] }}
          name={action.space.name}
          onClose={() => setAction(null)}
        />
      )}
      {bulk && (
        <BulkDialog
          action={bulk}
          label={tg.bulk.actions[bulk]}
          request={{ spaces: [...picked] }}
          onClose={() => {
            setBulk(null)
            setPicked(new Set())
          }}
        />
      )}
      {action?.kind === 'evict' && <EvictDialog space={action.space} onClose={() => setAction(null)} />}
      {action?.kind === 'archive' && <ArchiveDialog space={action.space} onClose={() => setAction(null)} />}
    </div>
  )
}

function RowActions({
  menuOnly = false,
  space: s,
  site,
  onAction,
  onEnable,
  onPin,
  onExempt,
  onKeep,
  onRestore,
}: {
  // The card of a phone is itself the way to open the space.
  menuOnly?: boolean
  space: AdminSpace
  site: boolean
  onAction: (kind: Action['kind']) => void
  onEnable: () => void
  onPin: () => void
  onExempt: () => void
  onKeep: () => void
  onRestore: () => void
}) {
  const sp = ta.spaces
  const [open, setOpen] = useState(false)
  const viewing = useWhileClosed(open, useFeature('features.adminView'))
  const me = useSession().data?.user
  const scope = useScope()
  // As the server has it: a personal space never, and inside another organization's scope only in the site's. What one
  // owns already is left as it is.
  const mayTakeOver =
    can(me, 'tenant.spaces.takeover') &&
    !s.personal &&
    s.owner?.id !== me?.id &&
    (scope === null || memberOf(me, scope))
  return (
    <>
      {!menuOnly && (
        <RowAction
          iconOnly
          icon={<ExternalLink aria-hidden="true" />}
          label={sp.open}
          ariaLabel={t.fmt.labeled(sp.open, s.name)}
          render={<Link to={spaceUrls(s.id).home()} />}
        />
      )}
      <DropdownMenu open={open} onOpenChange={setOpen}>
        <DropdownMenuTrigger render={<Button variant="ghost" aria-label={sp.moreFor(s.name)} />}>
          <MoreHorizontal />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-48">
          <DropdownMenuItem disabled={s.personal} onClick={() => onAction('transfer')}>
            <UserRoundCog />
            {sp.transfer}
          </DropdownMenuItem>
          {mayTakeOver && (
            <DropdownMenuItem onClick={() => onAction('takeover')}>
              <UserRoundCheck />
              {sp.takeover}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem disabled={s.personal} onClick={() => onAction('movetenant')}>
            <Building2 />
            {tmv.space.action}
          </DropdownMenuItem>
          {/* What the site did, only the site undoes (409 site_decision): an organization is told so, not offered it. */}
          {s.disabled && s.disabledBy === 'site' && !site ? (
            <DropdownMenuItem disabled>
              <Ban />
              {ta.spaces.enableBySite}
            </DropdownMenuItem>
          ) : s.disabled ? (
            <DropdownMenuItem onClick={onEnable}>
              <CircleCheck />
              {sp.enable}
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onClick={() => onAction('disable')}>
              <Ban />
              {sp.disable}
            </DropdownMenuItem>
          )}
          {/* Public pages (5.11): only a space with a public name has any. */}
          {s.publishing &&
            (s.publishing.takenDown && s.publishing.takenDownBy === 'site' && !site ? (
              <DropdownMenuItem disabled>
                <Globe />
                {tp.admin.liftBySite}
              </DropdownMenuItem>
            ) : s.publishing.takenDown ? (
              <DropdownMenuItem onClick={() => onAction('lift')}>
                <Globe />
                {tp.admin.lift}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem onClick={() => onAction('takedown')}>
                <GlobeLock />
                {tp.admin.action}
              </DropdownMenuItem>
            ))}
          {/* The audited view is the feature features.adminView; a site administrator is not bound by it. */}
          {(site || isOn(viewing)) && (
            <DropdownMenuItem onClick={() => onAction('view')}>
              <Eye />
              {tg.spaces.view}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={() => onAction('export')}>
            <Download />
            {tg.spaces.export}
          </DropdownMenuItem>
          {site && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onPin}>
                {s.storage.pinned ? <PinOff /> : <Pin />}
                {s.storage.pinned ? ts.spaces.unpin : ts.spaces.pin}
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onExempt}>
                {s.storage.exempt ? <ShieldOff /> : <ShieldCheck />}
                {s.storage.exempt ? ts.spaces.exemptOff : ts.spaces.exemptOn}
              </DropdownMenuItem>
              <DropdownMenuItem
                disabled={
                  s.storage.cache === 'local' ||
                  s.storage.cache === 'evicted' ||
                  s.storage.cache === 'archived' ||
                  s.storage.cache === 'restoring' ||
                  s.storage.pinned ||
                  s.storage.exempt
                }
                onClick={() => onAction('evict')}
              >
                <HardDrive />
                {ts.spaces.evict}
              </DropdownMenuItem>
            </>
          )}
          <DropdownMenuSeparator />
          {/* Keeping a space from archiving is the tenant's own: its administrators and the site's alike. */}
          <DropdownMenuItem onClick={onKeep}>
            {s.storage.kept ? <LockOpen /> : <Lock />}
            {s.storage.kept ? ts.spaces.unkeep : ts.spaces.keep}
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={
              s.storage.cache === 'archived' ||
              s.storage.cache === 'restoring' ||
              s.storage.pinned ||
              s.storage.exempt ||
              s.storage.kept === true
            }
            onClick={() => onAction('archive')}
          >
            <Archive />
            {ts.spaces.archive}
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={s.storage.cache !== 'archived' && s.storage.cache !== 'evicted'}
            onClick={onRestore}
          >
            <ArchiveRestore />
            {ts.spaces.restore}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={() => onAction('delete')}>
            <Trash2 />
            {tg.spaces.delete}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}

// What the copy on the server is, with the marks that keep it, and what the
// storage policy asks of the space.
function CacheCell({ space: s }: { space: AdminSpace }) {
  const st = s.storage
  const c = ts.spaces
  return (
    <div className="grid gap-0.5">
      <div className="flex flex-wrap items-center gap-1">
        <span title={c.cacheHelp[st.cache]}>{c.caches[st.cache]}</span>
        {st.pinned && <Badge variant="secondary">{c.pinned}</Badge>}
        {st.exempt && <Badge variant="outline">{c.exempt}</Badge>}
        {st.kept && <Badge variant="secondary">{c.kept}</Badge>}
        {st.cache === 'restoring' && st.restore && (
          <span className="text-xs text-muted-foreground">{c.restoreEta(st.restore.eta)}</span>
        )}
      </div>
      {st.archivedAt && (st.cache === 'archived' || st.cache === 'restoring') && (
        <span className="text-xs text-muted-foreground">{c.archivedAt(absoluteTime(st.archivedAt))}</span>
      )}
      <span className="text-xs text-muted-foreground">
        {st.lastUsed ? c.lastUsed(absoluteTime(st.lastUsed)) : c.neverUsed}
      </span>
      {st.cache !== 'local' && (
        <span className="text-xs text-muted-foreground">
          {c.sizes(formatBytes(st.cloneBytes), formatBytes(st.indexBytes))}
        </span>
      )}
      {st.assets === 'repository' && (
        <span className="text-xs text-muted-foreground">{c.assetsIn(formatBytes(st.assetCacheBytes))}</span>
      )}
      {st.assets === 'disk' && <span className="text-xs text-muted-foreground">{c.assetsOnDisk}</span>}
      {st.remote && (
        <span className={`text-xs ${st.remote.overdue ? 'text-danger-text' : 'text-warning-text'}`}>
          {c.deadline(absoluteTime(st.remote.deadline), st.remote.overdue)}
        </span>
      )}
    </div>
  )
}

function EvictDialog({ space, onClose }: { space: AdminSpace; onClose: () => void }) {
  const c = ts.spaces
  const evict = useEvictSpace()
  const [error, setError] = useState('')
  const confirm = async () => {
    setError('')
    try {
      await evict.mutateAsync(space.id)
      toast.success(c.evictedDone)
      onClose()
    } catch (e) {
      if (!(e instanceof ApiError)) return setError(c.changeFailed)
      // busy says what keeps the space (in the server's words); the others have a sentence of their own.
      if (e.code === 'busy') setError(e.serverMessage ? `${c.errors.busy} ${e.serverMessage}` : c.errors.busy)
      else if (e.code === 'conflict') setError(c.errors.conflict)
      else if (e.code === 'unavailable') setError(c.errors.unavailable)
      else setError(e.message || c.changeFailed)
    }
  }
  return (
    <AlertDialog open onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{c.evictTitle(space.name)}</AlertDialogTitle>
          <AlertDialogDescription>{c.evictHelp}</AlertDialogDescription>
        </AlertDialogHeader>
        <FormNotice>{error}</FormNotice>
        <AlertDialogFooter>
          <AlertDialogCancel>{ta.spaces.cancel}</AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            busy={evict.isPending && c.evictConfirm}
            onClick={() => void confirm()}
          >
            {c.evictConfirm}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

function ArchiveDialog({ space, onClose }: { space: AdminSpace; onClose: () => void }) {
  const c = ts.spaces
  const archive = useArchiveSpace()
  const [error, setError] = useState('')
  const confirm = async () => {
    setError('')
    try {
      await archive.mutateAsync(space.id)
      toast.success(c.archivedDone)
      onClose()
    } catch (e) {
      if (!(e instanceof ApiError)) return setError(c.changeFailed)
      // busy says what keeps the space, in the server's words (`reason`); archive_needs_remote has its own text.
      const reason = (e.body as { reason?: unknown } | undefined)?.reason
      if (e.code === 'busy')
        setError(typeof reason === 'string' && reason ? `${c.errors.archiveBusy} ${reason}` : c.errors.archiveBusyPlain)
      else setError(e.message || c.changeFailed)
    }
  }
  return (
    <AlertDialog open onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{c.archiveTitle(space.name)}</AlertDialogTitle>
          <AlertDialogDescription>{c.archiveHelp}</AlertDialogDescription>
        </AlertDialogHeader>
        <FormNotice>{error}</FormNotice>
        <AlertDialogFooter>
          <AlertDialogCancel>{ta.spaces.cancel}</AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            busy={archive.isPending && c.archiveConfirm}
            onClick={() => void confirm()}
          >
            {c.archiveConfirm}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

// The stored size, or a dash until the server has measured it, and a way to
// measure this one space now.
function SizeCell({ space: s }: { space: AdminSpace }) {
  const sp = ta.spaces
  const resize = useResizeSpace()
  const measure = async () => {
    try {
      await resize.mutateAsync(s.id)
    } catch (e) {
      toast.error(t.fmt.labeled(sp.measureFailed, e instanceof Error ? e.message : ''))
    }
  }
  const measured = s.sizeBytes !== null
  return (
    <div className="flex items-center gap-1.5 whitespace-nowrap">
      <span
        className={`tabular-nums ${measured ? '' : 'text-muted-foreground'}`}
        title={s.sizeAt ? `${sp.measuredAt(absoluteTime(s.sizeAt))}. ${sp.measureHelp}` : sp.measureHelp}
      >
        {s.sizeBytes !== null ? formatBytes(s.sizeBytes) : sp.notMeasured}
      </span>
      {measured ? (
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          busy={resize.isPending && sp.measure}
          onClick={() => void measure()}
          aria-label={t.fmt.labeled(sp.measure, s.name)}
          title={sp.measure}
        >
          <RefreshCw className="size-3" />
        </Button>
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          busy={resize.isPending && sp.measuring}
          onClick={() => void measure()}
          aria-label={t.fmt.labeled(sp.measure, s.name)}
        >
          <RefreshCw aria-hidden="true" />
          {sp.measure}
        </Button>
      )}
    </div>
  )
}

function TransferDialog({ space, onClose }: { space: AdminSpace; onClose: () => void }) {
  const sp = ta.spaces
  const transfer = useTransferSpace()
  // Who to hand the space to is looked for on the server, a few at a time: a server
  // with many accounts is never asked for all of them.
  const [term, setTerm] = useState('')
  const found = useUserSearch(useDebounced(term.trim(), 250))
  const [chosen, setChosen] = useState<User | null>(null)
  const [error, setError] = useState('')
  const userId = chosen?.id ?? ''
  const matches = (found.data?.users ?? []).filter((u) => u.id !== space.owner?.id)
  // The person already picked stays in the list while the search moves on.
  const choices = chosen && !matches.some((u) => u.id === chosen.id) ? [chosen, ...matches] : matches
  const truncated = (found.data?.users.length ?? 0) >= USER_SEARCH_LIMIT

  const submit = async () => {
    if (!userId || transfer.isPending) return
    setError('')
    try {
      await transfer.mutateAsync({ id: space.id, userId })
      toast.success(sp.transferred(chosen?.name ?? ''))
      onClose()
    } catch (e) {
      setError(actionError(e))
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent sheet className="sm:max-w-md">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <DialogHeader>
            <DialogTitle>{sp.transferTitle(space.name)}</DialogTitle>
            <DialogDescription>{sp.transferHelp}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="transfer-search">{sp.transferSearch}</Label>
            <Input
              id="transfer-search"
              type="search"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              placeholder={sp.transferSearchHint}
              autoComplete="off"
              spellCheck={false}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="transfer-to">{sp.transferTo}</Label>
            <NativeSelect
              id="transfer-to"
              value={userId}
              onChange={(e) => setChosen(choices.find((u) => u.id === e.target.value) ?? null)}
              disabled={found.isPending}
            >
              <option value="">{sp.transferChoose}</option>
              {choices.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.username})
                </option>
              ))}
            </NativeSelect>
            {found.isError ? (
              <p className="text-xs text-danger-text">{t.fmt.labeled(sp.transferSearchFailed, found.error.message)}</p>
            ) : (
              !found.isPending && (
                <p className="text-xs text-muted-foreground">
                  {matches.length === 0 ? sp.transferNoMatch : truncated ? sp.transferNarrow(USER_SEARCH_LIMIT) : ''}
                </p>
              )
            )}
          </div>
          <FormNotice>{error}</FormNotice>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {sp.cancel}
            </Button>
            <Button type="submit" busy={transfer.isPending && sp.transferConfirm} disabled={!userId}>
              {sp.transferConfirm}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

// The administrator becomes the owner, with the reason the owners before are told (docs/api.md, "Taking over a space").
function TakeOverDialog({ space, onClose }: { space: AdminSpace; onClose: () => void }) {
  const sp = ta.spaces
  const takeOver = useTakeOverSpace()
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const submit = async () => {
    if (takeOver.isPending || reason.trim() === '') return
    setError('')
    try {
      await takeOver.mutateAsync({ id: space.id, reason: reason.trim() })
      toast.success(sp.takenOver(space.name))
      onClose()
    } catch (e) {
      setError(e instanceof ApiError && e.code === 'viewer_cannot_own' ? sp.errors.viewerTakeover : actionError(e))
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent sheet className="sm:max-w-md">
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
        >
          <DialogHeader>
            <DialogTitle>{sp.takeoverTitle(space.name)}</DialogTitle>
            <DialogDescription>{sp.takeoverHelp}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Label htmlFor="takeover-reason">{sp.takeoverReason}</Label>
            <Input
              id="takeover-reason"
              value={reason}
              required
              maxLength={500}
              onChange={(e) => setReason(e.target.value)}
              aria-describedby="takeover-reason-help"
              autoComplete="off"
            />
            <p id="takeover-reason-help" className="text-xs text-muted-foreground">
              {sp.takeoverReasonHelp}
            </p>
          </div>
          <FormNotice>{error}</FormNotice>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>
              {sp.cancel}
            </Button>
            <Button type="submit" busy={takeOver.isPending && sp.takeoverConfirm} disabled={reason.trim() === ''}>
              {sp.takeoverConfirm}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function DisableDialog({ space, onClose }: { space: AdminSpace; onClose: () => void }) {
  const sp = ta.spaces
  const disable = useSetSpaceDisabled()
  const [error, setError] = useState('')
  const confirm = async () => {
    setError('')
    try {
      await disable.mutateAsync({ id: space.id, disabled: true })
      toast.success(sp.disabledDone)
      onClose()
    } catch (e) {
      setError(actionError(e))
    }
  }
  return (
    <AlertDialog open onOpenChange={(o) => !o && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{sp.disableTitle(space.name)}</AlertDialogTitle>
          <AlertDialogDescription>{sp.disableHelp}</AlertDialogDescription>
        </AlertDialogHeader>
        <FormNotice>{error}</FormNotice>
        <AlertDialogFooter>
          <AlertDialogCancel>{sp.cancel}</AlertDialogCancel>
          {/* Not AlertDialogAction: the dialog stays open if the server refuses. */}
          <Button
            type="button"
            variant="destructive"
            busy={disable.isPending && sp.disableConfirm}
            onClick={() => void confirm()}
          >
            {sp.disableConfirm}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
