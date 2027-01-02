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

describe('an attachment repository that cannot be read', () => {
  it('counts what has no copy, and keeps the words of a move between organizations', () => {
    const text = (body: object) =>
      apiErrorText('attachments_unreachable', errorParams('attachments_unreachable', body, 0))
    const moved = apiErrorText('attachments_unreachable', {})
    expect(text({ place: 'repository', files: 3, bytes: 2048, spaces: 1 })).toBe(moved)
    expect(text({ files: 3, bytes: 2048 })).not.toBe(moved)
    expect(text({ files: 3, bytes: 2048 })).toContain('3')
    expect(text({ files: 3, bytes: null })).not.toMatch(/null|undefined/)
    // Another repository at its address is said the same way whatever is counted.
    const replaced = text({ files: null, bytes: null, replaced: true })
    expect([moved, text({ files: 3, bytes: 2048 })]).not.toContain(replaced)
    expect(text({ files: 0, bytes: 0, replaced: true })).toBe(replaced)
  })
})

describe('files that are too large', () => {
  it('sends the reader to an administrator when old versions have them', () => {
    const text = (files: object[]) =>
      apiErrorText('attachments_too_large', errorParams('attachments_too_large', { limit: 1024, count: 1, files }, 0))
    expect(text([{ inHistory: true }])).not.toBe(text([{}]))
    expect(text([{}, { inHistory: true }])).toBe(text([{ inHistory: true }]))
  })
})

describe('a refusal about the attachments alone', () => {
  const refused = (about: string, reason: string) =>
    new ApiError(409, 'remote_required', 'raw', undefined, undefined, undefined, undefined, { about, reason })
  it('asks for an attachment repository, and says when the way is one', () => {
    const connect = apiErrorText('remote_required', { about: 'assets' })
    expect(storageErrorMessage(refused('assets', 'overdue'))).toBe(connect)
    expect(storageErrorMessage(refused('assets', 'one_way'))).not.toBe(connect)
    expect(storageErrorMessage(refused('assets', 'new_space'))).not.toBe(connect)
    expect(apiErrorText('attachments_too_large', { limit: '100 MB', count: '2' })).toContain('100 MB')
  })
})
