// What a refused type teaches (docs/api.md, "Which types may be attached"): the client takes the server's list for the
// space from then on and reads the space again.

import { useCallback } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import { ApiError } from '@/api/client'
import { keys, useActiveSpace } from '@/api/hooks'
import type { SpaceInfo } from '@/api/types'

/** The types the server says it takes, when `e` refused one; null for every other error. */
export function allowedByRefusal(e: unknown): string[] | null {
  if (!(e instanceof ApiError) || e.code !== 'file_type_not_allowed') return null
  const allowed = (e.body as { allowed?: unknown } | undefined)?.allowed
  return Array.isArray(allowed) && allowed.every((x) => typeof x === 'string') && allowed.length ? allowed : null
}

export function noteAllowed(qc: QueryClient, space: string, allowed: string[]) {
  const set = (s: SpaceInfo) => (s.id === space ? { ...s, attachmentTypes: allowed } : s)
  qc.setQueryData<{ spaces: SpaceInfo[] }>(keys.spaces, (prev) => prev && { ...prev, spaces: prev.spaces.map(set) })
  qc.setQueryData<SpaceInfo | null>(keys.openedSpace(space), (prev) => prev && set(prev))
  void qc.invalidateQueries({ queryKey: keys.spaces })
}

/** A space's rule: as it is now, as a getter for what is made once, and what a refusal does with it. */
export function useTypeRule(space: string) {
  const qc = useQueryClient()
  const rule = useActiveSpace(space).spaces.find((s) => s.id === space)?.attachmentTypes
  const getTypes = useCallback(() => {
    const listed = qc.getQueryData<{ spaces: SpaceInfo[] }>(keys.spaces)?.spaces.find((s) => s.id === space)
    return (listed ?? qc.getQueryData<SpaceInfo | null>(keys.openedSpace(space)))?.attachmentTypes
  }, [qc, space])
  const onTypesRefused = useCallback((allowed: string[]) => noteAllowed(qc, space, allowed), [qc, space])
  return { rule, getTypes, onTypesRefused }
}
