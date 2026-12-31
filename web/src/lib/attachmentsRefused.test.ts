import { describe, expect, it, vi } from 'vitest'
import { toast } from 'sonner'
import { ApiError } from '@/api/client'
import type { ErrorCode } from '@/api/types'
import { attachmentsRefused, sayAttachmentsRefused } from './storageErrors'

const refused = (body: object) =>
  new ApiError(409, 'remote_required' as ErrorCode, 'refused', undefined, undefined, undefined, undefined, body)

describe('a write refused for the attachments alone', () => {
  it('is one that connecting an attachment repository helps with', () => {
    expect(attachmentsRefused(refused({ about: 'assets', reason: 'overdue' }))).toBe(true)
  })

  it('is not one about the whole space, nor a refusal that connecting does not help', () => {
    expect(attachmentsRefused(refused({ reason: 'overdue' }))).toBe(false)
    expect(attachmentsRefused(refused({ about: 'assets', reason: 'one_way' }))).toBe(false)
    expect(attachmentsRefused(new Error('other'))).toBe(false)
  })
})

describe('what an editor says of it', () => {
  it('is said once for ten files', () => {
    const said = vi.spyOn(toast, 'error')
    for (let i = 0; i < 10; i++) sayAttachmentsRefused(() => {})
    const ids = said.mock.calls.map((c) => c[1]?.id)
    expect(ids).toHaveLength(10)
    expect(new Set(ids).size).toBe(1)
    expect(ids[0]).toBeTruthy()
    said.mockRestore()
  })
})
