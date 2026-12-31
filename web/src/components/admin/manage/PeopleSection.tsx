import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Eye, Trash2 } from 'lucide-react'
import { usePeoplePage } from '@/api/manage'
import type { ConfirmAction, PeopleParams, PeopleSort, StoragePerson } from '@/api/types'
import { SettingsSection } from '@/components/settings/SettingsParts'
import { DataTable, RowAction, type Column } from '@/components/ui/data-table'
import { FilterChip } from '@/components/ui/filter-chip'
import { ListToolbar } from '@/components/ui/list-toolbar'
import { formatBytes } from '@/lib/bytes'
import { absoluteTime } from '@/lib/time'
import { useAccountActs, useAdminPaths, useConsoleOrganization } from '../TenantScope'
import { RowActionsMenu } from '../RowActionsMenu'
import { StatusDot } from '../StatusDot'
import { useCursorPages } from '@/lib/useCursorPages'
import { useDebounced } from '@/lib/useDebounced'
import { useTablePrefs } from '@/lib/tablePrefs'
import { t } from '@/i18n'
import { tc } from '@/i18n/console'
import { tg } from '@/i18n/manage'
import { Avatar } from '@/components/people/Avatar'
import { useAcrossSite } from '../TenantScope'
import { BulkBar } from './BulkBar'
import { BulkDialog } from './BulkDialog'
import { DeletePersonDialog } from './DeletePersonDialog'

type Filter = '' | 'dormant' | 'some' | 'none' | 'grace' | 'overdue' | 'inactive' | 'disabled'
const SORTS: readonly PeopleSort[] = ['held', 'bytes', 'lastActive', 'created', 'spaces']
const isSort = (v: string): v is PeopleSort => (SORTS as readonly string[]).includes(v)
const BY_HELD = { key: 'held', order: 'desc' } as const
const INACTIVE_DAYS = 90

function paramsOf(filter: Filter): Partial<PeopleParams> {
  switch (filter) {
    case 'dormant':
      return { dormant: true }
    case 'some':
    case 'none':
      return { remote: filter }
    case 'grace':
    case 'overdue':
      return { deadline: filter }
    case 'inactive':
      return { inactiveDays: INACTIVE_DAYS }
    case 'disabled':
      return { disabled: true }
    default:
      return {}
  }
}

// Every person and what they hold, a page at a time, in the order asked for (a click on a header). The numbers are
// stored measurements; the person's own page has the rest.
// A person who has been idle for long, and an account that is switched off, each as a dot with its word.
const statusDots = (p: StoragePerson) => (
  <>
    {p.dormant && <StatusDot tone="warning">{tg.people.isDormant}</StatusDot>}
    {p.user.disabled && <StatusDot tone="neutral">{tg.people.isDisabled}</StatusDot>}
  </>
)

const LAST_ACTIVE: Column<StoragePerson> = {
  id: 'lastActive',
  header: tg.people.lastActive,
  min: 140,
  priority: 4,
  sortKey: 'lastActive',
  cell: (p) =>
    p.lastActive ? (
      <time dateTime={p.lastActive}>{absoluteTime(p.lastActive)}</time>
    ) : (
      <span className="text-muted-foreground">{tg.people.never}</span>
    ),
}

export function PeopleSection() {
  const { userPath: adminUserPath } = useAdminPaths()
  // An organization's console has no page of a person and does not act on their account: it lists what they hold.
  const accounts = useConsoleOrganization() === null
  // When people were last active is told across the site only (docs/api.md, "Storage management").
  const site = useAcrossSite()
  const acts = useAccountActs()
  const prefs = useTablePrefs('storage-people')
  const [text, setText] = useState('')
  const q = useDebounced(text.trim(), 300)
  const [asked, setFilter] = useState<Filter>('')
  const filter = asked === 'inactive' && !site ? '' : asked
  const [order, setSort] = useState<{ key: PeopleSort; order: 'asc' | 'desc' }>(BY_HELD)
  const sort = order.key === 'lastActive' && !site ? BY_HELD : order
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [bulk, setBulk] = useState<ConfirmAction | null>(null)
  const [deleting, setDeleting] = useState<StoragePerson | null>(null)
  const params: PeopleParams = {
    q: q || undefined,
    sort: sort.key,
    order: sort.order,
    limit: prefs.prefs.pageSize,
    ...paramsOf(filter),
  }
  const pages = useCursorPages(JSON.stringify(params))
  const list = usePeoplePage({ ...params, cursor: pages.cursor || undefined })
  const rows = list.data?.items ?? []
  const next = list.data?.next ?? ''

  const columns = useMemo<Column<StoragePerson>[]>(
    () => [
      {
        id: 'name',
        header: tg.people.name,
        required: true,
        min: 180,
        cell: (p) => (
          <div className="flex min-w-0 items-center gap-3">
            <Avatar id={p.user.id} name={p.user.name} username={p.user.username} />
            <div className="min-w-0">
              <div className="truncate font-medium">{p.user.name}</div>
              <div className="truncate text-xs text-muted-foreground">{p.user.username}</div>
            </div>
          </div>
        ),
      },
      {
        id: 'spaces',
        header: tg.people.spaces,
        min: 80,
        priority: 3,
        sortKey: 'spaces',
        align: 'right',
        cell: (p) => p.spaces,
      },
      {
        id: 'usage',
        header: tg.people.usage,
        min: 110,
        priority: 2,
        sortKey: 'bytes',
        align: 'right',
        cell: (p) => formatBytes(p.usageBytes),
      },
      {
        id: 'held',
        header: tg.people.held,
        min: 120,
        priority: 2,
        sortKey: 'held',
        align: 'right',
        cell: (p) => formatBytes(p.heldBytes),
      },
      ...(site ? [LAST_ACTIVE] : []),
      {
        id: 'created',
        header: tc.users.cols.created,
        min: 140,
        priority: 6,
        sortKey: 'created',
        cell: (p) => <time dateTime={p.created}>{absoluteTime(p.created)}</time>,
      },
      {
        id: 'status',
        header: tg.people.status,
        min: 110,
        priority: 5,
        cell: statusDots,
      },
    ],
    [site],
  )

  const menu = (p: StoragePerson) => (
    <RowActionsMenu
      label={t.fmt.labeled(tc.table.more, p.user.name)}
      actions={[{ label: tg.people.deletePerson, icon: <Trash2 />, danger: true, onSelect: () => setDeleting(p) }]}
    />
  )
  const view = (p: StoragePerson) => (
    <RowAction
      iconOnly
      icon={<Eye aria-hidden="true" />}
      label={tc.table.view}
      ariaLabel={tg.people.openFor(p.user.name)}
      render={<Link to={adminUserPath(p.user.id, 'usage')} />}
    />
  )
  return (
    <SettingsSection title={tg.people.title} id="manage-people-heading">
      <DataTable
        toolbar={
          <ListToolbar
            search={{
              value: text,
              onChange: setText,
              label: tg.people.search,
              placeholder: tg.people.searchPlaceholder,
            }}
            help={
              <>
                <p>{tg.people.help}</p>
                {accounts && <p>{tg.people.helpOpen}</p>}
              </>
            }
            active={filter !== ''}
            onClear={() => setFilter('')}
          >
            <FilterChip
              name="filter"
              label={tg.people.filter}
              allLabel={tg.people.all}
              value={filter}
              onChange={(v) => setFilter(v as Filter)}
              options={[
                { value: 'dormant', label: tg.people.dormant },
                { value: 'some', label: tg.people.withRemote },
                { value: 'none', label: tg.people.noRemote },
                { value: 'grace', label: tg.people.grace },
                { value: 'overdue', label: tg.people.overdue },
                ...(site ? [{ value: 'inactive', label: tg.people.inactive(INACTIVE_DAYS) }] : []),
                { value: 'disabled', label: tg.people.disabled },
              ]}
            />
          </ListToolbar>
        }
        card={{
          ...(accounts ? { href: (p: StoragePerson) => adminUserPath(p.user.id, 'usage') } : {}),
          render: (p) => (
            <>
              <div className="flex min-w-0 items-center gap-3">
                <Avatar id={p.user.id} name={p.user.name} username={p.user.username} />
                <div className="min-w-0">
                  <div className="truncate font-medium">{p.user.name}</div>
                  <div className="truncate text-xs text-muted-foreground">{p.user.username}</div>
                </div>
              </div>
              <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 pl-[max(0px,88px-2.75rem)] text-xs text-muted-foreground">
                <span>{formatBytes(p.heldBytes)}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {tg.people.spaces}: {p.spaces}
                </span>
                {statusDots(p)}
              </div>
            </>
          ),
          actions: acts.remove ? menu : undefined,
        }}
        prefs={prefs}
        columns={columns}
        rows={rows}
        rowId={(p) => p.user.id}
        rowLabel={(p) => p.user.name}
        rowAttrs={(p) => ({ 'data-person': p.user.id })}
        loading={list.isPending}
        fetching={list.isFetching && !list.isPending}
        error={list.isError ? tg.people.loadFailed : undefined}
        onRetry={() => void list.refetch()}
        empty={q ? tg.people.noMatch(q) : filter ? tc.lists.noMatch : tg.people.empty}
        paging={{
          page: pages.page,
          hasPrev: pages.hasPrev,
          hasNext: next !== '',
          onPrev: pages.prev,
          onNext: () => pages.next(next),
        }}
        sort={sort}
        onSort={(s) => isSort(s.key) && setSort({ key: s.key, order: s.order })}
        selection={acts.change ? { selected: picked, onChange: setPicked } : undefined}
        bulk={
          acts.change ? (
            <BulkBar
              count={picked.size}
              actions={[...(acts.remove ? (['delete_users'] as const) : []), 'disable_users', 'enable_users']}
              onAction={setBulk}
              onClear={() => setPicked(new Set())}
            />
          ) : undefined
        }
        actions={
          accounts
            ? (p) => (
                <>
                  {view(p)}
                  {acts.remove && menu(p)}
                </>
              )
            : undefined
        }
      />
      {deleting && (
        <DeletePersonDialog id={deleting.user.id} username={deleting.user.username} onClose={() => setDeleting(null)} />
      )}
      {bulk && (
        <BulkDialog
          action={bulk}
          label={tg.bulk.actions[bulk]}
          request={{ users: [...picked] }}
          onClose={() => {
            setBulk(null)
            setPicked(new Set())
          }}
        />
      )}
    </SettingsSection>
  )
}
