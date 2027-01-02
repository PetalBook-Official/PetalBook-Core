import { useQuery } from '@tanstack/react-query'
import { api, ApiError } from '@/api/client'
import { useSpaceGuests } from '@/api/guests'
import { keys, useActiveSpace, useConnections, usePublishing } from '@/api/hooks'
import { useFeatures } from '@/lib/features'
import { can } from '@/lib/permissions'
import { spacePlace, useOrgPlace, usePresence, type Known } from '@/lib/known'
import type { Availability, SectionId } from './sections'
import { unavailableSections } from './sections'

// Whether this server offers the person the sections that not every server does (see `unavailableSections`), read from what
// the sections themselves read: the platforms of the server, the features, and the space's publishing. Each is asked only
// when its section could be listed. Tokens and connected apps are asked only when both are off: until then their sections
// are on.
//
// The answers are remembered (lib/known), so a section is listed at once where it was listed the last time; one that was
// never known is not listed until it is. A refusal leaves it to the server, and the section is listed.
export function useOffered(listed: readonly SectionId[], space: string | null): (id: SectionId) => Known {
  const has = (id: SectionId) => listed.includes(id)
  const connections = useConnections(has('connections'))
  const features = useFeatures()
  const tokensOff =
    has('tokens') &&
    features.data !== undefined &&
    features.data['tokens.access'] === false &&
    features.data['thirdParty.access'] === false
  const tokens = useQuery({
    queryKey: keys.tokens,
    queryFn: ({ signal }) => api.tokens(signal),
    staleTime: 15_000,
    enabled: tokensOff,
    retry: false,
  })
  const grants = useQuery({
    queryKey: keys.grants,
    queryFn: ({ signal }) => api.grants(signal),
    staleTime: 15_000,
    enabled: tokensOff,
    retry: false,
  })
  const publishing = usePublishing(has('publishing'))
  // What guests typed is listed there too, whether or not anything is published.
  const writes = can(
    useActiveSpace(space).spaces.find((s) => s.id === space),
    'write',
  )
  const guests = useSpaceGuests(space ?? '', has('publishing') && writes)

  const a: Availability = {}
  if (connections.data)
    a.connectable = connections.data.providers.filter((p) => p.capabilities.connectAccount && p.configured).length
  if (tokensOff) {
    a.tokensOff = true
    // No authorization server answers 404: there are no connected apps to keep.
    const apps = grants.data
      ? grants.data.grants.length
      : grants.error instanceof ApiError && grants.error.status === 404
        ? 0
        : undefined
    if (tokens.data && apps !== undefined) a.kept = tokens.data.tokens.length + apps
  }
  const v = publishing.data
  if (v)
    a.publishingOff =
      !v.targets.site &&
      !v.targets.githubPages &&
      !v.publish.site &&
      v.publish.githubPages === null &&
      v.pages.length === 0 &&
      v.takenDown === null &&
      !guests.data?.items.length

  const waiting = (q: { data: unknown; isError: boolean }) => q.data === undefined && !q.isError
  const none = unavailableSections(a)
  const org = useOrgPlace()
  // The features say whether tokens and connected apps are on; only when both are off are the person's own looked at.
  const tokensTold = features.data !== undefined && !(tokensOff && (waiting(tokens) || waiting(grants)))
  const on: Partial<Record<SectionId, Known>> = {
    connections: usePresence(
      'section.connections',
      connections.data && !none.includes('connections'),
      org,
      connections.error,
    ),
    tokens: usePresence(
      'section.tokens',
      has('tokens') && tokensTold ? !none.includes('tokens') : undefined,
      org,
      features.error,
    ),
    publishing: usePresence(
      'section.publishing',
      publishing.data && !none.includes('publishing'),
      space === null ? null : spacePlace(org, space),
      publishing.error,
    ),
  }
  return (id) => on[id] ?? 'on'
}
