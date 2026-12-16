import { useQuery } from '@tanstack/react-query'
import { api, ApiError } from '@/api/client'
import { keys, useConnections, usePublishing } from '@/api/hooks'
import { useFeatures } from '@/lib/features'
import type { Availability, SectionId } from './sections'
import { unavailableSections } from './sections'

// What this server cannot offer the person (see `unavailableSections`), read from what the sections themselves read: the
// platforms of the server, the features, and the space's publishing. Each is asked only when its section could be listed.
// Tokens and connected apps are asked only when both are off: until then their sections are on.
//
// What is not yet known is neither on nor off: `pending` names the sections whose answer is still on its way, which
// the navigation holds a placeholder row for, so that none is listed and then taken away. A request that failed is
// not waited for (the server decides, so the section stays listed).
export function useUnavailable(listed: readonly SectionId[]): { off: SectionId[]; pending: SectionId[] } {
  const has = (id: SectionId) => listed.includes(id)
  const connections = useConnections(has('connections'))
  const features = useFeatures()
  const tokensOff =
    has('tokens') &&
    features.data !== undefined &&
    features.data['features.tokens'] === false &&
    features.data['features.mcp'] === false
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
      v.takenDown === null

  const waiting = (q: { data: unknown; isError: boolean }) => q.data === undefined && !q.isError
  const pending: SectionId[] = []
  if (has('connections') && waiting(connections)) pending.push('connections')
  if (has('publishing') && waiting(publishing)) pending.push('publishing')
  if (has('tokens')) {
    // The features say whether tokens and connected apps are on; only when both are off are the person's own looked at.
    if (waiting(features) || (tokensOff && (waiting(tokens) || waiting(grants)))) pending.push('tokens')
  }
  return { off: unavailableSections(a), pending }
}
