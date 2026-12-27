// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it } from 'vitest'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { memoryChanges, storageOnDisk } from '@/testing/memoryChanges'
import { lastingStorage, patience, restoreStorage, setChangeTable } from './lastingStorage'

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
  lastingStorage()!.setItem('a', 'lost')
  lastingStorage()!.setItem('b', 'lost too')
  localStorage.clear()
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
  expect(localStorage.length).toBe(1)
})
