import { useState } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'
import { api } from '@/api/client'
import { keys } from '@/api/hooks'
import type { OwnMoveTarget } from '@/api/types'
import { HOME_TENANT, runInTenant } from '@/lib/currentTenant'

// Where the repositories of a move are made: an account on a connected platform, an organization first, as the guide
// recommends one. Only the platform the rule requires counts, `any` for every one. `target` is null until one can be
// chosen. The spaces moved are the personal home's, so the accounts are asked for as the home, whichever organization
// the tab is in (which would offer its own), and kept apart from what the organization's screens read.
export function useMoveTarget(enabled: boolean, required: string) {
  const connections = useQuery({
    queryKey: [...keys.connections, 'home'],
    queryFn: ({ signal }) => runInTenant(HOME_TENANT, () => api.connections(signal), signal),
    enabled,
    staleTime: 15_000,
  })
  const all = connections.data?.providers ?? []
  const platforms = all.filter(
    (p) => p.type !== 'git' && p.configured && p.capabilities.createRepo && (required === 'any' || p.id === required),
  )
  const linked = platforms.filter((p) => p.connection?.state === 'ok')
  const reads = useQueries({
    queries: linked.map((p) => ({
      queryKey: [...keys.connectionOwners(p.id), 'home'],
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        runInTenant(HOME_TENANT, () => api.connectionOwners(p.id, undefined, signal), signal),
      enabled,
      staleTime: 30_000,
    })),
  })
  const choices = linked.flatMap((provider, i) =>
    (reads[i]?.data?.items ?? [])
      .filter((o) => !o.needsInstall)
      .map((owner) => ({ key: `${provider.id}/${owner.login}`, provider, owner })),
  )
  const [picked, setPicked] = useState('')
  const chosen =
    choices.find((c) => c.key === picked) ?? choices.find((c) => c.owner.type === 'Organization') ?? choices[0]
  const target: OwnMoveTarget | null = chosen
    ? {
        provider: chosen.provider.id,
        owner: chosen.owner.login,
        ...(chosen.owner.installationId === null ? {} : { installation: chosen.owner.installationId }),
        private: true,
      }
    : null
  return {
    target,
    choices,
    chosen: chosen?.key ?? '',
    pick: setPicked,
    // Where there are several platforms, an account is told with its own.
    several: new Set(choices.map((c) => c.provider.id)).size > 1,
    // The platform as it is named, '' where it is not known which.
    platform: chosen?.provider.name ?? (platforms.length === 1 ? platforms[0]!.name : ''),
    providers: all,
    connected: linked.length > 0,
    pending: connections.isPending || reads.some((r) => r.isPending && enabled),
    failed: connections.isError || reads.some((r) => r.isError),
    // What was thrown, for whoever says that it failed.
    error: connections.error ?? reads.find((r) => r.isError)?.error,
    retry: () => {
      void connections.refetch()
      for (const r of reads) void r.refetch()
    },
  }
}
export type MoveTarget = ReturnType<typeof useMoveTarget>
