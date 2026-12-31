// What an app's person did to their to-dos and the server has not taken yet (docs/api.md, "To-dos", "In an app"), and how
// the to-dos look with it. It is written to the device before anything is sent, for each person apart; lib/keptTodos
// sends it. A new to-do has its id from here, the one it has on the server: whatever is sent twice names the same one.

import { randomId } from '@/api/writeIds'
import { lastingStorage } from './lastingStorage'
import { inPlace, movedTo, nextOf, ownTime, sameRule, wallOf } from './repeat'
import type { Todo, TodoChange, TodoCreate, TodoPut } from '@/api/types'

export const TODO_KEYS = 'pb.todo-out.'
const KEY = TODO_KEYS

interface Of {
  key: string
  // The to-do it is about: its page, where it has one that is there, else its id. What is about one goes in order.
  about: string
  // When it was done, and the words the to-do is called by.
  at: number
  name: string
}
// `sent`: it went out and no answer came, so the server may have it.
export type TodoOp = Of &
  (
    | { op: 'add'; id: string; input: TodoCreate; sent?: true; refused?: true }
    // `was`: what the fields said before.
    | { op: 'change'; id: string; change: TodoChange; was: TodoChange; sent?: true }
    // `page`: it is that of the page which is to go, whichever it is by then.
    | { op: 'delete'; id: string; page?: { space: string; page: string; tenant?: string } }
    // The to-do of a page, whichever it is. `tenant`: the organization the window was in, which is the page's.
    | { op: 'put'; space: string; spaceName: string; page: string; input: TodoPut; tenant?: string }
    | { op: 'unput'; space: string; page: string; tenant?: string }
    // Nothing to send: the server refused what was done, and the person is to be told why.
    | { op: 'said'; why: string }
  )
type Op<T extends TodoOp['op']> = Extract<TodoOp, { op: T }>

const keyOf = (who: string) => KEY + encodeURIComponent(who)
export const isOutboxOf = (who: string, key: string | null): boolean => key === null || key === keyOf(who)

/** An id for a new to-do, of the server's own form: the time in milliseconds, then six digits, all hexadecimal. */
export const newTodoId = (): string => Date.now().toString(16).padStart(12, '0') + randomId().slice(0, 6)
/** What the to-do of a page is called while its id is not known. */
export const pageId = (space: string, page: string): string => `page:${space}/${page}`
export function pageOfId(id: string): { space: string; page: string } | null {
  const [, space, page] = /^page:([^/]+)\/(.+)$/.exec(id) ?? []
  return space && page ? { space, page } : null
}
export const aboutOf = (t: Todo): string => (t.space && t.page ? pageId(t.space.id, t.page) : t.id)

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
/** What is still to be sent. */
export const unsentOps = (who: string): TodoOp[] => readOps(who).filter((o) => o.op !== 'said')
/** What it says, which is the same however often it was sent. */
export const textOfOp = (o: TodoOp): string => JSON.stringify({ ...o, sent: undefined, refused: undefined })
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

// A time alone moves this one time and leaves the rule, also one that is not sent yet: it still begins where it did. Without
// a time there is no rule, and a time given after that has none.
function ruleOfBoth(a: TodoChange, b: TodoChange): TodoChange {
  if (b.remindAt === undefined || b.repeat !== undefined) return {}
  if (b.remindAt === null) return { repeat: undefined, passed: undefined }
  if (a.remindAt === null) return { repeat: null, passed: b.passed }
  const { repeat, remindAt, tz } = a
  if (!repeat || !remindAt || !tz) return { passed: b.passed }
  const rule = { ...repeat, from: repeat.from ?? wallOf(Date.parse(remindAt), tz) }
  return { repeat: movedTo({ remindAt, tz, repeat: rule }, b.remindAt, b.tz ?? tz), passed: true }
}
// Two changes of one to-do as one. A time given to a done one opens it again, as the server does it.
const both = (a: TodoChange, b: TodoChange): TodoChange => ({
  ...a,
  ...b,
  ...ruleOfBoth(a, b),
  ...(b.remindAt && b.done === undefined && a.done ? { done: false } : {}),
})

export const addChange =
  (o: Omit<Op<'change'>, 'op'>) =>
  (ops: TodoOp[]): TodoOp[] => {
    const at = ops.findLastIndex((x) => x.op === 'change' && x.id === o.id && !x.sent)
    const x = ops[at]
    // (One that repeats has gone on: finished again, or given another time, that is of its next one.)
    const { done, ...given } = o.change
    const apart =
      x?.op === 'change' && x.change.done && (done || (x.was.repeat && given.remindAt !== undefined && !given.passed))
    if (x?.op === 'change' && !apart) {
      const was = { ...o.was, ...x.was }
      // It goes on from when it was finished.
      return ops.with(at, { ...x, change: both(x.change, o.change), was, ...(done ? { at: o.at } : {}) })
    }
    const add = ops.findIndex((y) => y.op === 'add' && y.id === o.id && !y.sent)
    const y = ops[add]
    if (y?.op !== 'add' || o.change.done !== undefined) return [...ops, { ...o, op: 'change' }]
    const { remindAt, tz, repeat, passed, ...rest } = { ...both(y.input, o.change), rev: undefined, done: y.input.done }
    const timed = remindAt ? { remindAt, tz, ...(repeat ? { repeat } : {}), ...(passed ? { passed } : {}) } : {}
    return ops.with(add, { ...y, input: { title: y.input.title, ...rest, ...timed } })
  }
export const addDelete =
  (o: Omit<Op<'delete'>, 'op'>) =>
  (ops: TodoOp[]): TodoOp[] => {
    const about = (x: TodoOp) => (x.op === 'add' || x.op === 'change') && x.id === o.id
    // (One the server cannot have is gone with that.)
    const gone = ops.some((x) => x.op === 'add' && about(x) && !x.sent)
    return [...ops.filter((x) => !about(x)), ...(gone ? [] : [{ ...o, op: 'delete' as const }])]
  }
const ofPage = (x: TodoOp, o: { space: string; page: string }): x is Op<'put'> =>
  x.op === 'put' && x.space === o.space && x.page === o.page
export const addPut =
  (o: Omit<Op<'put'>, 'op'>) =>
  (ops: TodoOp[]): TodoOp[] => {
    const at = ops.findLastIndex((x) => x.op !== 'said' && x.about === o.about)
    const x = ops[at]
    return x && ofPage(x, o)
      ? ops.with(at, { ...x, input: both(x.input, o.input) as TodoPut })
      : [...ops, { ...o, op: 'put' }]
  }
export const addUnput =
  (o: Omit<Op<'unput'>, 'op'>) =>
  (ops: TodoOp[]): TodoOp[] => [...ops.filter((x) => !ofPage(x, o)), { ...o, op: 'unput' }]

// --- two changes of one to-do ----------------------------------------------------------------

const minute = (at: string | null | undefined) => (at ? Math.floor(Date.parse(at) / 60_000) : null)
// A time that has passed goes out as the present minute, so it is any minute from then on. (`exact`: not this one.)
const sameTime = (now: string | null, wanted: string | null | undefined, exact = false) => {
  const [a, b, today] = [minute(now), minute(wanted), Math.floor(Date.now() / 60_000)]
  return a === b || (!exact && a !== null && b !== null && b < today && a > b && a <= today)
}
// The time and its rule go together: a rule begins at the time it is given with.
const sameTimes = (t: Todo, c: TodoChange): boolean =>
  (c.remindAt === undefined || sameTime(t.remindAt, c.remindAt, !!c.repeat || c.passed)) &&
  (c.repeat === undefined || sameRule(t.repeat, c.repeat))
type Times = Pick<TodoChange, 'remindAt' | 'tz' | 'repeat'>
/** Done, or one that repeats and has gone on past the time of its rule the person saw. */
export function isDone(t: Todo, seen: Times | false): boolean {
  const [now, then] = [ownTime(t), seen && ownTime(like(seen))]
  return t.done !== null || (!!t.repeat && !!then && (now ?? 0) > then)
}
const like = ({ remindAt, tz, repeat }: Times): Todo =>
  fresh(
    '',
    { key: '', about: '', at: 0, name: '' },
    {
      remindAt: remindAt ?? null,
      tz: tz ?? 'UTC',
      repeat: (repeat ?? null) as Todo['repeat'],
    },
  )
/**
 * The change `c` of a to-do that was `was`, made at `at`, as it is sent: one that repeats is given the time it goes on to
 * from then. Another time that came since is not finished with it, and what is sent twice is made once.
 */
export function finished(was: TodoChange, c: TodoChange, at: number): TodoChange {
  if (!c.done || was.done) return c
  const { remindAt, tz, repeat, done } = changed(like(was), c, at)
  return done || !repeat ? c : { ...c, done: false, remindAt, tz, repeat, passed: true }
}

/** What the fields of `c` say in `t`. */
export const wasOf = (t: Todo, c: TodoChange): TodoChange => ({
  ...(c.title === undefined ? {} : { title: t.title }),
  // (Where it is finished, the time says which one was.)
  ...(c.remindAt === undefined && !c.done ? {} : { remindAt: t.remindAt, tz: t.tz }),
  ...(c.repeat === undefined && !c.done ? {} : { repeat: t.repeat }),
  ...(c.email === undefined ? {} : { email: t.email }),
  ...(c.done === undefined ? {} : { done: t.done !== null }),
})
/**
 * A change of a to-do that is another by now, field by field: `left` is what is still to be made. A field that somebody else
 * set meanwhile is the person's again if the change never went out; if it did, it may have been made and set after that,
 * which nobody can tell: it stays, and `lost` says so.
 */
export function onto(now: Todo, o: Op<'change'>): { left: TodoChange | null; lost: boolean } {
  const { change: c, was } = o
  const left: TodoChange = {}
  let lost = false
  const look = (made: boolean, untouched: boolean, rest: TodoChange) => {
    if (made) return
    if (o.sent && !untouched) lost = true
    else Object.assign(left, rest)
  }
  if (c.title !== undefined) look(now.title === c.title, now.title === was.title, { title: c.title })
  if (c.email !== undefined) look(now.email === c.email, now.email === was.email, { email: c.email })
  // Finished at the time it was given, it has left that time already.
  const seen = (c.remindAt === undefined || !!o.sent) && changed(like(was), { ...c, done: undefined }, o.at)
  const over = !!c.done && isDone(now, seen)
  if ((c.remindAt !== undefined || c.repeat !== undefined) && !over) {
    const { remindAt, tz, repeat, passed } = c
    look(sameTimes(now, c), sameTimes(now, { ...was, passed: true }), {
      ...(remindAt === undefined ? {} : { remindAt, tz }),
      ...(repeat === undefined ? {} : { repeat }),
      ...(passed ? { passed } : {}),
    })
  }
  if (c.done !== undefined) look(c.done ? over : now.done === null, (now.done !== null) === was.done, { done: c.done })
  return { left: Object.keys(left).length ? { ...left, rev: now.rev } : null, lost }
}

// --- how the to-dos look with it -------------------------------------------------------------

function changed(t: Todo, c: TodoChange | TodoPut, at: number): Todo {
  const { title, remindAt, tz, email, done } = c
  const opens = remindAt && done === undefined
  const timed = { remindAt: remindAt === undefined ? t.remindAt : remindAt, tz: tz ?? t.tz }
  const from = () => c.repeat?.from ?? wallOf(Date.parse(timed.remindAt!), timed.tz)
  const repeat =
    !timed.remindAt || c.repeat === null
      ? null
      : c.repeat
        ? { ...c.repeat, from: from() }
        : remindAt
          ? movedTo(t, remindAt, timed.tz)
          : t.repeat
  // One that repeats goes on to its next time, as the server does it.
  const again = done && !t.done ? nextOf({ ...timed, repeat }, at) : null
  if (again !== null)
    return {
      ...changed(t, { ...c, done: undefined }, at),
      remindAt: new Date(again).toISOString(),
      repeat: inPlace(repeat!),
    }
  return {
    ...t,
    ...(title === undefined ? {} : { title }),
    ...(remindAt === undefined ? {} : { remindAt, firedAt: null, late: false }),
    ...(tz === undefined ? {} : { tz }),
    repeat,
    ...(email === undefined ? {} : { email }),
    done: done === undefined ? (opens ? null : t.done) : done ? (t.done ?? new Date(at).toISOString()) : null,
  }
}
const fresh = (id: string, o: Of, more: Partial<Todo>): Todo => ({
  id,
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
  rev: 1,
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
    if (o.op === 'said') continue
    if (o.op === 'delete') all.delete(o.id)
    else if (o.op === 'change') {
      const t = find((x) => x.id === o.id)
      if (t) all.set(t.id, changed(t, o.change, o.at))
    } else if (o.op === 'add') {
      if (news && !all.has(o.id)) all.set(o.id, changed(fresh(o.id, o, {}), o.input, o.at))
    } else {
      const t = find((x) => x.page === o.page && x.space?.id === o.space)
      if (o.op === 'unput') {
        if (t) all.delete(t.id)
        continue
      }
      const space = { id: o.space, name: o.spaceName }
      const it = t ?? (news ? fresh(o.about, o, { space, page: o.page, pageTitle: o.name }) : undefined)
      if (it) all.set(it.id, changed(it, o.input, o.at))
    }
  }
  return [...all.values()]
}
