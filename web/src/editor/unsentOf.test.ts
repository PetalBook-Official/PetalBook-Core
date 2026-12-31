// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { adoptCurrentPersonId } from '@/lib/currentPerson'
import { restoreStorage, setChangeTable } from '@/lib/lastingStorage'
import { forgetShared, listFor } from '@/lib/sharedBox'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { memoryChanges, storageOnDisk } from '@/testing/memoryChanges'
import { editOps, readOps, type TodoOp } from '@/lib/todoOutbox'
import { captureKey, loadCapture, saveCapture } from '@/lib/capture'
import { loadRawSource, readOldSource, saveRawSource, setAsideSource } from '@/source/rawSources'
import {
  draftRef,
  draftStoreFor,
  loadDraft,
  pruneExpired,
  saveDraft,
  sharedDraftId,
  type DraftContent,
} from './draftStore'
import { sourceLetGo } from './letGo'
import { deleteTexts, sizeOfTexts, unsentOf, unsentOfOthers } from './unsentOf'

// What is asked about before signing out, and the deleting of exactly that (docs/design/storage-and-sync.md, "Signing out").

const ME = 'ANN'
const ref = draftRef(ME, 'work', 'P1')
const draft = (over: Partial<DraftContent> = {}): DraftContent => ({
  baseRev: 'r1',
  fields: { title: 'Plan', subtitle: '', source: [], tags: [] },
  bodyText: 'words\n',
  savedAt: Date.now(),
  token: 't1',
  mark: 'aaaaaaaa-1',
  ...over,
})
const names = (person = ME) => unsentOf(person).map((x) => [x.kind, x.name, x.goes])
beforeEach(() => localStorage.clear())

describe('what the server does not have', () => {
  it('is found in each of its places, with a name', () => {
    saveDraft(ref, draft())
    saveDraft(
      `${ref}/t0`,
      draft({ token: 't0', fields: { ...draft().fields, title: '' }, bodyText: '\n## A *second* text\n' }),
    )
    saveDraft(draftRef(ME, 'work', sharedDraftId('P2')), draft({ fields: { ...draft().fields, title: 'Shared' } }))
    saveRawSource(draftRef(ME, 'work', 'P3'), { rev: 'r', text: '---\ntitle: "Raw"\ntags: [\n---\nx' })
    setAsideSource(draftRef(ME, 'work', 'P4'), { rev: 'r', text: '---\ntags: [\n---\nJust words' })
    saveCapture(captureKey(ME, 'work'), '- [ ] Buy milk\nand bread')
    localStorage.setItem(`pb.template-draft.${ME}/work/Weekly%20notes`, '{"body":"x"}')
    expect(names().sort()).toEqual(
      [
        ['page', 'Plan', 'send'],
        ['aside', 'A *second* text', 'stays'],
        ['shared', 'Shared', 'stays'],
        ['source', 'Raw', 'stays'],
        ['source', 'Just words', 'stays'],
        ['note', 'Buy milk', 'send'],
        ['template', 'Weekly notes', 'stays'],
      ].sort(),
    )
  })

  it('has the first words of a document as its name, and none when there are none', () => {
    const text = (words: string) => ({ type: 'paragraph', content: [{ type: 'text', text: words }] })
    const untitled = { ...draft().fields, title: '  ' }
    saveDraft(
      ref,
      draft({
        savedAt: 3,
        fields: untitled,
        bodyText: undefined,
        bodyJson: { type: 'doc', content: [text('One'), text('two')] },
      }),
    )
    saveDraft(draftRef(ME, 'work', 'P2'), draft({ savedAt: 2, fields: untitled, bodyText: '\n' }))
    saveDraft(draftRef(ME, 'work', 'P3'), draft({ savedAt: 1, fields: { ...untitled, title: '长'.repeat(500) } }))
    expect(names().map((x) => x[1])).toEqual(['One two', '', `${'长'.repeat(80)}…`])
  })

  it('comes with the latest first', () => {
    for (const [i, at] of [2, 3, 1].entries())
      saveDraft(draftRef(ME, 'work', `P${i}`), draft({ savedAt: at, fields: { ...draft().fields, title: `${at}` } }))
    expect(names().map((x) => x[1])).toEqual(['3', '2', '1'])
  })

  it('is no copy the server confirmed, no blank note, and nothing this version cannot read', () => {
    saveDraft(ref, draft({ confirmed: 'v1' }))
    saveCapture(captureKey(ME, 'work'), ' \n ')
    localStorage.setItem(`pb.draft.${draftRef(ME, 'work', 'P9')}`, '{"v":2,"body":"x"}')
    expect(names()).toEqual([])
  })

  it('counts a text once that was put aside and is the own one too, and source text that is in both places', () => {
    saveDraft(ref, draft())
    saveDraft(`${ref}/t1`, draft())
    const raw = { rev: 'r', text: 'x: [' }
    setAsideSource(ref, raw)
    saveRawSource(ref, raw)
    expect(names().map((x) => x[0])).toEqual(['source', 'page'])
  })

  it('is this person’s alone, also when one id begins with the other', () => {
    for (const who of ['AN', 'ANNA', 'ANN.B']) {
      saveDraft(draftRef(who, 'work', 'P1'), draft())
      saveRawSource(draftRef(who, 'work', 'P1'), { rev: 'r', text: 'x' })
      setAsideSource(draftRef(who, 'work', 'P2'), { rev: 'r', text: 'x' })
      saveCapture(captureKey(who, 'work'), 'theirs')
      localStorage.setItem(`pb.template-draft.${who}/work/a`, '{}')
    }
    expect(names()).toEqual([])
    expect(unsentOf('ANN.B')).toHaveLength(5)
  })
})

describe('deleting', () => {
  const all = () => unsentOf(ME)

  it('removes what was asked about, of every kind', () => {
    saveDraft(ref, draft())
    saveDraft(`${ref}/t0`, draft({ token: 't0', mark: 'bbbbbbbb-1' }))
    setAsideSource(ref, { rev: 'r', text: 'one' })
    setAsideSource(ref, { rev: 'r', text: 'two' })
    saveCapture(captureKey(ME, 'work'), 'note')
    localStorage.setItem(`pb.template-draft.${ME}/work/a`, '{}')
    expect(all()).toHaveLength(6)
    deleteTexts(all())
    expect(all()).toEqual([])
    expect(readOldSource(ref)).toEqual([])
  })

  it('leaves what was typed since', () => {
    saveDraft(ref, draft())
    saveRawSource(ref, { rev: 'r', text: 'one' })
    saveCapture(captureKey(ME, 'work'), 'note')
    localStorage.setItem(`pb.template-draft.${ME}/work/a`, '{}')
    const asked = all()
    saveDraft(ref, draft({ token: 't2', mark: 'aaaaaaaa-2', bodyText: 'more\n' }))
    saveRawSource(ref, { rev: 'r', text: 'one more' })
    saveCapture(captureKey(ME, 'work'), 'note more')
    localStorage.setItem(`pb.template-draft.${ME}/work/a`, '{"more":1}')
    deleteTexts(asked)
    expect(all()).toHaveLength(4)
    expect(loadDraft(ref)?.bodyText).toBe('more\n')
    expect(loadRawSource(ref)?.text).toBe('one more')
    expect(loadCapture(captureKey(ME, 'work'))).toBe('note more')
  })

  it('removes the same text also when it was written again', () => {
    saveDraft(ref, draft())
    const asked = all()
    saveDraft(ref, draft({ token: 't2' }))
    deleteTexts(asked)
    expect(all()).toEqual([])
  })

  it('is not undone by a window that still has the text; what is typed on there is kept', () => {
    const there = draftStoreFor(ref)
    there.write(draft())
    saveRawSource(ref, { rev: 'r', text: 'x: [' })
    deleteTexts(all())
    // Told that it is stored: the text is not to be offered as lost either.
    expect(there.write(draft({ token: 't2' }), 't1')).toBe(true)
    expect(loadDraft(ref)).toBeNull()
    expect(sourceLetGo(ref, 'x: [')).toBe(true)
    expect(sourceLetGo(ref, 'x: [1')).toBe(false)
    there.write(draft({ token: 't3', mark: 'aaaaaaaa-2', bodyText: 'more\n' }), 't2')
    expect(loadDraft(ref)?.bodyText).toBe('more\n')
  })

  it('forgets after a while what was deleted', () => {
    saveDraft(ref, draft())
    deleteTexts(all())
    const note = () => localStorage.getItem(`pb.letgo.${ref}`)
    pruneExpired()
    expect(note()).not.toBeNull()
    pruneExpired(localStorage, Date.now() + 31 * 86_400_000)
    expect(note()).toBeNull()
  })
})

// What the other accounts of this device typed and did not send, which the person signed in may delete from the Storage
// page. It can be the only copy of it: nothing of theirs or of nobody may be among it.
describe('the texts of other accounts', () => {
  const OTHER = 'BOB'
  const todo = (key: string): TodoOp => ({
    key,
    about: 'T',
    at: 1,
    name: 'Call',
    op: 'add',
    id: 'T',
    input: { title: 'Call' },
  })
  // One of each kind, of `who`.
  const typed = (who: string) => {
    const page = draftRef(who, 'work', 'P1')
    saveDraft(page, draft({ token: `${who}-1`, mark: `${who}aaaaaa-1` }))
    saveDraft(`${page}/${who}-0`, draft({ token: `${who}-0`, mark: `${who}bbbbbb-1` }))
    saveDraft(draftRef(who, 'work', sharedDraftId('P2')), draft({ token: `${who}-2`, mark: `${who}cccccc-1` }))
    saveRawSource(draftRef(who, 'work', 'P3'), { rev: 'r', text: 'x: [' })
    setAsideSource(draftRef(who, 'work', 'P4'), { rev: 'r', text: 'y: [' })
    saveCapture(captureKey(who, 'work'), 'note')
    localStorage.setItem(`pb.template-draft.${who}/work/a`, '{}')
    editOps(who, (ops) => [...ops, todo(`${who}-op`)])
    localStorage.setItem(`pb.draft.${draftRef(who, 'work', 'P9')}`, '{"v":2,"fields":{"title":"Later"}}')
  }
  const kinds = ['aside', 'note', 'page', 'shared', 'source', 'source', 'template', 'todo', 'unread']
  const found = (me = ME) =>
    unsentOfOthers(me)
      .map((x) => x.kind)
      .sort()

  it('are every kind of text, also drafts this version does not read', () => {
    typed(OTHER)
    expect(found()).toEqual(kinds)
    deleteTexts(unsentOfOthers(ME))
    expect(unsentOf(OTHER, true)).toEqual([])
    expect(readOps(OTHER)).toEqual([])
  })

  it('never include one of the person signed in, or of nobody', () => {
    typed(ME)
    typed('local')
    // A draft of the first release, which names no person, readable or not.
    localStorage.setItem('pb.draft.P1', JSON.stringify({ ...draft(), v: 1, id: 'P1' }))
    localStorage.setItem('pb.draft.P2', '{"v":2}')
    localStorage.setItem('pb.template-draft./work/a', '{}')
    expect(found()).toEqual([])
    typed(OTHER)
    expect(found()).toEqual(kinds)
    const mine = unsentOf(ME, true)
    const nobodys = unsentOf('local', true)
    deleteTexts(unsentOfOthers(ME))
    expect(unsentOf(ME, true)).toEqual(mine)
    expect(unsentOf('local', true)).toEqual(nobodys)
    expect(localStorage.getItem('pb.draft.P1')).not.toBeNull()
    expect(localStorage.getItem('pb.draft.P2')).not.toBeNull()
    expect(localStorage.getItem('pb.template-draft./work/a')).not.toBeNull()
  })

  it('are none where nobody in particular is signed in', () => {
    typed(OTHER)
    expect(found('')).toEqual([])
    expect(found('local')).toEqual([])
  })

  it('stay where they changed after they were listed', () => {
    typed(OTHER)
    const asked = unsentOfOthers(ME)
    const page = draftRef(OTHER, 'work', 'P1')
    saveDraft(page, draft({ token: 'new', mark: `${OTHER}aaaaaa-2`, bodyText: 'more\n' }))
    saveRawSource(draftRef(OTHER, 'work', 'P3'), { rev: 'r', text: 'x: [1' })
    saveCapture(captureKey(OTHER, 'work'), 'note more')
    localStorage.setItem(`pb.template-draft.${OTHER}/work/a`, '{"more":1}')
    editOps(OTHER, (ops) => ops.map((o) => ({ ...o, name: 'Call again' })))
    deleteTexts(asked)
    expect(found()).toEqual(['note', 'page', 'source', 'template', 'todo'])
    expect(loadDraft(page)?.bodyText).toBe('more\n')
  })

  it('have a size: key and value, two bytes a character', () => {
    localStorage.setItem(`pb.template-draft.${OTHER}/work/a`, '{}')
    expect(sizeOfTexts(unsentOfOthers(ME))).toBe(2 * (`pb.template-draft.${OTHER}/work/a`.length + 2))
    localStorage.clear()
    saveDraft(draftRef(OTHER, 'work', 'P1'), draft())
    const key = `pb.draft.${draftRef(OTHER, 'work', 'P1')}`
    expect(sizeOfTexts(unsentOfOthers(ME))).toBe(2 * (key.length + localStorage.getItem(key)!.length))
  })
})

describe('the texts of other accounts, in an app', () => {
  let shell: FakeShell | undefined
  afterEach(() => {
    forgetShared()
    adoptCurrentPersonId(null)
    shell?.remove()
    shell = undefined
    setChangeTable(null)
  })

  it('leave the journals of shared items, of theirs and of the person signed in', async () => {
    const items = [{ id: 'mine', at: 1, checked: false, text: 'x', files: [] }]
    shell = installFakeShell({
      platform: 'android',
      shared: [],
      answers: { 'share.list': () => Promise.resolve({ items }) },
    })
    adoptCurrentPersonId(ME)
    localStorage.setItem('pb.shared.theirs', JSON.stringify({ who: 'BOB', text: 'theirs' }))
    // Also while the list at hand is that of another person than the one asking.
    await listFor(ME)
    const before = { ...localStorage }
    expect(unsentOfOthers(ME)).toEqual([])
    expect(unsentOfOthers('CAT')).toEqual([])
    deleteTexts(unsentOfOthers('CAT'))
    expect({ ...localStorage }).toEqual(before)
  })

  it('do not come back at the next start', async () => {
    shell = installFakeShell({})
    const changes = memoryChanges()
    setChangeTable(changes)
    await restoreStorage()
    const page = draftRef('BOB', 'work', 'P1')
    saveDraft(page, draft())
    saveCapture(captureKey('BOB', 'work'), 'note')
    editOps('BOB', () => [{ key: 'k', about: 'T', at: 1, name: 'Call', op: 'add', id: 'T', input: { title: 'Call' } }])
    localStorage.setItem(`pb.template-draft.BOB/work/a`, '{}')
    // What was on the disk when the app was killed had them.
    const disk = storageOnDisk()
    deleteTexts(unsentOfOthers(ME))
    disk.killed()
    expect(unsentOf('BOB').length).toBeGreaterThan(0)
    setChangeTable(changes)
    await restoreStorage()
    expect(loadDraft(page)).toBeNull()
    expect(loadCapture(captureKey('BOB', 'work'))).toBe('')
    expect(readOps('BOB')).toEqual([])
  })
})
