// The site's storage organisation (docs/api.md, "The site's storage organisation"): the GitHub organisation that
// provides storage to every tenant (mode `site`), through an installation of the site's App that the site claims when it
// is set. Site administrators only. The target in use and the old ones come in one answer, which a change replaces.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { request } from './client'
import type { Job, SiteStorageTargetInput, SiteStorageTargets } from './types'

const path = '/admin/storage/site-target'

export const siteStorageApi = {
  get: (signal?: AbortSignal) => request<SiteStorageTargets>(path, { signal }),
  put: (input: SiteStorageTargetInput) => request<SiteStorageTargets>(path, { method: 'PUT', body: input }),
  check: () => request<SiteStorageTargets>(`${path}/check`, { method: 'POST' }),
  remove: () => request<void>(path, { method: 'DELETE' }),
  // Makes the spaces again from the organisation's repositories: a job of kind `storage.rebuild`, with the token of
  // POST /api/admin/confirm (`rebuild_site`).
  rebuild: (confirm: string) => request<{ job: Job }>(`${path}/rebuild`, { method: 'POST', body: { confirm } }),
}

export const siteStorageKey = ['admin', 'storage', 'site-target'] as const

export function useSiteStorageTarget(enabled = true) {
  return useQuery({
    queryKey: siteStorageKey,
    queryFn: ({ signal }) => siteStorageApi.get(signal),
    enabled,
    staleTime: 5_000,
    // GitHub may have suspended or removed the installation since: the page shows it when the person comes back.
    refetchOnWindowFocus: true,
  })
}

export function usePutSiteStorageTarget() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: SiteStorageTargetInput) => siteStorageApi.put(input),
    onSuccess: (data) => qc.setQueryData(siteStorageKey, data),
  })
}

export function useCheckSiteStorageTarget() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => siteStorageApi.check(),
    onSuccess: (data) => qc.setQueryData(siteStorageKey, data),
  })
}

export function useDeleteSiteStorageTarget() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => siteStorageApi.remove(),
    onSuccess: () => void qc.invalidateQueries({ queryKey: siteStorageKey }),
  })
}

export function useRebuildSiteStorage() {
  return useMutation({ mutationFn: (confirm: string) => siteStorageApi.rebuild(confirm) })
}
