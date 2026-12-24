// One page open to more people than its space's (docs/api.md, "Sharing one page, and links"): what the dialog of a page
// reads and changes, and the pages the person opened by a link.

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ApiError } from './client'
import { keys } from './hooks'
import type { PageSharing, PageSharingChange } from './types'

export const pageSharingKey = (space: string, page: string) => ['space', space, 'pageSharing', page] as const
export const openersKey = (space: string, page: string) => ['space', space, 'pageOpeners', page] as const
export const sharedListKey = ['shared', 'list'] as const

export function usePageSharing(space: string, page: string) {
  return useQuery({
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

export function useLeaveSharedPage() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ space, page }: { space: string; page: string }) => api.leaveSharedPage(space, page),
    onSettled: () => qc.invalidateQueries({ queryKey: sharedListKey }),
  })
}
