import { useState } from 'react'
import { useQueries } from '@tanstack/react-query'
import { api } from '@/api/client'
import { keys, useConnections } from '@/api/hooks'
import type { OwnMoveTarget } from '@/api/types'

// Where the repositories of a move are made: an account on a connected platform, an organization first, as the guide
// recommends one. Only the platform the rule requires counts, `any` for every one. `target` is null until one can be
// chosen.
export function useMoveTarget(enabled: boolean, required: string) {
  const connections = useConnections(enabled)
  const all = connections.data?.providers ?? []
  const platforms = all.filter(
    (p) => p.type !== 'git' && p.configured && p.capabilities.createRepo && (required === 'any' || p.id === required),
  )
  const linked = platforms.filter((p) => p.connection?.state === 'ok')
  const reads = useQueries({
    queries: linked.map((p) => ({
      queryKey: [...keys.connectionOwners(p.id), 'first'],
      queryFn: ({ signal }: { signal: AbortSignal }) => api.connectionOwners(p.id, undefined, signal),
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
