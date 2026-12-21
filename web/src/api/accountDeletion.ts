// A person's deletion of their own account (docs/api.md, "Deleting your own account"): the preview, and the request.
// Accounts mode only; the request asks the person to verify again (403 `reverify_required`, which the client answers
// by itself) and ends every session of the account, this one too.

import { useMutation, useQuery } from '@tanstack/react-query'
import { request } from './client'

export type DeletionBlockerReason = 'last_admin' | 'last_org_admin' | 'needs_heir'

export interface DeletionBlocker {
  reason: DeletionBlockerReason | (string & {})
  message: string
  // last_org_admin: the organizations left with nobody to manage them.
  tenants?: { id: string; slug: string; name: string }[]
  // needs_heir: the shared spaces nobody can take over.
  spaces?: { id: string; name: string }[]
}

export interface DeletionSpace {
  id: string
  name: string
  personal?: boolean
}

export interface AccountDeletionPlan {
  graceDays: number
  delete: { space: DeletionSpace; bytes: number }[]
  transfer: { space: DeletionSpace; to: { id: string; username: string } }[]
  leave: { space: DeletionSpace; role: string }[]
  revoke: {
    tokens: number
    grants: number
    passkeys: number
    identities: number
    sessions: number
    connections: { provider: string; name: string }[]
  }
  groups: number
  bytes: number
  blockers: DeletionBlocker[]
}

export type DeletionMode = 'scheduled' | 'now'

export interface AccountDeletionAnswer {
  deletion: { mode: DeletionMode; due: string }
}

export const ACCOUNT_DELETION_KEY = ['account', 'deletion'] as const

export const accountDeletionApi = {
  plan: (signal?: AbortSignal) => request<AccountDeletionPlan>('/account/deletion', { signal }),
  ask: (body: { mode: DeletionMode; confirm: string }, signal?: AbortSignal) =>
    request<AccountDeletionAnswer>('/account/deletion', { method: 'POST', body, signal }),
}

// The preview is read whenever the section is shown: blockers change with what the person does elsewhere.
export function useAccountDeletionPlan(enabled = true) {
  return useQuery<AccountDeletionPlan>({
    queryKey: ACCOUNT_DELETION_KEY,
    queryFn: ({ signal }) => accountDeletionApi.plan(signal),
    enabled,
    staleTime: 0,
    refetchOnWindowFocus: 'always',
  })
}

export function useAskAccountDeletion() {
  return useMutation({
    mutationFn: (body: { mode: DeletionMode; confirm: string }) => accountDeletionApi.ask(body),
  })
}
