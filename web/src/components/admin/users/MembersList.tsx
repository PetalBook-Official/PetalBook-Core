import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import {
  Ban,
  CircleCheck,
  Ellipsis,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  TriangleAlert,
  Download,
  UserMinus,
  UserPlus,
  UserRoundPlus,
  BadgeCheck,
} from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { adminApi, useJoinRequests, useOrgMembersPage } from '@/api/admin'
import { ApiError } from '@/api/client'
import { keys, useSession } from '@/api/hooks'
import type { MemberState, OrgMember, OrgMembersParams, Role } from '@/api/types'
import { useTenant as usePlace } from '@/components/layout/TenantProvider'
import { FormNotice } from '@/components/auth/Field'
import { ExportDialog } from '@/components/admin/manage/ExportDialog'
import { TakeOutDialog } from '@/components/organizations/TakeOutDialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DataTable, RowAction, rowMenuTrigger, type Column } from '@/components/ui/data-table'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuGroup,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { FilterChip } from '@/components/ui/filter-chip'
import { HelpPopover, ListToolbar } from '@/components/ui/list-toolbar'
import { NativeSelect } from '@/components/ui/native-select'
import { Reveal } from '@/components/ui/motion'
import { absoluteTime, relativeTime, shortDate } from '@/lib/time'
import { can, isAdminAccount } from '@/lib/access'
import { useTablePrefs } from '@/lib/tablePrefs'
import { useInScope } from '@/lib/scopedClient'
import { t } from '@/i18n'
import { tc } from '@/i18n/console'
import { AdminPageActions } from '../AdminPageHeader'
import { useListAddress, useListPages, useListWords, usePageRefused } from '../listAddress'
import { useAdminPaths, useIsSiteAdministrator } from '../TenantScope'
import { Avatar } from '@/components/people/Avatar'
import { StatusDot } from '../StatusDot'
import { CreateAccountDialog } from './CreateAccountDialog'
import { EmergencyDialog } from './EmergencyDialog'
import { PersonRolesDialog } from '../roles/SubjectRoles'
import { useRolesAccess } from '../roles/useRolesAccess'
import { tr } from '@/i18n/roles'
import { onButton } from '@/i18n/menuWords'
import { CARD_EDGE } from '@/lib/density'

// An organization's members (3.7). An organization manages memberships only: the role, the suspension and the removal
// of a person's place in it. The account itself (its name, address, password, sign-in methods, tokens) is the person's,
// and the site's administrators look after it, so no control of it is offered here and the server refuses it anyway
// (403 account_not_held).

const ROLES: readonly Role[] = ['admin', 'member', 'viewer']
const STATES: readonly MemberState[] = ['active', 'suspended']
const tm = tc.members

const viaLabel = (via: string): string => (tm.via as Record<string, string>)[via] ?? via

const explain = (e: unknown): string => (e instanceof ApiError ? e.message || tm.changeFailed : tm.changeFailed)

export function MembersList({ tenant }: { tenant: string }) {
  const me = useSession().data?.user
  // What the person holds in this organization: who may only read is not offered the writes.
  const canManage = can(me, 'tenant.users.manage')
  const canInvite = can(me, 'tenant.invites.manage')
  // The organization's own administrators may also make an account that joins it; the site's make accounts from the
  // whole site's console, and a session that holds the organization by its emergency proof makes none.
  const ofSite = useIsSiteAdministrator()
  const holding = usePlace().emergency !== null
  const canCreate = canManage && !ofSite && !holding
  const [creating, setCreating] = useState(false)
  // What a member owns in this organization, as a file. An emergency proof reaches no export.
  const canExport = can(me, 'tenant.data.export') && !holding
  const [exporting, setExporting] = useState<OrgMember | null>(null)
  // Designating an emergency account changes how the organization is entered: its settings' key.
  const canSettings = can(me, 'tenant.settings.write')
  const { path: adminPath } = useAdminPaths()
  const qc = useQueryClient()
  const inScope = useInScope()
  const prefs = useTablePrefs('members')
  // What the list shows is in its address (role and state), but for the words and the page.
  const address = useListAddress(`members:${tenant}`)
  const { text, setText, q } = useListWords(address)
  const role = address.oneOf('role', ROLES)
  const state = address.oneOf('state', STATES)
  // Whether the organization's custom roles are offered here (on, and the person may read them), and whose are open.
  const rolesOn = useRolesAccess().available
  const [rolesOf, setRolesOf] = useState<OrgMember | null>(null)
  const [removing, setRemoving] = useState<OrgMember | null>(null)
  const [designating, setDesignating] = useState<{ member: OrgMember; on: boolean } | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState('')

  const params: OrgMembersParams = {
    q: q || undefined,
    role: role || undefined,
    state: state || undefined,
    sort: 'name',
    limit: prefs.prefs.pageSize,
  }
  const pages = useListPages(address, prefs.prefs.pageSize)
  const list = useOrgMembersPage(tenant, { ...params, cursor: pages.cursor || undefined })
  const refused = usePageRefused(pages, list.error)
  const rows = list.data?.members ?? []
  const next = list.data?.next ?? ''
  // The emergency accounts are counted among the organization's administrators, not among the rows of this page.
  const admins = useOrgMembersPage(tenant, { role: 'admin', sort: 'name', limit: 200 })
  const emergencyRows = (admins.data?.members ?? []).filter((m) => m.emergency)
  // People who asked to join by an address on the organization's domain wait for a decision, which is made on the
  // sign-in page; the members page says that some wait. (An administrator without the key is refused: nothing shown.)
  const waiting = useJoinRequests(canSettings ? tenant : '', false)
  const waitingCount = waiting.data?.pages.flatMap((p) => p.items).length ?? 0
  const waitingMore = (waiting.data?.pages.at(-1)?.next ?? null) !== null

  const reload = () => {
    void qc.invalidateQueries({ queryKey: keys.users })
    // Where the console may act for a person follows their role.
    void qc.invalidateQueries({ queryKey: keys.consoleScopes })
  }
  const change = async (m: OrgMember, input: { role?: Role; state?: MemberState }, done: string) => {
    setBusy(m.userId)
    setError('')
    try {
      await inScope(() => adminApi.patchOrgMember(tenant, m.userId, input))
      toast.success(done)
    } catch (e) {
      setError(explain(e))
    } finally {
      setBusy(null)
      reload()
    }
  }
  const columns = useMemo<Column<OrgMember>[]>(
    () => [
      {
        id: 'member',
        header: tm.cols.member,
        required: true,
        min: 150,
        cell: (m) => (
          <div className="flex min-w-0 items-center gap-3">
            <Avatar id={m.userId} name={m.name} username={m.username} avatar={m.you ? me?.avatar : undefined} />
            <div className="min-w-0">
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="truncate font-medium">{m.name}</span>
                {m.you && <span className="shrink-0 text-xs text-muted-foreground">{tm.you}</span>}
              </div>
              <div className="truncate text-xs text-muted-foreground">{m.username}</div>
              {m.state === 'suspended' && (
                // The state column is among the first to go when the table is narrow: the one thing that matters is
                // not lost. The dot is here exactly while the table has no state column (it follows the table's
                // own header, so the two never disagree, whatever the pane's width or the person's column choice).
                <StatusDot
                  tone="warning"
                  className="mt-0.5 text-xs [[data-slot=data-table]:has(th[data-column=state])_&]:hidden"
                >
                  {tm.stateSuspended}
                </StatusDot>
              )}
            </div>
          </div>
        ),
      },
      {
        id: 'role',
        header: tm.cols.role,
        min: 130,
        priority: 1,
        cell: (m) =>
          canManage ? (
            <NativeSelect
              className="h-9 w-full max-w-40 min-w-28"
              aria-label={tm.roleOf(m.name)}
              value={m.role}
              disabled={busy === m.userId}
              onChange={(e) => {
                const r = e.target.value as Role
                void change(m, { role: r }, tm.roleChanged(m.name, t.roles[r]))
              }}
            >
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {t.roles[r]}
                </option>
              ))}
            </NativeSelect>
          ) : (
            <span>{t.roles[m.role]}</span>
          ),
      },
      {
        id: 'state',
        header: tm.cols.state,
        min: 100,
        priority: 1,
        cell: (m) => (
          <span className="flex flex-wrap items-center gap-1.5">
            <StatusDot tone={m.state === 'suspended' ? 'warning' : 'success'}>
              {m.state === 'suspended' ? tm.stateSuspended : tm.stateActive}
            </StatusDot>
            {m.emergency && <Badge variant="outline">{tm.emergency}</Badge>}
            {m.emergency && !m.ready && (
              // Its owner may lose a password or a passkey (the account is theirs): the flag stays, and it says so.
              <Badge variant="danger" title={tm.notReadyHint}>
                {tm.notReady}
              </Badge>
            )}
            {m.disabled && <Badge variant="outline">{tm.accountDisabled}</Badge>}
          </span>
        ),
      },
      { id: 'email', header: tm.cols.email, min: 150, priority: 3, cell: (m) => m.email },
      { id: 'via', header: tm.cols.via, min: 120, priority: 4, cell: (m) => viaLabel(m.via) },
      {
        id: 'joined',
        header: tm.cols.joined,
        min: 120,
        priority: 5,
        cell: (m) => (
          <time dateTime={m.joined} title={absoluteTime(m.joined)}>
            {shortDate(new Date(m.joined))}
          </time>
        ),
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [canManage, busy, tenant, me?.avatar],
  )

  const toggleState = (m: OrgMember) =>
    m.state === 'suspended'
      ? void change(m, { state: 'active' }, tm.resumed(m.name))
      : void change(m, { state: 'suspended' }, tm.suspended(m.name))

  // A row's menu under "⋯". In a table the role is a column; on a phone's card (`onCard`) it is not, so the menu holds it.
  const hasMenu = canManage || canSettings || rolesOn || canExport
  const memberMenu = (m: OrgMember, onCard: boolean) =>
    hasMenu ? (
      <DropdownMenu>
        <DropdownMenuTrigger aria-label={t.fmt.labeled(tm.more, m.name)} className={rowMenuTrigger}>
          <Ellipsis className="size-4" aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-44">
          {onCard && canManage && (
            <>
              <DropdownMenuGroup>
                <DropdownMenuLabel>{tm.cols.role}</DropdownMenuLabel>
                <DropdownMenuRadioGroup
                  value={m.role}
                  onValueChange={(v) => {
                    const r = v as Role
                    if (r !== m.role) void change(m, { role: r }, tm.roleChanged(m.name, t.roles[r]))
                  }}
                >
                  {ROLES.map((r) => (
                    <DropdownMenuRadioItem key={r} value={r} className="min-h-10" disabled={busy === m.userId}>
                      {t.roles[r]}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
            </>
          )}
          {rolesOn && (
            <>
              <DropdownMenuItem className="min-h-10" onClick={() => setRolesOf(m)}>
                <BadgeCheck />
                {tr.subject.manage}
              </DropdownMenuItem>
              {(canManage || canSettings || canExport) && <DropdownMenuSeparator />}
            </>
          )}
          {canSettings && isAdminAccount(m) && m.state === 'active' && (
            <>
              <DropdownMenuItem
                className="min-h-10"
                disabled={!m.emergency && !m.ready}
                onClick={() => setDesignating({ member: m, on: !m.emergency })}
              >
                {m.emergency ? <ShieldOff /> : <ShieldAlert />}
                <span className="min-w-0">
                  {m.emergency ? tm.releaseEmergency : tm.makeEmergency}
                  {!m.emergency && !m.ready && (
                    <span className="block text-xs text-muted-foreground">{tm.notReadyHint}</span>
                  )}
                </span>
              </DropdownMenuItem>
              {(canManage || canExport) && <DropdownMenuSeparator />}
            </>
          )}
          {canExport && (
            <DropdownMenuItem className="min-h-10" onClick={() => setExporting(m)}>
              <Download />
              {tm.export}
            </DropdownMenuItem>
          )}
          {canManage && (
            <>
              <DropdownMenuItem className="min-h-10" disabled={busy === m.userId} onClick={() => toggleState(m)}>
                {m.state === 'suspended' ? <CircleCheck /> : <Ban />}
                {m.state === 'suspended' ? tm.resume : tm.suspend}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="min-h-10 text-danger-text" onClick={() => setRemoving(m)}>
                <UserMinus />
                {tm.remove}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    ) : null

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
      {creating && <CreateAccountDialog across={false} organization={tenant} onClose={() => setCreating(false)} />}
      <FormNotice>{error}</FormNotice>
      <Reveal open={waitingCount > 0}>
        {waitingCount > 0 && (
          <p
            data-slot="members-waiting"
            className={`flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border bg-muted/40 p-3 text-sm ${CARD_EDGE}`}
          >
            <span className="min-w-0">{tm.waiting(waitingCount, waitingMore)}</span>
            <Link
              to={adminPath('settings', 'signin')}
              className="inline-flex min-h-11 shrink-0 items-center underline underline-offset-4 sm:min-h-0"
            >
              {tm.waitingReview}
            </Link>
          </p>
        )}
      </Reveal>
      <section
        aria-labelledby="emergency-accounts"
        data-slot="emergency-accounts"
        className={`flex min-w-0 flex-col gap-2 rounded-lg border p-3 ${CARD_EDGE}`}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="emergency-accounts" className="flex flex-wrap items-center gap-2 text-sm font-medium">
            <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
            {tm.emergencyTitle}
            <Badge variant="outline">{tm.emergencyCount(emergencyRows.length)}</Badge>
          </h2>
          <HelpPopover label={tm.emergencyTitle}>
            <p>{tm.emergencyMore}</p>
          </HelpPopover>
        </div>
        <p className="text-sm text-muted-foreground">{tm.emergencyHelp}</p>
        <Reveal open={!!admins.data?.emergencyWarning}>
          {admins.data?.emergencyWarning && (
            <p role="alert" className="flex items-start gap-2 text-sm font-medium text-danger-text">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {tm.emergencyRequired}
            </p>
          )}
        </Reveal>
        <Reveal open={emergencyRows.length === 0 && admins.isSuccess && !admins.data?.emergencyWarning}>
          {emergencyRows.length === 0 && admins.isSuccess && !admins.data?.emergencyWarning && (
            <p role="status" className="flex items-start gap-2 text-sm text-warning-text">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {tm.emergencyNone}
            </p>
          )}
        </Reveal>
        {emergencyRows.length > 0 && (
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            {emergencyRows.map((m) => (
              <li key={m.userId} className="flex min-w-0 items-center gap-1.5">
                {m.ready ? (
                  <ShieldCheck className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                ) : (
                  <ShieldOff className="size-4 shrink-0 text-danger-text" aria-hidden="true" />
                )}
                <span className="truncate">{m.name}</span>
                {!m.ready && <span className="text-xs text-danger-text">{tm.notReady}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
      <DataTable
        toolbar={
          <ListToolbar
            search={{ value: text, onChange: setText, label: tm.search, placeholder: tm.searchPlaceholder }}
            help={<p>{tm.note}</p>}
            active={Boolean(role || state)}
            onClear={() => address.set({ role: '', state: '' })}
          >
            <FilterChip
              name="role"
              label={tm.role}
              allLabel={tm.roleAll}
              value={role}
              onChange={(v) => address.set({ role: v })}
              options={[
                { value: 'member', label: tm.roleMember },
                { value: 'viewer', label: tm.roleViewer },
                { value: 'admin', label: tm.roleAdmin },
              ]}
            />
            <FilterChip
              name="state"
              label={tm.state}
              allLabel={tm.stateAll}
              value={state}
              onChange={(v) => address.set({ state: v })}
              options={[
                { value: 'active', label: tm.stateActive },
                { value: 'suspended', label: tm.stateSuspended },
              ]}
            />
          </ListToolbar>
        }
        card={{
          render: (m) => (
            <>
              <div className="flex min-w-0 items-center gap-3">
                <Avatar id={m.userId} name={m.name} username={m.username} avatar={m.you ? me?.avatar : undefined} />
                <div className="min-w-0">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate font-medium pointer-coarse:leading-5">{m.name}</span>
                    {m.you && <span className="shrink-0 text-xs text-muted-foreground">{tm.you}</span>}
                  </div>
                  <div className="truncate text-xs text-muted-foreground">{m.username}</div>
                </div>
              </div>
              <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 pointer-coarse:mt-0.5 pl-[max(0px,88px-2.75rem)] text-xs text-muted-foreground">
                <StatusDot tone={m.state === 'suspended' ? 'warning' : 'success'}>
                  {m.state === 'suspended' ? tm.stateSuspended : tm.stateActive}
                </StatusDot>
                <span aria-hidden="true">·</span>
                <span>{t.roles[m.role]}</span>
                <span aria-hidden="true">·</span>
                <time dateTime={m.joined}>{relativeTime(m.joined)}</time>
                {m.emergency && <Badge variant="outline">{tm.emergency}</Badge>}
                {m.emergency && !m.ready && <Badge variant="danger">{tm.notReady}</Badge>}
              </div>
            </>
          ),
          actions: hasMenu ? (m) => memberMenu(m, true) : undefined,
        }}
        prefs={prefs}
        columns={columns}
        rows={rows}
        rowId={(m) => m.userId}
        rowLabel={(m) => m.name}
        rowAttrs={(m) => ({ 'data-member': m.userId })}
        loading={list.isPending || refused}
        fetching={list.isFetching && !list.isPending}
        error={list.isError && !refused ? t.fmt.labeled(tm.loadFailed, list.error.message) : undefined}
        onRetry={() => void list.refetch()}
        empty={q || role || state ? tm.noMatch : tm.empty}
        paging={{
          page: pages.page,
          hasPrev: pages.hasPrev,
          hasNext: next !== '',
          onPrev: pages.prev,
          onNext: () => pages.next(next),
        }}
        actions={(m) => (
          <>
            {/* The visible icon is a harmless one: opening the person's roles. What changes or removes a membership is
                under "⋯", where a click is a deliberate choice. */}
            {rolesOn && (
              <RowAction
                iconOnly
                icon={<BadgeCheck aria-hidden="true" />}
                label={onButton(tr.subject.manage)}
                ariaLabel={t.fmt.labeled(onButton(tr.subject.manage), m.name)}
                onClick={() => setRolesOf(m)}
              />
            )}
            {memberMenu(m, false)}
          </>
        )}
      />
      {rolesOf && <PersonRolesDialog member={rolesOf} onClose={() => setRolesOf(null)} />}
      {designating && (
        <EmergencyDialog
          tenant={tenant}
          member={designating.member}
          on={designating.on}
          onClose={() => setDesignating(null)}
        />
      )}
      {exporting && (
        <ExportDialog request={{ user: exporting.userId }} name={exporting.name} onClose={() => setExporting(null)} />
      )}
      {removing && (
        <TakeOutDialog
          tenant={tenant}
          tenantName=""
          user={removing.userId}
          name={removing.name}
          onClose={() => setRemoving(null)}
          onDone={reload}
        />
      )}
    </div>
  )
}
