import { ApiError } from '@/api/client'

// Where a site administrator sees why storage is paused: the part "存储预算" of the page "存储与同步".
export const STORAGE_BUDGET_PATH = '/admin/storage/usage?open=budget'

// Whether a request was refused because the server's storage is full and the person is a site administrator, who is
// told the real cause (503 temporarily_unavailable with `cause: "storage"`, docs/api.md, "What people are told").
// Everyone else gets the same refusal without it.
export function isStorageCause(e: unknown): boolean {
  return (
    e instanceof ApiError &&
    e.code === 'temporarily_unavailable' &&
    (e.body as { cause?: unknown } | undefined)?.cause === 'storage'
  )
}
