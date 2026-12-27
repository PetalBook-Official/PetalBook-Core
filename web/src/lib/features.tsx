// The features of the signed-in person's tenant (docs/api.md, "Features"), read from GET /api/settings: whole things an
// administrator may have switched off. What needs one that is off is not shown (no disabled stand-ins: a control that
// does nothing is a lie), and the server refuses it anyway (403 feature_off). The answer carries the version of the
// tenant's settings as its ETag, so reading it again costs the browser a 304 unless something changed.

import type { ReactNode } from 'react'
import { useQuery, type QueryClient } from '@tanstack/react-query'
import { api, ApiError } from '@/api/client'
import { useSession } from '@/api/hooks'
import type { FeatureKey, MySettings } from '@/api/types'

export const featuresKey = ['settings', 'features'] as const

// The features as the tenant has them, by key; undefined until they are known (not asked yet, or the server cannot be
// reached).
function useMySettings<T>(select: (s: MySettings) => T) {
  const user = useSession().data?.user?.id
  return useQuery({
    queryKey: [...featuresKey, user],
    enabled: !!user,
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    queryFn: ({ signal }) => api.settings(undefined, signal),
    select,
  })
}

export function useFeatures() {
  return useMySettings((s) => s.features)
}

// `people.homeSearch`, told only while the organization the tab acts in is the personal home: undefined elsewhere, and
// while it is not known.
export function useHomeSearch(): 'all' | 'known' | undefined {
  return useMySettings((s) => s.settings.find((x) => x.key === 'people.homeSearch')?.effective as 'all' | 'known').data
}

// `legal.contact` in effect for the organization the tab acts in, from the same answer; '' while unknown or unset.
export function useContact(): string {
  return useMySettings((s) => s.contact).data ?? ''
}

// `legal.helpUrl` in effect for the same organization; '' while unknown or unset.
export function useHelpUrl(): string {
  return useMySettings((s) => s.helpUrl).data ?? ''
}

// Whether the tenant has a feature: false when an administrator turned it off, true when it is on, and undefined while
// it is not known. A feature the server does not list is on (only what a feature gates can be switched off). When the
// answer cannot be read (the request failed or was refused) it is on, as for `Feature`: the server decides.
export function useFeature(key: FeatureKey): boolean | undefined {
  const q = useFeatures()
  if (q.data === undefined) return q.isError ? true : undefined
  return q.data[key] !== false
}

// Shows its children while the tenant has the feature, `fallback` (nothing) when it does not. Before the answer is in
// nothing is shown, and when it cannot be had (the server cannot be reached) the children are: the server decides.
export function Feature({
  name,
  children,
  fallback = null,
}: {
  name: FeatureKey
  children: ReactNode
  fallback?: ReactNode
}) {
  const q = useFeatures()
  const on = q.data === undefined ? undefined : q.data[name] !== false
  if (on === undefined) return q.isError ? children : null
  return on ? children : fallback
}

// What a request answered 403 feature_off means for what is on screen: the features are read again, so the parts that
// need the feature go away (queryClient's cache and mutation handlers call this).
export function refreshFeaturesOnRefusal(qc: QueryClient, error: unknown) {
  if (error instanceof ApiError && error.status === 403 && error.code === 'feature_off')
    void qc.invalidateQueries({ queryKey: featuresKey })
}
