// The site's announcements (docs/api.md, "Announcements"): what everybody reads and closes, and what the site's
// administrators write, preview, send and withdraw. The bars come with the unread count (api/hooks, useBars).
import { useCallback, useRef } from 'react'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { enc, request } from './client'
import { keys } from './hooks'
import type {
  AnnouncementBar,
  AnnouncementRead,
  AnnouncementInput,
  AdminAnnouncement,
  AnnouncementList,
  AnnouncementPreview,
  AnnouncementConfirm,
  AnnouncementAudience,
  AnnouncementConditions,
  AnnouncementDevices,
  AnnouncementListParams,
} from './announcementTypes'

export type * from './announcementTypes'

const admin = '/admin/announcements'

export const announcementsApi = {
  // `peek`: read ahead of the person opening it, which marks nothing.
  read: (id: string, signal?: AbortSignal, peek = false) =>
    request<AnnouncementRead>(`/announcements/${enc(id)}${peek ? '?peek=1' : ''}`, { signal }),
  close: (id: string) => request<void>(`/announcements/${enc(id)}/close`, { method: 'POST' }),

  list: (p: AnnouncementListParams = {}, signal?: AbortSignal) => {
    const q = new URLSearchParams()
    for (const [k, v] of Object.entries(p)) if (v) q.set(k, String(v))
    const qs = q.toString()
    return request<AnnouncementList>(`${admin}${qs ? `?${qs}` : ''}`, { signal })
  },
  get: (id: string, signal?: AbortSignal) => request<AdminAnnouncement>(`${admin}/${enc(id)}`, { signal }),
  create: (input: Partial<AnnouncementInput> & { from?: string }) =>
    request<AdminAnnouncement>(admin, { method: 'POST', body: input }),
  put: (id: string, input: AnnouncementInput & { rev: number }) =>
    request<AdminAnnouncement>(`${admin}/${enc(id)}`, { method: 'PUT', body: input }),
  remove: (id: string) => request<void>(`${admin}/${enc(id)}`, { method: 'DELETE' }),
  preview: (input: AnnouncementInput, signal?: AbortSignal) =>
    request<AnnouncementPreview>(`${admin}/preview`, { method: 'POST', body: input, signal }),
  devices: (signal?: AbortSignal) => request<AnnouncementDevices>(`${admin}/devices`, { signal }),
  audience: (conditions: AnnouncementConditions, signal?: AbortSignal) =>
    request<AnnouncementAudience>(`${admin}/audience`, { method: 'POST', body: { conditions }, signal }),
  // Shows the saved draft to the caller only; the id is this showing's own.
  showMe: (id: string, rev: number, lang?: string) =>
    request<{ id: string; until: string }>(`${admin}/${enc(id)}/show-me`, { method: 'POST', body: { rev, lang } }),
  // `rev` is the revision of the draft on the screen: another one saved meanwhile is a 409 conflict.
  confirm: (announcement: string, rev: number) =>
    request<AnnouncementConfirm>('/admin/confirm', {
      method: 'POST',
      body: { action: 'send_announcement', announcement, rev },
    }),
  send: (id: string, confirm: string) =>
    request<AdminAnnouncement>(`${admin}/${enc(id)}/send`, { method: 'POST', body: { confirm } }),
  setBar: (id: string, until: string) =>
    request<AdminAnnouncement>(`${admin}/${enc(id)}/bar`, { method: 'PATCH', body: { until } }),
  withdraw: (id: string) => request<AdminAnnouncement>(`${admin}/${enc(id)}/withdraw`, { method: 'POST' }),
}

export const announcementKeys = {
  all: ['admin', 'announcements'] as const,
  list: (p: AnnouncementListParams) => ['admin', 'announcements', 'list', p] as const,
  devices: ['admin', 'announcements', 'devices'] as const,
  audience: (c: AnnouncementConditions) => ['admin', 'announcements', 'audience', c] as const,
  one: (id: string) => ['admin', 'announcements', 'one', id] as const,
  read: (id: string) => ['announcements', id] as const,
  peek: (id: string) => ['announcements', 'peek', id] as const,
}

// Fetches the texts of shown bars ahead, each once, so that opening one has nothing to wait for. It marks nothing read.
export function useReadAhead() {
  const qc = useQueryClient()
  const asked = useRef(new Set<string>())
  return useCallback(
    (id: string) => {
      if (asked.current.has(id)) return
      asked.current.add(id)
      void qc.prefetchQuery({
        queryKey: announcementKeys.peek(id),
        queryFn: ({ signal }) => announcementsApi.read(id, signal, true),
        gcTime: 30 * 60_000,
      })
    },
    [qc],
  )
}

// Reading one marks it read: the lists and the count are read again. It is never kept: a withdrawn one must not show.
// What was read ahead stands in while it is asked. `keep` is the one a dialog that is leaving still draws.
export function useAnnouncement(id: string | null, keep?: string) {
  const qc = useQueryClient()
  const key = id ?? keep ?? ''
  return useQuery({
    queryKey: announcementKeys.read(key),
    queryFn: async ({ signal }) => {
      const a = await announcementsApi.read(key, signal)
      void qc.invalidateQueries({ queryKey: ['notifications'] })
      return a
    },
    placeholderData: () => qc.getQueryData<AnnouncementRead>(announcementKeys.peek(key)),
    enabled: id !== null,
    staleTime: 0,
    gcTime: 0,
  })
}

// Closes a bar: gone from here at once, and from the person's other devices at their next poll. A failure brings it back.
export function useCloseBar() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => announcementsApi.close(id),
    onMutate: (id: string) => {
      qc.setQueryData<AnnouncementBar[]>(keys.bars, (bars) => bars?.filter((b) => b.id !== id))
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  })
}

export function useAnnouncementList(params: AnnouncementListParams) {
  return useQuery({
    queryKey: announcementKeys.list(params),
    queryFn: ({ signal }) => announcementsApi.list(params, signal),
    placeholderData: (previous) => previous,
    staleTime: 10_000,
  })
}

export function useInfiniteAnnouncements(params: AnnouncementListParams) {
  return useInfiniteQuery({
    queryKey: announcementKeys.list(params),
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) => announcementsApi.list({ ...params, cursor: pageParam || undefined }, signal),
    getNextPageParam: (last) => last.next || undefined,
  })
}

export function useAdminAnnouncement(id: string, enabled = true) {
  return useQuery({
    enabled,
    queryKey: announcementKeys.one(id),
    queryFn: ({ signal }) => announcementsApi.get(id, signal),
    staleTime: 10_000,
  })
}

// The platforms and versions a condition is picked from.
export function useAnnouncementDevices(enabled = true) {
  return useQuery({
    enabled,
    queryKey: announcementKeys.devices,
    queryFn: ({ signal }) => announcementsApi.devices(signal),
    staleTime: 60_000,
  })
}

// How many people and devices meet the conditions. The last number stays while the next is asked.
export function useAnnouncementAudience(conditions: AnnouncementConditions | null) {
  return useQuery({
    enabled: conditions !== null,
    queryKey: announcementKeys.audience(conditions ?? { platforms: [], role: '', langs: [] }),
    queryFn: ({ signal }) => announcementsApi.audience(conditions!, signal),
    placeholderData: (previous) => previous,
    staleTime: 60_000,
  })
}

// Shows a draft to its writer: the bar and the center are asked again at once.
export function useShowMe() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (v: { id: string; rev: number; lang?: string }) => announcementsApi.showMe(v.id, v.rev, v.lang),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  })
}
