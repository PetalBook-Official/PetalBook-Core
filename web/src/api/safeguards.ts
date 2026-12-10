// The safeguards on administrators' views of people and exports (docs/api.md, "Administrators' views of people"): the
// approvals a second administrator decides, and the views the person is asked to agree to.

import { useEffect, useRef } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError, enc, request } from './client'
import { useUnreadCount } from './hooks'
import type { ApprovalDetail, ApprovalRequest, ViewRequest } from './types'

export const safeguardKeys = {
  approvals: ['admin', 'approvals'] as const,
  approval: (id: string) => ['admin', 'approval', id] as const,
  viewRequests: ['me', 'viewRequests'] as const,
}

export const safeguardsApi = {
  approvals: (signal?: AbortSignal) => request<{ approvals: ApprovalRequest[] }>('/admin/approvals', { signal }),
  approval: (id: string, signal?: AbortSignal) => request<ApprovalDetail>(`/admin/approvals/${enc(id)}`, { signal }),
  decide: (id: string, approve: boolean) =>
    request<{ id: string; state: 'approved' | 'denied' }>(`/admin/approvals/${enc(id)}`, {
      method: 'POST',
      body: { approve },
    }),
  viewRequests: (signal?: AbortSignal) => request<{ requests: ViewRequest[] }>('/me/view-requests', { signal }),
  answer: (id: string, agree: boolean) =>
    request<{ id: string; state: 'agreed' | 'declined' }>(`/me/view-requests/${enc(id)}`, {
      method: 'POST',
      body: { agree },
    }),
}

// The requests that wait for the caller to decide, oldest first. The count is the list's length.
export function useApprovals(enabled = true) {
  return useQuery({
    queryKey: safeguardKeys.approvals,
    queryFn: ({ signal }) => safeguardsApi.approvals(signal),
    enabled,
    staleTime: 30_000,
  })
}

export function useDecideApproval() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, approve }: { id: string; approve: boolean }) => safeguardsApi.decide(id, approve),
    // Decided, or not waiting any more (409) or gone (404): the list is read again either way.
    onSettled: () => qc.invalidateQueries({ queryKey: safeguardKeys.approvals }),
  })
}

// The views waiting for the person's answer. Read when the app loads and when the person returns to it.
export function useViewRequests(enabled = true) {
  return useQuery({
    queryKey: safeguardKeys.viewRequests,
    queryFn: ({ signal }) => safeguardsApi.viewRequests(signal),
    enabled,
    staleTime: 60_000,
    refetchOnWindowFocus: true,
  })
}

// Read again when the bell's count of unread notices goes up (a request is announced with one), so asking costs
// nothing in between: the bell polls the count, and nothing else polls.
export function useViewRequestsRefresh(enabled = true) {
  const qc = useQueryClient()
  const unread = useUnreadCount(enabled)
  const last = useRef<number | undefined>(undefined)
  useEffect(() => {
    const n = unread.data
    if (n === undefined) return
    if (last.current !== undefined && n > last.current)
      void qc.invalidateQueries({ queryKey: safeguardKeys.viewRequests })
    last.current = n
  }, [unread.data, qc])
}

export function useAnswerViewRequest() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, agree }: { id: string; agree: boolean }) => safeguardsApi.answer(id, agree),
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: safeguardKeys.viewRequests }),
        qc.invalidateQueries({ queryKey: ['notifications'] }),
      ]),
  })
}

// The approval a refused request names: a 409 `approval_pending` carries it.
export function approvalOf(e: unknown): string | null {
  if (!(e instanceof ApiError) || e.code !== 'approval_pending') return null
  const id = (e.body as { approval?: unknown } | undefined)?.approval
  return typeof id === 'string' && id !== '' ? id : null
}
