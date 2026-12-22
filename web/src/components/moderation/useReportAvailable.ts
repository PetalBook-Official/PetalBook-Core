import { useSession, useSpaces } from '@/api/hooks'
import type { SpaceInfo } from '@/api/types'
import { viewAsId } from '@/lib/viewAs'

// Whether to offer reporting (docs/api.md, "Reports and content rules"): a signed-in person of a server with accounts,
// in their own name (a view as a person and a restricted session are refused by the server).
export function useReportAvailable(): boolean {
  const s = useSession().data
  return s?.mode === 'accounts' && !!s.user && !s.restricted && viewAsId() === null
}

// Whether a space, or what is in it, can be reported: a shared one the person reaches by their own membership. Nobody
// else is in a personal space, and an administrator's view does not count as reading.
export const reportableSpace = (s: SpaceInfo | undefined): s is SpaceInfo => !!s && !s.personal && s.role !== ''

export function useReportableSpace(space: string): SpaceInfo | undefined {
  const available = useReportAvailable()
  const found = useSpaces().data?.spaces.find((s) => s.id === space)
  return available && reportableSpace(found) ? found : undefined
}
