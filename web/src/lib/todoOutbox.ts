// What an app's person did to their to-dos and the server has not taken yet (docs/api.md, "To-dos", "In an app"), and how
// the to-dos look with it. It is written to the device before anything is sent, for each person apart; lib/keptTodos
// sends it.

import { randomId } from '@/api/writeIds'
import { lastingStorage } from './lastingStorage'
import type { Todo, TodoChange, TodoCreate, TodoPut } from '@/api/types'

export const TODO_KEYS = 'pb.todo-out.'
const KEY = TODO_KEYS

// The sending of a change whose answer did not come: the id it went out with, and whose instance of the server knows it.
export interface Sent {
  id: string
  // By the date, which goes on when the app is started again.
  at: number
  instance: string | null
  // Of a new one: the to-dos that said the same before.
  known?: string[]
}
interface Of {
  key: string
  // When it was done, and the words it is called by.
  at: number
  name: string
  // The organization the window was in.
  tenant?: string
}
// `add`: `then` is what was done to it since. `put` and `unput`: the to-do of a page, whichever it is.
export type TodoOp = Of &
  (
    | { op: 'add'; input: TodoCreate; then?: TodoChange; gone?: true; sent?: Sent; refused?: true }
    | { op: 'change'; id: string; change: TodoChange; sent?: Sent }
    | { op: 'delete'; id: string }
    | { op: 'put'; space: string; spaceName: string; page: string; input: TodoPut }
    | { op: 'unput'; space: string; page: string }
  )
export type Add = Extract<TodoOp, { op: 'add' }>

const keyOf = (who: string) => KEY + encodeURIComponent(who)
export const isOutbox = (key: string | null): boolean => key === null || key.startsWith(KEY)
export const newKey = (): string => `new-${randomId()}`

export function readOps(who: string): TodoOp[] {
  try {
    return opsIn(localStorage.getItem(keyOf(who)))
  } catch {
    return []
  }
}
function opsIn(raw: string | null): TodoOp[] {
  try {
    const list: unknown = JSON.parse(raw ?? '[]')
    return Array.isArray(list) ? (list as TodoOp[]) : []
  } catch {
    return []
  }
}
/** Read and written in one go, so that no other window comes in between. Throws where there is no room. */
export function editOps(who: string, edit: (ops: TodoOp[]) => TodoOp[]): void {
  const next = edit(readOps(who))
  const storage = lastingStorage()
  if (!storage) throw new Error('no storage')
  if (next.length) storage.setItem(keyOf(who), JSON.stringify(next))
  else storage.removeItem(keyOf(who))
}
/**
 * What the storage of an app had lost of these, and got back only after something else was done (lib/lastingStorage): it
 * comes first. `before`: what was there meanwhile, of which something may have been sent since.
 */
export function joinLost(key: string, lost: string, before: string | null): void {
  const seen = new Set(opsIn(before).map((o) => o.key))
  editOps(decodeURIComponent(key.slice(KEY.length)), (ops) => {
    const there = new Set(ops.map((o) => o.key))
    return [...opsIn(lost).filter((o) => !seen.has(o.key) && !there.has(o.key)), ...ops]
  })
}
/** Everybody who has something here. */
export function peopleWithOps(): string[] {
  try {
    const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i) ?? '')
    return keys.filter((k) => k.startsWith(KEY)).map((k) => decodeURIComponent(k.slice(KEY.length)))
  } catch {
    return []
  }
}

// --- one more --------------------------------------------------------------------------------

// Two changes of one to-do as one. A time given to a done one opens it again, as the server does it.
const both = (a: TodoChange, b: TodoChange): TodoChange => ({
  ...a,
  ...b,
  ...(b.remindAt && b.done === undefined && a.done ? { done: false } : {}),
})

type Fresh<T extends TodoOp['op']> = Omit<Extract<TodoOp, { op: T }>, 'op' | 'sent' | 'refused' | 'then' | 'gone'>

export const addChange =
  (o: Fresh<'change'>) =>
  (ops: TodoOp[]): TodoOp[] => {
    const at = ops.findLastIndex((x) => x.key === o.id || (x.op === 'change' && x.id === o.id && !x.sent))
    const x = ops[at]
    if (x?.op === 'add') return ops.with(at, { ...x, then: both(x.then ?? {}, o.change) })
    if (x?.op === 'put') return ops.with(at, { ...x, input: both(x.input, o.change) as TodoPut })
    if (x?.op === 'change') return ops.with(at, { ...x, change: both(x.change, o.change) })
    return [...ops, { ...o, op: 'change' }]
  }
export const addDelete =
  (o: Fresh<'delete'>) =>
  (ops: TodoOp[]): TodoOp[] => {
    const x = ops.find((y) => y.key === o.id)
    // (One that may be on the server is deleted there once that is known.)
    if (x?.op === 'add')
      return x.sent ? ops.map((y) => (y === x ? { ...x, gone: true } : y)) : ops.filter((y) => y !== x)
    if (x?.op === 'put') return addUnput({ ...o, space: x.space, page: x.page })(ops)
    return [...ops.filter((y) => !(y.op === 'change' && y.id === o.id)), { ...o, op: 'delete' }]
  }
const ofPage = (x: TodoOp, o: { space: string; page: string }) =>
  x.op === 'put' && x.space === o.space && x.page === o.page
export const addPut =
  (o: Fresh<'put'>) =>
  (ops: TodoOp[]): TodoOp[] => {
    const at = ops.findLastIndex((x) => ofPage(x, o))
    const x = ops[at]
    return x?.op === 'put'
      ? ops.with(at, { ...x, input: both(x.input, o.input) as TodoPut })
      : [...ops, { ...o, op: 'put' }]
  }
export const addUnput =
  ({ key, at, name, tenant, space, page }: Fresh<'unput'>) =>
  (ops: TodoOp[]): TodoOp[] => [
    ...ops.filter((x) => !ofPage(x, { space, page })),
    { op: 'unput', key, at, name, tenant, space, page },
  ]

// --- how the to-dos look with it -------------------------------------------------------------

const minute = (at: string | null | undefined) => (at ? Math.floor(Date.parse(at) / 60_000) : null)
/** Whether `t` is the new to-do that was sent, and is not one that said the same before. */
export const isMade = (t: Todo, { input, sent }: Add): boolean =>
  !!sent &&
  t.space === null &&
  t.title === input.title &&
  !sent.known?.includes(t.id) &&
  (t.firedAt !== null || minute(t.remindAt) === minute(input.remindAt))
/** Whether the to-do is as the change wants it. */
export const isAs = (t: Todo, c: TodoChange): boolean =>
  (c.title === undefined || c.title === t.title) &&
  (c.email === undefined || c.email === t.email) &&
  (c.done === undefined || c.done === (t.done !== null)) &&
  (c.remindAt === undefined || minute(c.remindAt) === minute(t.remindAt))

function changed(t: Todo, c: TodoChange | TodoPut, at: number): Todo {
  const { title, remindAt, tz, email, done } = c
  const opens = remindAt && done === undefined
  return {
    ...t,
    ...(title === undefined ? {} : { title }),
    ...(remindAt === undefined ? {} : { remindAt, firedAt: null, late: false }),
    ...(tz === undefined ? {} : { tz }),
    ...(email === undefined ? {} : { email }),
    done: done === undefined ? (opens ? null : t.done) : done ? (t.done ?? new Date(at).toISOString()) : null,
  }
}
const fresh = (o: Of, more: Partial<Todo>): Todo => ({
  id: o.key,
  title: '',
  space: null,
  page: null,
  pageTitle: null,
  access: 'ok',
  remindAt: null,
  tz: '',
  email: true,
  emailAllowed: true,
  repeat: null,
  done: null,
  firedAt: null,
  late: false,
  rev: 0,
  created: new Date(o.at).toISOString(),
  updated: new Date(o.at).toISOString(),
  ...more,
})

/**
 * The to-dos `rows` with what is not sent yet. `known`: the to-dos of this device, for one that is changed and is not among
 * the rows (a done one that is open again). `news`: with those that are new.
 */
export function withOps(rows: Todo[], ops: TodoOp[], known: Todo[], news: boolean): Todo[] {
  if (ops.length === 0) return rows
  const all = new Map(rows.map((t) => [t.id, t]))
  const find = (is: (t: Todo) => boolean) => [...all.values()].find(is) ?? (news ? known.find(is) : undefined)
  for (const o of ops) {
    if (o.op === 'delete') all.delete(o.id)
    else if (o.op === 'change') {
      const t = find((x) => x.id === o.id)
      if (t) all.set(t.id, changed(t, o.change, o.at))
    } else if (o.op === 'add') {
      const made = [...all.values()].find((t) => isMade(t, o))
      const t = made ?? (news ? changed(fresh(o, {}), o.input, o.at) : undefined)
      if (!t) continue
      if (o.gone) all.delete(t.id)
      else all.set(t.id, changed(t, o.then ?? {}, o.at))
    } else {
      const t = find((x) => x.page === o.page && x.space?.id === o.space)
      if (o.op === 'unput') {
        if (t) all.delete(t.id)
        continue
      }
      const space = { id: o.space, name: o.spaceName }
      const it = t ?? (news ? fresh(o, { space, page: o.page, pageTitle: o.name }) : undefined)
      if (it) all.set(it.id, changed(it, o.input, o.at))
    }
  }
  return [...all.values()]
}
