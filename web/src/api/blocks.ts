// The people one has blocked (docs/api.md, "Blocking, and invitations to a space").

import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import type { BlockAnswer, BlockList } from './blocksTypes'
import { enc, request } from './client'
import { sharedListKey } from './pageSharing'
import { spaceInvitesKey } from './spaceInvites'

export type { Block, BlockAnswer, BlockedSharedPage, BlockedSharedSpace } from './blocksTypes'

export const blocksKey = ['account', 'blocks'] as const

export const blocksApi = {
  list: (signal?: AbortSignal) => request<BlockList>('/account/blocks', { signal }),
  block: (user: string) => request<BlockAnswer>(`/account/blocks/${enc(user)}`, { method: 'PUT', body: {} }),
  // A whole username, starting with @, or a whole email address.
  blockByText: (user: string) => request<BlockAnswer>('/account/blocks', { method: 'POST', body: { user } }),
  unblock: (user: string) => request<void>(`/account/blocks/${enc(user)}`, { method: 'DELETE' }),
}

export const useBlocks = (enabled = true) =>
  useQuery({ queryKey: blocksKey, queryFn: ({ signal }) => blocksApi.list(signal), enabled })

// What a block or its end changes: the list, the invitations that wait, the pages shared and who a search finds.
const changed = (qc: QueryClient) =>
  Promise.all(
    [blocksKey, spaceInvitesKey, sharedListKey, ['people']].map((queryKey) => qc.invalidateQueries({ queryKey })),
  )

export function useBlock() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (who: { id: string } | { text: string }) =>
      'id' in who ? blocksApi.block(who.id) : blocksApi.blockByText(who.text),
    onSuccess: () => changed(qc),
  })
}

export function useUnblock() {
  const qc = useQueryClient()
  return useMutation({ mutationFn: blocksApi.unblock, onSettled: () => changed(qc) })
}
