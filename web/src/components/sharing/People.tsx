// "People with access" in the Share dialog: the members of the space and its groups, each with their role, which whoever
// manages the members changes here. In the dialog of a page it is one row for all of them. Everything else about members
// (importing, adding groups, leaving) is in the space's settings, where "Manage members" leads.

import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { Users } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { putMember, useMembers, useResendAddress, useSession, useSetGroupRole, useSetMemberRole } from '@/api/hooks'
import { invitedPeople } from '@/api/spaceInvites'
import type { RoleRef, SpaceInfo } from '@/api/types'
import { FormNotice } from '@/components/auth/Field'
import { Address, AddressMark } from '@/components/people/Address'
import { Avatar } from '@/components/people/Avatar'
import { RoleMenu } from '@/components/people/RoleMenu'
import { RowMenu } from '@/components/people/RowMenu'
import { tbl } from '@/i18n/blocking'
import { tps } from '@/i18n/pageSharing'
import { tp } from '@/i18n/people'
import { groupMemberError, memberError } from '@/components/settings/memberErrors'
import { useSpaceRoleChoices } from '@/components/settings/SpaceRolePicker'
import { Button } from '@/components/ui/button'
import { Rows } from '@/components/ui/motion'
import { Skeleton } from '@/components/ui/skeleton'
import { flow, motionOk } from '@/lib/motion'
import { can } from '@/lib/permissions'
import { spaceRoleName } from '@/lib/roleNames'
import { fold } from '@/lib/spaceList'
import { touchField } from '@/lib/touch'
import type { Notice } from '@/lib/useNotice'
import { t } from '@/i18n'
import { tg } from '@/i18n/groups'
import { tsh } from '@/i18n/sharing'
import { ScrollDown } from '@/components/ui/scroll-down'

// Someone in the list, or a group.
export interface Holder {
  // 'address' is an invitation to an address, by the invitation's id.
  kind: 'person' | 'group' | 'invited' | 'address'
  id: string
  name: string
  // Someone who is in one of the groups too.
  inGroup?: boolean
}

// How many rows are shown before "Show all".
const SHOWN = 6
// From how many on there is a search.
const MANY = 10

// How far the list is opened, what it is searched for and where it is scrolled to: the dialog keeps it while a second
// step is in its place.
export interface ListView {
  all: boolean
  setAll: (all: boolean) => void
  q: string
  setQ: (q: string) => void
  topRef: RefObject<number>
}

export function useListView(): ListView {
  const [all, setAll] = useState(false)
  const [q, setQ] = useState('')
  const topRef = useRef(0)
  return { all, setAll, q, setQ, topRef }
}

export function useSpaceMembers(space: SpaceInfo) {
  return useMembers(space.id, can(space, 'read') || can(space, 'members'))
}

const ROW = 'flex min-h-11 min-w-0 items-center gap-2.5'

// `end`: what stands at the end of the row.
export function SpaceMembersRow({ space, end }: { space: SpaceInfo; end?: ReactNode }) {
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
      {end}
    </div>
  )
}

export function PeopleList({
  space,
  notice,
  leaving,
  view,
  onRemove,
}: {
  space: SpaceInfo
  notice: Notice
  // The one being removed: its row is on its way out.
  leaving: string | null
  view: ListView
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
  const resend = useResendAddress(space.id)
  const sendAgain = async (id: string) => {
    notice.say('')
    try {
      await resend.mutateAsync(id)
      toast.success(tps.people.resent)
    } catch (e) {
      notice.say(e instanceof ApiError && e.code === 'rate_limited' ? tps.people.resendLater : memberError(e))
    }
  }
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
    under: m.username,
    note: [
      m.viaGroups && tg.space.viaGroups,
      m.viaGroups &&
        m.effectiveRole &&
        m.effectiveRole !== m.role &&
        tg.space.effective(spaceRoleName(m.effectiveRole, m.effectivePermissions, picker.names, m.effectiveRoleName)),
    ]
      .filter(Boolean)
      .join(' · '),
    username: m.username,
    you: m.you,
    role: m.role,
    roleName: m.roleName,
    permissions: m.permissions,
  }))
  const groups = members.data.groups.map((g) => ({
    holder: { kind: 'group', id: g.groupId, name: g.name } as Holder,
    mark: <GroupMark />,
    under: tg.space.people(g.people),
    note: '',
    username: '',
    you: false,
    role: g.role,
    roleName: g.roleName,
    permissions: g.permissions,
  }))
  const invited = invitedPeople(members.data.invited).map((i) => ({
    key: i.user.id,
    words: [i.user.name, i.user.username],
    leaving: leaving === i.user.id,
    node: (
      <>
        <span className="opacity-60">
          <Avatar id={i.user.id} name={i.user.name} username={i.user.username} />
        </span>
        <Names name={i.user.name} under={i.user.username} note={tbl.members.invited} />
        <span className="max-w-[30%] shrink-0 truncate text-sm text-muted-foreground">
          {spaceRoleName(i.role, [], picker.names)}
        </span>
        <RowMenu
          label={t.fmt.labeled(tp.list.more, i.user.name)}
          actions={[
            {
              label: tbl.members.withdraw,
              onSelect: () => onRemove({ kind: 'invited', id: i.user.id, name: i.user.name }),
              destructive: true,
            },
          ]}
        />
      </>
    ),
  }))
  // The addresses last: nothing joins one to a person, also where the person is a member.
  const addresses = (members.data.invited ?? []).flatMap((i) =>
    'user' in i
      ? []
      : [
          {
            key: i.id,
            words: [i.email],
            leaving: leaving === i.id,
            node: (
              <>
                <AddressMark />
                <div className="min-w-0 flex-1 text-sm">
                  <Address value={i.email} />
                  <div className="truncate text-xs text-muted-foreground">
                    {i.state === 'ended' ? tbl.members.ended : tbl.members.invited}
                  </div>
                </div>
                <RoleWords>{spaceRoleName(i.role, [], picker.names)}</RoleWords>
                {manage && (
                  <RowMenu
                    label={t.fmt.labeled(tp.list.more, i.email)}
                    actions={[
                      ...(i.resend !== null && members.data.adding?.mail !== false
                        ? [{ label: tps.people.resend, onSelect: () => void sendAgain(i.id) }]
                        : []),
                      {
                        label: tbl.members.withdraw,
                        onSelect: () => onRemove({ kind: 'address', id: i.id, name: i.email }),
                        destructive: true,
                      },
                    ]}
                  />
                )}
              </>
            ),
          },
        ],
  )
  const rows = [...people, ...groups].map((r) => ({
    key: r.holder.id,
    words: [r.holder.name, r.username],
    leaving: leaving === r.holder.id,
    node: (
      <>
        {r.mark}
        <Names name={r.holder.name} under={r.under} note={r.note} you={r.you} />
        {manage && !r.you ? (
          <RoleMenu
            label={tsh.roleOf(r.holder.name)}
            returnTo={r.holder.id}
            role={r.role}
            roleName={r.roleName}
            permissions={r.permissions}
            picker={picker}
            busy={busy === r.holder.id || leaving === r.holder.id}
            onChange={(role) => void change(r.holder, role)}
            onRemove={() => onRemove(r.holder)}
          />
        ) : (
          <RoleWords>{spaceRoleName(r.role, r.permissions, picker.names, r.roleName)}</RoleWords>
        )}
      </>
    ),
  }))
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <LongList rows={[...rows, ...invited, ...addresses]} view={view} />
      <FormNotice attempt={notice.attempt} stale={notice.stale}>
        {notice.text}
      </FormNotice>
    </div>
  )
}

export interface ListRow {
  key: string
  // What a search looks through.
  words: readonly string[]
  // On its way out.
  leaving?: boolean
  node: ReactNode
}

// The rows of the list, with a search and "Show all" once there are many.
export function LongList({
  rows,
  view,
  search = tsh.searchPeople,
  none = tsh.noPeopleMatch,
  all: allWords = tsh.showAll,
  labelledBy = 'share-people-title',
  rowClass = '',
}: {
  rows: readonly ListRow[]
  view: ListView
  search?: string
  none?: string
  // The button that shows all of them.
  all?: (n: number) => string
  // The id of what names the list.
  labelledBy?: string
  // More classes of every row.
  rowClass?: string
}) {
  const { all, setAll, q, setQ, topRef } = view
  const box = useRef<HTMLDivElement>(null)
  // It opens by its height alone: the rows stay where they are.
  const [opening, setOpening] = useState(false)
  // The room the list had when the search began: the dialog does not shrink and grow under the person's typing.
  const [room, setRoom] = useState(0)
  useLayoutEffect(() => {
    if (box.current) box.current.scrollTop = topRef.current
  }, [topRef])
  const words = fold(q.trim())
  const found = words ? rows.filter((r) => r.words.some((x) => fold(x).includes(words))) : rows
  // One more than fits is shown rather than counted.
  const shown = all || words || rows.length <= SHOWN + 1 ? found : rows.slice(0, SHOWN)
  // Once it is there it stays, whatever is removed.
  const searchable = rows.length >= MANY || all || q !== ''
  const openAll = (button: HTMLElement) => {
    const list = box.current!
    const from = button.getBoundingClientRect().bottom - list.getBoundingClientRect().top
    flushSync(() => {
      setOpening(true)
      setAll(true)
    })
    // The button is gone: the focus goes to the list, which the arrow keys scroll.
    list.focus({ preventScroll: true })
    if (motionOk()) flow(list, [{ height: `${from}px` }, { height: `${list.offsetHeight}px` }])
    setOpening(false)
  }
  return (
    <div className="flex min-w-0 flex-col gap-1">
      {searchable && (
        <input
          type="search"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={q}
          onChange={(e) => {
            if (q === '') setRoom(box.current?.offsetHeight ?? 0)
            setQ(e.target.value)
            if (box.current) box.current.scrollTop = 0
          }}
          placeholder={search}
          aria-label={search}
          className={`mb-1 w-full min-w-0 rounded-md border border-input bg-background px-3 text-base outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/40 md:text-sm [&::-webkit-search-cancel-button]:hidden ${touchField}`}
        />
      )}
      {/* A long list scrolls in a box of its own, so what is below it stays in reach; the less room, the lower the box. */}
      <ScrollDown
        ref={box}
        role="group"
        tabIndex={searchable ? 0 : -1}
        aria-labelledby={labelledBy}
        data-slot="share-people-box"
        onScroll={(e) => (topRef.current = e.currentTarget.scrollTop)}
        style={q ? { minHeight: room } : undefined}
        className="-mx-2 max-h-[max(5.75rem,min(40dvh,calc(100dvh-27rem)))] min-w-0 overscroll-contain rounded-md px-2 outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-inset"
      >
        <Rows still={opening} className="grid min-w-0 grid-cols-[minmax(0,1fr)]" data-slot="share-people">
          {shown.map((r) => (
            <li
              key={r.key}
              data-holder={r.key}
              aria-busy={r.leaving || undefined}
              className={`${ROW} ${rowClass} transition-opacity duration-fast ${r.leaving ? 'opacity-50' : ''}`}
            >
              {r.node}
            </li>
          ))}
          {found.length === 0 && (
            <li key="none" className="py-3 text-sm text-muted-foreground">
              {none}
            </li>
          )}
        </Rows>
      </ScrollDown>
      {!words && shown.length < rows.length && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={(e) => openAll(e.currentTarget)}
        >
          {allWords(rows.length)}
        </Button>
      )}
    </div>
  )
}

export function Names({
  name,
  address = false,
  under,
  note = '',
  you = false,
}: {
  name: string
  // The name is an e-mail address: it is cut in the middle.
  address?: boolean
  under: string
  // Beside what is under the name, or on a line of its own where there is no room.
  note?: string
  you?: boolean
}) {
  return (
    <div className="min-w-0 flex-1 text-sm">
      <div className="flex min-w-0 items-center gap-1">
        {address ? (
          <Address value={name} className="flex-1" />
        ) : (
          <span className="truncate" title={name}>
            {name}
          </span>
        )}
        {you && <span className="shrink-0 text-xs text-muted-foreground">{t.members.you}</span>}
      </div>
      <div className="flex min-w-0 flex-wrap gap-x-2 text-xs text-muted-foreground">
        <span className="truncate" title={under}>
          {under}
        </span>
        {note && (
          <span className="truncate" title={note}>
            {note}
          </span>
        )}
      </div>
    </div>
  )
}

// The role in a row where it is not changed.
// `inColumn`: other rows of the page have a menu of roles here; the words end where theirs do, before its arrow. In a
// narrow box (a `@container`) they take their own width only: what stands beside them needs the room.
export function RoleWords({ children, inColumn = false }: { children: string; inColumn?: boolean }) {
  return (
    <span
      className={`max-w-[45%] shrink-0 truncate text-sm text-muted-foreground ${inColumn ? 'pr-7 @max-md:pr-0' : ''}`}
      title={children}
    >
      {children}
    </span>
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
