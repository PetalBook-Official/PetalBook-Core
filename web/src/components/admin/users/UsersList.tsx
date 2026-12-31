import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Ban, CircleCheck, Ellipsis, Eye, UserPlus, UserRoundPlus, Trash2 } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { useUsersPage } from '@/api/admin'
import { keys, useSession } from '@/api/hooks'
import type { ConfirmAction, User, UserSort, UsersParams } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DataTable, RowAction, rowMenuTrigger, type Column } from '@/components/ui/data-table'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { FilterChip } from '@/components/ui/filter-chip'
import { ListToolbar } from '@/components/ui/list-toolbar'
import { BulkBar } from '@/components/admin/manage/BulkBar'
import { BulkDialog } from '@/components/admin/manage/BulkDialog'
import { DeletePersonDialog } from '@/components/admin/manage/DeletePersonDialog'
import { absoluteTime, relativeTime, shortDate } from '@/lib/time'
import {
  useAcrossSite,
  useAccountActs,
  useAdminPaths,
  useConsoleOrganization,
  useIsSiteAdministrator,
  useScope,
} from '../TenantScope'
import { adminUserPath as userPathIn } from '@/lib/urls'
import { adminKindOf, can, isAdminAccount } from '@/lib/access'
import { useTablePrefs } from '@/lib/tablePrefs'
import { t } from '@/i18n'
import { tc } from '@/i18n/console'
import { tg } from '@/i18n/manage'
import { AdminPageActions } from '../AdminPageHeader'
import { useListAddress, useListPages, useListWords, usePageRefused } from '../listAddress'
import { Avatar } from '@/components/people/Avatar'
import { StatusDot } from '../StatusDot'
import { CreateAccountDialog } from './CreateAccountDialog'
import { DeletionDueMark } from './DeletionDueMark'
import { MembersList } from './MembersList'
import { useUserChange } from './useUserChange'

const INACTIVE_DAYS = 90
const ACTIVE_DAYS = 30
// Across the whole site only: the organization is one value inside one, and the server tells an organization's console
// neither when a person was last active nor how they sign in.
const SITE_COLUMNS = ['tenant', 'lastActive', 'signIn']
const SORTS: readonly UserSort[] = ['created', 'name', 'lastActive']
const isSort = (v: string): v is UserSort => (SORTS as readonly string[]).includes(v)
const ROLES = ['member', 'viewer', 'admin', 'site'] as const satisfies readonly NonNullable<UsersParams['role']>[]
const STATES = ['enabled', 'disabled'] as const satisfies readonly NonNullable<UsersParams['state']>[]

// The console's people. In an organization's console (3.7) they are its members, whose memberships its administrators
// manage; across the site they are the accounts, which only the site's administrators act on. The default organization
// (the server's own) has no memberships: its people are the accounts of no other organization, listed in its scope and
// acted on from the whole site's console, where each one's page is.
export function UsersList() {
  const scope = useScope()
  const organization = useConsoleOrganization()
  return organization ? <MembersList tenant={organization} /> : <AccountsList inDefault={scope !== null} />
}

// Everyone the administrator may see, a page at a time: the server searches, filters, sorts and cuts the page, and the
// table keeps which columns, how wide and how many to a page in this browser.
const siteUserPath = (id: string, tab?: string) => userPathIn(id, tab, null)

function AccountsList({ inDefault }: { inDefault: boolean }) {
  const paths = useAdminPaths()
  const adminPath = paths.path
  // A person's page is their account's, the whole site's: from the default organization's scope it is there.
  const adminUserPath = inDefault ? siteUserPath : paths.userPath
  const me = useSession().data?.user
  // The site's page of a person is a site administrator's: anyone else in the default organization's scope sees the
  // rows with no link.
  const siteAdministrator = useIsSiteAdministrator()
  const linked = !inDefault || siteAdministrator
  // What the person holds in the scope the console is in (a tenant's, inside it): who may only read is not offered the
  // writes. The administrators of the default organization alone may make an account in it, and act on none.
  const canCreate = !inDefault && can(me, 'tenant.users.manage')
  const acts = useAccountActs()
  const canAct = acts.change || acts.remove
  const canInvite = can(me, 'tenant.invites.manage')
  const navigate = useNavigate()
  const qc = useQueryClient()
  const prefs = useTablePrefs('users')
  const site = useAcrossSite()
  // What the list shows is in its address (role, state, active, sort and order), but for the words and the page.
  const address = useListAddress('users')
  const { text, setText, q } = useListWords(address)
  const role = address.oneOf('role', site ? ROLES : ROLES.filter((r) => r !== 'site'))
  const state = address.oneOf('state', STATES)
  // When people were last active is told across the site only, so nothing here asks by it, an old address included.
  const active = address.oneOf('active', site ? ['recent', 'inactive'] : [])
  const sort = {
    key: address.oneOf('sort', site ? SORTS : SORTS.filter((s) => s !== 'lastActive')) || 'created',
    order: address.oneOf('order', ['asc', 'desc']) || 'asc',
  } as const
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [bulk, setBulk] = useState<ConfirmAction | null>(null)
  const [creating, setCreating] = useState(false)
  const [deleting, setDeleting] = useState<User | null>(null)
  const { change, busy, error, messageRef } = useUserChange()

  const params: UsersParams = {
    q: q || undefined,
    role: role || undefined,
    state: state || undefined,
    inactiveDays: active === 'inactive' ? INACTIVE_DAYS : undefined,
    activeDays: active === 'recent' ? ACTIVE_DAYS : undefined,
    sort: sort.key,
    order: sort.order,
    limit: prefs.prefs.pageSize,
  }
  const pages = useListPages(address, prefs.prefs.pageSize)
  const list = useUsersPage({ ...params, cursor: pages.cursor || undefined })
  const refused = usePageRefused(pages, list.error)
  const rows = list.data?.users ?? []
  const next = list.data?.next ?? ''

  const columns = useMemo<Column<User>[]>(
    () => [
      {
        id: 'user',
        header: tc.users.cols.user,
        required: true,
        min: 180,
        sortKey: 'name',
        cell: (u) => (
          <div className="flex min-w-0 items-center gap-3">
            <Avatar id={u.id} name={u.name} username={u.username} avatar={u.avatar} />
            <div className="min-w-0">
              <div className="flex min-w-0 items-center gap-1.5">
                {linked ? (
                  <Link
                    to={adminUserPath(u.id)}
                    className="-my-2.5 truncate py-2.5 font-medium pointer-coarse:-my-3 pointer-coarse:py-3 underline-offset-4 outline-none hover:underline focus-visible:underline"
                  >
                    {u.name}
                  </Link>
                ) : (
                  <span className="truncate font-medium">{u.name}</span>
                )}
                {u.id === me?.id && <span className="shrink-0 text-xs text-muted-foreground">{tc.users.you}</span>}
              </div>
              <div className="truncate text-xs text-muted-foreground">{u.username}</div>
            </div>
          </div>
        ),
      },
      {
        id: 'role',
        header: tc.users.cols.role,
        min: 100,
        // The label and the badge beside it show in full.
        fitMin: true,
        priority: 2,
        cell: (u) => (
          <span className="flex items-center gap-1.5">
            <span className="min-w-0 truncate">{t.roles[u.role]}</span>
            {isAdminAccount(u) && u.siteAdmin !== undefined && (
              <Badge variant="outline" data-slot="admin-kind">
                {adminKindOf(u) === 'site' ? tc.users.adminKinds.site : tc.users.adminKinds.tenant}
              </Badge>
            )}
          </span>
        ),
      },
      {
        id: 'tenant',
        header: tc.users.cols.tenant,
        min: 100,
        priority: 6,
        cell: (u) => (u.tenant ? u.tenant.name : ''),
      },
      {
        id: 'state',
        header: tc.users.cols.state,
        min: 80,
        priority: 2,
        cell: (u) => (
          <span className="flex flex-wrap items-center gap-1.5">
            <StatusDot tone={u.disabled ? 'warning' : 'success'}>
              {u.disabled ? tc.users.stateDisabled : tc.users.stateEnabled}
            </StatusDot>
            <DeletionDueMark due={u.deletionDue} cause={u.deletionCause} />
          </span>
        ),
      },
      {
        id: 'email',
        header: tc.users.cols.email,
        min: 120,
        priority: 4,
        cell: (u) => u.email,
      },
      {
        id: 'lastActive',
        header: tc.users.cols.lastActive,
        min: 120,
        priority: 3,
        sortKey: 'lastActive',
        cell: (u) =>
          u.lastActive ? (
            <time dateTime={u.lastActive} title={absoluteTime(u.lastActive)}>
              {relativeTime(u.lastActive)}
            </time>
          ) : (
            <span className="text-muted-foreground">{tc.users.never}</span>
          ),
      },
      {
        id: 'signIn',
        header: tc.users.cols.signIn,
        min: 120,
        priority: 6,
        cell: (u) => (
          <span className="text-xs text-muted-foreground" data-slot="user-counts">
            {tc.users.signInCounts(u.passkeys ?? 0, u.sso ?? 0)}
          </span>
        ),
      },
      {
        id: 'created',
        header: tc.users.cols.created,
        min: 120,
        priority: 7,
        sortKey: 'created',
        cell: (u) => (
          <time dateTime={u.created} title={absoluteTime(u.created)}>
            {shortDate(new Date(u.created))}
          </time>
        ),
      },
    ],
    [me?.id, adminUserPath, linked],
  )
  const shownColumns = useMemo(
    () => (site ? columns : columns.filter((c) => !SITE_COLUMNS.includes(c.id))),
    [columns, site],
  )

  const toggle = async (u: User) => {
    const done = await change(u, { disabled: !u.disabled })
    if (done) toast.success(done.disabled ? tc.users.disable : tc.users.enable)
  }

  // The row's less common actions, under "⋯": the same menu in a table row and on a phone's card.
  const userMenu = (u: User) => (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label={t.fmt.labeled(tc.table.more, u.name)} className={rowMenuTrigger}>
        <Ellipsis className="size-4" aria-hidden="true" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuItem className="min-h-10" onClick={() => navigate(adminUserPath(u.id))}>
          <Eye />
          {tc.table.view}
        </DropdownMenuItem>
        {acts.change && (
          <DropdownMenuItem className="min-h-10" disabled={busy === u.id} onClick={() => void toggle(u)}>
            {u.disabled ? <CircleCheck /> : <Ban />}
            {u.disabled ? tc.users.enable : tc.users.disable}
          </DropdownMenuItem>
        )}
        {acts.remove && u.id !== me?.id && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem className="min-h-10 text-danger-text" onClick={() => setDeleting(u)}>
              <Trash2 />
              {tc.users.delete}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )

  return (
    <div className="flex min-w-0 flex-col gap-4">
      {(canInvite || canCreate) && (
        <AdminPageActions>
          {canCreate && (
            <Button variant="outline" onClick={() => setCreating(true)}>
              <UserRoundPlus aria-hidden="true" />
              {tc.users.create}
            </Button>
          )}
          {canInvite && (
            <Button render={<Link to={adminPath('users', 'invites')} />} nativeButton={false}>
              <UserPlus aria-hidden="true" />
              {tc.users.invite}
            </Button>
          )}
        </AdminPageActions>
      )}
      <FormNotice focusRef={messageRef}>{error ? error.message : ''}</FormNotice>
      <DataTable
        toolbar={
          <ListToolbar
            search={{
              value: text,
              onChange: setText,
              label: tc.users.search,
              placeholder: tc.users.searchPlaceholder,
            }}
            active={Boolean(role || state || active)}
            onClear={() => address.set({ role: '', state: '', active: '' })}
          >
            <FilterChip
              name="role"
              label={tc.users.role}
              allLabel={tc.users.roleAll}
              value={role}
              onChange={(v) => address.set({ role: v })}
              options={[
                { value: 'member', label: tc.users.roleMember },
                { value: 'viewer', label: tc.users.roleViewer },
                { value: 'admin', label: tc.users.roleAdmin },
                ...(site ? [{ value: 'site', label: tc.users.roleSite }] : []),
              ]}
            />
            <FilterChip
              name="state"
              label={tc.users.state}
              allLabel={tc.users.stateAll}
              value={state}
              onChange={(v) => address.set({ state: v })}
              options={[
                { value: 'enabled', label: tc.users.stateEnabled },
                { value: 'disabled', label: tc.users.stateDisabled },
              ]}
            />
            {site && (
              <FilterChip
                name="active"
                label={tc.users.active}
                allLabel={tc.users.activeAll}
                value={active}
                onChange={(v) => address.set({ active: v })}
                options={[
                  { value: 'recent', label: tc.users.activeWithin(ACTIVE_DAYS) },
                  { value: 'inactive', label: tc.users.inactive(INACTIVE_DAYS) },
                ]}
              />
            )}
          </ListToolbar>
        }
        card={{
          ...(linked ? { href: (u: User) => adminUserPath(u.id) } : {}),
          render: (u) => (
            <>
              <div className="flex min-w-0 items-center gap-3">
                <Avatar id={u.id} name={u.name} username={u.username} avatar={u.avatar} />
                <div className="min-w-0">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate font-medium pointer-coarse:leading-5">{u.name}</span>
                    {u.id === me?.id && <span className="shrink-0 text-xs text-muted-foreground">{tc.users.you}</span>}
                  </div>
                  <div className="truncate text-xs text-muted-foreground">{u.email || u.username}</div>
                </div>
              </div>
              {/* Under the name (44 px in); in large text, where that leaves no room for a word, under the picture. */}
              <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 pointer-coarse:mt-0.5 pl-[max(0px,88px-2.75rem)] text-xs text-muted-foreground">
                <StatusDot tone={u.disabled ? 'warning' : 'success'}>
                  {u.disabled ? tc.users.stateDisabled : tc.users.stateEnabled}
                </StatusDot>
                <DeletionDueMark due={u.deletionDue} cause={u.deletionCause} />
                <span aria-hidden="true">·</span>
                <span className="min-w-0 [overflow-wrap:anywhere]">{t.roles[u.role]}</span>
                {site && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{u.lastActive ? relativeTime(u.lastActive) : tc.users.never}</span>
                  </>
                )}
              </div>
            </>
          ),
          actions: canAct ? (u) => userMenu(u) : undefined,
        }}
        prefs={prefs}
        columns={shownColumns}
        rows={rows}
        rowId={(u) => u.id}
        rowLabel={(u) => u.name}
        rowAttrs={(u) => ({ 'data-user': u.id })}
        loading={list.isPending || refused}
        fetching={list.isFetching && !list.isPending}
        error={list.isError && !refused ? t.fmt.labeled(t.users.loadFailed, list.error.message) : undefined}
        onRetry={() => void list.refetch()}
        empty={q || role || state || active ? tc.users.noMatch : tc.users.empty}
        paging={{
          page: pages.page,
          hasPrev: pages.hasPrev,
          hasNext: next !== '',
          onPrev: pages.prev,
          onNext: () => pages.next(next),
        }}
        sort={sort}
        onSort={(s) => isSort(s.key) && address.set({ sort: s.key, order: s.order })}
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
        actions={(u) => (
          <>
            {linked && (
              <RowAction
                iconOnly
                icon={<Eye aria-hidden="true" />}
                label={tc.table.view}
                ariaLabel={t.fmt.labeled(tc.table.view, u.name)}
                render={<Link to={adminUserPath(u.id)} />}
              />
            )}
            {canAct && userMenu(u)}
          </>
        )}
      />
      {deleting && (
        <DeletePersonDialog id={deleting.id} username={deleting.username} onClose={() => setDeleting(null)} />
      )}
      {creating && <CreateAccountDialog across={site} onClose={() => setCreating(false)} />}
      {bulk && (
        <BulkDialog
          action={bulk}
          label={tg.bulk.actions[bulk]}
          request={{ users: [...picked] }}
          onClose={() => {
            setBulk(null)
            setPicked(new Set())
            void qc.invalidateQueries({ queryKey: keys.users })
          }}
        />
      )}
    </div>
  )
}
