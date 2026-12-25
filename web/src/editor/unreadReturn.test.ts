import { describe, expect, it } from 'vitest'
import type { Page, PageDraft } from '@/api/types'
import { planRestore, planReturn } from './draftRestore'
import { copyNow, type KeyValueStorage, type StoredDraft } from './draftStore'

// What becomes of a text that a page was opened on without an answer, when another window has let it go or went on with
// it meanwhile (docs/design/connection.md, "A page with unsent text").

const page: Page = {
  id: 'P1',
  folder: '',
  path: 'a.md',
  rev: 'r1',
  updated: '',
  meta: { id: 'P1', title: 'T' },
  body: 'one\n',
}
const copy: StoredDraft = {
  v: 1,
  id: 'u/s/P1',
  baseRev: 'r1',
  fields: { title: 'T', subtitle: '', source: [], tags: [] },
  header: {},
  bodyText: 'one\n\ntwo\n',
  savedAt: 5,
  token: 'found',
  mark: 'aaaaaaaa-2_bbbbbbbb-1',
}
const draft = (body: string, mark: string, more: Partial<PageDraft> = {}): PageDraft => ({
  version: `v1.${mark}`,
  baseRev: 'r1',
  meta: page.meta,
  body,
  updated: '',
  stale: false,
  ...more,
})
const toMd = () => 'doc\n'
const same = (md: string) => md
const gone = (p: Page) => planReturn(p, copy, true, toMd, same)

describe('a text that was let go in another window', () => {
  it('is asked about, though the page is as it was', () => {
    expect(planReturn(page, copy, false, toMd, same).kind).toBe('local')
    expect(gone(page)).toMatchObject({ kind: 'conflict', info: { kind: 'file', gone: true, unsure: true } })
  })

  it('is asked about again as it is stored while the question is open', () => {
    const plan = gone(page)
    const stored = { ...copy, baseRev: plan.seed.lineage, sent: plan.seed.ours }
    expect(planRestore(page, stored, toMd, same).kind).toBe('conflict')
  })

  it.each([
    ['the draft it was typed on', draft('one\n', 'bbbbbbbb-1')],
    ['that draft, merged with what others saved', draft('others\n\none\n', 'bbbbbbbb-1', { merged: true })],
    ['another draft', draft('else\n', 'cccccccc-1')],
  ])('beside %s, that is what it is weighed against', (_, there) => {
    expect(gone({ ...page, draft: there })).toMatchObject({ kind: 'conflict', info: { kind: 'draft' } })
  })

  it('gives way without a question where the server has it, or a later one', () => {
    expect(gone({ ...page, body: 'one\n\ntwo\n', rev: 'r2' }).kind).toBe('file')
    expect(gone({ ...page, draft: draft('one\n\ntwo\n', 'aaaaaaaa-2') }).kind).toBe('server')
    expect(gone({ ...page, draft: draft('one\n', 'aaaaaaaa-3') })).toMatchObject({ kind: 'server', dropLocal: true })
    const committed = { version: 'v2.aaaaaaaa-3', rev: 'r1', textRev: 'r1' }
    expect(gone({ ...page, committed })).toMatchObject({ kind: 'file', dropLocal: true })
  })
})

describe('the copy as it is by now', () => {
  const storage = (...drafts: StoredDraft[]): KeyValueStorage => {
    const map = new Map(drafts.map((d) => [`pb.draft.${d.id}`, JSON.stringify(d)]))
    return {
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => void map.set(k, v),
      removeItem: (k) => void map.delete(k),
      get length() {
        return map.size
      },
      key: (i) => [...map.keys()][i] ?? null,
    }
  }
  const other = { ...copy, token: 'other', mark: 'cccccccc-4' }
  const later = { ...copy, token: 'later', mark: 'dddddddd-1_aaaaaaaa-2' }

  it('is the same one, with what it learned', () => {
    expect(copyNow(copy, storage({ ...copy, lost: 'x' }))).toMatchObject({ token: 'found', lost: 'x' })
  })
  it('is one that contains it', () => {
    expect(copyNow(copy, storage(later))?.token).toBe('later')
  })
  it('is found where another text put it aside, and never replaced by that one', () => {
    expect(copyNow(copy, storage(other, { ...copy, id: 'u/s/P1/found' }))?.token).toBe('found')
    expect(copyNow({ ...copy, id: 'u/s/P1/found' }, storage(other, { ...later, id: 'u/s/P1/later' }))?.token).toBe(
      'later',
    )
  })
  it('is none when it was let go', () => {
    expect(copyNow(copy, storage())).toBeNull()
    expect(copyNow(copy, storage(other))).toBeNull()
  })
})
