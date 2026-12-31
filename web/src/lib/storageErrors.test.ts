import { describe, expect, it } from 'vitest'
import { ApiError, errorParams } from '@/api/client'
import { apiErrorText } from '@/i18n/apiErrors'
import { apiErrorsEn } from '@/i18n/apiErrors/en-US'
import { apiErrorsZhCN } from '@/i18n/apiErrors/zh-CN'
import { storageEn } from '@/i18n/storage/en-US'
import { storageZhCN } from '@/i18n/storage/zh-CN'
import { ts } from '@/i18n/storage'
import { storageErrorMessage } from './storageErrors'

const restoring = (phase: string) =>
  new ApiError(503, 'restoring', 'being prepared', undefined, 5, undefined, undefined, { error: 'restoring', phase })

// docs/api.md, "Server storage": a space waiting for its turn (a restore, or a
// rebuild of its index) or being rebuilt answers 503 restoring with a phase.
describe('the restoring answer', () => {
  it('says the space waits to be prepared, or is being prepared', () => {
    expect(storageErrorMessage(restoring('waiting'))).toBe(ts.errors.preparing.waiting)
    expect(storageErrorMessage(restoring('rebuilding'))).toBe(ts.errors.preparing.rebuilding)
  })
  it('keeps the restore sentence for the phases of a restore', () => {
    expect(storageErrorMessage(restoring('fetching'))).toBe(ts.errors.restoring(ts.errors.phases.fetching))
  })
  it('has the texts in both languages', () => {
    expect(storageEn.errors.preparing.waiting).toBe('Waiting to prepare this space…')
    expect(storageZhCN.errors.preparing.waiting).toBe('正在排队准备此空间…')
    expect(storageZhCN.errors.preparing.rebuilding).not.toBe('')
  })
})

// docs/api.md, "Requiring a remote": `reason` says which refusal of a `409 remote_required` it is.
describe('the remote_required answer', () => {
  const refused = (reason?: string) =>
    new ApiError(409, 'remote_required', 'raw words', undefined, undefined, undefined, undefined, {
      error: 'remote_required',
      ...(reason ? { reason } : {}),
      require: 'any',
    })
  it('says what each reason means', () => {
    for (const reason of ['one_way', 'new_space', 'not_accepted']) {
      expect(storageErrorMessage(refused(reason)), reason).toBe(apiErrorText('remote_required', { reason }))
      expect(storageErrorMessage(refused(reason)), reason).not.toBe(ts.errors.remoteRequired(undefined))
    }
  })
  it('says as before without a reason, and when the space is past its day', () => {
    expect(storageErrorMessage(refused())).toBe(ts.errors.remoteRequired(undefined))
    expect(storageErrorMessage(refused('overdue'))).toBe(ts.errors.remoteRequired(undefined))
  })
  it('has the texts in both languages, on every path an error takes', () => {
    for (const texts of [apiErrorsEn, apiErrorsZhCN]) {
      const say = texts.remote_required as (p: { reason?: string }) => string
      const all = [undefined, 'one_way', 'new_space', 'not_accepted'].map((reason) => say({ reason }))
      expect(new Set(all).size).toBe(4)
    }
    expect(errorParams('remote_required', { reason: 'one_way' }, undefined).reason).toBe('one_way')
  })
})
