// The invitations to spaces that wait for the person (docs/api.md, "Invitations of the caller").

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { addressPickId } from '@/components/people/inviteRules'
import { useHomeSearch } from '@/lib/features'
import { enc, request } from './client'
import { keys, useSession } from './hooks'
import type { SpaceInviteList } from './spaceInvitesTypes'
import type { MemberInvite, PersonInvite } from './types'

export type { SpaceInvite } from './spaceInvitesTypes'

export const spaceInvitesKey = ['account', 'space-invites'] as const

export const spaceInvitesApi = {
  list: (signal?: AbortSignal) => request<SpaceInviteList>('/account/space-invites', { signal }),
  accept: (space: string) => request<void>(`/account/space-invites/${enc(space)}`, { method: 'POST', body: {} }),
  decline: (space: string) => request<void>(`/account/space-invites/${enc(space)}`, { method: 'DELETE' }),
}

// Only a person with an account has invitations; not one who is being viewed.
export function useSpaceInvites(enabled = true) {
  const session = useSession().data
  return useQuery({
    queryKey: spaceInvitesKey,
    queryFn: ({ signal }) => spaceInvitesApi.list(signal),
    enabled: enabled && session?.mode === 'accounts' && !!session.user,
    staleTime: 10_000,
  })
}

// Of the invitations of a space, those of people; the others are of addresses.
export const invitedPeople = (invited: MemberInvite[] = []) => invited.filter((i): i is PersonInvite => 'user' in i)

// Who the picker does not offer again: the people invited, and the addresses that still wait.
export const invitedIds = (invited: MemberInvite[] = []) =>
  invited.flatMap((i) => ('user' in i ? [i.user.id] : i.state === 'ended' ? [] : [addressPickId(i.email)]))

// Whether adding someone to this space sends them an invitation: a space of the personal home that the person is in.
// (An administrator who is not a member adds at once, as in an organization.)
export function useInvitesTo(space: { personal: boolean; role: string }): boolean {
  // `people.homeSearch` is told only in the personal home, and only by a server that invites there.
  const home = useHomeSearch() !== undefined
  return home && !space.personal && space.role !== ''
}

export function useAnswerSpaceInvite() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ space, yes }: { space: string; yes: boolean }) =>
      (yes ? spaceInvitesApi.accept : spaceInvitesApi.decline)(space),
    // The space is in the list before the invitation is out of it.
    onSettled: async (_a, _e, { yes }) => {
      if (yes) await qc.invalidateQueries({ queryKey: keys.spaces })
      await Promise.all([spaceInvitesKey, ['notifications']].map((queryKey) => qc.invalidateQueries({ queryKey })))
    },
  })
}
