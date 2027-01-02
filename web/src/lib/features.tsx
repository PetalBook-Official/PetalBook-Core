// The features of the signed-in person's tenant (docs/api.md, "Features"), read from GET /api/settings: whole things an
// administrator may have switched off. What needs one that is off is not shown (no disabled stand-ins: a control that
// does nothing is a lie), and the server refuses it anyway (403 feature_off). The answer carries the version of the
// tenant's settings as its ETag, so reading it again costs the browser a 304 unless something changed.

import { useEffect, type ReactNode } from 'react'
import { useQuery, type QueryClient } from '@tanstack/react-query'
import { api, ApiError } from '@/api/client'
import { useSession } from '@/api/hooks'
import type { FeatureKey, MySettings, SiteLink } from '@/api/types'
import { readyIcons } from './linkIcons'
import { keepLinks, lastLinks, linksHere } from './siteLinks'
import { isKnown, known, useOrgPlace, usePresence, type Known } from './known'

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
    queryFn: async ({ signal }) => {
      const answer = await api.settings(undefined, signal)
      // A link comes with its picture.
      await readyIcons(answer.links)
      return answer
    },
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

// The site's links for the app, from the same answer and in their order. Until it is in, those of the last time; none while
// nothing is known. Where they could not be read and never were, the built-in content rules are there all the same.
export function useMenuLinks(): readonly SiteLink[] {
  const { data, isError } = useMySettings((s) => s.links)
  useEffect(() => {
    if (data) keepLinks(data)
  }, [data])
  return linksHere(data ?? lastLinks() ?? (isError ? BUILT_IN : NONE))
}
const NONE: readonly SiteLink[] = []
const BUILT_IN: readonly SiteLink[] = [
  {
    id: 'rules',
    kind: 'rules',
    names: { 'zh-CN': '', 'en-US': '' },
    icon: '',
    url: '',
    places: { menu: 'label', about: 'label' },
  },
]

// Whether the contact address is still to come: there was one the last time, which is remembered (the address itself is
// not), and the server's answer is not in. A list keeps the room of its row until then.
export function useContactToCome(): boolean {
  const set = useMySettings((s) => !!s.contact).data
  return usePresence('contact', set, useOrgPlace()) === 'on' && set === undefined
}

// Whether the tenant has a feature, as far as it is known now: the server's answer, else the one of last time. A feature
// the server does not list is on (only what a feature gates can be switched off). An answer that was refused is on, too:
// the server decides. One that was lost says nothing.
export function useFeature(key: FeatureKey): Known {
  const q = useFeatures()
  return usePresence(key, featureIn(q.data, key), useOrgPlace(), q.error)
}

// The same from the server alone, for what must not go by the last answer: whether an address leads elsewhere, or a page is there.
export function useToldFeature(key: FeatureKey): Known {
  const q = useFeatures()
  if (q.data === undefined) return q.isError ? 'on' : 'unknown'
  return known(featureIn(q.data, key))
}

// Absent in an answer is not the same as no answer.
const featureIn = (features: MySettings['features'] | undefined, key: FeatureKey): boolean | undefined =>
  features && features[key] !== false

// Shows its children while the tenant has the feature, `fallback` (nothing) when it does not. Nothing is shown before it
// is known; where it cannot be had and was never known the children are, which say themselves what could not be read.
export function Feature({
  name,
  children,
  fallback = null,
}: {
  name: FeatureKey
  children: ReactNode
  fallback?: ReactNode
}) {
  const failed = useFeatures().isError
  const on = useFeature(name)
  if (!isKnown(on)) return failed ? children : null
  return on === 'on' ? children : fallback
}

// What a request answered 403 feature_off means for what is on screen: the features are read again, so the parts that
// need the feature go away (queryClient's cache and mutation handlers call this).
export function refreshFeaturesOnRefusal(qc: QueryClient, error: unknown) {
  if (error instanceof ApiError && error.status === 403 && error.code === 'feature_off')
    void qc.invalidateQueries({ queryKey: featuresKey })
}
