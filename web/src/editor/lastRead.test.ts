// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest'
import type { Page } from '@/api/types'
import { saveDraft } from './draftStore'
import { lastRead, noteLeft } from './lastRead'

beforeEach(() => localStorage.clear())

const fields = { title: 'T', subtitle: '', source: [], tags: [] }
const leave = (ref: string, sent = false) => {
  saveDraft(ref, { baseRev: 'r', fields, savedAt: Date.now(), token: ref })
  noteLeft(ref, { token: ref, page: {} as Page, body: ref })
  // As another window does it, which this one is not told of.
  if (sent) localStorage.removeItem(`pb.draft.${ref}`)
}

it('keeps every page with a text that was not sent, and lets the others go', () => {
  for (let i = 0; i < 10; i++) leave(`me/s/sent${i}`, true)
  for (let i = 0; i < 30; i++) leave(`me/s/p${i}`)
  for (let i = 0; i < 30; i++) expect(lastRead(`me/s/p${i}`)?.body).toBe(`me/s/p${i}`)
  for (let i = 0; i < 10; i++) expect(lastRead(`me/s/sent${i}`)).toBeUndefined()
})
