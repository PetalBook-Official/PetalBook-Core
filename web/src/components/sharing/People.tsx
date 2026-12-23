// "People with access" in the Share dialog: the members of the space and its groups, each with their role, which whoever
// manages the members changes here. In the dialog of a page it is one row for all of them. Everything else about members
// (importing, adding groups, leaving) is in the space's settings, where "Manage members" leads.

import { useState, type ReactNode } from 'react'
import { ChevronDown, Users } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { putMember, useMembers, useSession, useSetGroupRole, useSetMemberRole } from '@/api/hooks'
import type { Permission, RoleRef, SpaceInfo } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { Spinner } from '@/components/common'
import { Avatar } from '@/components/people/Avatar'
import { groupMemberError, memberError } from '@/components/settings/memberErrors'
import { useSpaceRoleChoices } from '@/components/settings/SpaceRolePicker'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Rows } from '@/components/ui/motion'
import { Skeleton } from '@/components/ui/skeleton'
import { can } from '@/lib/permissions'
import { spaceRoleName } from '@/lib/roleNames'
import type { Notice } from '@/lib/useNotice'
import { t } from '@/i18n'
import { tg } from '@/i18n/groups'
import { tr } from '@/i18n/roles'
import { tsh } from '@/i18n/sharing'

// Someone in the list, or a group.
export interface Holder {
  kind: 'person' | 'group'
  id: string
  name: string
  // Someone who is in one of the groups too.
  inGroup?: boolean
}

// How many rows are shown before "Show all".
const SHOWN = 6

export function useSpaceMembers(space: SpaceInfo) {
  return useMembers(space.id, can(space, 'read') || can(space, 'members'))
}

const ROW = 'flex min-h-11 min-w-0 items-center gap-2.5'

export function SpaceMembersRow({ space }: { space: SpaceInfo }) {
  const members = useSpaceMembers(space)
  if (members.isPending) return <Waiting rows={1} />
  if (members.isError) return <Failed onRetry={() => void members.refetch()} />
  // With groups among the members their number is not the number of people.
  const { groups, members: people } = members.data
  return (
    <div className={`${ROW} pb-fade`}>
      <GroupMark />
      <Names
        name={tsh.spaceMembers(space.name)}
        under={groups.length === 0 ? tsh.countByRole(people.length) : tsh.byRole}
      />
    </div>
  )
}

export function PeopleList({
  space,
  notice,
  leaving,
  all,
  onAll,
  onRemove,
}: {
  space: SpaceInfo
  notice: Notice
  // The one being removed: its row is on its way out.
  leaving: string | null
  all: boolean
  onAll: () => void
  onRemove: (h: Holder) => void
}) {
  const qc = useQueryClient()
  const mine = useSession().data?.user?.avatar
  const manage = can(space, 'members') && !space.personal
  const members = useSpaceMembers(space)
  const picker = useSpaceRoleChoices(space.id, manage)
  const setMember = useSetMemberRole(space.id)
  const setGroup = useSetGroupRole(space.id)
  // The row whose role is on its way.
  const [busy, setBusy] = useState<string | null>(null)
  if (members.isPending) return <Waiting rows={2} />
  if (members.isError) return <Failed onRetry={() => void members.refetch()} />
  const change = async (h: Holder, role: RoleRef) => {
    notice.say('')
    setBusy(h.id)
    try {
      if (h.kind === 'person') {
        putMember(qc, space.id, await setMember.mutateAsync({ user: h.id, role }))
        toast.success(t.members.changed)
      } else {
        await setGroup.mutateAsync({ groupId: h.id, role })
        toast.success(tg.space.changed)
      }
    } catch (e) {
      notice.say(h.kind === 'person' ? memberError(e) : groupMemberError(e))
    } finally {
      setBusy(null)
    }
  }
  const people = members.data.members.map((m) => ({
    holder: { kind: 'person', id: m.userId, name: m.name, inGroup: m.viaGroups } as Holder,
    mark: <Avatar id={m.userId} name={m.name} username={m.username} avatar={m.you ? mine : undefined} />,
    // The same words as in the space's settings: what they hold with their groups can be more than their own role.
    under: [
      m.username,
      m.viaGroups && tg.space.viaGroups,
      m.viaGroups &&
        m.effectiveRole &&
        m.effectiveRole !== m.role &&
        tg.space.effective(spaceRoleName(m.effectiveRole, m.effectivePermissions, picker.names, m.effectiveRoleName)),
    ]
      .filter(Boolean)
      .join(' · '),
    you: m.you,
    role: m.role,
    roleName: m.roleName,
    permissions: m.permissions,
  }))
  const groups = members.data.groups.map((g) => ({
    holder: { kind: 'group', id: g.groupId, name: g.name } as Holder,
    mark: <GroupMark />,
    under: tg.space.people(g.people),
    you: false,
    role: g.role,
    roleName: g.roleName,
    permissions: g.permissions,
  }))
  const rows = [...people, ...groups]
  // One more than fits is shown rather than counted.
  const shown = all || rows.length <= SHOWN + 1 ? rows : rows.slice(0, SHOWN)
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Rows className="grid min-w-0" data-slot="share-people">
        {shown.map((r) => (
          <li
            key={r.holder.id}
            data-holder={r.holder.id}
            aria-busy={leaving === r.holder.id || undefined}
            className={`${ROW} transition-opacity duration-fast ${leaving === r.holder.id ? 'opacity-50' : ''}`}
          >
            {r.mark}
            <Names name={r.holder.name} under={r.under} you={r.you} />
            {manage && !r.you ? (
              <RoleMenu
                holder={r.holder}
                role={r.role}
                roleName={r.roleName}
                permissions={r.permissions}
                picker={picker}
                busy={busy === r.holder.id || leaving === r.holder.id}
                onChange={(role) => void change(r.holder, role)}
                onRemove={() => onRemove(r.holder)}
              />
            ) : (
              <span className="max-w-[45%] shrink-0 truncate text-sm text-muted-foreground">
                {spaceRoleName(r.role, r.permissions, picker.names, r.roleName)}
              </span>
            )}
          </li>
        ))}
      </Rows>
      {shown.length < rows.length && (
        <Button type="button" variant="ghost" size="sm" className="self-start" onClick={onAll}>
          {tsh.showAll(rows.length)}
        </Button>
      )}
      <FormNotice attempt={notice.attempt} stale={notice.stale}>
        {notice.text}
      </FormNotice>
    </div>
  )
}

function RoleMenu({
  holder,
  role,
  roleName,
  permissions,
  picker,
  busy,
  onChange,
  onRemove,
}: {
  holder: Holder
  role: RoleRef
  roleName?: string
  permissions: readonly Permission[]
  picker: ReturnType<typeof useSpaceRoleChoices>
  busy: boolean
  onChange: (role: RoleRef) => void
  onRemove: () => void
}) {
  const [open, setOpen] = useState(false)
  const now = spaceRoleName(role, permissions, picker.names, roleName)
  return (
    <DropdownMenu open={open && !busy} onOpenChange={(o) => setOpen(o && !busy)}>
      <DropdownMenuTrigger
        data-return={holder.id}
        aria-label={t.fmt.labeled(tsh.roleOf(holder.name), now)}
        aria-busy={busy || undefined}
        className="-mr-2 flex min-h-8 max-w-[45%] shrink-0 touch-hit-y items-center gap-1 rounded-md px-2 text-sm outline-none transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 data-popup-open:bg-muted"
      >
        <span key={now} className="pb-fade min-w-0 truncate">
          {now}
        </span>
        {busy ? (
          <Spinner className="size-4 shrink-0" />
        ) : (
          <ChevronDown aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto max-w-[min(18rem,var(--available-width))] min-w-40">
        <DropdownMenuRadioGroup value={role} onValueChange={(v: string) => v !== role && onChange(v)}>
          {picker.options.map((o) => (
            <DropdownMenuRadioItem
              key={o.value}
              value={o.value}
              closeOnClick
              disabled={o.disabled && o.value !== role}
              className="min-h-8 data-disabled:opacity-100"
            >
              <span className="min-w-0 flex-1 break-words">
                <span className={o.disabled ? 'opacity-50' : ''}>{o.label}</span>
                {o.disabled && <span className="block text-xs text-muted-foreground">{tr.space.notAssignable}</span>}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" className="min-h-8" onClick={onRemove}>
          {tsh.removeRow}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function Names({ name, under, you = false }: { name: string; under: ReactNode; you?: boolean }) {
  return (
    <div className="min-w-0 flex-1 text-sm">
      <div className="flex min-w-0 items-center gap-1">
        <span className="truncate" title={name}>
          {name}
        </span>
        {you && <span className="shrink-0 text-xs text-muted-foreground">{t.members.you}</span>}
      </div>
      <div className="text-xs break-words text-muted-foreground">{under}</div>
    </div>
  )
}

function GroupMark() {
  return (
    <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-muted">
      <Users aria-hidden="true" className="size-4 text-muted-foreground" />
    </span>
  )
}

function Waiting({ rows }: { rows: number }) {
  return (
    <div className="pb-late">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className={ROW}>
          <Skeleton className="size-8 shrink-0 rounded-full" />
          <div className="grid flex-1 gap-1.5">
            <Skeleton className="h-3.5 w-28" />
            <Skeleton className="h-3 w-20" />
          </div>
        </div>
      ))}
    </div>
  )
}

function Failed({ onRetry }: { onRetry: () => void }) {
  return (
    <div className={`${ROW} pb-fade flex-wrap text-sm text-muted-foreground`} role="alert">
      <span className="min-w-0 flex-1">{tsh.peopleLoadFailed}</span>
      <Button type="button" variant="outline" size="sm" onClick={onRetry}>
        {tsh.retry}
      </Button>
    </div>
  )
}
