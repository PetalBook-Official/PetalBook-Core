import { describe, expect, it } from 'vitest'
import { ApiError } from '@/api/client'
import type { ErrorCode } from '@/api/types'
import { attachmentsRefused } from './storageErrors'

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
