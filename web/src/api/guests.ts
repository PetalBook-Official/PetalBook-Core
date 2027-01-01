// Editing without an account (docs/api.md, "Editing without signing in"), for the other side: what such people typed
// that could not be written into a page, for those who can edit it, and how much of it there is, for the site's
// administrators. Nothing is asked for while the server does not say that there can be any (`guests` of GET /api/meta).

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './client'
import { useSession } from './hooks'

export const spaceGuestsKey = (space: string) => ['space', space, 'guests'] as const
export const pageGuestsKey = (space: string, page: string) => ['space', space, 'guests', page] as const
export const adminGuestsKey = ['admin', 'guests', 'held'] as const

export function useGuestsKnown(): boolean {
  const accounts = useSession().data?.mode === 'accounts'
  const meta = useQuery({
    queryKey: ['meta'],
    queryFn: ({ signal }) => api.meta(signal),
    // (It may be turned on while the app is open.)
    staleTime: 5 * 60_000,
    enabled: accounts,
  })
  return accounts && meta.data?.guests === true
}

// The pages of the space with such texts. `enabled`: whether the person can edit the space.
export function useSpaceGuests(space: string, enabled: boolean) {
  const known = useGuestsKnown()
  return useQuery({
    queryKey: spaceGuestsKey(space),
    queryFn: ({ signal }) => api.spaceGuests(space, signal),
    enabled: known && enabled,
    staleTime: 60_000,
    refetchInterval: 5 * 60_000,
  })
}

export function usePageGuests(space: string, page: string, enabled = true) {
  return useQuery({
    queryKey: pageGuestsKey(space, page),
    queryFn: ({ signal }) => api.pageGuests(space, page, signal),
    enabled,
  })
}

// (The key of the space's list is the start of every page's, so both are read again.)
function useGuestsChange<V>(space: string, call: (v: V) => Promise<void>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: call,
    onSettled: () => qc.invalidateQueries({ queryKey: spaceGuestsKey(space) }),
  })
}
export const useDeleteGuestText = (space: string, page: string) =>
  useGuestsChange(space, (v: { id: string; version: string }) => api.deleteGuestText(space, page, v.id, v.version))
export const useAllowMoreGuests = (space: string, page: string) =>
  useGuestsChange<void>(space, () => api.allowMoreGuests(space, page))

export const useAdminGuestTexts = () =>
  useQuery({ queryKey: adminGuestsKey, queryFn: ({ signal }) => api.adminGuestTexts(signal) })

export function useClearGuestTexts() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { space: string; until: string }) => api.adminClearGuestTexts(v.space, v.until),
    onSettled: () => qc.invalidateQueries({ queryKey: adminGuestsKey }),
  })
}
