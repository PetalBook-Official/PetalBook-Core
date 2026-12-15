import { useQuery } from '@tanstack/react-query'
import { api } from '@/api/client'
import { keys, useConnections, usePublishing } from '@/api/hooks'
import { useFeatures } from '@/lib/features'
import type { Availability, SectionId } from './sections'
import { unavailableSections } from './sections'

// What this server cannot offer the person (see `unavailableSections`), read from what the sections themselves read: the
// platforms of the server, the features, and the space's publishing. Each is asked only when its section could be listed.
// Tokens and connected apps are asked only when both are off: until then their sections are on.
export function useUnavailable(listed: readonly SectionId[]): SectionId[] {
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
  })
  const grants = useQuery({
    queryKey: keys.grants,
    queryFn: ({ signal }) => api.grants(signal),
    staleTime: 15_000,
    enabled: tokensOff,
  })
  const publishing = usePublishing(has('publishing'))

  const a: Availability = {}
  if (connections.data)
    a.connectable = connections.data.providers.filter((p) => p.capabilities.connectAccount && p.configured).length
  if (tokensOff) {
    a.tokensOff = true
    if (tokens.data && grants.data) a.kept = tokens.data.tokens.length + grants.data.grants.length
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
  return unavailableSections(a)
}
