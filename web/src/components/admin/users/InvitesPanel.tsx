import { useRef, useState, type FormEvent, type RefObject } from 'react'
import { CopyButton } from '@/components/ui/copy-button'
import { Ban, Eye, Plus, ShieldCheck, UserPlus, UserRound } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { adminApi, useInvites, useUserRow } from '@/api/admin'
import { keys } from '@/api/hooks'
import { peopleApi } from '@/api/people'
import type { CreatedInvite, Invite, Role } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { AddPeopleDialog } from '@/components/people/AddPeopleDialog'
import { Button } from '@/components/ui/button'
import { DataTable, type Column } from '@/components/ui/data-table'
import { FilterChip } from '@/components/ui/filter-chip'
import { ListToolbar } from '@/components/ui/list-toolbar'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RoleField } from '@/components/people/RoleField'
import type { RoleOption } from '@/components/people/csvImport'
import { Reveal } from '@/components/ui/motion'
import { useTold } from '@/lib/kept'
import { useServerOrigin } from '@/lib/publicAddress'
import { absoluteTime } from '@/lib/time'
import { adminPath } from '@/lib/urls'
import { t } from '@/i18n'
import { tp } from '@/i18n/people'
import { useInScope } from '@/lib/scopedClient'
import { useTablePrefs } from '@/lib/tablePrefs'
import { tc } from '@/i18n/console'
import { AdminPageActions } from '../AdminPageHeader'
import { RowActionsMenu } from '../RowActionsMenu'
import { StatusDot } from '../StatusDot'
import { CARD_EDGE } from '@/lib/density'
import { usePrivate } from '@/lib/privateEntry'

const tl = tc.lists.invites

// The name of whoever made an invite: one person by their id (cached), their id until it is read.
function CreatedBy({ id }: { id: string }) {
  const who = useUserRow(id).data?.user
  return <>{t.users.createdBy(who?.name ?? id)}</>
}

export function InvitesPanel() {
  const qc = useQueryClient()
  const inScope = useInScope()
  const invites = useInvites()
  const prefs = useTablePrefs('invites')
  const [adding, setAdding] = useState(false)
  const [role, setRole] = useState<'' | Role>('')

  const revoke = async (id: string) => {
    try {
      await inScope(() => adminApi.revokeInvite(id))
      qc.setQueryData<{ invites: { id: string }[] }>(
        keys.invites,
        (prev) => prev && { invites: prev.invites.filter((i) => i.id !== id) },
      )
      toast.success(t.users.revoked)
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : t.auth.failed)
    }
  }

  const all = invites.data?.invites ?? []
  const rows = role ? all.filter((i) => i.role === role) : all
  const soon = (i: Invite) => Date.parse(i.expires) - Date.now() < 86_400_000
  const state = (i: Invite) =>
    soon(i) ? <StatusDot tone="warning">{tl.soon}</StatusDot> : <StatusDot tone="info">{tl.open}</StatusDot>
  const rowName = (i: Invite) => `${t.roles[i.role]}, ${absoluteTime(i.expires)}`
  const menu = (i: Invite) => (
    <RowActionsMenu
      label={t.fmt.labeled(t.users.revoke, rowName(i))}
      actions={[{ label: t.users.revoke, icon: <Ban />, danger: true, onSelect: () => void revoke(i.id) }]}
    />
  )
  const columns: Column<Invite>[] = [
    { id: 'role', header: tl.cols.role, required: true, min: 120, cell: (i) => t.roles[i.role] },
    { id: 'status', header: tl.cols.status, min: 120, priority: 1, cell: state },
    {
      id: 'expires',
      header: tl.cols.expires,
      min: 150,
      priority: 2,
      cell: (i) => <time dateTime={i.expires}>{absoluteTime(i.expires)}</time>,
    },
    { id: 'by', header: tl.cols.by, min: 130, priority: 3, flex: true, cell: (i) => <CreatedBy id={i.createdBy} /> },
  ]

  return (
    <div className="min-w-0 space-y-4">
      <AdminPageActions>
        <Button type="button" onClick={() => setAdding(true)}>
          <Plus aria-hidden="true" />
          {tp.add}
        </Button>
      </AdminPageActions>
      <AddMembersDialog open={adding} onOpenChange={setAdding} />
      <DataTable
        toolbar={
          <ListToolbar help={<p>{t.users.invitesHelp}</p>} active={role !== ''} onClear={() => setRole('')}>
            <FilterChip
              name="role"
              label={tl.role}
              allLabel={tl.roleAll}
              value={role}
              onChange={(v) => setRole(v as typeof role)}
              options={(['member', 'viewer', 'admin'] as const).map((r) => ({ value: r, label: t.roles[r] }))}
            />
          </ListToolbar>
        }
        card={{
          render: (i) => (
            <>
              <div className="truncate font-medium">{t.roles[i.role]}</div>
              <div className="mt-1 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                {state(i)}
                <span aria-hidden="true">·</span>
                <span>{t.users.expires(absoluteTime(i.expires))}</span>
                <span aria-hidden="true">·</span>
                <CreatedBy id={i.createdBy} />
              </div>
            </>
          ),
          actions: menu,
        }}
        prefs={prefs}
        columns={columns}
        rows={rows}
        rowId={(i) => i.id}
        rowLabel={rowName}
        rowAttrs={(i) => ({ 'data-invite': i.id })}
        loading={invites.isPending}
        error={invites.isError ? invites.error.message : undefined}
        onRetry={() => void invites.refetch()}
        empty={role ? tl.noMatch : t.users.noInvites}
        actions={menu}
      />
    </div>
  )
}

// The roles of an organization, with their marks.
const ORG_ROLES: RoleOption[] = [
  { value: 'member', label: t.roles.member, icon: UserRound },
  { value: 'viewer', label: t.roles.viewer, icon: Eye },
  { value: 'admin', label: t.roles.admin, icon: ShieldCheck },
]

// Adding people to the organization: a file of addresses (existing people go into their groups, new addresses are
// invited), or one invitation link made by hand. Given an address, it opens on the list of addresses with that one.
export function AddMembersDialog({
  open,
  onOpenChange,
  address,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  address?: string
}) {
  // Set by the link's form: a link not copied yet is on screen, or one is being made.
  const holdsLink = useRef(false)
  const making = useRef(false)
  return (
    <AddPeopleDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t.users.invites}
      kind="people"
      roles={ORG_ROLES}
      defaultRole="member"
      csvRun={(rows, dryRun) => peopleApi.tenantBatch(rows, dryRun)}
      csvHelp={tp.csv.helpTenant}
      mailPage={adminPath('mail')}
      extra={{
        label: tp.tabLink,
        body: <InviteLinkForm holdsRef={holdsLink} makingRef={making} />,
        holds: holdsLink,
        busy: making,
      }}
      csvText={address}
      startOn={address === undefined ? 'extra' : 'csv'}
    />
  )
}

// One invitation link, to hand over yourself.
function InviteLinkForm({ holdsRef, makingRef }: { holdsRef: RefObject<boolean>; makingRef: RefObject<boolean> }) {
  const qc = useQueryClient()
  const inScope = useInScope()
  const [role, setRole] = useState<Role>('member')
  const [days, setDays] = useState('7')
  const [busy, setBusy] = useState(false)
  useTold(makingRef, busy)
  const [error, setError] = useState('')
  // Shown once, from the response of the request that made it; never stored.
  const [fresh, setFresh] = useState<CreatedInvite | null>(null)

  const create = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    const n = Number(days)
    if (!Number.isInteger(n) || n < 1 || n > 30) return setError(t.users.daysHelp)
    setBusy(true)
    setError('')
    try {
      const inv = await inScope(() => adminApi.createInvite({ role, days: n }))
      setFresh(inv)
      void qc.invalidateQueries({ queryKey: keys.invites })
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t.auth.failed)
    }
    setBusy(false)
  }

  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">{tp.link.help}</p>
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => void create(e)} noValidate>
        <div className="grid gap-1.5">
          <Label htmlFor="invite-role">{t.users.inviteRole}</Label>
          <div className="w-32">
            <RoleField
              id="invite-role"
              label={t.users.inviteRole}
              value={role}
              options={ORG_ROLES}
              onChange={(v) => setRole(v as Role)}
            />
          </div>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="invite-days">{t.users.inviteDays}</Label>
          <Input
            id="invite-days"
            className="w-24"
            type="number"
            inputMode="numeric"
            min={1}
            max={30}
            value={days}
            onChange={(e) => setDays(e.target.value)}
            aria-describedby="invite-days-help"
          />
        </div>
        <Button type="submit" busy={busy && t.users.creating}>
          <UserPlus aria-hidden="true" />
          {t.users.createInvite}
        </Button>
        <p id="invite-days-help" className="basis-full text-xs text-muted-foreground">
          {t.users.daysHelp}
        </p>
      </form>
      <FormNotice>{error}</FormNotice>
      <Reveal open={!!fresh}>
        {fresh && (
          <FreshInvite
            key={fresh.token}
            holdsRef={holdsRef}
            invite={fresh}
            onDismiss={() => {
              holdsRef.current = false
              setFresh(null)
            }}
          />
        )}
      </Reveal>
    </div>
  )
}

// The link to send. The token is in the response of the creating request only.
function FreshInvite({
  invite,
  holdsRef,
  onDismiss,
}: {
  invite: CreatedInvite
  holdsRef: RefObject<boolean>
  onDismiss: () => void
}) {
  const origin = useServerOrigin()
  const link = !origin ? '' : `${origin}/invite#${invite.token}`
  const input = useRef<HTMLInputElement>(null)
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)
  useTold(holdsRef, link !== '' && !copied)
  usePrivate(link !== '')

  const copy = async () => {
    setFailed(false)
    try {
      await navigator.clipboard.writeText(link)
      setCopied(true)
    } catch {
      // No clipboard permission: select it so Ctrl+C works.
      input.current?.select()
      setFailed(true)
    }
  }

  return (
    <div
      className={`grid gap-2 rounded-lg border border-info/40 bg-info-soft p-3 ${CARD_EDGE}`}
      role="group"
      aria-labelledby="fresh-invite-title"
    >
      <h3 id="fresh-invite-title" className="text-sm font-medium">
        {t.users.linkTitle}
      </h3>
      <p className={`text-xs ${origin === null ? 'text-danger-text' : 'text-muted-foreground'}`}>
        {origin === null ? t.users.noAddress : t.users.linkHelp}
      </p>
      <div className="flex flex-wrap gap-2">
        {origin !== null && (
          <>
            <Input
              ref={input}
              className="min-w-0 flex-1 basis-56 font-mono text-xs"
              readOnly
              value={link}
              data-secret=""
              aria-label={t.users.linkTitle}
              onFocus={(e) => e.currentTarget.select()}
            />
            <CopyButton disabled={link === ''} copied={copied} words={t.users} onClick={() => void copy()} />
          </>
        )}
        <Button type="button" variant="ghost" onClick={onDismiss}>
          {t.users.dismiss}
        </Button>
      </div>
      <span role="status" className="text-xs text-danger-text">
        {failed ? t.users.copyFailed : ''}
      </span>
    </div>
  )
}
