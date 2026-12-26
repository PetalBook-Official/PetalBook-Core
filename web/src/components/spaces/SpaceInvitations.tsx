// The invitations to spaces, above the list of the spaces (docs/api.md, "Invitations of the caller").

import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import { useAnswerSpaceInvite, useSpaceInvites, type SpaceInvite } from '@/api/spaceInvites'
import { InvitationList } from '@/components/people/InvitationList'
import { usePersonActions } from '@/components/people/usePersonActions'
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
  return (
    <>
      {person.dialogs}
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
