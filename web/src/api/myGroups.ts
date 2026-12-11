// The groups a person administers (docs/api.md, "Group administrators"): the people of the group and the spaces it
// is in, read and changed with the person's own session, not an administrator's key.

import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { enc, request } from './client'
import { keys } from './hooks'
import type { GroupPerson, GroupPersonList, GroupSpaceList, MyGroup } from './types'

const PAGE = 50

const myKeys = {
  all: ['my-groups'] as const,
  one: (id: string) => ['my-groups', id] as const,
  people: (id: string, q: string) => ['my-groups', id, 'people', q] as const,
  spaces: (id: string) => ['my-groups', id, 'spaces'] as const,
}

function page(params: { q?: string; cursor?: string }) {
  const q = new URLSearchParams()
  if (params.q) q.set('q', params.q)
  if (params.cursor) q.set('cursor', params.cursor)
  q.set('limit', String(PAGE))
  return `?${q.toString()}`
}

export const myGroupsApi = {
  get: (id: string, signal?: AbortSignal) => request<MyGroup>(`/groups/${enc(id)}`, { signal }),
  people: (id: string, params: { q?: string; cursor?: string }, signal?: AbortSignal) =>
    request<GroupPersonList>(`/groups/${enc(id)}/members${page(params)}`, { signal }),
  spaces: (id: string, params: { cursor?: string }, signal?: AbortSignal) =>
    request<GroupSpaceList>(`/groups/${enc(id)}/spaces${page(params)}`, { signal }),
  add: (id: string, userIds: string[]) =>
    request<{ added: number; already: number }>(`/groups/${enc(id)}/members`, { method: 'POST', body: { userIds } }),
  remove: (id: string, userId: string) =>
    request<void>(`/groups/${enc(id)}/members/${enc(userId)}`, { method: 'DELETE' }),
  setAdmin: (id: string, userId: string, admin: boolean) =>
    request<GroupPerson>(`/groups/${enc(id)}/members/${enc(userId)}`, { method: 'PATCH', body: { admin } }),
}

export function useMyGroup(id: string) {
  return useQuery({ queryKey: myKeys.one(id), queryFn: ({ signal }) => myGroupsApi.get(id, signal), staleTime: 10_000 })
}

export function useMyGroupPeople(id: string, q: string) {
  return useInfiniteQuery({
    queryKey: myKeys.people(id, q),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) =>
      myGroupsApi.people(id, { q: q || undefined, cursor: pageParam || undefined }, signal),
    getNextPageParam: (last) => last.next || undefined,
    staleTime: 10_000,
  })
}

export function useMyGroupSpaces(id: string) {
  return useInfiniteQuery({
    queryKey: myKeys.spaces(id),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) => myGroupsApi.spaces(id, { cursor: pageParam || undefined }, signal),
    getNextPageParam: (last) => last.next || undefined,
    staleTime: 10_000,
  })
}

// A change of a group's people changes what the group's lists, the person's own account (the groups they
// administer) and the members of spaces show.
function useChanged() {
  const qc = useQueryClient()
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: myKeys.all }),
      qc.invalidateQueries({ queryKey: keys.account }),
      qc.invalidateQueries({ queryKey: keys.adminGroups }),
      qc.invalidateQueries({ queryKey: keys.spaces }),
      qc.invalidateQueries({ predicate: (q) => q.queryKey[0] === 'space' && q.queryKey[2] === 'members' }),
    ])
}

export function useMyGroupAdd() {
  const changed = useChanged()
  return useMutation({
    mutationFn: ({ id, userIds }: { id: string; userIds: string[] }) => myGroupsApi.add(id, userIds),
    onSuccess: changed,
  })
}

export function useMyGroupRemove() {
  const changed = useChanged()
  return useMutation({
    mutationFn: ({ id, userId }: { id: string; userId: string }) => myGroupsApi.remove(id, userId),
    onSuccess: changed,
  })
}

export function useMyGroupSetAdmin() {
  const changed = useChanged()
  return useMutation({
    mutationFn: ({ id, userId, admin }: { id: string; userId: string; admin: boolean }) =>
      myGroupsApi.setAdmin(id, userId, admin),
    onSuccess: changed,
  })
}
