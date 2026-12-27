// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { draftsToOpen } from '@/editor/draftStore'
import { loadRawSource, readOldSource, saveRawSource, setAsideSource } from '@/source/rawSources'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { memoryChanges, storageOnDisk } from '@/testing/memoryChanges'
import { loadCapture, saveCapture } from './capture'
import { keepLate } from './lateTexts'
import { rescuedTexts } from './rescuedText'
import { readTemplateDraft, writeTemplateDraft } from './templateDrafts'
import { editOps, readOps, type TodoOp } from './todoOutbox'
import { forgetViewAs, startViewAs } from './viewAs'
import { lastingStorage, patience, restoreStorage, setChangeTable, whenRestored } from './lastingStorage'

let shell: FakeShell | undefined
let changes: ReturnType<typeof memoryChanges>
beforeEach(async () => {
  localStorage.clear()
  shell = installFakeShell({})
  changes = memoryChanges()
  setChangeTable(changes)
  await restoreStorage()
})
afterEach(() => {
  shell?.remove()
  setChangeTable(null)
  patience.open = 500
})
const startAgain = async () => {
  setChangeTable(changes)
  await restoreStorage()
}

it('puts back what the storage lost, with what was removed', async () => {
  const mine = lastingStorage()!
  mine.setItem('a', 'old')
  mine.setItem('gone', 'x')
  const disk = storageOnDisk()
  mine.setItem('a', 'new')
  mine.removeItem('gone')
  mine.setItem('b', '1')
  disk.killed()
  expect(localStorage.getItem('a')).toBe('old')
  await startAgain()
  expect([localStorage.getItem('a'), localStorage.getItem('gone'), localStorage.getItem('b')]).toEqual([
    'new',
    null,
    '1',
  ])
})

it('a second window changes nothing of what the first wrote since, though the table is behind', async () => {
  const mine = lastingStorage()!
  mine.setItem('a', '1')
  const behind = [...changes.rows]
  mine.setItem('a', '2')
  changes.rows.clear()
  behind.forEach(([k, v]) => changes.rows.set(k, v))
  await startAgain()
  expect(localStorage.getItem('a')).toBe('2')
})

it('what is written before the table was read is later than what is in it', async () => {
  const disk = storageOnDisk()
  lastingStorage()!.setItem('a', 'lost')
  lastingStorage()!.setItem('b', 'lost too')
  disk.killed()
  let answer = () => {}
  const all = changes.all
  changes.all = async () => {
    const rows = await all()
    await new Promise<void>((r) => (answer = r))
    return rows
  }
  patience.open = 5
  setChangeTable(changes)
  await restoreStorage()
  lastingStorage()!.setItem('a', 'now')
  answer()
  await new Promise((r) => setTimeout(r, 10))
  expect([localStorage.getItem('a'), localStorage.getItem('b')]).toEqual(['now', 'lost too'])
})

it('a browser has its storage alone', () => {
  shell!.remove()
  lastingStorage()!.setItem('a', '1')
  expect(changes.rows.size).toBe(0)
  expect(kept()).toEqual(['a'])
})

// --- a sign-out, as the shells do it: before any script of the next page -------------------------

const DRAFT = 'pb.draft.A/s/'
const draft = (o: object) =>
  JSON.stringify({ v: 1, baseRev: 'r', fields: { title: '', subtitle: '', source: [], tags: [] }, savedAt: 1, ...o })
function signOut(takes: 'ALL' | 'ALL_BUT_TEXTS' | 'NOTHING') {
  if (takes === 'NOTHING') return localStorage.removeItem('pb.signedIn')
  for (const key of Object.keys({ ...localStorage }))
    if (takes === 'ALL' || !key.startsWith('pb.draft.') || localStorage.getItem(key)!.includes('"confirmed"'))
      localStorage.removeItem(key)
}
const kept = () =>
  Object.keys({ ...localStorage })
    .filter((k) => k !== 'pb.changes')
    .sort()

it.each(['ALL', 'ALL_BUT_TEXTS', 'NOTHING'] as const)(
  'nothing comes back after a sign-out that the app was ended in, and nobody is signed in (%s)',
  async (takes) => {
    const mine = lastingStorage()!
    mine.setItem('pb.signedIn', 'A')
    mine.setItem(`${DRAFT}unsent`, draft({ id: 'A/s/unsent', token: 't' }))
    mine.setItem(`${DRAFT}sent`, draft({ id: 'A/s/sent', token: 'u', confirmed: 'x' }))
    signOut(takes)
    const left = kept()
    await startAgain()
    expect(localStorage.getItem('pb.signedIn')).toBeNull()
    expect(kept()).toEqual(left)
    if (takes !== 'NOTHING') expect(changes.rows.size).toBe(0)
  },
)

it('the word of who is signed in is not put back where a sign-out took it alone', async () => {
  const disk = storageOnDisk()
  lastingStorage()!.setItem('pb.signedIn', 'A')
  disk.killed()
  signOut('NOTHING')
  await startAgain()
  expect(localStorage.getItem('pb.signedIn')).toBeNull()
})

it('who signs in after a sign-out finds nothing of who was there', async () => {
  const mine = lastingStorage()!
  mine.setItem('pb.signedIn', 'A')
  mine.setItem(`${DRAFT}sent`, draft({ id: 'A/s/sent', token: 'u', confirmed: 'x' }))
  signOut('ALL')
  mine.setItem('pb.signedIn', 'B')
  await startAgain()
  expect(kept()).toEqual(['pb.signedIn'])
  expect(localStorage.getItem('pb.signedIn')).toBe('B')
  await new Promise((r) => setTimeout(r, 5))
  expect([...changes.rows.keys()]).toEqual(['pb.signedIn'])
})

it('a table whose storage was lost whole is emptied', async () => {
  lastingStorage()!.setItem('a', '1')
  localStorage.clear()
  await startAgain()
  expect(kept()).toEqual([])
  expect(changes.rows.size).toBe(0)
})

// --- two windows ---------------------------------------------------------------------------------

async function secondWindow() {
  vi.resetModules()
  return import('./lastingStorage')
}

it.each([true, false])(
  'what a window writes while another starts is not put back older (first had started: %s)',
  async (started) => {
    const disk = storageOnDisk()
    lastingStorage()!.setItem('a', 'v1')
    lastingStorage()!.setItem('gone', 'v1')
    disk.killed()
    let go = () => {}
    const wait = new Promise<void>((r) => (go = r))
    const all = changes.all
    if (started) await startAgain()
    else {
      patience.open = 1
      setChangeTable({ ...changes, all: () => new Promise(() => {}) })
      await restoreStorage()
    }
    const second = await secondWindow()
    second.setChangeTable({
      ...changes,
      all: async () => {
        lastingStorage()!.setItem('a', 'v2')
        const rows = structuredClone(await all())
        await wait
        return rows
      },
    })
    const opening = second.restoreStorage()
    lastingStorage()!.setItem('a', 'v3')
    lastingStorage()!.removeItem('gone')
    go()
    await opening
    expect([localStorage.getItem('a'), localStorage.getItem('gone')]).toEqual(['v3', null])
  },
)

it('an unsent text the table brings late is put beside what was typed since', async () => {
  const disk = storageOnDisk()
  const was = draft({ id: 'A/s/p', token: 'old', bodyText: 'the text that was lost' })
  const source = JSON.stringify({ rev: 'r', text: 'source that was lost' })
  lastingStorage()!.setItem(`${DRAFT}p`, was)
  lastingStorage()!.setItem('pb.source.A/s/p', source)
  lastingStorage()!.setItem('pb.capture.A.s', 'note that was lost')
  disk.killed()
  let answer = () => {}
  const all = changes.all
  changes.all = async () => {
    const rows = structuredClone(await all())
    await new Promise<void>((r) => (answer = r))
    return rows
  }
  patience.open = 5
  setChangeTable(changes)
  await restoreStorage(keepLate)
  lastingStorage()!.setItem(`${DRAFT}p`, draft({ id: 'A/s/p', token: 'new', bodyText: 'typed' }))
  lastingStorage()!.setItem('pb.source.A/s/p', JSON.stringify({ rev: 'r', text: 'typed' }))
  lastingStorage()!.setItem('pb.capture.A.s', 'typed')
  answer()
  await new Promise((r) => setTimeout(r, 10))
  const { local, others } = draftsToOpen('A/s/p')
  expect([local?.bodyText, others.map((d) => d.bodyText)]).toEqual(['typed', ['the text that was lost']])
  expect(readOldSource('A/s/p').map((x) => x.text)).toEqual(['source that was lost'])
  expect(loadRawSource('A/s/p')?.text).toBe('typed')
  expect(localStorage.getItem('pb.capture.A.s')).toBe('typed')
  expect(rescuedTexts().map((x) => x.text)).toEqual(['note that was lost'])
})

it('a tab that views the app as a person writes nothing', async () => {
  startViewAs({ pathname: '/as/BO' })
  lastingStorage()!.setItem('x', '1')
  lastingStorage()!.removeItem('y')
  forgetViewAs()
  expect(changes.rows.size).toBe(0)
})

it('quick notes, source text and templates are lasting', async () => {
  const disk = storageOnDisk()
  saveCapture('pb.capture.A.s', 'a note')
  saveRawSource('A/s/p', { rev: 'r', text: 'source' })
  setAsideSource('A/s/q', { rev: 'r', text: 'old source' })
  writeTemplateDraft('pb.template-draft.A/s/t', {
    base: { rev: 'r', meta: {}, body: '' },
    header: { title: 'T' } as never,
    body: 'template',
    savedAt: 1,
  })
  disk.killed()
  await startAgain()
  expect(loadCapture('pb.capture.A.s')).toBe('a note')
  expect(loadRawSource('A/s/p')?.text).toBe('source')
  expect(readOldSource('A/s/q')).toHaveLength(1)
  expect(readTemplateDraft('pb.template-draft.A/s/t')?.body).toBe('template')
})

// --- the to-dos that were not sent ---------------------------------------------------------------

const op = (key: string): TodoOp => ({
  op: 'add',
  key,
  id: key,
  about: key,
  at: 1,
  name: key,
  input: { title: key } as never,
})
const keysOf = (who: string) => readOps(who).map((o) => o.key)

it('to-dos that were not sent are lasting, and gone with a sign-out', async () => {
  const disk = storageOnDisk()
  editOps('A', () => [op('one')])
  disk.killed()
  await startAgain()
  expect(keysOf('A')).toEqual(['one'])
  localStorage.clear()
  lastingStorage()!.setItem('pb.signedIn', 'B')
  await startAgain()
  expect([keysOf('A'), keysOf('B')]).toEqual([[], []])
})

it('one that was sent by another window while this one starts does not come back', async () => {
  editOps('A', () => [op('one')])
  const all = changes.all
  const second = await secondWindow()
  second.setChangeTable({
    ...changes,
    all: async () => {
      const rows = structuredClone(await all())
      editOps('A', () => [])
      return rows
    },
  })
  await second.restoreStorage()
  expect(keysOf('A')).toEqual([])
})

it('those the table brings late join what was done since, without what was sent since', async () => {
  editOps('A', () => [op('sent since')])
  const disk = storageOnDisk()
  editOps('A', (ops) => [...ops, op('lost')])
  disk.killed()
  let answer = () => {}
  const all = changes.all
  changes.all = async () => {
    const rows = structuredClone(await all())
    await new Promise<void>((r) => (answer = r))
    return rows
  }
  patience.open = 5
  setChangeTable(changes)
  await restoreStorage(keepLate)
  editOps('A', () => [op('new')])
  answer()
  await whenRestored()
  expect(keysOf('A')).toEqual(['lost', 'new'])
})

// --- the shell empties the storage once more at the next start, but for the word of who has signed in since ----------

const sweep = () => {
  for (const key of Object.keys({ ...localStorage })) if (key !== 'pb.signedIn') localStorage.removeItem(key)
}

it('what the person who has signed in since did here is put back after another sweep, and only theirs', async () => {
  const mine = lastingStorage()!
  mine.setItem('pb.signedIn', 'A')
  mine.setItem('of-a', '1')
  // A sign-out that keeps the texts: the storage goes on.
  signOut('NOTHING')
  mine.setItem('pb.signedIn', '')
  mine.setItem('pb.lang', 'zh-CN')
  mine.setItem('pb.signedIn', 'B')
  mine.setItem('of-b', '2')
  mine.setItem('gone', 'x')
  mine.removeItem('gone')
  sweep()
  await startAgain()
  expect(kept()).toEqual(['of-b', 'pb.lang', 'pb.signedIn'])
  // And once more, with what was written after that.
  lastingStorage()!.setItem('later', '3')
  sweep()
  await startAgain()
  expect(kept()).toEqual(['later', 'of-b', 'pb.lang', 'pb.signedIn'])
})

it('a sweep that leaves the word of somebody the table knows nothing of empties it', async () => {
  const mine = lastingStorage()!
  mine.setItem('pb.signedIn', 'A')
  mine.setItem('of-a', '1')
  localStorage.setItem('pb.signedIn', 'B')
  sweep()
  await startAgain()
  expect(kept()).toEqual(['pb.signedIn'])
  expect([...changes.rows.keys()]).toEqual([])
})

it('the language chosen here is put back, and the page is told that it began in another', async () => {
  const reload = vi.spyOn(console, 'error').mockImplementation(() => undefined)
  vi.resetModules()
  const { restoreStorage, setChangeTable } = await import('./lastingStorage')
  const { isOtherLanguage, lang, setLanguage } = await import('@/i18n/current')
  setChangeTable(changes)
  await restoreStorage()
  expect(lang).toBe('zh-CN')
  const disk = storageOnDisk()
  setLanguage('en-US', undefined, 'A')
  expect([...changes.rows.keys()]).toEqual(['pb.lang', 'pb.lang.of'])
  disk.killed()
  expect(isOtherLanguage()).toBe(false)
  setChangeTable(changes)
  await restoreStorage()
  expect([localStorage.getItem('pb.lang'), localStorage.getItem('pb.lang.of')]).toEqual(['en-US', 'A'])
  expect(isOtherLanguage()).toBe(true)
  await new Promise((r) => setTimeout(r, 5))
  reload.mockRestore()
})
