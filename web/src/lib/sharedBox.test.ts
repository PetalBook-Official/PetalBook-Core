// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it } from 'vitest'
import { installFakeShell, type FakeShell } from '@/testing/fakeShell'
import { adoptCurrentPersonId } from './currentPerson'
import { listFor, sharedBox } from './sharedBox'
import { readJournal } from './sharedSaver'

let shell: FakeShell
let answers: (() => void)[] = []
beforeEach(() => {
  localStorage.clear()
  answers = []
  const items = [{ id: 'a', at: 1, checked: false, text: 'x', files: [] }]
  shell = installFakeShell({
    platform: 'ios',
    shared: [],
    answers: { 'share.list': () => new Promise((done) => answers.push(() => done({ items }))) },
  })
})
afterEach(() => {
  shell.remove()
  adoptCurrentPersonId(null)
})
const asked = async (n: number) => {
  while (answers.length < n) await new Promise((r) => setTimeout(r))
}

it('claims nothing for a person who has gone when the answer comes', async () => {
  adoptCurrentPersonId('one')
  const list = listFor('one')
  await asked(1)
  adoptCurrentPersonId('two')
  answers[0]()
  expect(await list).toBeNull()
  expect(readJournal('a').who).toBeUndefined()
  expect(sharedBox.get().person).not.toBe('one')
})

it('a listing for the person before does not take the place of the next one’s', async () => {
  adoptCurrentPersonId('two')
  const list = listFor('two')
  await asked(1)
  const late = listFor('one')
  await new Promise((r) => setTimeout(r, 5))
  answers.forEach((answer) => answer())
  expect(await late).toBeNull()
  expect((await list)?.map((x) => x.id)).toEqual(['a'])
  expect(readJournal('a').who).toBe('two')
})
