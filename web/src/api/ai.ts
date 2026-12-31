// AI apps and tokens (docs/api.md, "AI apps and tokens: who limits them, who disconnects them"): the policy and the
// connections the administrators see, a space's managers', and the person's own.

import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { enc, request } from './client'
import type {
  AccessLevel,
  AdminGrantList,
  AdminTokenList,
  AIAppList,
  AIPolicy,
  Disconnected,
  DisconnectInput,
  Grant,
  SpaceAI,
  SpaceGrantList,
  TokenAccess,
} from './types'

// How many entries a window asks for at a time.
export const AI_PAGE = 50

export const aiKeys = {
  all: ['admin', 'ai'] as const,
  policy: (tenant: string) => ['admin', 'ai', 'policy', tenant] as const,
  apps: (tenant: string, q: string) => ['admin', 'ai', 'apps', tenant, q] as const,
  grants: (tenant: string, app: string, q: string) => ['admin', 'ai', 'grants', tenant, app, q] as const,
  tokens: (tenant: string) => ['admin', 'ai', 'tokens', tenant] as const,
  space: (space: string) => ['space', space, 'ai'] as const,
  spaceGrants: (space: string, q: string) => ['space', space, 'ai', 'grants', q] as const,
}

// An empty value is left out, but for those of `asIs`, where it says something of its own.
function query(params: Record<string, string | number | undefined>, asIs: Record<string, string | undefined> = {}) {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') q.set(k, String(v))
  for (const [k, v] of Object.entries(asIs)) if (v !== undefined) q.set(k, v)
  const s = q.toString()
  return s ? `?${s}` : ''
}

export const aiApi = {
  // --- administrators ---
  policy: (tenant?: string, signal?: AbortSignal) =>
    request<AIPolicy>(`/admin/ai/policy${query({ tenant })}`, { signal }),
  apps: (
    params: { tenant?: string; q?: string; cursor?: string; limit?: number; sort?: 'people' | 'used' | 'app' },
    signal?: AbortSignal,
  ) => request<AIAppList>(`/admin/ai/apps${query(params)}`, { signal }),
  adminGrants: (
    params: { tenant?: string; app?: string; q?: string; cursor?: string; limit?: number },
    signal?: AbortSignal,
  ) =>
    // `app=` empty names the grants whose app is not known; no `app` names them all.
    request<AdminGrantList>(`/admin/grants${query({ ...params, app: undefined }, { app: params.app })}`, { signal }),
  disconnect: (input: DisconnectInput, tenant?: string) =>
    request<Disconnected>(`/admin/ai/disconnect${query({ tenant })}`, { method: 'POST', body: input }),
  disconnectGrant: (id: string) => request<void>(`/admin/grants/${enc(id)}`, { method: 'DELETE' }),
  revokeToken: (id: string) => request<void>(`/admin/tokens/${enc(id)}`, { method: 'DELETE' }),
  tokens: (params: { tenant?: string; cursor?: string; limit?: number }, signal?: AbortSignal) =>
    request<AdminTokenList>(`/admin/tokens${query(params)}`, { signal }),
  revokeTokens: (input: { user: string } | { all: true }, tenant?: string) =>
    request<Disconnected>(`/admin/tokens/revoke${query({ tenant })}`, { method: 'POST', body: input }),

  // --- a space's managers ---
  space: (space: string, signal?: AbortSignal) => request<SpaceAI>(`/spaces/${enc(space)}/ai`, { signal }),
  putSpaceAccess: (space: string, value: AccessLevel | null) =>
    request<SpaceAI>(`/spaces/${enc(space)}/ai/access`, { method: 'PUT', body: { value } }),
  spaceGrants: (
    space: string,
    params: { q?: string; app?: string; cursor?: string; limit?: number },
    signal?: AbortSignal,
  ) =>
    request<SpaceGrantList>(
      `/spaces/${enc(space)}/ai/grants${query({ ...params, app: undefined }, { app: params.app })}`,
      {
        signal,
      },
    ),
  removeFromSpace: (space: string, what: { id: string } | { app: string } | { all: true }) =>
    request<{ removed: number }>(
      'id' in what
        ? `/spaces/${enc(space)}/ai/grants/${enc(what.id)}`
        : `/spaces/${enc(space)}/ai/grants${'app' in what ? query({}, { app: what.app }) : query({ all: 'true' })}`,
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
export function useAIPolicy(tenant: string | undefined) {
  return useQuery({
    queryKey: aiKeys.policy(tenant ?? ''),
    queryFn: ({ signal }) => aiApi.policy(tenant, signal),
    staleTime: 10_000,
  })
}

export function useAIApps(tenant: string | undefined, q = '', enabled = true) {
  return useInfiniteQuery({
    queryKey: aiKeys.apps(tenant ?? '', q),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      aiApi.apps({ tenant, q, cursor: pageParam || undefined, limit: AI_PAGE }, signal),
    getNextPageParam: (last) => last.next || undefined,
    enabled,
    staleTime: 15_000,
  })
}

// The people behind an app, or (with no app) everybody's connections.
export function useAIGrants(tenant: string | undefined, app: string | undefined, q = '') {
  return useInfiniteQuery({
    queryKey: aiKeys.grants(tenant ?? '', app ?? '*', q),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      aiApi.adminGrants({ tenant, app, q, cursor: pageParam || undefined, limit: AI_PAGE }, signal),
    getNextPageParam: (last) => last.next || undefined,
    staleTime: 15_000,
  })
}

export function useAITokens(tenant: string | undefined) {
  return useInfiniteQuery({
    queryKey: aiKeys.tokens(tenant ?? ''),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      aiApi.tokens({ tenant, cursor: pageParam || undefined, limit: AI_PAGE }, signal),
    getNextPageParam: (last) => last.next || undefined,
    staleTime: 15_000,
  })
}

// After anything that ends or limits connections: every list of them is read again.
export function useAIChanged() {
  const qc = useQueryClient()
  return () => qc.invalidateQueries({ queryKey: aiKeys.all })
}

export function useSpaceAI(space: string, enabled = true) {
  return useQuery({
    queryKey: aiKeys.space(space),
    queryFn: ({ signal }) => aiApi.space(space, signal),
    enabled,
    staleTime: 10_000,
  })
}

export function useSpaceGrants(space: string, q = '') {
  return useInfiniteQuery({
    queryKey: aiKeys.spaceGrants(space, q),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      aiApi.spaceGrants(space, { q, cursor: pageParam || undefined, limit: AI_PAGE }, signal),
    getNextPageParam: (last) => last.next || undefined,
    staleTime: 15_000,
  })
}
