import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Todo, TodoChange } from '@/api/types'
import { addChange, onto, wasOf, withOps, type TodoOp } from './todoOutbox'

// Changes of a to-do that repeats, before the server has them (docs/api.md, "To-dos", "In an app").

const daily = { unit: 'day' as const, every: 1, until: null, from: '2026-12-22T09:00' }
const t: Todo = {
  id: 'T',
  title: 'x',
  space: null,
  page: null,
  pageTitle: null,
  access: 'ok',
  remindAt: '2026-12-22T09:00:00Z',
  tz: 'UTC',
  email: true,
  emailAllowed: true,
  repeat: daily,
  done: null,
  firedAt: null,
  late: false,
  rev: 1,
  created: '',
  updated: '',
}
beforeEach(() => void vi.useFakeTimers({ now: Date.parse('2026-12-22T10:00:00Z') }))
afterEach(() => void vi.useRealTimers())

let n = 0
const op = (now: Todo, change: TodoChange) => ({
  key: `k${n++}`,
  about: 'T',
  at: Date.now(),
  name: 'x',
  id: 'T',
  change,
  was: wasOf(now, change),
})
const made = (...changes: TodoChange[]) =>
  changes.reduce<TodoOp[]>((ops, c) => addChange(op(withOps([t], ops, [t], true)[0]!, c))(ops), [])
const last = (ops: TodoOp[]) => ops.at(-1) as Extract<TodoOp, { op: 'change' }>
const shown = (ops: TodoOp[]) => withOps([t], ops, [t], true)[0]!

describe('a to-do that repeats, changed on the device', () => {
  it('goes on at each finishing, and each is sent', () => {
    const once = made({ done: true })
    expect(shown(once)).toMatchObject({ done: null, remindAt: '2026-12-23T09:00:00.000Z' })
    const twice = made({ done: true }, { done: true })
    expect(twice).toHaveLength(2)
    expect(shown(twice).remindAt).toBe('2026-12-24T09:00:00.000Z')
  })
  it('is as it was after Undo', () => {
    const { remindAt, tz, repeat } = t
    const ops = made({ done: true }, { remindAt, tz, repeat, passed: true })
    expect(ops).toHaveLength(1)
    expect(last(ops).change).toMatchObject({ done: false, remindAt, repeat: daily, passed: true })
    expect(shown(ops)).toMatchObject({ remindAt, repeat: daily, done: null })
  })
  it('is not finished again where it went on already', () => {
    const o = last(made({ done: true }))
    // The answer was lost, or somebody finished it elsewhere.
    expect(onto({ ...t, remindAt: '2026-12-23T09:00:00Z', rev: 2 }, o)).toEqual({ left: null, lost: false })
    expect(onto({ ...t, title: 'y', rev: 2 }, o)).toEqual({ left: { done: true, rev: 2 }, lost: false })
    // The second of two, after the first arrived.
    const second = last(made({ done: true }, { done: true }))
    expect(onto({ ...t, remindAt: '2026-12-23T09:00:00Z', rev: 2 }, second).left).toEqual({ done: true, rev: 2 })
    // A time and finishing in one, which arrived.
    const both = { ...last(made({ remindAt: '2026-12-22T12:00:00Z', tz: 'UTC' }, { done: true })), sent: true as const }
    expect(onto({ ...t, remindAt: '2026-12-23T09:00:00Z', rev: 2 }, both)).toEqual({ left: null, lost: false })
  })
  it('sends a rule with the time it begins at, and is told of one set elsewhere', () => {
    const rule = { unit: 'week' as const, every: 1, days: [2], until: null }
    const change = { remindAt: '2026-12-29T08:00:00Z', tz: 'UTC', repeat: rule }
    const o = last(made(change))
    // Somebody set the same time and not the rule.
    expect(onto({ ...t, remindAt: change.remindAt, rev: 2 }, o)).toEqual({ left: { ...change, rev: 2 }, lost: false })
    const there = { ...t, remindAt: change.remindAt, repeat: { ...rule, from: '2026-12-29T08:00' }, rev: 2 }
    expect(onto(there, o)).toEqual({ left: null, lost: false })
    const other = { ...t, repeat: { ...daily, every: 2 }, rev: 2 }
    expect(onto(other, { ...o, sent: true })).toEqual({ left: null, lost: true })
  })
  it('keeps the times after one that is put off, also where nothing was sent yet', () => {
    const add: TodoOp = {
      op: 'add',
      key: 'a',
      about: 'N',
      at: 0,
      name: 'n',
      id: 'N',
      input: {
        title: 'n',
        remindAt: '2026-12-22T11:00:00Z',
        tz: 'UTC',
        repeat: { unit: 'day', every: 1, until: null },
      },
    }
    const later = { remindAt: '2026-12-22T15:00:00Z', tz: 'UTC' }
    const o = { key: 'b', about: 'N', at: 0, name: 'n', id: 'N', was: {} }
    const [put] = addChange({ ...o, change: later })([add]) as [typeof add]
    expect(put.input).toMatchObject({ ...later, passed: true, repeat: { from: '2026-12-22T11:00' } })
    const [none] = addChange({ ...o, change: { remindAt: null } })([put]) as [typeof add]
    expect(JSON.parse(JSON.stringify(none.input))).toEqual({ title: 'n' })
    // A time that was taken off and given again is without a rule.
    expect(last(made({ remindAt: null }, later)).change.repeat).toBeNull()
  })
})
