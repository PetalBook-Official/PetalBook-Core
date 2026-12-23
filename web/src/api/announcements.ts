// The site's announcements (docs/api.md, "Announcements"): what everybody reads and closes, and what the site's
// administrators write, preview, send and withdraw. The bars come with the unread count (api/hooks, useBars).
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { enc, request } from './client'
import { keys } from './hooks'
import type {
  AnnouncementKind,
  AnnouncementBar,
  AnnouncementRead,
  AnnouncementInput,
  AdminAnnouncement,
  AnnouncementList,
  AnnouncementPreview,
  AnnouncementConfirm,
  AnnouncementListParams,
} from './announcementTypes'

export type * from './announcementTypes'

const admin = '/admin/announcements'

export const announcementsApi = {
  read: (id: string, signal?: AbortSignal) => request<AnnouncementRead>(`/announcements/${enc(id)}`, { signal }),
  close: (id: string) => request<void>(`/announcements/${enc(id)}/close`, { method: 'POST' }),

  list: (p: AnnouncementListParams = {}, signal?: AbortSignal) => {
    const q = new URLSearchParams()
    for (const [k, v] of Object.entries(p)) if (v) q.set(k, String(v))
    const qs = q.toString()
    return request<AnnouncementList>(`${admin}${qs ? `?${qs}` : ''}`, { signal })
  },
  get: (id: string, signal?: AbortSignal) => request<AdminAnnouncement>(`${admin}/${enc(id)}`, { signal }),
  create: (input: { kind?: AnnouncementKind; from?: string }) =>
    request<AdminAnnouncement>(admin, { method: 'POST', body: input }),
  put: (id: string, input: AnnouncementInput & { rev: number }) =>
    request<AdminAnnouncement>(`${admin}/${enc(id)}`, { method: 'PUT', body: input }),
  remove: (id: string) => request<void>(`${admin}/${enc(id)}`, { method: 'DELETE' }),
  preview: (input: AnnouncementInput, signal?: AbortSignal) =>
    request<AnnouncementPreview>(`${admin}/preview`, { method: 'POST', body: input, signal }),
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
  one: (id: string) => ['admin', 'announcements', 'one', id] as const,
  read: (id: string) => ['announcements', id] as const,
}

// Reading one marks it read: the lists and the count are read again. It is never kept: a withdrawn one must not show.
export function useAnnouncement(id: string | null) {
  const qc = useQueryClient()
  return useQuery({
    queryKey: announcementKeys.read(id ?? ''),
    queryFn: async ({ signal }) => {
      const a = await announcementsApi.read(id!, signal)
      void qc.invalidateQueries({ queryKey: ['notifications'] })
      return a
    },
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
