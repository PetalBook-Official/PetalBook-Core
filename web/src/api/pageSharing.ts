// One page open to more people than its space's (docs/api.md, "Sharing one page, and links"): what the dialog of a page
// reads and changes, and the pages the person opened by a link.

import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError } from './client'
import { keys } from './hooks'
import type { PageLevel, PageSharing, PageSharingChange, PersonToAdd } from './types'

export const pageSharingKey = (space: string, page: string) => ['space', space, 'pageSharing', page] as const
export const openersKey = (space: string, page: string) => ['space', space, 'pageOpeners', page] as const
export const sharedListKey = ['shared', 'list'] as const

// `enabled` off where nothing is to be asked.
export function usePageSharing(space: string, page: string, enabled = true) {
  return useQuery({
    enabled,
    queryKey: pageSharingKey(space, page),
    queryFn: ({ signal }) => api.pageSharing(space, page, signal),
    staleTime: 10_000,
  })
}

// Every change of the dialog answers with the sharing as it is now, or with it in the refusal (`current`).
function useChange<V>(space: string, page: string, call: (v: V) => Promise<PageSharing>) {
  const qc = useQueryClient()
  const read = () => {
    // The page says whether it is public, and the space's publishing lists the public ones.
    void qc.invalidateQueries({ queryKey: keys.page(space, page) })
    void qc.invalidateQueries({ queryKey: ['space', space, 'publishing'] })
  }
  return useMutation({
    mutationFn: call,
    onSuccess: (v) => {
      qc.setQueryData(pageSharingKey(space, page), v)
      read()
    },
    onError: (e) => {
      const current = e instanceof ApiError ? (e.body as { current?: PageSharing } | undefined)?.current : undefined
      if (current) qc.setQueryData(pageSharingKey(space, page), current)
      else void qc.invalidateQueries({ queryKey: pageSharingKey(space, page) })
      read()
    },
  })
}

export const useSetPageSharing = (space: string, page: string) =>
  useChange(space, page, (change: PageSharingChange) => api.setPageSharing(space, page, change))
export const useSetLinkEnds = (space: string, page: string) =>
  useChange(space, page, (ends: string | null) => api.setPageLinkEnds(space, page, ends))

export const useAddPagePeople = (space: string, page: string) =>
  useChange(space, page, (v: { people: PersonToAdd[]; access: PageLevel }) =>
    api.addPagePeople(space, page, v.people, v.access),
  )
// What is done to one of the people, or to an address that waits.
export type PersonChange = { kind: 'person' | 'invited'; id: string } & (
  { set: PageLevel } | { remove: true } | { resend: true }
)
export const useChangePagePerson = (space: string, page: string) =>
  useChange(space, page, (v: PersonChange) => {
    const person = v.kind === 'person'
    if ('set' in v) return (person ? api.setPagePerson : api.setPageInvite)(space, page, v.id, v.set)
    if ('resend' in v) return api.resendPageInvite(space, page, v.id)
    return (person ? api.removePagePerson : api.removePageInvite)(space, page, v.id)
  })
export function useFindPagePeople(space: string, page: string, q: string) {
  return useQuery({
    queryKey: ['space', space, 'pagePeople', page, q],
    queryFn: ({ signal }) => api.findPagePeople(space, page, q, signal),
    enabled: q !== '',
    staleTime: 30_000,
    retry: false,
    placeholderData: keepPreviousData,
  })
}
export function useRenewLink(space: string, page: string) {
  const qc = useQueryClient()
  const change = useChange(space, page, () => api.renewPageLink(space, page))
  return {
    ...change,
    mutateAsync: async () => {
      const v = await change.mutateAsync(undefined)
      // Who came by the old link is out of the list.
      void qc.invalidateQueries({ queryKey: openersKey(space, page) })
      return v
    },
  }
}

export function usePageOpeners(space: string, page: string) {
  return useInfiniteQuery({
    queryKey: openersKey(space, page),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) => api.pageOpeners(space, page, pageParam, signal),
    getNextPageParam: (last) => last.next || undefined,
  })
}

export function useBlockOpener(space: string, page: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ user, block }: { user: string; block: boolean }) =>
      block ? api.blockPageOpener(space, page, user) : api.unblockPageOpener(space, page, user),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: openersKey(space, page) })
      void qc.invalidateQueries({ queryKey: pageSharingKey(space, page) })
    },
  })
}

export function useSharedPages() {
  return useInfiniteQuery({
    queryKey: sharedListKey,
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) => api.sharedPages(pageParam, signal),
    getNextPageParam: (last) => last.next || undefined,
    // Opening a link elsewhere adds to it.
    staleTime: 0,
  })
}

// The answer to an invitation: yes puts the page into the list, no takes the invitation out of it.
export function useAnswerInvitation() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ space, page, yes }: { space: string; page: string; yes: boolean }) =>
      (yes ? api.acceptPageInvite : api.declinePageInvite)(space, page),
    onSettled: () => qc.invalidateQueries({ queryKey: sharedListKey }),
  })
}

// An item of "Shared with me" taken out: a page, or a whole space (`page` ''), which also leaves the list of spaces.
export function useLeaveSharedPage() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ space, page }: { space: string; page: string }) =>
      page ? api.leaveSharedPage(space, page) : api.leaveSharedSpace(space),
    onSettled: (_none, _error, { space, page }) => {
      if (!page) {
        void qc.invalidateQueries({ queryKey: keys.spaces })
        void qc.invalidateQueries({ queryKey: keys.openedSpace(space) })
      }
      return qc.invalidateQueries({ queryKey: sharedListKey })
    },
  })
}
