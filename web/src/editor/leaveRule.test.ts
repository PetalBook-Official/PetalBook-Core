import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError } from '@/api/client'
import { connection } from '@/api/exchange'
import { losesText } from './leaveRule'
import type { SaveController, SaveSnapshot } from './saveController'

afterEach(() => vi.restoreAllMocks())

const page = (snapshot: SaveSnapshot, has: { kept?: boolean; unsaved?: boolean } = {}) =>
  ({
    getSnapshot: () => snapshot,
    keptHere: has.kept ?? false,
    hasUnsaved: () => has.unsaved ?? true,
  }) as unknown as SaveController

const fault = new Error('fault')
const inTrouble: [string, SaveSnapshot][] = [
  ['a save failed', { state: 'error', error: fault }],
  ['another try is out', { state: 'storing', failing: true }],
  ['it is typed on between two tries', { state: 'dirty', failing: true }],
  ['a conflict is open', { state: 'conflict' }],
]

describe('whether a page asks before it is left, with a server that answers', () => {
  it.each(inTrouble)('it does while %s and the text is on this screen alone', (_, snapshot) => {
    expect(losesText(page(snapshot))).toBe(true)
  })

  it.each(inTrouble)('it does not while %s and the text is on this device', (_, snapshot) => {
    expect(losesText(page(snapshot, { kept: true }))).toBe(false)
  })

  it('it does not while nothing went wrong, with nothing unsaved, or signed out', () => {
    expect(losesText(page({ state: 'dirty' }))).toBe(false)
    expect(losesText(page({ state: 'error', error: fault }, { unsaved: false }))).toBe(false)
    expect(losesText(page({ state: 'error', error: new ApiError(401, 'unauthenticated', '') }))).toBe(false)
  })
})

it('text on this screen alone asks as soon as the server is in doubt', () => {
  vi.spyOn(connection, 'state').mockReturnValue('doubt')
  expect(losesText(page({ state: 'dirty' }))).toBe(true)
  expect(losesText(page({ state: 'dirty' }, { kept: true }))).toBe(false)
})
