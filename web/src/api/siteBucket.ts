// The site's bucket for attachments (docs/api.md, "Attachments in an S3-compatible bucket"): where a space's attachments
// may be kept, beside its own repository and an attachment repository. Site administrators only.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, request } from './client'
import type { SiteBucket, SiteBucketInput } from './types'

const path = '/admin/storage/bucket'

export const siteBucketApi = {
  get: (signal?: AbortSignal) => request<{ bucket: SiteBucket | null }>(path, { signal }),
  put: (input: SiteBucketInput) => request<{ bucket: SiteBucket }>(path, { method: 'PUT', body: input }),
  check: () => request<{ bucket: SiteBucket }>(`${path}/check`, { method: 'POST' }),
  remove: () => request<void>(path, { method: 'DELETE' }),
}

export const siteBucketKey = ['admin', 'storage', 'bucket'] as const

export function useSiteBucket(enabled = true) {
  return useQuery({
    queryKey: siteBucketKey,
    queryFn: ({ signal }) => siteBucketApi.get(signal),
    enabled,
    staleTime: 5_000,
  })
}

export function usePutSiteBucket() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: SiteBucketInput) => siteBucketApi.put(input),
    onSuccess: (data) => qc.setQueryData(siteBucketKey, data),
  })
}

export function useCheckSiteBucket() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => siteBucketApi.check(),
    onSuccess: (data) => qc.setQueryData(siteBucketKey, data),
  })
}

export function useDeleteSiteBucket() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => siteBucketApi.remove(),
    onSuccess: () => void qc.invalidateQueries({ queryKey: siteBucketKey }),
  })
}

// Whether "bucket" can be chosen for where attachments go: the settings the person is shown list it among what is
// allowed only while the site has a bucket (and the layers leave it). The settings of one person, so it asks nothing
// of the site's routes.
export function useBucketAllowed(enabled = true): boolean {
  const q = useQuery({
    queryKey: ['settings', 'assets-places'],
    staleTime: 30_000,
    enabled,
    queryFn: async ({ signal }) => {
      const found = (await api.settings(undefined, signal)).settings.find((x) => x.key === 'storage.assets')
      return !!found?.allowed?.includes('bucket')
    },
  })
  return q.data === true
}
