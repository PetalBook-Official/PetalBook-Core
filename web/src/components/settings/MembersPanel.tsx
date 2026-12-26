import { useState, type ReactNode } from 'react'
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
import { invitedIds, useInvitesTo } from '@/api/spaceInvites'
import type { Adding } from '@/components/people/inviteRules'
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
import { RoleMenu } from '@/components/people/RoleMenu'
import { RowMenu } from '@/components/people/RowMenu'
import { can } from '@/lib/permissions'
import { t } from '@/i18n'
import { tp } from '@/i18n/people'
import { tg } from '@/i18n/groups'
import { useQueryClient } from '@tanstack/react-query'
import { spaceRoleName } from '@/lib/roleNames'
import { startRole, useSpaceRoleChoices } from './SpaceRolePicker'
import { ReportDialog } from '@/components/moderation/ReportDialog'
import { reportableSpace, useReportAvailable } from '@/components/moderation/useReportAvailable'
import { useNotSaved, useRefusal } from '@/components/layout/useSpaceState'
import { tmo } from '@/i18n/moderation'
import { onButton } from '@/i18n/menuWords'
import { MembersAccess } from '@/components/sharing/MembersAccess'
import { LongList, Names, RoleWords, useListView } from '@/components/sharing/People'
import { EffectiveMembers, GroupMembers } from './MemberGroups'
import { memberError } from './memberErrors'
import { SettingsNote, SettingsSection } from './SettingsParts'
import { SECTION_STACK_Y } from '@/lib/density'
import { Reveal, Swap } from '@/components/ui/motion'
import { Segmented } from '@/components/ui/segmented'
import { InvitedList } from './InvitedList'
import { MEMBER_ROW, MemberCard } from './MemberCard'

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
      <MemberList
        space={current}
        members={members.data.members}
        invited={members.data.invited ?? []}
        adding={members.data.adding}
        manage={manage}
      />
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
  adding: inviting,
  manage,
}: {
  space: SpaceInfo
  members: Member[]
  invited: MemberInvite[]
  adding?: Adding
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
  // Which of the two lists is shown; without anybody invited there are only the members.
  const [chosen, setChosen] = useState<'members' | 'invited'>('members')
  if (chosen === 'invited' && invited.length === 0) setChosen('members')
  const side = invited.length > 0 ? chosen : 'members'
  const memberView = useListView()
  const invitedView = useListView()
  const adds = manage && !space.personal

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

  const rows = members.map((m) => ({
    key: m.userId,
    words: [m.name, m.username],
    node: (
      <>
        <Avatar id={m.userId} name={m.name} username={m.username} avatar={m.you ? mine : undefined} />
        <Names
          name={m.name}
          under={m.username}
          you={m.you}
          note={[
            m.viaGroups && tg.space.viaGroups,
            m.viaGroups &&
              m.effectiveRole &&
              m.effectiveRole !== m.role &&
              tg.space.effective(
                spaceRoleName(m.effectiveRole, m.effectivePermissions, picker.names, m.effectiveRoleName),
              ),
          ]
            .filter(Boolean)
            .join(' · ')}
        />
        {manage ? (
          <RoleMenu
            label={t.fmt.labeled(m.name, t.members.role)}
            role={m.role}
            roleName={m.roleName}
            permissions={m.permissions}
            picker={picker}
            busy={setRole.isPending && setRole.variables.user === m.userId}
            onChange={(r) => void change(m, r)}
          />
        ) : (
          <RoleWords>{spaceRoleName(m.role, m.permissions, picker.names, m.roleName)}</RoleWords>
        )}
        <RowMenu
          label={t.fmt.labeled(tp.list.more, m.name)}
          actions={[
            ...(m.you && !space.personal
              ? [{ label: t.members.leave, icon: <LogOut />, onSelect: () => setAsking(m) }]
              : []),
            ...(acting && !m.you
              ? [{ label: tbl.menu.block, icon: <Ban />, onSelect: () => setBlocking({ id: m.userId, name: m.name }) }]
              : []),
            ...(reportable && !m.you
              ? [{ label: tmo.report.person, icon: <Flag />, onSelect: () => setReporting(m) }]
              : []),
            ...(manage && !m.you
              ? [{ label: t.members.remove, icon: <Trash2 />, onSelect: () => setAsking(m), destructive: true }]
              : []),
          ]}
        />
      </>
    ),
  }))

  return (
    <SettingsSection title={t.members.title} id="members-heading" description={t.members.intro}>
      {(adds || invited.length > 0) && (
        <Toolbar
          sides={
            invited.length > 0 && (
              <Segmented
                label={tbl.members.sides}
                value={side}
                onChange={(v) => setChosen(v === 'invited' ? 'invited' : 'members')}
                options={[
                  { value: 'members', label: tbl.members.side(members.length) },
                  { value: 'invited', label: tbl.members.sideInvited(invited.length) },
                ]}
                className={SIDES}
              />
            )
          }
          add={
            adds && (
              <Button type="button" className="ml-auto" onClick={() => setAdding(true)}>
                <Plus aria-hidden="true" />
                {invites ? tbl.members.invite : tp.add}
              </Button>
            )
          }
        />
      )}
      <Reveal open={!!error}>
        <FormMessage>{error}</FormMessage>
      </Reveal>
      <Swap on={side}>
        {side === 'invited' ? (
          <InvitedList
            space={space}
            invited={invited}
            view={invitedView}
            manage={manage}
            mail={inviting?.mail !== false}
            onBlock={acting ? setBlocking : undefined}
          />
        ) : (
          <div data-slot="members-list">
            <MemberCard>
              <LongList
                rows={rows}
                view={memberView}
                search={t.longList.members}
                none={t.longList.noMatch}
                labelledBy="members-heading"
                rowClass={MEMBER_ROW}
              />
            </MemberCard>
          </div>
        )}
      </Swap>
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
          adding={inviting}
          options={picker.options}
          open={adding}
          onOpenChange={setAdding}
        />
      )}
    </SettingsSection>
  )
}

// The switch between the two lists and the button that adds. In a wide place they stand on one line over the box, the
// switch at its left edge and the button at its right one; in a narrow one the button stands over the switch. The
// switch comes and goes with the first and the last invitation.
function Toolbar({ sides, add }: { sides: ReactNode; add: ReactNode }) {
  return (
    <div className="@container">
      <div className="flex flex-col-reverse gap-3 @md:flex-row @md:items-center">
        <Reveal open={!!sides}>
          <div data-slot="members-sides">{sides}</div>
        </Reveal>
        {add}
      </div>
    </div>
  )
}

// As high as the button beside it where the two share a line (32 px, 36 under a finger), and as wide as its words need.
const SIDES =
  '@md:[&>button]:min-h-7 @md:[&>button]:px-4 @md:[&>button]:whitespace-nowrap pointer-coarse:@md:[&>button]:min-h-8'

function AddMemberDialog({
  space,
  members,
  invited,
  invites,
  adding,
  options,
  open,
  onOpenChange,
}: {
  space: string
  members: Member[]
  invited: MemberInvite[]
  invites: boolean
  adding?: Adding
  options: RoleOption[]
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const run = (rows: Parameters<typeof peopleApi.spaceBatch>[1], dryRun: boolean) =>
    peopleApi.spaceBatch(space, rows, dryRun)
  const pick = usePickRunner(run, undefined, invites)
  const lost = useNotSaved()
  return (
    <AddPeopleDialog
      open={open}
      onOpenChange={onOpenChange}
      title={invites ? tbl.members.inviteTitle : t.members.addTitle}
      lost={lost}
      description={invites ? tbl.members.inviteHelp : tp.addHelp}
      invites={invites}
      adding={adding}
      kind="people"
      roles={options}
      defaultRole={startRole(options, 'editor')}
      excluded={new Set([...members.map((m) => m.userId), ...invitedIds(invited)])}
      scope={{ space }}
      pick={pick}
      csvRun={run}
      csvHelp={tp.csv.help}
    />
  )
}
