import { useEffect } from 'react'
import { toast } from 'sonner'
import { useActiveSpace, useMembers } from '@/api/hooks'
import { peopleApi, usePickRunner } from '@/api/people'
import { invitedIds, useInvitesTo } from '@/api/spaceInvites'
import type { Member, MemberInvite, SpaceInfo } from '@/api/types'
import { startRole, useSpaceRoleChoices } from '@/components/settings/SpaceRolePicker'
import { useNotSaved } from '@/components/layout/useSpaceState'
import { t } from '@/i18n'
import { tbl } from '@/i18n/blocking'
import { tp } from '@/i18n/people'
import { AddPeopleDialog } from './AddPeopleDialog'
import type { RoleOption } from './csvImport'
import type { Adding } from './inviteRules'

// Adding or inviting people to a space: the dialog of the space's members, as its settings and the space menu open it.
export function SpaceAddDialog({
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

// The same where the members have not been read yet (the space menu): it opens once they are.
export function SpaceInviteDialog({ space, onClose }: { space: string; onClose: () => void }) {
  const current: SpaceInfo | undefined = useActiveSpace().spaces.find((s) => s.id === space)
  const members = useMembers(space)
  const picker = useSpaceRoleChoices(space, true)
  const invites = useInvitesTo(current ?? { personal: true, role: '' })
  const failed = members.isError ? members.error.message : ''
  useEffect(() => {
    if (!failed) return
    toast.error(t.fmt.labeled(t.members.loadFailed, failed))
    onClose()
  }, [failed, onClose])
  if (!members.data) return null
  return (
    <SpaceAddDialog
      space={space}
      members={members.data.members}
      invited={members.data.invited ?? []}
      invites={invites}
      adding={members.data.adding}
      options={picker.options}
      open
      onOpenChange={(o) => !o && onClose()}
    />
  )
}
