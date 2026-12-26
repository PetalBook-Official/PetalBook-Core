// The invitations to spaces, above the list of the spaces (docs/api.md, "Invitations of the caller").

import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { useAnswerSpaceInvite, useSpaceInvites, type SpaceInvite } from '@/api/spaceInvites'
import { InvitationList } from '@/components/people/InvitationList'
import { usePersonActions } from '@/components/people/usePersonActions'
import { settingsPath } from '@/components/settings/sections'
import { Button } from '@/components/ui/button'
import { Reveal } from '@/components/ui/motion'
import { failureText } from '@/lib/failure'
import { shortDate } from '@/lib/time'
import { tbl } from '@/i18n/blocking'

// The two answers to an invitation to a space, and what is said after them.
export function useAnswerInvite() {
  const answer = useAnswerSpaceInvite()
  const words = tbl.invites
  const say = (space: { id: string; name: string }, yes: boolean, after?: () => void) =>
    answer.mutate(
      { space: space.id, yes },
      {
        onSuccess: () => {
          toast.success(yes ? words.accepted(space.name) : words.declined)
          after?.()
        },
        onError: (e) =>
          toast.error(
            e instanceof ApiError && e.status === 404 ? words.gone : `${words.answerFailed}: ${failureText(e)}`,
          ),
      },
    )
  return { say, pending: (space: string) => answer.isPending && answer.variables.space === space }
}

export function SpaceInvitations() {
  const invites = useSpaceInvites()
  const answer = useAnswerInvite()
  const person = usePersonActions()
  const rows: SpaceInvite[] = invites.data?.invites ?? []
  const words = tbl.invites
  // The address an invitation's mail has. Once one was here, an empty list is one that was answered.
  const asked = useSearchParams()[0].get('invited') === '1'
  const [had, setHad] = useState(false)
  if (rows.length > 0 && !had) setHad(true)
  const nothing = asked && invites.isSuccess && rows.length === 0 && !had
  return (
    <>
      {person.dialogs}
      <Reveal open={nothing}>
        {nothing && (
          <div
            data-slot="no-invitation"
            className="mb-4 grid justify-items-start gap-3 rounded-lg bg-muted/60 p-4 text-sm break-words"
          >
            <p>{words.nothing}</p>
            <Button variant="outline" size="sm" nativeButton={false} render={<Link to={settingsPath('profile')} />}>
              {words.toAccount}
            </Button>
          </div>
        )}
      </Reveal>
      <Reveal open={rows.length > 0}>
        {rows.length > 0 && (
          <InvitationList
            person={person}
            slot="space-invitations"
            heading={words.title}
            accept={words.accept}
            decline={words.decline}
            rows={rows.map((i) => ({
              key: i.space.id,
              title: words.sentence(i.by.name, i.space.name, words.roles[i.role] ?? i.role),
              under: `@${i.by.username} · ${shortDate(new Date(i.created))}`,
              note: i.email ? tbl.members.acceptNote(i.by.name, i.email) : undefined,
              by: i.by,
              busy: answer.pending(i.space.id),
              onAnswer: (yes) => answer.say(i.space, yes),
            }))}
          />
        )}
      </Reveal>
    </>
  )
}
