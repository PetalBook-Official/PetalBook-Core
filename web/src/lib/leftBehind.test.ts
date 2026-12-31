// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { draftRef, loadDraft, saveDraft, type DraftContent } from '@/editor/draftStore'
import { letGo, markLetGo } from '@/editor/letGo'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { memoryChanges, storageOnDisk } from '@/testing/memoryChanges'
import { restoreStorage, setChangeTable } from './lastingStorage'
import { nobodyIsIn, signedOutHere, signingOut, somebodyIsIn, stayedIn, staysHere } from './leftBehind'

let shell: FakeShell | undefined

const text = (token: string, confirmed?: string): DraftContent => ({
  baseRev: 'r',
  fields: { title: token, subtitle: '', source: [], tags: [] },
  bodyText: token,
  savedAt: Date.now(),
  token,
  mark: 'aaaaaaaa-5',
  ...(confirmed ? { confirmed } : {}),
})
const SENT = draftRef('A', 'S', 'P1')
const UNSENT = draftRef('A', 'S', 'P2')
const OTHERS = draftRef('B', 'S', 'P3')

beforeEach(() => {
  localStorage.clear()
  somebodyIsIn('A')
  localStorage.setItem('pb.signedIn', 'A')
  saveDraft(SENT, text('sent', 'v1'))
  saveDraft(UNSENT, text('unsent'))
  saveDraft(OTHERS, text('others'))
  localStorage.setItem('pb.space', 'S')
  localStorage.setItem('pb.palette', 'sea')
})
afterEach(() => {
  shell?.remove()
  shell = undefined
  setChangeTable(null)
})
const here = (...refs: string[]) => refs.map((r) => loadDraft(r) !== null)
const all = () =>
  expect([...here(SENT, UNSENT, OTHERS), localStorage.getItem('pb.space')]).toEqual([true, true, true, 'S'])
const cleared = () => {
  expect(here(SENT, UNSENT, OTHERS)).toEqual([false, true, true])
  expect(localStorage.getItem('pb.space')).toBeNull()
  expect(localStorage.getItem('pb.palette')).toBe('sea')
}

describe('what stays', () => {
  it.each([
    ['pb.draft.A/S/P', '{"v":1}', true],
    ['pb.draft.A/S/P', '{"v":1,"confirmed":"v"}', false],
    ['pb.draft2.A/S/P', '{"v":2}', true],
    ['pb.draft2.A/S/P', '{"confirmed":"v"}', false],
    ['pb.draft.A/S/P', '{"confirmed":', true],
    ['pb.draft.A/S/P', 'null', true],
    ['pb.source.old.A/S/P', '{"confirmed":"v"}', true],
    ['pb.capture.A.S', '{"confirmed":"v"}', true],
    ['pb.todo-out.A', '[]', true],
    ['pb.files.details', '[]', true],
    ['pb.files.x', '[]', false],
    ['pb.keep-asked.A', '1', true],
    ['pb.onboarding.A', '{}', true],
    ['pb.never-heard-of', 'x', false],
    ['theme', 'dark', true],
    ['of another app', 'x', true],
  ])('%s %s: %s', (key, value, stays) => expect(staysHere(key, value)).toBe(stays))
})

describe('a sign-out', () => {
  it('takes nothing away before it is certain, or when it did not happen', () => {
    signingOut('A')
    all()
    stayedIn('A')
    nobodyIsIn()
    all()
  })
  it('clears what the server has and what is the person’s', () => {
    signingOut('A')
    localStorage.setItem('pb.signedIn', '')
    signedOutHere()
    cleared()
  })
  it('clears the copy that an editor stores as it goes, and keeps what it has of its own', () => {
    signingOut('A')
    localStorage.setItem('pb.signedIn', '')
    signedOutHere()
    saveDraft(SENT, text('again', 'v2'))
    expect(here(SENT)).toEqual([false])
    saveDraft(SENT, text('typed on'))
    expect(here(SENT)).toEqual([true])
  })
  it('keeps word of the texts that were deleted, for a window that shows them still', () => {
    letGo(SENT, ['m-1'], [])
    signingOut('A')
    signedOutHere()
    expect(markLetGo(SENT, 'm-1')).toBe(true)
  })
  it('takes the copies of the person’s preferences, whatever they are', () => {
    localStorage.setItem('pb.page.width', '"wide"')
    localStorage.setItem(
      'pb.prefs.mirror',
      JSON.stringify({ user: 'A', keys: ['pb.page.width', `pb.draft.${UNSENT}`] }),
    )
    signingOut('A')
    signedOutHere()
    cleared()
    expect(localStorage.getItem('pb.page.width')).toBeNull()
  })
  it('leaves what was asked once, also of the preferences', () => {
    localStorage.setItem('pb.keep-asked.A', '1')
    localStorage.setItem('pb.onboarding.A', '{"state":"done"}')
    localStorage.setItem('pb.prefs.mirror', JSON.stringify({ user: 'A', keys: ['pb.onboarding.A'] }))
    signingOut('A')
    signedOutHere()
    expect(localStorage.getItem('pb.keep-asked.A')).toBe('1')
    expect(localStorage.getItem('pb.onboarding.A')).toBe('{"state":"done"}')
    expect(localStorage.getItem('pb.prefs.mirror')).toBeNull()
  })
  it('that ended by itself is none', () => {
    nobodyIsIn()
    all()
  })
})

describe('a session that ended by itself', () => {
  it('leaves everything to the person who comes back', () => {
    nobodyIsIn()
    somebodyIsIn('A')
    all()
  })
  it('clears what is the person’s when somebody else signs in, and no text that was not sent', () => {
    nobodyIsIn()
    somebodyIsIn('B')
    cleared()
  })
  it('leaves the preferences that were not sent, which a sign-out does not', () => {
    localStorage.setItem('pb.prefs.unsent/A', '{"pb.table.x":1}')
    somebodyIsIn('B')
    expect(localStorage.getItem('pb.prefs.unsent/A')).not.toBeNull()
    signingOut('B')
    signedOutHere()
    expect(localStorage.getItem('pb.prefs.unsent/A')).toBeNull()
  })
  it('also where somebody else signs in without a word of its end', () => {
    somebodyIsIn('B')
    cleared()
  })
  it('is not ended by the use without an account, after which it goes on', () => {
    somebodyIsIn('local')
    all()
    somebodyIsIn('A')
    all()
    somebodyIsIn('local')
    somebodyIsIn('B')
    cleared()
  })
  it('clears once: what the next person has stays', () => {
    somebodyIsIn('B')
    localStorage.setItem('pb.space', 'of B')
    somebodyIsIn('B')
    expect(localStorage.getItem('pb.space')).toBe('of B')
  })
  it('is not kept in mind after a sign-out', () => {
    signingOut('A')
    signedOutHere()
    expect(JSON.stringify({ ...localStorage })).not.toContain('"pb.last-in"')
  })
})

describe('killed in between', () => {
  it('the next start clears the rest, once the server says that nobody is signed in', () => {
    signingOut('A')
    all()
    nobodyIsIn()
    cleared()
  })
  it('goes on with everything when the person is signed in still', () => {
    signingOut('A')
    somebodyIsIn('A')
    nobodyIsIn()
    all()
  })
  it('clears before another person begins', () => {
    signingOut('A')
    somebodyIsIn('B')
    cleared()
    saveDraft(SENT, text('of B', 'v'))
    expect(here(SENT)).toEqual([true])
  })
  it('in an app: an unsent text the storage lost comes back, a copy that was cleared does not', async () => {
    shell = installFakeShell({})
    localStorage.clear()
    const table = memoryChanges()
    setChangeTable(table)
    await restoreStorage()
    saveDraft(SENT, text('sent', 'v1'))
    const disk = storageOnDisk()
    saveDraft(UNSENT, text('unsent'))
    signingOut('A')
    signedOutHere()
    expect(here(SENT, UNSENT)).toEqual([false, true])
    disk.killed()
    setChangeTable(table)
    expect(here(SENT, UNSENT)).toEqual([true, false])
    // The server says so before the table was read.
    nobodyIsIn()
    await restoreStorage()
    nobodyIsIn()
    expect(here(SENT, UNSENT)).toEqual([false, true])
  })
})
