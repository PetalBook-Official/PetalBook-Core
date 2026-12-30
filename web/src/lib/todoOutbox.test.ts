import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Todo, TodoChange } from '@/api/types'
import { addChange, finished, onto, wasOf, withOps, type TodoOp } from './todoOutbox'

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
  it('is sent with the time it goes on to from when it was finished', () => {
    const o = last(made({ done: true }))
    // Sent two days later, the times that came meanwhile are not finished with it.
    vi.setSystemTime(Date.parse('2026-12-24T10:00:00Z'))
    expect(finished(o.was, o.change, o.at)).toEqual({
      done: false,
      remindAt: '2026-12-23T09:00:00.000Z',
      tz: 'UTC',
      repeat: daily,
      passed: true,
    })
    // Finished after another change was made, it is the time of the tick that counts.
    const late = last(
      [
        () => addChange(op(t, { title: 'y' })),
        () => {
          vi.setSystemTime(Date.parse('2026-12-26T10:00:00Z'))
          return addChange(op(t, { done: true }))
        },
      ].reduce<TodoOp[]>((ops, add) => add()(ops), []),
    )
    expect(finished(late.was, late.change, late.at)).toMatchObject({ title: 'y', remindAt: '2026-12-27T09:00:00.000Z' })
    // One without a next time is done.
    const ends = { ...t, repeat: { ...daily, until: '2026-12-22' } }
    expect(finished(wasOf(ends, { done: true }), { done: true }, Date.now())).toEqual({ done: true })
  })
  it('does not come back at the time it was moved from', () => {
    const weekly = { unit: 'week' as const, every: 1, days: [1], until: null, from: '2026-12-21T09:00' }
    const due = { ...t, remindAt: '2026-12-28T09:00:00Z', repeat: weekly }
    const move = { remindAt: '2026-12-23T09:00:00Z', tz: 'UTC' }
    const [o] = addChange(op(due, move))([]) as [Extract<TodoOp, { op: 'change' }>]
    const moved = withOps([due], [o], [due], true)[0]!
    expect(moved.repeat).toEqual({ ...weekly, moved: '2026-12-28T09:00' })
    const ops = addChange(op(moved, { done: true }))([o])
    const next = { remindAt: '2027-01-04T09:00:00.000Z', repeat: weekly }
    expect(withOps([due], ops, [due], true)[0]).toMatchObject(next)
    const both = last(ops)
    expect(finished(both.was, both.change, both.at)).toMatchObject(next)
    // The answer that it is finished was lost; and nothing arrived, but the text is another.
    const sent = { ...both, sent: true as const }
    expect(onto({ ...due, ...next, rev: 3 }, sent)).toEqual({ left: null, lost: false })
    expect(onto({ ...due, title: 'y', rev: 3 }, sent).left).toMatchObject({ done: true, ...move })
    // Put off elsewhere it is not finished.
    const later = { ...due, remindAt: '2026-12-30T09:00:00Z', repeat: { ...weekly, moved: '2026-12-28T09:00' }, rev: 4 }
    expect(onto(later, last(addChange(op(due, { done: true }))([]))).left).toEqual({ done: true, rev: 4 })
  })
  it('is another one after it is finished: what it is given then is sent apart', () => {
    const later = { remindAt: '2026-12-22T20:00:00Z', tz: 'UTC' }
    const ops = made({ done: true }, later)
    expect(ops).toHaveLength(2)
    expect(shown(ops)).toMatchObject({ remindAt: later.remindAt, repeat: { ...daily, moved: '2026-12-23T09:00' } })
    expect(made({ done: true }, { remindAt: null })).toHaveLength(2)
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
    expect(put.input).toMatchObject({
      ...later,
      passed: true,
      repeat: { from: '2026-12-22T11:00', moved: '2026-12-22T11:00' },
    })
    const [none] = addChange({ ...o, change: { remindAt: null } })([put]) as [typeof add]
    expect(JSON.parse(JSON.stringify(none.input))).toEqual({ title: 'n' })
    // A time that was taken off and given again is without a rule.
    expect(last(made({ remindAt: null }, later)).change.repeat).toBeNull()
  })
})
