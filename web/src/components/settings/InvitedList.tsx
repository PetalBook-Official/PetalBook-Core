// Those who are invited to a space and have not answered: people by their username, and addresses. Nothing here says
// whether an address has an account.

import { useState } from 'react'
import { Ban, Send, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useRemoveMember, useResendAddress, useSession, useWithdrawAddress } from '@/api/hooks'
import { ApiError } from '@/api/client'
import type { MemberInvite, SpaceInfo } from '@/api/types'
import { Address, AddressMark } from '@/components/people/Address'
import { Avatar } from '@/components/people/Avatar'
import type { Blockee } from '@/components/people/BlockDialog'
import { RowMenu } from '@/components/people/RowMenu'
import { LongList, Names, RoleWords, type ListView } from '@/components/sharing/People'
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
import { t } from '@/i18n'
import { tbl } from '@/i18n/blocking'
import { tps } from '@/i18n/pageSharing'
import { tp } from '@/i18n/people'
import { spaceRoleName } from '@/lib/roleNames'
import { memberError } from './memberErrors'
import { MEMBER_ROW, MemberCard } from './MemberCard'

const nameOf = (i: MemberInvite) => ('user' in i ? i.user.name : i.email)

export function InvitedList({
  space,
  invited,
  view,
  manage,
  mail,
  onBlock,
}: {
  space: SpaceInfo
  invited: MemberInvite[]
  view: ListView
  manage: boolean
  // The server sends mail: without it there is nothing to send again.
  mail: boolean
  onBlock?: (who: Blockee) => void
}) {
  const words = tbl.members
  const me = useSession().data?.user?.id
  const removePerson = useRemoveMember(space.id)
  const removeAddress = useWithdrawAddress(space.id)
  const resend = useResendAddress(space.id)
  const [asking, setAsking] = useState<MemberInvite | null>(null)

  const withdraw = async (i: MemberInvite) => {
    try {
      await ('user' in i ? removePerson.mutateAsync(i.user.id) : removeAddress.mutateAsync(i.id))
      toast.success(words.withdrawn)
    } catch (e) {
      toast.error(memberError(e))
    }
  }
  const sendAgain = async (id: string) => {
    try {
      await resend.mutateAsync(id)
      toast.success(tps.people.resent)
    } catch (e) {
      toast.error(e instanceof ApiError && e.code === 'rate_limited' ? tps.people.resendLater : memberError(e))
    }
  }

  const rows = invited.map((i) => {
    const person = 'user' in i ? i.user : null
    const name = nameOf(i)
    const by = i.by && i.by.id !== me ? words.by(i.by.name) : ''
    const state = 'state' in i && i.state === 'ended' ? words.ended : words.invited
    const note = [state, by].filter(Boolean).join(' · ')
    return {
      key: 'user' in i ? i.user.id : i.id,
      words: person ? [person.name, person.username] : [name],
      node: (
        <>
          {person ? (
            <span className="opacity-60">
              <Avatar id={person.id} name={person.name} username={person.username} />
            </span>
          ) : (
            <AddressMark />
          )}
          {person ? (
            <Names name={person.name} under={person.username} note={note} />
          ) : (
            <div className="min-w-0 flex-1 text-sm">
              <Address value={name} />
              <div className="truncate text-xs text-muted-foreground" title={note}>
                {note}
              </div>
            </div>
          )}
          <RoleWords inColumn={manage}>{spaceRoleName(i.role)}</RoleWords>
          <RowMenu
            label={t.fmt.labeled(tp.list.more, name)}
            actions={[
              ...(manage && mail && 'id' in i && i.resend !== null
                ? [{ label: tps.people.resend, icon: <Send />, onSelect: () => void sendAgain(i.id) }]
                : []),
              ...(onBlock && person
                ? [{ label: tbl.menu.block, icon: <Ban />, onSelect: () => onBlock({ id: person.id, name }) }]
                : []),
              ...(manage
                ? [{ label: words.withdraw, icon: <Trash2 />, onSelect: () => setAsking(i), destructive: true }]
                : []),
            ]}
          />
        </>
      ),
    }
  })
  return (
    <div data-slot="members-invited">
      <MemberCard>
        <LongList
          rows={rows}
          view={view}
          search={words.searchInvited}
          none={t.longList.noMatch}
          labelledBy="members-heading"
          rowClass={`${MEMBER_ROW} text-muted-foreground`}
        />
      </MemberCard>
      <AlertDialog open={asking !== null} onOpenChange={(o) => !o && setAsking(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="break-words">
              {asking ? words.withdrawTitle(nameOf(asking)) : ''}
            </AlertDialogTitle>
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
