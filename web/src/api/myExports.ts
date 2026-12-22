// The person's exports made in the background (docs/api.md, "Large exports as jobs"): the list, read again every few
// seconds while one is queued or running, and the changes that start or remove one.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, spaceApi } from './client'
import type { MyExport, MyExportList } from './types'

// How often the list is read while something is being made; tests lower it.
export const exportPollMs = { value: 3000 }

export const MY_EXPORTS_KEY = ['exports', 'mine'] as const

export const exportActive = (e: MyExport): boolean => e.state === 'queued' || e.state === 'running'

// `enabled` is false where there are no jobs (the single-user engine answers 404 to every route of them).
export function useMyExports(enabled = true) {
  return useQuery<MyExportList>({
    queryKey: MY_EXPORTS_KEY,
    queryFn: ({ signal }) => api.myExports(signal),
    enabled,
    staleTime: 5_000,
    refetchOnWindowFocus: 'always',
    refetchInterval: (q) => (q.state.data?.items.some(exportActive) ? exportPollMs.value : false),
  })
}

// How many days a finished export is kept, when the server says (`limits.days`); read from the same list, without a
// poll of its own.
export function useExportDays(enabled: boolean): number | undefined {
  return useQuery({
    queryKey: MY_EXPORTS_KEY,
    queryFn: ({ signal }: { signal: AbortSignal }) => api.myExports(signal),
    enabled,
    staleTime: 60_000,
    select: (d: MyExportList) => d.limits.days,
  }).data
}

export function useStartExportJob(space: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: { folder: string; format: 'md' | 'site' }) => spaceApi(space).startExportJob(input),
    onSuccess: () => qc.invalidateQueries({ queryKey: MY_EXPORTS_KEY }),
  })
}

// Asks for the person's account data; the list of exports is read again at once, so the state shows.
export function useStartAccountExport() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api.startAccountExport(),
    // Read again whatever the answer: a refusal for the day's limit comes with a state the page did not know yet.
    onSettled: () => qc.invalidateQueries({ queryKey: MY_EXPORTS_KEY }),
  })
}

export function useDeleteMyExport() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.deleteMyExport(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: MY_EXPORTS_KEY }),
  })
}
