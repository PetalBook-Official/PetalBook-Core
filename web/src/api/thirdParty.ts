// Third-party apps and tokens (docs/api.md, "Third-party apps and tokens: who limits them, who disconnects them"): the policy and the
// connections the administrators see, a space's managers', and the person's own.

import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { enc, request } from './client'
import type {
  AccessLevel,
  AdminGrantList,
  AdminTokenList,
  ThirdPartyAppList,
  ThirdPartyPolicy,
  Disconnected,
  DisconnectInput,
  Grant,
  SpaceThirdParty,
  SpaceGrantList,
  TokenAccess,
} from './types'

// How many entries a window asks for at a time.
export const THIRD_PARTY_PAGE = 50

export const thirdPartyKeys = {
  all: ['admin', 'thirdParty'] as const,
  policy: (tenant: string) => ['admin', 'thirdParty', 'policy', tenant] as const,
  apps: (tenant: string, q: string) => ['admin', 'thirdParty', 'apps', tenant, q] as const,
  grants: (tenant: string, app: string, q: string) => ['admin', 'thirdParty', 'grants', tenant, app, q] as const,
  tokens: (tenant: string) => ['admin', 'thirdParty', 'tokens', tenant] as const,
  space: (space: string) => ['space', space, 'thirdParty'] as const,
  spaceGrants: (space: string, q: string) => ['space', space, 'thirdParty', 'grants', q] as const,
}

// An empty value is left out, but for those of `asIs`, where it says something of its own.
function query(params: Record<string, string | number | undefined>, asIs: Record<string, string | undefined> = {}) {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') q.set(k, String(v))
  for (const [k, v] of Object.entries(asIs)) if (v !== undefined) q.set(k, v)
  const s = q.toString()
  return s ? `?${s}` : ''
}

export const thirdPartyApi = {
  // --- administrators ---
  policy: (tenant?: string, signal?: AbortSignal) =>
    request<ThirdPartyPolicy>(`/admin/third-party/policy${query({ tenant })}`, { signal }),
  apps: (
    params: { tenant?: string; q?: string; cursor?: string; limit?: number; sort?: 'people' | 'used' | 'app' },
    signal?: AbortSignal,
  ) => request<ThirdPartyAppList>(`/admin/third-party/apps${query(params)}`, { signal }),
  adminGrants: (
    params: { tenant?: string; app?: string; q?: string; cursor?: string; limit?: number },
    signal?: AbortSignal,
  ) =>
    // `app=` empty names the grants whose app is not known; no `app` names them all.
    request<AdminGrantList>(`/admin/grants${query({ ...params, app: undefined }, { app: params.app })}`, { signal }),
  disconnect: (input: DisconnectInput, tenant?: string) =>
    request<Disconnected>(`/admin/third-party/disconnect${query({ tenant })}`, { method: 'POST', body: input }),
  disconnectGrant: (id: string) => request<void>(`/admin/grants/${enc(id)}`, { method: 'DELETE' }),
  revokeToken: (id: string) => request<void>(`/admin/tokens/${enc(id)}`, { method: 'DELETE' }),
  tokens: (params: { tenant?: string; cursor?: string; limit?: number }, signal?: AbortSignal) =>
    request<AdminTokenList>(`/admin/tokens${query(params)}`, { signal }),
  revokeTokens: (input: { user: string } | { all: true }, tenant?: string) =>
    request<Disconnected>(`/admin/tokens/revoke${query({ tenant })}`, { method: 'POST', body: input }),

  // --- a space's managers ---
  space: (space: string, signal?: AbortSignal) =>
    request<SpaceThirdParty>(`/spaces/${enc(space)}/third-party`, { signal }),
  putSpaceAccess: (space: string, value: AccessLevel | null) =>
    request<SpaceThirdParty>(`/spaces/${enc(space)}/third-party/access`, { method: 'PUT', body: { value } }),
  spaceGrants: (
    space: string,
    params: { q?: string; app?: string; cursor?: string; limit?: number },
    signal?: AbortSignal,
  ) =>
    request<SpaceGrantList>(
      `/spaces/${enc(space)}/third-party/grants${query({ ...params, app: undefined }, { app: params.app })}`,
      {
        signal,
      },
    ),
  removeFromSpace: (space: string, what: { id: string } | { app: string } | { all: true }) =>
    request<{ removed: number }>(
      'id' in what
        ? `/spaces/${enc(space)}/third-party/grants/${enc(what.id)}`
        : `/spaces/${enc(space)}/third-party/grants${'app' in what ? query({}, { app: what.app }) : query({ all: 'true' })}`,
      { method: 'DELETE' },
    ),

  // --- the person's own ---
  narrowGrant: (id: string, change: { access?: Extract<TokenAccess, 'read'>; spaces?: string[] }) =>
    request<Grant>(`/account/grants/${enc(id)}`, { method: 'PATCH', body: change }),
  // All of the person's connected apps, or those of one app.
  disconnectMine: (app?: string) =>
    request<{ ended: number }>(`/account/grants${query({ app })}`, { method: 'DELETE' }),
}

// `tenant` is the organization the page is of, undefined across the site.
export function useThirdPartyPolicy(tenant: string | undefined, enabled = true) {
  return useQuery({
    queryKey: thirdPartyKeys.policy(tenant ?? ''),
    queryFn: ({ signal }) => thirdPartyApi.policy(tenant, signal),
    enabled,
    staleTime: 10_000,
  })
}

export function useThirdPartyApps(tenant: string | undefined, q = '', enabled = true) {
  return useInfiniteQuery({
    queryKey: thirdPartyKeys.apps(tenant ?? '', q),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      thirdPartyApi.apps({ tenant, q, cursor: pageParam || undefined, limit: THIRD_PARTY_PAGE }, signal),
    getNextPageParam: (last) => last.next || undefined,
    enabled,
    staleTime: 15_000,
  })
}

// The people behind an app, or (with no app) everybody's connections.
export function useThirdPartyGrants(tenant: string | undefined, app: string | undefined, q = '') {
  return useInfiniteQuery({
    queryKey: thirdPartyKeys.grants(tenant ?? '', app ?? '*', q),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      thirdPartyApi.adminGrants({ tenant, app, q, cursor: pageParam || undefined, limit: THIRD_PARTY_PAGE }, signal),
    getNextPageParam: (last) => last.next || undefined,
    staleTime: 15_000,
  })
}

export function useThirdPartyTokens(tenant: string | undefined) {
  return useInfiniteQuery({
    queryKey: thirdPartyKeys.tokens(tenant ?? ''),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      thirdPartyApi.tokens({ tenant, cursor: pageParam || undefined, limit: THIRD_PARTY_PAGE }, signal),
    getNextPageParam: (last) => last.next || undefined,
    staleTime: 15_000,
  })
}

// After anything that ends or limits connections: every list of them is read again.
export function useThirdPartyChanged() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: thirdPartyKeys.all })
}

export function useSpaceThirdParty(space: string, enabled = true) {
  return useQuery({
    queryKey: thirdPartyKeys.space(space),
    queryFn: ({ signal }) => thirdPartyApi.space(space, signal),
    enabled,
    staleTime: 10_000,
  })
}

export function useSpaceGrants(space: string, q = '') {
  return useInfiniteQuery({
    queryKey: thirdPartyKeys.spaceGrants(space, q),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      thirdPartyApi.spaceGrants(space, { q, cursor: pageParam || undefined, limit: THIRD_PARTY_PAGE }, signal),
    getNextPageParam: (last) => last.next || undefined,
    staleTime: 15_000,
  })
}
