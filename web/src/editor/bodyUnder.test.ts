// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest'
import type { Page } from '@/api/types'
import { asWritten } from '@/lib/ownTexts'
import { takenOut } from './draftRestore'
import {
  bodyUnder,
  confirmDraft,
  draftRef,
  filedAs,
  loadDraft,
  saveDraft,
  type DraftContent,
  type KeyValueStorage,
} from './draftStore'
import { draftToCreateInput } from './recoverDraft'

// A text of which only the title was written, and the body it stands over (docs/design/apps.md §9.5); and what the server
// holds of a text that it confirmed.

const ref = draftRef('u', 's', 'P')
const page: Page = {
  id: 'P',
  path: 'p.md',
  folder: '',
  rev: 'r1',
  updated: 'u',
  meta: { id: 'P', title: 'T' },
  body: 'file\n',
}
const title: DraftContent = {
  baseRev: 'r1',
  fields: { title: 'New title', subtitle: '', source: [], tags: [] },
  savedAt: Date.now(),
  token: 't',
}
const draft = {
  version: 'v1',
  baseRev: 'r1',
  meta: { id: 'P', title: 'New title' },
  body: 'draft\n',
  updated: 'u',
  stale: false,
}
beforeEach(() => localStorage.clear())

it('a confirmed text holds the draft it is confirmed as, whoever confirmed it', () => {
  saveDraft(ref, title)
  confirmDraft(ref, 't', 'v1')
  expect(loadDraft(ref)).toMatchObject({ confirmed: 'v1', held: 'v1' })
  // One that was stored without saying it, by the version before.
  saveDraft(ref, { ...title, confirmed: 'v2', held: undefined })
  expect(loadDraft(ref)!.held).toBe('v2')
  // The file is no draft.
  saveDraft(ref, { ...title, confirmed: filedAs('r1') })
  expect(loadDraft(ref)!.held).toBeUndefined()
})

it('a text that was sent by itself, written on, and discarded elsewhere has been taken out', () => {
  saveDraft(ref, { ...title, bodyText: 'draft\n' })
  confirmDraft(ref, 't', 'v1')
  const { confirmed: _confirmed, ...on } = loadDraft(ref)!
  void _confirmed
  saveDraft(ref, { ...on, bodyText: 'draft, and more\n', token: 't2' })
  expect(takenOut(page, loadDraft(ref)!)).toBe(true)
})

it('a body is taken only from an answer with the same draft', () => {
  saveDraft(ref, { ...title, confirmed: 'v1' })
  const d = loadDraft(ref)!
  expect(bodyUnder(d, page)).toBeUndefined()
  expect(bodyUnder(d, { ...page, draft })).toBe('draft\n')
  expect(bodyUnder({ ...d, under: 'said\n' }, page)).toBe('said\n')
})

it('to be read, a title stands over the body it was written over, or the page is as it was read', async () => {
  const seen = { page, at: title.savedAt - 1000 }
  saveDraft(ref, { ...title, confirmed: 'v1', under: 'said\n' })
  expect((await asWritten('u', 's', seen)).page).toMatchObject({ meta: { title: 'New title' }, body: 'said\n' })
  saveDraft(ref, { ...title, confirmed: 'v1' })
  expect(await asWritten('u', 's', seen)).toBe(seen)
})

it('a page that is put back has the body its title was written over', () => {
  saveDraft(ref, { ...title, under: 'said\n' })
  expect(draftToCreateInput(loadDraft(ref)!, () => '')).toMatchObject({ meta: { title: 'New title' }, body: 'said\n' })
})

it('where there is no room, the spare copies of other pages go before the body under a title', () => {
  const data = new Map<string, string>()
  let room = Infinity
  const storage: KeyValueStorage = {
    get length() {
      return data.size
    },
    key: (i) => [...data.keys()][i] ?? null,
    getItem: (k) => data.get(k) ?? null,
    setItem: (k, v) => {
      const used = [...data].reduce((n, [key, x]) => n + (key === k ? 0 : x.length), 0)
      if (used + v.length > room) throw new DOMException('full', 'QuotaExceededError')
      data.set(k, v)
    },
    removeItem: (k) => void data.delete(k),
  }
  const spare = draftRef('u', 's', 'Q')
  const under = 'x'.repeat(500)
  saveDraft(spare, { ...title, bodyText: 'y'.repeat(600), confirmed: 'v9' }, storage)
  room = [...data.values()].join('').length + 400
  expect(saveDraft(ref, { ...title, under }, storage)).toBe(true)
  expect(loadDraft(spare, storage)).toBeNull()
  expect(loadDraft(ref, storage)!.under).toBe(under)
  // With nothing left to go, what the person wrote is kept without it.
  room = 400
  expect(saveDraft(ref, { ...title, under, token: 't2' }, storage)).toBe(true)
  expect(loadDraft(ref, storage)).toMatchObject({ token: 't2', fields: { title: 'New title' } })
  expect(loadDraft(ref, storage)!.under).toBeUndefined()
})
