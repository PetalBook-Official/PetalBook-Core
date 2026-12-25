// The words of the word filter (docs/api.md, "The filter"): the site's, and each organization's, in the console that
// has them. They have routes of their own and are not among the settings.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { enc, request } from './client'
import type { ModerationWords, ModerationWordsChange, ModerationWordsChanged } from './types'

const path = (tenant: string | undefined) =>
  tenant ? `/admin/tenants/${enc(tenant)}/moderation/words` : '/admin/moderation/words'

export const wordsKey = (tenant: string | undefined) => ['admin', 'moderation', 'words', tenant ?? ''] as const

export function useWords(tenant: string | undefined) {
  return useQuery({
    queryKey: wordsKey(tenant),
    queryFn: ({ signal }) => request<ModerationWords>(path(tenant), { signal }),
    staleTime: 10_000,
  })
}

export function useWordsChange(tenant: string | undefined) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (change: ModerationWordsChange) =>
      request<ModerationWordsChanged>(path(tenant), { method: 'PATCH', body: change }),
    // The answer is the lists as they are now.
    onSuccess: (answer) => {
      const words: ModerationWords & Partial<ModerationWordsChanged> = { ...answer }
      delete words.changed
      qc.setQueryData(wordsKey(tenant), words)
    },
  })
}
