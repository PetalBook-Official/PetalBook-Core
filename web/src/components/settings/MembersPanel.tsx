import { useState } from 'react'
import { Ban, Flag, LogOut, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  forgetSpace,
  putMember,
  useActiveSpace,
  useMembers,
  useRemoveMember,
  useSession,
  useSetMemberRole,
} from '@/api/hooks'
import { Avatar } from '@/components/people/Avatar'
import type { Member, MemberInvite, RoleRef, SpaceInfo } from '@/api/types'
import { useInvitesTo } from '@/api/spaceInvites'
import { BlockDialog, type Blockee } from '@/components/people/BlockDialog'
import { tbl } from '@/i18n/blocking'
import { peopleApi, usePickRunner } from '@/api/people'
import { FormMessage } from '@/components/auth/Field'
import { ErrorState } from '@/components/common'
import { SectionSkeleton } from '@/components/skeletons'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { AddPeopleDialog } from '@/components/people/AddPeopleDialog'
import type { RoleOption } from '@/components/people/csvImport'
import { RowMenu } from '@/components/people/RowMenu'
import { can } from '@/lib/permissions'
import { t } from '@/i18n'
import { tp } from '@/i18n/people'
import { tg } from '@/i18n/groups'
import { useQueryClient } from '@tanstack/react-query'
import { spaceRoleName } from '@/lib/roleNames'
import { SpaceRoleSelect, startRole, useSpaceRoleChoices } from './SpaceRolePicker'
import { ReportDialog } from '@/components/moderation/ReportDialog'
import { reportableSpace, useReportAvailable } from '@/components/moderation/useReportAvailable'
import { useNotSaved, useRefusal } from '@/components/layout/useSpaceState'
import { tmo } from '@/i18n/moderation'
import { onButton } from '@/i18n/menuWords'
import { MembersAccess } from '@/components/sharing/MembersAccess'
import { EffectiveMembers, GroupMembers } from './MemberGroups'
import { memberError } from './memberErrors'
import { SettingsNote, SettingsSection } from './SettingsParts'
import { CARD_EDGE, SECTION_STACK_Y } from '@/lib/density'
import { ListEnd, ListSearch, useLongList } from '@/components/ui/long-list'
import { Reveal, Rows } from '@/components/ui/motion'

// The people of a space. Anyone who can read the space sees the list and may
// leave; changing it (adding, roles, removing others) is for the `members`
// permission. A personal space is for one person: it says so and has no form.
export function MembersPanel({ space }: { space: string }) {
  const { spaces, resolving } = useActiveSpace()
  const current = spaces.find((s) => s.id === space)
  // The names of a space's people are open to whoever manages them, in a view or not.
  const readable = can(current, 'read') || can(current, 'members')
  const members = useMembers(space, readable)
  if (resolving) return <SectionSkeleton />
  if (!current) return <SettingsNote>{t.editor.spaceMissing}</SettingsNote>
  if (current.disabled) return <DisabledSpace space={current} />
  if (members.isPending) return <SectionSkeleton />
  if (members.isError)
    return (
      <ErrorState
        error={members.error}
        message={t.fmt.labeled(t.members.loadFailed, members.error.message)}
        onRetry={() => void members.refetch()}
      />
    )
  const manage = can(current, 'members')
  return (
    <div className={SECTION_STACK_Y}>
      <MembersAccess space={current} />
      <MemberList space={current} members={members.data.members} invited={members.data.invited ?? []} manage={manage} />
      {current.personal ? (
        <SettingsNote>{t.members.personalNote}</SettingsNote>
      ) : (
        !manage && <SettingsNote>{t.members.noManage}</SettingsNote>
      )}
      {!current.personal && <GroupMembers space={current} groups={members.data.groups} manage={manage} />}
      {!current.personal && <EffectiveMembers space={space} manage={manage} />}
    </div>
  )
}

// A space an administrator switched off cannot be opened, so its members cannot be
// listed; the server still lets a member leave it (it only touches the membership).
function DisabledSpace({ space }: { space: SpaceInfo }) {
  const userId = useSession().data?.user?.id
  const remove = useRemoveMember(space.id)
  const [asking, setAsking] = useState(false)
  const [error, setError] = useRefusal()
  // An administrator who is not a member has nothing to leave; neither has the owner of a personal space.
  const canLeave = !space.personal && space.role !== '' && userId !== undefined
  const leave = async () => {
    setError('')
    try {
      await remove.mutateAsync(userId!)
      forgetSpace(space.id)
      toast.success(t.members.left)
    } catch (e) {
      setError(memberError(e))
    }
    setAsking(false)
  }
  return (
    <div className="flex flex-col gap-4">
      <SettingsNote>{t.spaces.disabledTitle}</SettingsNote>
      {canLeave && (
        <>
          <p className="text-sm text-muted-foreground">{t.members.disabledLeaveHelp}</p>
          <Reveal open={!!error}>
            <FormMessage>{error}</FormMessage>
          </Reveal>
          <div>
            <Button type="button" variant="outline" size="sm" onClick={() => setAsking(true)}>
              <LogOut aria-hidden="true" />
              {onButton(t.members.leave)}
            </Button>
          </div>
          <AlertDialog open={asking} onOpenChange={setAsking}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t.members.leaveTitle}</AlertDialogTitle>
                <AlertDialogDescription>{t.members.leaveHelp(space.name)}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t.members.cancel}</AlertDialogCancel>
                <AlertDialogAction variant="destructive" onClick={() => void leave()}>
                  {t.members.leaveConfirm}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
    </div>
  )
}

function MemberList({
  space,
  members,
  invited,
  manage,
}: {
  space: SpaceInfo
  members: Member[]
  invited: MemberInvite[]
  manage: boolean
}) {
  const qc = useQueryClient()
  // The list carries no pictures yet; the caller's own is in the session.
  const mine = useSession().data?.user?.avatar
  const picker = useSpaceRoleChoices(space.id, manage && !space.personal)
  const setRole = useSetMemberRole(space.id)
  const remove = useRemoveMember(space.id)
  const [error, setError] = useRefusal()
  const [asking, setAsking] = useState<Member | null>(null)
  // An owner giving up their own ownership is asked first: they cannot take it back.
  const [demoting, setDemoting] = useState<{ member: Member; role: RoleRef } | null>(null)
  const [adding, setAdding] = useState(false)
  // A person with an account, in their own name, may report and block others.
  const acting = useReportAvailable()
  const reportable = acting && reportableSpace(space)
  const invites = useInvitesTo(space)
  const [blocking, setBlocking] = useState<Blockee | null>(null)
  const [reporting, setReporting] = useState<Member | null>(null)
  const list = useLongList(members, (m) => `${m.name} ${m.username}`, { first: 10, step: 50 })

  const change = async (m: Member, role: RoleRef, confirmed = false) => {
    if (role === m.role) return
    if (m.you && m.role === 'owner' && !confirmed) return setDemoting({ member: m, role })
    setError('')
    try {
      putMember(qc, space.id, await setRole.mutateAsync({ user: m.userId, role }))
      toast.success(t.members.changed)
    } catch (e) {
      setError(memberError(e))
    }
  }
  const confirm = async () => {
    const m = asking
    if (!m) return
    setError('')
    try {
      await remove.mutateAsync(m.userId)
      if (m.you) forgetSpace(space.id)
      toast.success(m.you ? t.members.left : t.members.removed(m.name))
    } catch (e) {
      setError(memberError(e))
    }
    setAsking(null)
  }

  return (
    <SettingsSection title={t.members.title} id="members-heading" description={t.members.intro}>
      {manage && !space.personal && (
        <div className="flex justify-end">
          <Button type="button" onClick={() => setAdding(true)}>
            <Plus aria-hidden="true" />
            {invites ? tbl.members.invite : tp.add}
          </Button>
        </div>
      )}
      <Reveal open={!!error}>
        <FormMessage>{error}</FormMessage>
      </Reveal>
      {list.search && <ListSearch value={list.query} onChange={list.setQuery} label={t.longList.members} />}
      <Rows className="rounded-lg border empty:hidden" data-slot="members-list">
        {list.shown.map((m) => (
          <li key={m.userId} className={`flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5 ${CARD_EDGE}`}>
            <div className="flex min-w-0 flex-1 basis-48 items-center gap-3">
              <Avatar id={m.userId} name={m.name} username={m.username} avatar={m.you ? mine : undefined} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-medium">{m.name}</span>
                  {m.you && <span className="text-xs text-muted-foreground">{t.members.you}</span>}
                  {m.viaGroups && (
                    <span className="text-xs text-muted-foreground">
                      {tg.space.viaGroups}
                      {m.effectiveRole && m.effectiveRole !== m.role
                        ? ` · ${tg.space.effective(spaceRoleName(m.effectiveRole, m.effectivePermissions, picker.names, m.effectiveRoleName))}`
                        : ''}
                    </span>
                  )}
                </div>
                <div className="truncate text-xs text-muted-foreground">{m.username}</div>
              </div>
            </div>
            <div className="w-40 max-w-full min-w-0">
              {manage ? (
                <SpaceRoleSelect
                  value={m.role}
                  roleName={m.roleName}
                  permissions={m.permissions}
                  choices={picker.choices}
                  names={picker.names}
                  custom={picker.custom}
                  label={t.fmt.labeled(m.name, t.members.role)}
                  disabled={setRole.isPending}
                  onChange={(r) => void change(m, r)}
                />
              ) : (
                <span
                  className="block truncate text-sm"
                  title={spaceRoleName(m.role, m.permissions, picker.names, m.roleName)}
                >
                  {spaceRoleName(m.role, m.permissions, picker.names, m.roleName)}
                </span>
              )}
            </div>
            <RowMenu
              label={t.fmt.labeled(tp.list.more, m.name)}
              actions={[
                ...(m.you && !space.personal
                  ? [{ label: t.members.leave, icon: <LogOut />, onSelect: () => setAsking(m) }]
                  : []),
                ...(acting && !m.you
                  ? [
                      {
                        label: tbl.menu.block,
                        icon: <Ban />,
                        onSelect: () => setBlocking({ id: m.userId, name: m.name }),
                      },
                    ]
                  : []),
                ...(reportable && !m.you
                  ? [{ label: tmo.report.person, icon: <Flag />, onSelect: () => setReporting(m) }]
                  : []),
                ...(manage && !m.you
                  ? [{ label: t.members.remove, icon: <Trash2 />, onSelect: () => setAsking(m), destructive: true }]
                  : []),
              ]}
            />
          </li>
        ))}
      </Rows>
      <ListEnd none={list.none} next={list.next} onMore={list.showMore} />
      <Reveal open={invited.length > 0}>
        {invited.length > 0 && (
          <Invited space={space} invited={invited} manage={manage} onBlock={acting ? setBlocking : undefined} />
        )}
      </Reveal>
      {blocking && <BlockDialog person={blocking} onClose={() => setBlocking(null)} />}
      <AlertDialog open={demoting !== null} onOpenChange={(o) => !o && setDemoting(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.members.demoteTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {demoting
                ? t.members.demoteHelp(
                    space.name,
                    spaceRoleName(demoting.role, [], picker.names, demoting.member.roleName),
                  )
                : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.members.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const d = demoting
                setDemoting(null)
                if (d) void change(d.member, d.role, true)
              }}
            >
              {t.members.demoteConfirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={asking !== null} onOpenChange={(o) => !o && setAsking(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{asking?.you ? t.members.leaveTitle : t.members.removeTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {asking ? (asking.you ? t.members.leaveHelp(space.name) : t.members.removeHelp(asking.name)) : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.members.cancel}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void confirm()}>
              {asking?.you ? t.members.leaveConfirm : t.members.removeConfirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {reporting && (
        <ReportDialog
          target={{ kind: 'person', user: reporting.userId, space: space.id }}
          subject={reporting.name}
          onClose={() => setReporting(null)}
        />
      )}
      {manage && !space.personal && (
        <AddMemberDialog
          space={space.id}
          members={members}
          invited={invited}
          invites={invites}
          options={picker.options}
          open={adding}
          onOpenChange={setAdding}
        />
      )}
    </SettingsSection>
  )
}

// Those who are invited and have not answered, below the members, muted.
function Invited({
  space,
  invited,
  manage,
  onBlock,
}: {
  space: SpaceInfo
  invited: MemberInvite[]
  manage: boolean
  onBlock?: (who: Blockee) => void
}) {
  const words = tbl.members
  const remove = useRemoveMember(space.id)
  const [asking, setAsking] = useState<MemberInvite | null>(null)
  const list = useLongList(invited, (i) => `${i.user.name} ${i.user.username}`, { first: 6, step: 50 })
  const withdraw = async (i: MemberInvite) => {
    try {
      await remove.mutateAsync(i.user.id)
      toast.success(words.withdrawn)
    } catch (e) {
      toast.error(memberError(e))
    }
  }
  return (
    <div className="flex min-w-0 flex-col gap-3" data-slot="members-invited">
      {list.search && <ListSearch value={list.query} onChange={list.setQuery} label={t.longList.members} />}
      <Rows className="rounded-lg border empty:hidden">
        {list.shown.map((i) => (
          <li
            key={i.user.id}
            className={`flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5 ${CARD_EDGE}`}
          >
            <div className="flex min-w-0 flex-1 basis-48 items-center gap-3 text-muted-foreground">
              <span className="opacity-60">
                <Avatar id={i.user.id} name={i.user.name} username={i.user.username} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm">{i.user.name}</div>
                <div className="truncate text-xs">
                  {[i.user.username, words.invited, spaceRoleName(i.role), i.by && words.by(i.by.name)]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              </div>
            </div>
            <RowMenu
              label={t.fmt.labeled(tp.list.more, i.user.name)}
              actions={[
                ...(onBlock
                  ? [
                      {
                        label: tbl.menu.block,
                        icon: <Ban />,
                        onSelect: () => onBlock({ id: i.user.id, name: i.user.name }),
                      },
                    ]
                  : []),
                ...(manage
                  ? [{ label: words.withdraw, icon: <Trash2 />, onSelect: () => setAsking(i), destructive: true }]
                  : []),
              ]}
            />
          </li>
        ))}
      </Rows>
      <ListEnd none={list.none} next={list.next} onMore={list.showMore} />
      <AlertDialog open={asking !== null} onOpenChange={(o) => !o && setAsking(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{asking ? words.withdrawTitle(asking.user.name) : ''}</AlertDialogTitle>
            <AlertDialogDescription>{words.withdrawText(space.name)}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.members.cancel}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const i = asking
                setAsking(null)
                if (i) void withdraw(i)
              }}
            >
              {words.withdrawConfirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function AddMemberDialog({
  space,
  members,
  invited,
  invites,
  options,
  open,
  onOpenChange,
}: {
  space: string
  members: Member[]
  invited: MemberInvite[]
  invites: boolean
  options: RoleOption[]
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const run = (rows: Parameters<typeof peopleApi.spaceBatch>[1], dryRun: boolean) =>
    peopleApi.spaceBatch(space, rows, dryRun)
  const pick = usePickRunner(run)
  const lost = useNotSaved()
  return (
    <AddPeopleDialog
      open={open}
      onOpenChange={onOpenChange}
      title={invites ? tbl.members.inviteTitle : t.members.addTitle}
      lost={lost}
      description={invites ? tbl.members.inviteHelp : tp.addHelp}
      invites={invites}
      kind="people"
      roles={options}
      defaultRole={startRole(options, 'editor')}
      excluded={new Set([...members.map((m) => m.userId), ...invited.map((i) => i.user.id)])}
      scope={{ space }}
      pick={pick}
      csvRun={run}
      csvHelp={tp.csv.help}
    />
  )
}
